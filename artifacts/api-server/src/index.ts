import app from "./app";
import { logger } from "./lib/logger";
import { startAnalysisService, stopAnalysisService } from "./lib/analysis-service";
import { startPushScheduler } from "./lib/push-service";
import { startReminderScheduler } from "./lib/reminders";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

startAnalysisService();
startPushScheduler();
startReminderScheduler();

const server = app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});

function shutdown(signal: string) {
  logger.info({ signal }, "Shutting down API server and internal analysis service");
  stopAnalysisService();
  server.close(() => process.exit(0));
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
