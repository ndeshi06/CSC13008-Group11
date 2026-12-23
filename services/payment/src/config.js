import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

dotenv.config({
  path: fileURLToPath(new URL("../.env", import.meta.url)),
});

const port = Number(process.env.PAYMENT_PORT ?? 3001);
const sepayEnv = process.env.SEPAY_ENV ?? "sandbox";

export function resolveSePaySuccessUrl(env = process.env) {
  return env.SEPAY_SUCCESS_URL?.trim()
    || new URL("/", env.PUBLIC_APP_URL?.trim() || "http://localhost:5173").href;
}

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PAYMENT_PORT must be a valid port number");
}

if (!["sandbox", "production"].includes(sepayEnv)) {
  throw new Error("SEPAY_ENV must be sandbox or production");
}

export const config = {
  serviceName: "payment-service",
  host: process.env.PAYMENT_HOST ?? "127.0.0.1",
  port,
  nodeEnv: process.env.NODE_ENV ?? "development",
  sepay: {
    env: sepayEnv,
    merchantId: process.env.SEPAY_MERCHANT_ID ?? "",
    secretKey: process.env.SEPAY_SECRET_KEY ?? "",
    ipnSecret: process.env.SEPAY_IPN_SECRET ?? "",
    successUrl: resolveSePaySuccessUrl(),
  },
};
