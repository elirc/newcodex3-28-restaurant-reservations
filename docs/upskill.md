# Restaurant Reservation Upskill Lab

This guide turns the reservation system into a training lab for constrained-resource availability, table combinations, interval overlap queries, embeddable booking widgets, floor dashboards, no-show tracking, and SMS provider boundaries.

## Fast Track

**Inferred commands:** from [server/package.json](../server/package.json) and [client/package.json](../client/package.json).

| Goal | Command | Status |
| --- | --- | --- |
| Install | `npm install` from repo root | Inferred, not run |
| Run API | `npm run dev -w @learning/restaurant-reservations-server` | Inferred, not run |
| Run UI | `npm run dev -w @learning/restaurant-reservations-client` | Inferred, not run |
| Seed | `npm run seed -w @learning/restaurant-reservations-server` | Inferred, not run |

First files to open:

1. [schema.prisma](../server/prisma/schema.prisma) - restaurants, tables, reservations, join table.
2. [availability/engine.ts](../server/src/availability/engine.ts) - interval and combination logic.
3. [bookings/service.ts](../server/src/bookings/service.ts) - availability, booking, floor view, no-show.
4. [sms/twilio.ts](../server/src/sms/twilio.ts) - SMS boundary.
5. [App.tsx](../client/src/App.tsx) - booking widget and floor view.

## Key Flows

### Flow: Availability Search

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Turn time | Service | [bookings/service.ts](../server/src/bookings/service.ts) | Computes end time from default turn | Per-party turn times absent |
| Overlap query | DB | [bookings/service.ts](../server/src/bookings/service.ts) | Finds bookings where start < end and end > start | Boundary bugs |
| Combinations | Engine | [availability/engine.ts](../server/src/availability/engine.ts) | Finds table sets with enough capacity | Combinatorial growth |

### Flow: Public Booking

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Recheck availability | Transaction | [bookings/service.ts](../server/src/bookings/service.ts) | Recomputes availability before insert | Race without locks |
| Assign tables | DB | [schema.prisma](../server/prisma/schema.prisma) | Creates reservation table join rows | Double booking if concurrent |
| Confirm SMS | Integration | [sms/twilio.ts](../server/src/sms/twilio.ts) | Sends test-mode SMS | Provider failure after booking |

## Stack Mastery

**Interval overlap:** The core predicate is `existing.start < requested.end && existing.end > requested.start`. Senior answer includes indexes, locks, grace periods, and turn-time variation.

**Table combinations:** [availability/engine.ts](../server/src/availability/engine.ts) searches small combinations. Senior answer discusses pruning and max table count.

**Embeddable widgets:** [App.tsx](../client/src/App.tsx) is a first screen public widget plus host floor view. Production embeddable widgets need isolated CSS, postMessage, and CORS.

## Pattern Cards

### Pattern: Recheck Before Booking

**Problem:** Availability changes after search.
**Real example:** [bookings/service.ts](../server/src/bookings/service.ts).
**Failure modes:** race without transaction/locks.

### Pattern: Resource Combination Search

**Problem:** Some parties need multiple tables.
**Real example:** [availability/engine.ts](../server/src/availability/engine.ts).
**Failure modes:** too many combinations, bad fit choices.

### Pattern: Provider Boundary

**Problem:** SMS is external and unreliable.
**Real example:** [sms/twilio.ts](../server/src/sms/twilio.ts).
**Failure modes:** no retry/outbox.

## Code Reading Gym

Annotation drills:

1. Annotate [availability/engine.ts](../server/src/availability/engine.ts): overlap and combination search.
2. Annotate [bookings/service.ts](../server/src/bookings/service.ts): booking transaction and occupied table calculation.
3. Annotate [App.tsx](../client/src/App.tsx): widget vs host dashboard concerns.

Fake-code contrast:

```ts
// Illustrative fake code: not from this repo.
if (tablesAvailable) await createReservation();
```

Better shape: recompute availability in [bookings/service.ts](../server/src/bookings/service.ts) before creating reservation rows.

## Quality Engineering

Testing recipes:

- Adjacent intervals do not overlap.
- Overlapping intervals do overlap.
- Party of 6 can use one 6-top or combined smaller tables.
- Booking rejects when all combinations are occupied.
- No-show updates status and reason.
- SMS test mode returns a fake SID.

Debug scenarios:

1. Double-booked table: inspect overlap and transaction.
2. Party of 5 sees no slots: inspect combination search.
3. SMS not sent: inspect Twilio test mode/provider env.
4. Floor view wrong: inspect active reservation window query.

Security checklist:

- Rate-limit public booking widget.
- Validate phone number formats.
- Avoid exposing guest phone numbers in embedded widget.
- Host-only no-show updates in production.

## Contribution Practice

Good first tickets:

1. Add phone validation.
2. Add booking cancellation.
3. Add host dashboard status colors.
4. Add interval overlap unit tests.
5. Add table-combination max capacity preference.

Mid-level tickets:

1. Add table locks or serializable booking transaction.
2. Add SMS confirmation outbox.
3. Add restaurant hours and blackout dates.
4. Add embeddable widget bundle.

Senior projects:

1. Design high-traffic booking holds.
2. Design multi-location restaurant support.
3. Design availability caching and invalidation.

## Interview Prep From This App

System design: Design OpenTable-lite. Junior: tables/bookings. Mid-level: availability and overlap queries. Senior: constrained resources, holds, cancellation, SMS reliability, widget embedding, abuse prevention.

Code review: Block booking code that trusts an old availability result.

Behavioral: Use table-combination tradeoffs as an example of product-aware algorithm design.

## Risk Register

| Risk | Evidence | Impact | Confidence | Suggested fix |
| --- | --- | --- | --- | --- |
| Booking race | [bookings/service.ts](../server/src/bookings/service.ts) | Double booking | High | Lock reservation/table rows or serializable tx |
| SMS no retry | [sms/twilio.ts](../server/src/sms/twilio.ts) | Missed confirmations | High | Outbox with retry |
| Combination explosion | [availability/engine.ts](../server/src/availability/engine.ts) | Latency | Medium | Prune and cap combinations |

## Verification Notes

Created on 2026-07-04. Commands were limited to filesystem writes/reads; no Twilio, DB, builds, or tests were run.
