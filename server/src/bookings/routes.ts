import { Router } from "express";
import { z } from "zod";
import { asyncRoute } from "@learning/shared";
import { createReservation, getAvailability, getFloorView, markNoShow } from "./service.js";

const router = Router();

router.get("/availability", asyncRoute(async (req, res) => {
  const input = z.object({ restaurantSlug: z.string(), startsAt: z.string().datetime(), partySize: z.coerce.number().int().positive() }).parse(req.query);
  res.json(await getAvailability({ restaurantSlug: input.restaurantSlug, startsAt: new Date(input.startsAt), partySize: input.partySize }));
}));

router.post("/", asyncRoute(async (req, res) => {
  const input = z.object({ restaurantSlug: z.string(), guestName: z.string(), guestPhone: z.string(), partySize: z.number().int().positive(), startsAt: z.string().datetime() }).parse(req.body);
  res.status(201).json({ reservation: await createReservation({ ...input, startsAt: new Date(input.startsAt) }) });
}));

router.get("/floor", asyncRoute(async (req, res) => {
  const input = z.object({ restaurantSlug: z.string(), at: z.string().datetime() }).parse(req.query);
  res.json({ tables: await getFloorView(input.restaurantSlug, new Date(input.at)) });
}));

router.post("/:reservationId/no-show", asyncRoute(async (req, res) => {
  const input = z.object({ reason: z.string().optional() }).parse(req.body);
  res.json({ reservation: await markNoShow(req.params.reservationId, input.reason) });
}));

export default router;
