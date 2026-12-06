import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

dotenv.config({
  path: fileURLToPath(new URL("../.env", import.meta.url)),
});

const port = Number(process.env.NOTIFICATION_PORT ?? 3002);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("NOTIFICATION_PORT must be a valid port number");
}

export const config = {
  serviceName: "notification-service",
  host: process.env.NOTIFICATION_HOST ?? "127.0.0.1",
  port,
  nodeEnv: process.env.NODE_ENV ?? "development",
};
