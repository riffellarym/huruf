import fs from "node:fs";
import path from "node:path";
import express, { type Express } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import authRouter, { attachUser } from "./routes/auth";
import pinoHttp from "pino-http";
import router from "./routes";
import aiFeedbackRouter from "./routes/ai-feedback";
import { logger } from "./lib/logger";

const app: Express = express();
// Render (and most hosts) put a proxy in front: trust it so secure cookies and req.protocol work
app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
app.use(express.json({ limit: "15mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// who is signed in (req.user), for every API call
app.use("/api", attachUser);
app.use("/api", authRouter);
app.use("/api", router);
app.use("/api", aiFeedbackRouter);

// Outside Replit (e.g. a Hugging Face Docker Space) one process serves both the
// API and the built web app. STATIC_DIR points at the Vite build output.
const staticDir = path.resolve(
  process.env["STATIC_DIR"] ?? path.join(process.cwd(), "artifacts/quran-reciter/dist/public"),
);
const indexHtml = path.join(staticDir, "index.html");

if (fs.existsSync(indexHtml)) {
  logger.info({ staticDir }, "Serving web app from static build");
  app.use(express.static(staticDir));
  // Single-page app: any other GET outside /api returns index.html
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api")) return next();
    res.sendFile(indexHtml);
  });
}

export default app;
