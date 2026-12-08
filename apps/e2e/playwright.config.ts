import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './flows',
  // Full two-player flows take a while: placing fleets and trading turns.
  timeout: 180_000,
  expect: { timeout: 10_000 },
  // One worker: every flow shares the single dev stack (Vite + Go server).
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    // Reuses Luis's own `make dev` when it is already listening on 5173.
    command: 'make -C ../.. dev',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
})
