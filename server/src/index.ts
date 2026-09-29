import cors from "cors";
import express from "express";
import helmet from "helmet";
import { errorHandler } from "@learning/shared";
import bookingRoutes from "./bookings/routes.js";
import tableRoutes from "./tables/routes.js";

const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.WEB_ORIGIN ?? "http://localhost:5173", credentials: true }));
app.use(express.json());
app.get("/health", (_req, res) => res.json({ ok: true, service: "restaurant-reservations" }));
app.use("/api/bookings", bookingRoutes);
app.use("/api/tables", tableRoutes);
app.use(errorHandler);
app.listen(process.env.PORT ?? 4028, () => console.log("Restaurant reservations API listening"));
