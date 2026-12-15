import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { pool } from "./db/pool.js";
import adminRouter from "./routes/admin.js";
import authRouter from "./routes/auth.js";
import departmentRouter from "./routes/department.js";
import exportsRouter from "./routes/exports.js";
import templatesRouter from "./routes/templates.js";
import { HttpError } from "./services/workflowService.js";

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        if (
          !origin ||
          env.corsOrigins.includes(origin) ||
          origin === "https://handbook-link.vercel.app" ||
          /^https:\/\/frontend-[a-z0-9-]+abhishekkumarcoder21-2036s-projects\.vercel\.app$/.test(origin)
        ) {
          callback(null, true);
          return;
        }
        callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Authorization", "Content-Type", "X-CSRF-Token"],
    })
  );
  app.use(express.json({ limit: "10mb" }));
  app.use(cookieParser());

  app.get("/api/health", async (_req, res) => {
    try {
      await pool.query("SELECT 1");
      res.json({ status: "ok", service: env.appName, database: "connected" });
    } catch (err) {
      res.status(503).json({
        status: "error",
        service: env.appName,
        database: "disconnected",
        detail: err instanceof Error ? err.message : "DB error",
      });
    }
  });

  app.use("/api/auth", authRouter);
  app.use("/api", templatesRouter);
  app.use("/api/department", departmentRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api", exportsRouter);

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ detail: err.detail });
      return;
    }
    console.error("Unhandled API error:", err);
    res.status(500).json({ detail: "Internal server error." });
  });

  return app;
}
