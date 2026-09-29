import { Router } from "express";
import { z } from "zod";
import { asyncRoute } from "@learning/shared";
import { createTable } from "./service.js";

const router = Router();

router.post("/", asyncRoute(async (req, res) => {
  const input = z.object({ restaurantSlug: z.string(), label: z.string(), capacity: z.number().int().positive(), x: z.number().int().optional(), y: z.number().int().optional() }).parse(req.body);
  res.status(201).json({ table: await createTable(input) });
}));

export default router;
