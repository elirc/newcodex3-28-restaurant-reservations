import { PrismaClient } from "@prisma/client";
import { ConflictError, NotFoundError } from "@learning/shared";
import { candidateTableCombinations } from "../availability/engine.js";
import { sendSms } from "../sms/twilio.js";

const prisma = new PrismaClient();

export async function getAvailability(input: { restaurantSlug: string; startsAt: Date; partySize: number }) {
  const restaurant = await prisma.restaurant.findUnique({ where: { slug: input.restaurantSlug }, include: { tables: { where: { active: true } } } });
  if (!restaurant) throw new NotFoundError("Restaurant");
  const endsAt = new Date(input.startsAt.getTime() + restaurant.defaultTurnMinutes * 60_000);

  const overlapping = await prisma.reservation.findMany({
    where: {
      restaurantId: restaurant.id,
      status: { in: ["BOOKED", "SEATED"] },
      startsAt: { lt: endsAt },
      endsAt: { gt: input.startsAt }
    },
    include: { tables: true }
  });
  const occupiedTableIds = new Set(overlapping.flatMap((reservation) => reservation.tables.map((table) => table.tableId)));
  const availableTables = restaurant.tables.filter((table) => !occupiedTableIds.has(table.id));
  const combinations = candidateTableCombinations(availableTables, input.partySize);

  return { startsAt: input.startsAt, endsAt, options: combinations.slice(0, 5) };
}

export async function createReservation(input: { restaurantSlug: string; guestName: string; guestPhone: string; partySize: number; startsAt: Date }) {
  return prisma.$transaction(async (tx) => {
    const restaurant = await tx.restaurant.findUnique({ where: { slug: input.restaurantSlug }, include: { tables: { where: { active: true } } } });
    if (!restaurant) throw new NotFoundError("Restaurant");
    const endsAt = new Date(input.startsAt.getTime() + restaurant.defaultTurnMinutes * 60_000);
    const overlapping = await tx.reservation.findMany({
      where: {
        restaurantId: restaurant.id,
        status: { in: ["BOOKED", "SEATED"] },
        startsAt: { lt: endsAt },
        endsAt: { gt: input.startsAt }
      },
      include: { tables: true }
    });
    const occupied = new Set(overlapping.flatMap((reservation) => reservation.tables.map((table) => table.tableId)));
    const available = restaurant.tables.filter((table) => !occupied.has(table.id));
    const [choice] = candidateTableCombinations(available, input.partySize);
    if (!choice) throw new ConflictError("No tables available for that party size and time");

    const reservation = await tx.reservation.create({
      data: {
        restaurantId: restaurant.id,
        guestName: input.guestName,
        guestPhone: input.guestPhone,
        partySize: input.partySize,
        startsAt: input.startsAt,
        endsAt,
        tables: { create: choice.map((table) => ({ tableId: table.id })) }
      },
      include: { tables: { include: { table: true } }, restaurant: true }
    });

    await sendSms({ to: input.guestPhone, body: `Confirmed: ${restaurant.name} at ${input.startsAt.toISOString()}` });
    return reservation;
  });
}

export async function markNoShow(reservationId: string, reason?: string) {
  return prisma.reservation.update({
    where: { id: reservationId },
    data: { status: "NO_SHOW", noShowReason: reason }
  });
}

export async function getFloorView(restaurantSlug: string, at: Date) {
  const restaurant = await prisma.restaurant.findUnique({ where: { slug: restaurantSlug }, include: { tables: true } });
  if (!restaurant) throw new NotFoundError("Restaurant");
  const reservations = await prisma.reservation.findMany({
    where: { restaurantId: restaurant.id, status: { in: ["BOOKED", "SEATED"] }, startsAt: { lte: at }, endsAt: { gt: at } },
    include: { tables: true }
  });
  const occupied = new Map(reservations.flatMap((reservation) => reservation.tables.map((table) => [table.tableId, reservation])));
  return restaurant.tables.map((table) => ({ ...table, reservation: occupied.get(table.id) ?? null }));
}
