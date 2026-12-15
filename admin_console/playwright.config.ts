import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end smoke test of the Admin console against the Firebase emulators.
 * Run with `npm run e2e:emulators`, which starts the emulators, seeds demo
 * data and runs these tests. See docs/TESTING.md.
 */
export default defineConfig({
  testDir: "e2e",
  // Named *.e2e.ts so Vitest (npm test) does not pick these files up.
  testMatch: "**/*.e2e.ts",
  // The steps share one seeded database, so they run in order on one worker.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:5173",
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npx vite --mode e2e --host 127.0.0.1 --port 5173 --strictPort",
    url: "http://127.0.0.1:5173",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
