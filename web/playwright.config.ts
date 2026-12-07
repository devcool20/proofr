import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  timeout: 90_000,
  expect: { timeout: 12_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:8001",
    viewport: { width: 1440, height: 1000 },
    timezoneId: "Asia/Kolkata",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "uv run uvicorn app.main:app --host 127.0.0.1 --port 8001",
    cwd: "..",
    url: "http://127.0.0.1:8001/api/health",
    reuseExistingServer: !process.env.CI,
    env: {
      PROOFR_DATABASE_URL: "sqlite:///./runtime/browser-tests.db",
      PROOFR_AI_ENABLED: "false",
      PROOFR_PUBLIC_DEMO: "true",
    },
    timeout: 30_000,
  },
});
