import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.reservationTable.deleteMany();
  await prisma.reservation.deleteMany();
  await prisma.diningTable.deleteMany();
  await prisma.restaurant.deleteMany();

  const restaurant = await prisma.restaurant.create({ data: { slug: "little-star", name: "Little Star", timezone: "America/Los_Angeles", defaultTurnMinutes: 90 } });
  await prisma.diningTable.createMany({
    data: [
      { restaurantId: restaurant.id, label: "T1", capacity: 2, x: 20, y: 40 },
      { restaurantId: restaurant.id, label: "T2", capacity: 2, x: 120, y: 40 },
      { restaurantId: restaurant.id, label: "T3", capacity: 4, x: 220, y: 40 },
      { restaurantId: restaurant.id, label: "T4", capacity: 6, x: 80, y: 160 }
    ]
  });
}

main().finally(async () => prisma.$disconnect());
