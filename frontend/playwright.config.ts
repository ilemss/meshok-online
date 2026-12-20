import { defineConfig } from "@playwright/test";

const pythonBin = process.env.PYTHON_BIN || (process.platform === "win32" ? "py" : "python3");
const testDsn =
  process.env.TEST_DATABASE_URL ||
  "postgresql://meshok_user:meshok_password@localhost:5433/meshok_test_db";

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  retries: 0,
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:5174",
    headless: true,
  },
  webServer: [
    {
      command: `"${pythonBin}" ../scripts/start_e2e_backend.py`,
      url: "http://127.0.0.1:8001/api/health",
      reuseExistingServer: false,
      env: {
        DATABASE_URL: testDsn,
        APP_SECRET: "e2e-test-secret-key-at-least-32-chars",
        DEV_AUTH: "true",
        CORS_ORIGINS: "http://127.0.0.1:5174,http://localhost:5174",
        E2E_BACKEND_PORT: "8001",
      },
    },
    {
      command: "npm run dev -- --host 127.0.0.1 --port 5174 --strictPort",
      url: "http://127.0.0.1:5174",
      reuseExistingServer: false,
      env: {
        VITE_API_TARGET: "http://127.0.0.1:8001",
      },
    },
  ],
});
