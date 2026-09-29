import { PrismaClient } from "@prisma/client";
import { NotFoundError } from "@learning/shared";

const prisma = new PrismaClient();

export async function createTable(input: { restaurantSlug: string; label: string; capacity: number; x?: number; y?: number }) {
  const restaurant = await prisma.restaurant.findUnique({ where: { slug: input.restaurantSlug } });
  if (!restaurant) throw new NotFoundError("Restaurant");
  return prisma.diningTable.create({
    data: { restaurantId: restaurant.id, label: input.label, capacity: input.capacity, x: input.x ?? 0, y: input.y ?? 0 }
  });
}
