import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

dotenv.config({
  path: fileURLToPath(new URL("../.env", import.meta.url)),
});

const port = Number(process.env.PAYMENT_PORT ?? 3001);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PAYMENT_PORT must be a valid port number");
}

export const config = {
  serviceName: "payment-service",
  host: process.env.PAYMENT_HOST ?? "127.0.0.1",
  port,
  nodeEnv: process.env.NODE_ENV ?? "development",
};
