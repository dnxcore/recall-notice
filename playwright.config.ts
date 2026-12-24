import { defineConfig } from '@playwright/test';

// Real transactions on testnet by default. CI runs the same tests on a private network:
// VITE_NETWORK=local, after `npm run demo:local -- --no-page`.
export default defineConfig({
  testDir: 'tests',
  timeout: 420_000,
  expect: { timeout: 90_000 }, // each step waits for real transactions to settle
  fullyParallel: true,
  workers: 2,
  retries: 0,
  use: {
    baseURL: 'http://localhost:5199',
    actionTimeout: 90_000,
    trace: 'retain-on-failure',
    viewport: { width: 1280, height: 900 },
  },
  webServer: {
    // The built page, served: this also works while `npm run dev` is running.
    command: 'npx vite build web && npx vite preview web --port 5199 --strictPort',
    env: { VITE_NETWORK: process.env.VITE_NETWORK ?? 'testnet' },
    url: 'http://localhost:5199',
    reuseExistingServer: false,
  },
});
