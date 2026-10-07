# Restaurant Reservations Upskill Lab

This guide turns the reservation system into a training lab for constrained-resource scheduling: interval overlap, table-combination search, double-booking prevention, side effects inside transactions, and host workflows. It is written for a junior engineer working toward mid-level ownership: every claim points at a line you can open, and every exercise has a **Check** you can run or grep.

## Contents

1. [Before You Start](#before-you-start)
2. [System Map](#system-map)
3. [The Request Lifecycle](#the-request-lifecycle)
4. [Endpoint Catalog](#endpoint-catalog)
5. [Feature Traces](#feature-traces)
6. [Concept Chapters](#concept-chapters)
7. [Senior Review Findings](#senior-review-findings)
8. [Debugging Scenarios](#debugging-scenarios)
9. [Exercise Ladder](#exercise-ladder)
10. [Compared With The .NET Twin](#compared-with-the-net-twin)
11. [Interview Prep From This Code](#interview-prep-from-this-code)
12. [Verification Notes](#verification-notes)

## Before You Start

This repo is a standalone copy of `apps/28-restaurant-reservations` from the monorepo [elirc/newcodex3](https://github.com/elirc/newcodex3). It needs:

- `@learning/shared` ([packages/shared](https://github.com/elirc/newcodex3/tree/main/packages/shared)): `asyncRoute`, `errorHandler` ([http.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/http.ts)), `ConflictError`, `NotFoundError` ([errors.ts](https://github.com/elirc/newcodex3/blob/main/packages/shared/src/errors.ts)). This app does not import `requireAuth` anywhere.
- `../../../tsconfig.base.json` and the monorepo root `package.json`.
- PostgreSQL (`DATABASE_URL`). Twilio credentials only if `TWILIO_TEST_MODE=false` ([sms/twilio.ts L6](../server/src/sms/twilio.ts#L6)).

There are no tests and no migrations.

**Inferred commands (not run; from the newcodex3 root):**

| Goal | Command |
| --- | --- |
| Install | `npm install` |
| Run API (port 4028 unless `PORT`, [index.ts L16](../server/src/index.ts#L16)) | `npm run dev -w @learning/restaurant-reservations-server` |
| Run UI | `npm run dev -w @learning/restaurant-reservations-client` |
| Seed (destructive; one restaurant `little-star`, four tables) | `npm run seed -w @learning/restaurant-reservations-server` |

[availability/engine.ts](../server/src/availability/engine.ts) has no imports, so the most interesting code in the repo runs as-is in Node once the type annotations are removed. Exercises use it heavily.

## System Map

```text
client/src/App.tsx             party-size input, "Book 7:00 PM" sets local state, static floor plan

server/src/index.ts            helmet, cors, json(), /health, routes, errorHandler   (no identity middleware)
  -> bookings/routes.ts        availability, create, floor, no-show       (all public)
     -> bookings/service.ts    getAvailability, createReservation ($transaction + SMS), markNoShow, getFloorView
        -> availability/engine.ts   candidateTableCombinations (pure), intervalOverlaps (unused)
        -> sms/twilio.ts            sendSms (test mode unless TWILIO_TEST_MODE=false)
  -> tables/routes.ts          create table                               (public)
     -> tables/service.ts      createTable
```

File inventory (`wc -l`):

| File | Lines | Role |
| --- | --- | --- |
| [server/src/index.ts](../server/src/index.ts) | 16 | Wiring |
| [server/src/bookings/routes.ts](../server/src/bookings/routes.ts) | 28 | Booking routes |
| [server/src/bookings/service.ts](../server/src/bookings/service.ts) | 82 | Availability, booking, floor, no-show |
| [server/src/availability/engine.ts](../server/src/availability/engine.ts) | 32 | Pure search |
| [server/src/sms/twilio.ts](../server/src/sms/twilio.ts) | 14 | SMS adapter |
| [server/src/tables/routes.ts](../server/src/tables/routes.ts) | 13 | Table route |
| [server/src/tables/service.ts](../server/src/tables/service.ts) | 12 | Table insert |
| [server/prisma/schema.prisma](../server/prisma/schema.prisma) | 71 | 4 models, 1 enum |
| [server/prisma/seed.ts](../server/prisma/seed.ts) | 22 | Restaurant + 4 tables |
| [client/src/App.tsx](../client/src/App.tsx) | 35 | Widget + floor mock |

## The Request Lifecycle

[index.ts](../server/src/index.ts) is the shortest in the family: `helmet()` ([L9](../server/src/index.ts#L9)), CORS ([L10](../server/src/index.ts#L10)), `express.json()` ([L11](../server/src/index.ts#L11)), `/health` ([L12](../server/src/index.ts#L12)), two routers ([L13-L14](../server/src/index.ts#L13-L14)), `errorHandler` ([L15](../server/src/index.ts#L15)). There is no `req.user` at all. The guest-facing endpoints (availability, create) are meant to be public; the host-facing ones (floor view, no-show, create table) are public too (Finding 1).

### Error to status mapping

| Error | Thrown at | Status |
| --- | --- | --- |
| Restaurant slug not found | [bookings/service.ts L10](../server/src/bookings/service.ts#L10), [L32](../server/src/bookings/service.ts#L32), [L75](../server/src/bookings/service.ts#L75), [tables/service.ts L8](../server/src/tables/service.ts#L8) | 404 |
| No table combination fits | [bookings/service.ts L46](../server/src/bookings/service.ts#L46) | 409 |
| Reservation id not found (no-show) | Prisma `P2025` from `update` | **500** (no `NotFoundError` path) |
| Duplicate table label | Prisma `P2002` on `@@unique([restaurantId, label])` | **500** |
| zod failure (bad datetime, missing phone, `partySize: 0`) | route `.parse` calls | **500** |
| Twilio error when not in test mode | `client.messages.create` inside the transaction | **500**, and the reservation rolls back |
| Interactive transaction exceeds its timeout | Prisma | **500** (Finding 4) |

## Endpoint Catalog

| Method + path | Lines | Validation | Service |
| --- | --- | --- | --- |
| `GET /api/bookings/availability?restaurantSlug=&startsAt=&partySize=` | [bookings/routes.ts L8-L11](../server/src/bookings/routes.ts#L8-L11) | ISO datetime, positive int (coerced from the query string) | `getAvailability` |
| `POST /api/bookings` | [L13-L16](../server/src/bookings/routes.ts#L13-L16) | slug, name, phone (any strings), positive int, ISO datetime | `createReservation` |
| `GET /api/bookings/floor?restaurantSlug=&at=` | [L18-L21](../server/src/bookings/routes.ts#L18-L21) | ISO datetime | `getFloorView` |
| `POST /api/bookings/:reservationId/no-show` | [L23-L26](../server/src/bookings/routes.ts#L23-L26) | optional reason | `markNoShow` |
| `POST /api/tables` | [tables/routes.ts L8-L11](../server/src/tables/routes.ts#L8-L11) | slug, label, positive int capacity, optional x/y | `createTable` |

Not present: cancel, seat, complete, modify party size or time, deactivate a table, list reservations, restaurant opening hours.

## Feature Traces

### Trace 1: Check availability

`GET /api/bookings/availability?restaurantSlug=little-star&startsAt=2026-10-10T02:00:00Z&partySize=5` (19:00 on 9 October in Los Angeles):

1. zod coerces `partySize` from string ([bookings/routes.ts L9](../server/src/bookings/routes.ts#L9)).
2. Load the restaurant with **active** tables ([bookings/service.ts L9](../server/src/bookings/service.ts#L9)).
3. `endsAt = startsAt + defaultTurnMinutes` ([L11](../server/src/bookings/service.ts#L11)): 90 minutes for every party size.
4. Find `BOOKED`/`SEATED` reservations that overlap `[startsAt, endsAt)` ([L13-L21](../server/src/bookings/service.ts#L13-L21)): `startsAt < newEnd AND endsAt > newStart`, the half-open predicate. `NO_SHOW`, `CANCELLED`, and `COMPLETED` reservations do not block.
5. Collect occupied table ids through the `ReservationTable` join rows ([L22](../server/src/bookings/service.ts#L22)) and filter them out ([L23](../server/src/bookings/service.ts#L23)).
6. `candidateTableCombinations(available, 5)` ([L24](../server/src/bookings/service.ts#L24)) and return the first five options ([L26](../server/src/bookings/service.ts#L26)). With all four seed tables free the options are `T4`, `T1+T3`, `T2+T3`, `T1+T4`, `T2+T4` (verified; full table in Concept 2).

### Trace 2: Book

`POST /api/bookings` with `{ "restaurantSlug": "little-star", "guestName": "Avery", "guestPhone": "+15550101", "partySize": 5, "startsAt": "2026-10-10T02:00:00Z" }`, all inside `prisma.$transaction(async (tx) => ...)` ([bookings/service.ts L30](../server/src/bookings/service.ts#L30)):

1. Repeat steps 2 to 5 of Trace 1 with `tx` ([L31-L44](../server/src/bookings/service.ts#L31-L44)). The availability endpoint's result is not reused; the client cannot pick one of the five options it was shown.
2. Take the **first** combination ([L45](../server/src/bookings/service.ts#L45)); none means 409 ([L46](../server/src/bookings/service.ts#L46)).
3. Create the reservation and its `ReservationTable` rows in one nested create ([L48-L59](../server/src/bookings/service.ts#L48-L59)).
4. Send the SMS **before the transaction commits** ([L61](../server/src/bookings/service.ts#L61)). In test mode `sendSms` returns immediately with a fake id ([sms/twilio.ts L6-L8](../server/src/sms/twilio.ts#L6-L8)); otherwise it makes a network call to Twilio while the database transaction stays open.
5. Commit and return the reservation, including the restaurant and table rows.

The confirmation text is `Confirmed: Little Star at 2026-10-10T02:00:00.000Z`: a UTC ISO string, although the restaurant has a `timezone` column ([schema.prisma L22](../server/prisma/schema.prisma#L22)) that no code reads.

### Trace 3: Floor view

`GET /api/bookings/floor?restaurantSlug=little-star&at=2026-10-10T02:30:00Z` ([bookings/service.ts L73-L82](../server/src/bookings/service.ts#L73-L82)) loads **all** tables (active or not, [L74](../server/src/bookings/service.ts#L74)) and reservations active at that instant (`startsAt <= at < endsAt`, [L77](../server/src/bookings/service.ts#L77)), maps table id to reservation ([L80](../server/src/bookings/service.ts#L80)), and returns each table with its current reservation or `null`. The embedded reservation includes `guestName` and `guestPhone`, to an anonymous caller.

### Trace 4: No-show

`POST /api/bookings/:id/no-show` sets `NO_SHOW` and an optional reason ([bookings/service.ts L66-L71](../server/src/bookings/service.ts#L66-L71)), from any status, at any time (even before the reservation starts). Because availability ignores `NO_SHOW`, marking a party as a no-show immediately frees its tables for the rest of the turn, which is the useful part of the feature.

### Trace 5: Add a table

`POST /api/tables` ([tables/service.ts L6-L12](../server/src/tables/service.ts#L6-L12)) inserts a table for a restaurant by slug. Labels are unique per restaurant ([schema.prisma L40](../server/prisma/schema.prisma#L40)), so a duplicate is a Prisma error and a 500.

### Trace 6: The client mock

[App.tsx](../client/src/App.tsx) hard-codes four tables matching the seed ([L3-L8](../client/src/App.tsx#L3-L8)) with T2 marked occupied, and the Book button sets `booked = true` and shows "Confirmed. SMS sent." without any request ([L19-L20](../client/src/App.tsx#L19-L20)).

## Concept Chapters

### 1. Interval overlap, three times over

The same predicate appears in three places:

- the availability query ([bookings/service.ts L17-L18](../server/src/bookings/service.ts#L17-L18));
- the booking query ([L38-L39](../server/src/bookings/service.ts#L38-L39));
- `intervalOverlaps` in the engine ([engine.ts L7-L9](../server/src/availability/engine.ts#L7-L9)), which nothing calls (`grep -rn intervalOverlaps server/src` prints only its definition).

`aStart < bEnd && aEnd > bStart` treats intervals as half-open `[start, end)`: a 17:00 to 18:30 booking and an 18:30 to 20:00 booking share a table without conflict. The floor view uses a point-in-interval test instead (`startsAt <= at && endsAt > at`, [L77](../server/src/bookings/service.ts#L77)), consistent with half-open intervals.

The `[restaurantId, startsAt, endsAt]` index ([schema.prisma L58](../server/prisma/schema.prisma#L58)) helps both queries narrow by restaurant and start time. A B-tree index cannot use both range conditions efficiently at once; PostgreSQL range types with a GiST index are the specialized tool (Concept 3).

### 2. The combination search

`candidateTableCombinations(tables, partySize, maxTables = 3)` ([engine.ts L11-L28](../server/src/availability/engine.ts#L11-L28)):

1. Sort tables by capacity ascending ([L12](../server/src/availability/engine.ts#L12)).
2. Depth-first search over combinations in index order ([L15-L24](../server/src/availability/engine.ts#L15-L24)). When the running capacity reaches the party size, record the combination and stop extending it ([L16-L19](../server/src/availability/engine.ts#L16-L19)); never use more than `maxTables` tables ([L20](../server/src/availability/engine.ts#L20)).
3. Sort results by total capacity, then by number of tables ([L27](../server/src/availability/engine.ts#L27)).

Running it on the seed tables (T1 and T2 seat 2, T3 seats 4, T4 seats 6) for every party size, verified with Node:

| Party | First option | All options in order |
| --- | --- | --- |
| 1 or 2 | T1 | T1, T2, T3, T4 |
| 3 or 4 | T3 | T3, T1+T2, T4, T1+T3, T2+T3, T1+T4, T2+T4 |
| 5 or 6 | T4 | T4, T1+T3, T2+T3, T1+T4, T2+T4, T1+T2+T3, T3+T4, T1+T2+T4 |
| 7 or 8 | T1+T4 | T1+T4, T2+T4, T1+T2+T3, T3+T4, T1+T2+T4, T1+T3+T4, T2+T3+T4 |
| 9 or 10 | T3+T4 | T3+T4, T1+T2+T4, T1+T3+T4, T2+T3+T4 |
| 11 or 12 | T1+T3+T4 | T1+T3+T4, T2+T3+T4 |
| 13 or 14 | none | (all four tables seat 14, but `maxTables` is 3) |

Properties worth noticing:

- **Least waste first.** The smallest total capacity wins, so a party of 2 gets a two-top, not the six-top.
- **Ties favour fewer tables.** For a party of 3, `T3` (4 seats, 1 table) beats `T1+T2` (4 seats, 2 tables).
- **Redundant members appear.** `T1+T3` is offered to a party of 3 although `T3` alone fits, because the search only stops once the threshold is reached. Sorting pushes these down the list, so the first choice is unaffected.
- **No floor awareness.** `x`/`y` are ignored, so `T1+T4` (opposite sides of the room in the seed) is a valid "table" for 7.
- **Cost.** The search enumerates up to C(n,1) + C(n,2) + C(n,3) subsets. With 40 two-tops and a party of 6 it returns 9,880 combinations (verified), all built and sorted to use the first one.

### 3. Preventing double bookings

`createReservation` reads free tables and inserts inside one interactive transaction ([bookings/service.ts L30-L63](../server/src/bookings/service.ts#L30-L63)). That does **not** stop two concurrent bookings from taking the same table. Under PostgreSQL's default READ COMMITTED isolation, each transaction's `findMany` sees only committed rows, both see the table as free, and both insert `ReservationTable` rows; nothing in the schema forbids two reservations of overlapping times on one table (`@@unique([reservationId, tableId])`, [schema.prisma L69](../server/prisma/schema.prisma#L69), only prevents listing the same table twice in one reservation).

Options, roughly in order of strength:

1. **Row locks on the candidate tables**: `SELECT ... FROM "DiningTable" WHERE id IN (...) FOR UPDATE` before the overlap query, via `$queryRaw`. Concurrent bookings for the same tables serialize.
2. **SERIALIZABLE isolation**: pass `{ isolationLevel: "Serializable" }` to `$transaction` and retry on serialization failures.
3. **An exclusion constraint**: denormalize the time range onto `ReservationTable` and add `EXCLUDE USING gist ("tableId" WITH =, tstzrange("startsAt", "endsAt") WITH &&)` (requires `btree_gist`). The database then rejects overlaps no matter what the application does. Prisma cannot declare this; it goes in a raw migration.

### 4. Side effects inside a transaction

[L61](../server/src/bookings/service.ts#L61) calls `sendSms` before the `$transaction` callback returns. Two failure orders follow:

- SMS succeeds, then commit fails (or the transaction times out): the guest has a confirmation for a reservation that does not exist.
- SMS throws: the reservation rolls back, so an SMS outage blocks all bookings.

And while Twilio responds, the transaction holds its connection. Prisma's interactive transactions have a default timeout of 5 seconds **(verify for your Prisma version)**, after which the transaction is aborted. The usual fix is an outbox row written in the transaction and a worker that sends after commit.

### 5. Fixed turn time

Every reservation lasts `defaultTurnMinutes` ([schema.prisma L23](../server/prisma/schema.prisma#L23), applied at [bookings/service.ts L11](../server/src/bookings/service.ts#L11) and [L33](../server/src/bookings/service.ts#L33)) regardless of party size, day, or time. Real systems vary turn time by party size (a two-top turns faster than a party of eight) and add a cleaning buffer. Because `endsAt` is stored on each reservation, changing the policy later only affects new bookings, which is the right property.

## Senior Review Findings

**1. Host and admin endpoints are anonymous.** No route uses `requireAuth`, and no identity middleware exists ([index.ts](../server/src/index.ts)). Anyone can create tables, mark any reservation a no-show (freeing its tables for someone else), and read the floor view with guest names and phone numbers ([bookings/service.ts L76-L81](../server/src/bookings/service.ts#L76-L81)). *Fix:* staff authentication on `/floor`, `/no-show`, and `/api/tables`; return only table state, not guest PII, where possible.

**2. Concurrent bookings can double-book a table.** Concept 3: read-then-insert under READ COMMITTED, and no database constraint on time overlaps per table. *Fix:* row locks, serializable isolation, or an exclusion constraint.

**3. SMS is sent inside the transaction.** Concept 4. *Fix:* outbox and post-commit delivery.

**4. Long side effects can trip the transaction timeout.** The Twilio call happens while the interactive transaction is open; a slow response risks the default timeout **(verify)** and a 500 for a booking that would otherwise have succeeded. *Fix:* same as 3.

**5. The restaurant's time zone is ignored.** `Restaurant.timezone` ([schema.prisma L22](../server/prisma/schema.prisma#L22)) is never read (`grep -rn timezone server/src` prints nothing). The SMS shows UTC ([bookings/service.ts L61](../server/src/bookings/service.ts#L61)), and nothing checks opening hours in local time. *Fix:* format times with `Intl.DateTimeFormat` in the restaurant's zone; validate against local service hours.

**6. Any time is bookable.** No check that `startsAt` is in the future, within opening hours, or on a slot boundary ([bookings/routes.ts L14](../server/src/bookings/routes.ts#L14)). *Fix:* reject past times; define service periods and slot granularity.

**7. Party size and contact data are unbounded.** `partySize` is any positive integer, `guestPhone` any string, `guestName` any string including empty ([L14](../server/src/bookings/routes.ts#L14)). Parties over 12 always get 409 here, which is fine, but phone numbers that are not E.164 will fail later at Twilio. *Fix:* max party size per restaurant, E.164 validation, name length limits.

**8. The reservation lifecycle is mostly missing.** Only `BOOKED` (default) and `NO_SHOW` are ever written; `SEATED`, `COMPLETED`, `CANCELLED` are not (`grep -rn "SEATED\|COMPLETED\|CANCELLED" server/src` prints only the three `status: { in: ["BOOKED", "SEATED"] }` read filters at lines 16, 37, and 77, nothing that writes them). Guests cannot cancel; hosts cannot seat. `markNoShow` accepts any current status. *Fix:* a transition table and endpoints for cancel, seat, complete.

**9. Missing reservations are 500s.** `markNoShow` calls `update` directly ([bookings/service.ts L67](../server/src/bookings/service.ts#L67)); an unknown id raises Prisma `P2025`, which the shared handler maps to 500. *Fix:* `findUnique` then `NotFoundError`, or map `P2025` to 404 centrally.

**10. Availability and booking can disagree.** Availability returns up to five options ([L26](../server/src/bookings/service.ts#L26)) but booking recomputes and takes the first one ([L45](../server/src/bookings/service.ts#L45)); the guest cannot choose, and the result can change between the two calls. *Fix:* accept an option (table ids) in the booking request and re-validate it inside the transaction.

**11. Floor view includes inactive tables; availability does not.** [L74](../server/src/bookings/service.ts#L74) vs [L9](../server/src/bookings/service.ts#L9). Arguably right for a floor plan, but the response has no indication beyond the `active` field, and there is no endpoint to toggle it. *Fix:* document the intent; add a deactivate endpoint.

**12. Combinations ignore the floor plan and the 3-table cap hides capacity.** Concept 2: `T1+T4` is offered; parties of 13 or 14 get 409 although the room seats 14. *Fix:* an adjacency list of combinable tables, and a host override.

**13. Validation and constraint failures are 500s.** zod `.parse` in every route and Prisma `P2002` on duplicate labels. *Fix:* map `ZodError` to 400 and `P2002` to 409.

**14. Dead code and an unused abstraction.** `intervalOverlaps` ([engine.ts L7-L9](../server/src/availability/engine.ts#L7-L9)) is exported and never used while the same logic is written twice as Prisma filters. *Fix:* either use it (for an in-memory check in tests) or delete it; share one `overlappingReservations(tx, restaurantId, start, end)` helper between availability and booking.

## Debugging Scenarios

**"Two guests have the same table at the same time."** Check `createdAt` on both reservations: if they are milliseconds apart, they raced (Finding 2). Confirm by sending two concurrent `POST /api/bookings` requests for the last free table.

**"A guest got a confirmation SMS but there's no reservation."** The SMS went out inside the transaction and the commit failed or timed out afterwards (Findings 3 and 4).

**"Bookings fail whenever Twilio is slow."** Same root cause: network latency inside the transaction.

**"The SMS says 02:00 but the guest booked for 7 PM."** The message prints UTC ISO time (Finding 5). 02:00Z on 10 October is 19:00 on 9 October in Los Angeles (PDT, UTC-7).

**"A party of 7 was seated at tables on opposite sides of the room."** The engine ignores `x`/`y` (Concept 2). The first option for 7 with all tables free is `T1+T4`.

**"Marking a no-show returns 500."** The id is wrong; `update` throws `P2025` (Finding 9).

**"A party of 13 can't book though we seat 14."** `maxTables = 3` ([engine.ts L11](../server/src/availability/engine.ts#L11)).

## Exercise Ladder

### Level 1: Read and locate

**Exercise 1: Confirm there is no auth.**
**Check:** `grep -rn "requireAuth\|req.user\|x-user" server/src` prints nothing.

**Exercise 2: Find unused code and data.**
**Check:** `grep -rn "intervalOverlaps" server/src` prints only `availability/engine.ts:7`; `grep -rn "timezone" server/src` prints nothing.

**Exercise 3: Every status write.**
**Check:** `grep -rn 'status: "' server/src` prints exactly one line, `bookings/service.ts:69` (`NO_SHOW`).

### Level 2: Run the pure logic

Create `tables.test.mjs` with the engine (types removed):

```js
import test from "node:test";
import assert from "node:assert/strict";

// availability/engine.ts L7-L32
function intervalOverlaps(aStart, aEnd, bStart, bEnd) { return aStart < bEnd && aEnd > bStart; }
function candidateTableCombinations(tables, partySize, maxTables = 3) {
  const active = [...tables].sort((a, b) => a.capacity - b.capacity);
  const results = [];
  function search(start, combo, capacity) {
    if (capacity >= partySize) { results.push(combo); return; }
    if (combo.length >= maxTables) return;
    for (let index = start; index < active.length; index += 1) {
      search(index + 1, [...combo, active[index]], capacity + active[index].capacity);
    }
  }
  search(0, [], 0);
  return results.sort((a, b) => totalCapacity(a) - totalCapacity(b) || a.length - b.length);
}
function totalCapacity(tables) { return tables.reduce((sum, table) => sum + table.capacity, 0); }

// seed.ts L14-L17
const seed = [{ id: "t1", label: "T1", capacity: 2 }, { id: "t2", label: "T2", capacity: 2 }, { id: "t3", label: "T3", capacity: 4 }, { id: "t4", label: "T4", capacity: 6 }];
const labels = (p, t = seed) => candidateTableCombinations(t, p).map((c) => c.map((x) => x.label).join("+"));
```

**Exercise 4: Reproduce the table in Concept 2.**
**Check:** `labels(3)[0] === "T3"`, `labels(5)[0] === "T4"`, `labels(7)[0] === "T1+T4"`, `labels(12)` deep-equals `["T1+T3+T4", "T2+T3+T4"]`, and `labels(13)` is `[]`.

**Exercise 5: Least waste when small tables are taken.**
**Check:** `labels(2, seed.slice(2))` deep-equals `["T3", "T4"]` (with T1 and T2 booked, a couple gets the four-top before the six-top).

**Exercise 6: Half-open boundaries.**
**Check:** with dates for 17:00, 18:30, and 20:00 on one day, `intervalOverlaps(t1700, t1830, t1830, t2000)` is `false` and `intervalOverlaps(t1700, t1830, t1800, t1930)` is `true`.

**Exercise 7: Search size.**
**Check:** with 40 tables of capacity 2, `candidateTableCombinations(forty, 6).length === 9880` and `candidateTableCombinations(forty, 1).length === 40`.

### Level 3: Reproduce and fix findings

**Exercise 8: Local-time SMS.** Goal: fix Finding 5's message.
**Check:** your `confirmation(name, startsAt, tz)` uses `Intl.DateTimeFormat("en-US", { timeZone: tz, dateStyle: "medium", timeStyle: "short" })`; for `new Date("2026-10-10T02:00:00Z")` in `America/Los_Angeles` the output contains `Oct 9, 2026` and `7:00`.

**Exercise 9: Adjacency-aware combinations.** Goal: only combine tables that are listed as joinable.
**Check:** with `joinable = { t1: ["t2"], t2: ["t1", "t3"], t3: ["t2"], t4: [] }`, your filter keeps a combination only if its tables form a connected group; for a party of 7 the first option is `T1+T2+T3` instead of `T1+T4`.

**Exercise 10: Simulate the double booking.** Goal: model Finding 2 without a database.
**Check:** write `book(state, tableId, start, end)` that checks overlaps then pushes; interleave two "transactions" by running both checks before either push, and assert the table ends up with two overlapping reservations. Then add a per-table lock (a `Set` of locked ids checked and set before the overlap check) and assert the second attempt is rejected.

**Exercise 11: Turn time by party size.** **Check:** your `turnMinutes(party)` returns 75 for 1 to 2, 90 for 3 to 4, 120 for 5 or more, and the end time for a party of 6 at 19:00 is 21:00.

### Level 4: Design on paper (no source edits)

**Exercise 12: Exclusion constraint migration.** Goal: write the SQL.
**Check:** your migration adds `startsAt`/`endsAt` (or a `tstzrange` column) to `ReservationTable`, enables `btree_gist`, adds an `EXCLUDE USING gist` constraint on table id with `=` and the range with `&&`, and limits it to active statuses (with a `WHERE` clause on a denormalized status, or by deleting join rows on cancel and no-show).

**Exercise 13: Post-commit SMS.** **Check:** your design writes an `SmsOutbox` row inside the transaction, returns 201 without calling Twilio, has a worker send and mark rows sent, and formats the time in the restaurant's zone.

**Exercise 14: Lifecycle endpoints.** **Check:** your transition table allows `BOOKED -> SEATED | CANCELLED | NO_SHOW`, `SEATED -> COMPLETED`, rejects everything else with 409, forbids `NO_SHOW` before `startsAt`, and puts staff-only transitions behind authentication.

## Compared With The .NET Twin

The twin ([elirc/newcodex3-28-restaurant-reservations-net](https://github.com/elirc/newcodex3-28-restaurant-reservations-net)) is one `Program.cs` with in-memory lists. Read from source; not run.

| Concern | This TypeScript app | .NET twin |
| --- | --- | --- |
| Identity | None | None |
| Restaurants | Multiple, by slug, with turn time and time zone | One implicit restaurant, 90-minute turn time constant |
| Availability shape | Up to five table options at one time | Slots every 30 minutes from 17:00 to 21:30, each with one table assignment |
| Search | All combinations up to 3 tables, least total capacity first | Smallest single table that fits, else a greedy running sum of free tables smallest-first, no table limit |
| Overlap test | Half-open, in Prisma queries | Half-open, in LINQ (`endsAt <= start || startsAt >= end` means free) |
| Blocking statuses | `BOOKED`, `SEATED` | `Confirmed` only |
| SMS | Twilio client, test mode by default, inside the transaction | Literal string `twilio-test-message-queued` |
| Host view | Floor view at an instant, with guest PII | Reservations for a date |
| No-show | Any status, 500 on unknown id | Any status, 404 on unknown id |
| Double booking | Possible under concurrency | Possible (unsynchronized `List<T>`) |

For a party of 7 with every table free the two engines disagree: this app picks `T1+T4` (8 seats, 2 tables); the twin's greedy sum picks `t1+t2+t3` (8 seats, 3 tables).

## Interview Prep From This Code

- **"How do you check availability for a table?"** Half-open interval overlap, blocking statuses, and the index that serves it (Concept 1).
- **"Assign a party of six when only two two-tops and a four-top are free."** Run `labels(6, [T1, T2, T3])`: `T1+T3` and `T2+T3` (6 seats) come before `T1+T2+T3` (8). Then discuss adjacency (Exercise 9).
- **"How do you prevent double bookings?"** Concept 3's three options, with the exclusion constraint as the strongest.
- **"Why not send the SMS in the transaction?"** Concept 4.
- **"What's missing for production?"** Auth for host endpoints, lifecycle states, local time, opening hours, and guest-chosen options (Findings 1, 5, 6, 8, 10).

## Verification Notes

Refined on 2026-10-06 against the code at this commit; line references were read from source. The Concept 2 table, Exercises 4 to 7, and the .NET comparison for a party of 7 were produced by running the engine (types removed) and a port of the twin's greedy search in Node 22. The Level 1 greps were run. Nothing was installed; Postgres, Prisma, Twilio, and the client were not run, so status codes come from reading the shared `errorHandler`, and the Prisma transaction timeout is marked **(verify)**.
