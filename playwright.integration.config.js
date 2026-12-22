import { defineConfig, devices } from "@playwright/test";

const apiPort = Number(process.env.INTEGRATION_API_PORT ?? 3000);
const webPort = Number(process.env.INTEGRATION_WEB_PORT ?? 5173);

export default defineConfig({
  testDir: "./e2e/integration",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-integration-report", open: "never" }],
  ],
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `npm run dev -- --strictPort --port ${webPort}`,
    url: `http://127.0.0.1:${webPort}`,
    env: {
      ...process.env,
      VITE_API_PROXY_TARGET: `http://127.0.0.1:${apiPort}`,
    },
    reuseExistingServer: !process.env.CI,
  },
});
