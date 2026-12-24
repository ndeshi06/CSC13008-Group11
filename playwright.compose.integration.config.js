import { defineConfig } from "@playwright/test";

const apiBase = process.env.W405_API_BASE
  ?? `http://127.0.0.1:${process.env.W405_CORE_API_PORT ?? 13300}`;

export default defineConfig({
  testDir: "./e2e/compose-integration",
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  retries: 0,
  reporter: [
    ["list"],
    ["html", {
      outputFolder: "playwright-compose-integration-report",
      open: "never",
    }],
  ],
  use: {
    baseURL: `${apiBase.replace(/\/$/, "")}/api/v1/`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
