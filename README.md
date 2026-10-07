# 28. Restaurant Reservation System

A learning scaffold for constrained-resource scheduling: a restaurant has tables with capacities and floor positions, guests ask for availability at a time for a party size, the API searches single tables and combinations of up to three, books one inside a transaction, sends an SMS confirmation through a Twilio client (test mode by default), and lets the host see the floor and mark no-shows.

## What is actually in the code

- **Table inventory** with capacity, floor coordinates, and an `active` flag: [schema.prisma](server/prisma/schema.prisma), [tables/service.ts](server/src/tables/service.ts).
- **Availability engine**: a pure function that enumerates table combinations (up to 3 tables) whose total capacity fits the party, sorted by least total capacity and then fewest tables: [availability/engine.ts](server/src/availability/engine.ts).
- **Interval overlap queries** against `BOOKED` and `SEATED` reservations with a fixed per-restaurant turn time (90 minutes in the seed): [bookings/service.ts](server/src/bookings/service.ts).
- **Booking, floor view, and no-show** endpoints: [bookings/routes.ts](server/src/bookings/routes.ts).
- **SMS boundary** that returns a fake message id unless `TWILIO_TEST_MODE=false`: [sms/twilio.ts](server/src/sms/twilio.ts).
- **Widget and floor mock** with a Book button that only flips local state: [client/src/App.tsx](client/src/App.tsx).

## Before you run anything

This repo is a standalone copy of `apps/28-restaurant-reservations` from the monorepo [elirc/newcodex3](https://github.com/elirc/newcodex3). Server files import `@learning/shared`, and both `tsconfig.json` files extend `../../../tsconfig.base.json`; those only resolve inside the monorepo. The server also needs PostgreSQL (`DATABASE_URL`). There are no tests and no migrations. Unlike most apps in this family, there is no demo-identity middleware at all: every endpoint, including the host floor view, is anonymous.

## Where to go next

[docs/upskill.md](docs/upskill.md) traces each flow with line references, runs the availability engine against the seed tables for every party size, teaches interval overlap, double-booking prevention, and side effects inside transactions, lists 14 verified review findings, and gives an exercise ladder whose Checks run with `grep` or `node --test`. The .NET twin is [elirc/newcodex3-28-restaurant-reservations-net](https://github.com/elirc/newcodex3-28-restaurant-reservations-net).
