import { defineConfig, devices } from '@playwright/test';
import { ciReporter } from './playwright.reporters';
import {
  acceptanceApiOrigin,
  acceptanceDemoEnvironment,
  acceptanceWebOrigin,
  acceptanceWebPort,
} from './e2e/acceptance-servers.mjs';

const preview = `pnpm preview --host 127.0.0.1 --port ${acceptanceWebPort}`;

export default defineConfig({
  testDir: './e2e',
  // Every `<name>.acceptance.spec.ts` is an acceptance spec; there is no list to
  // maintain. The mocked browser projects ignore the same suffix.
  testMatch: /\.acceptance\.spec\.ts$/u,
  outputDir: './test-results/acceptance',
  globalSetup: './e2e/operational-foundation.global-setup.mjs',
  fullyParallel: false,
  workers: 1,
  reporter: ciReporter(),
  use: {
    baseURL: acceptanceWebOrigin,
    contextOptions: { reducedMotion: 'reduce' },
    trace: 'retain-on-failure',
    // A final screenshot per journey and width, passing or failing: the
    // acceptance-proof check needs desktop and narrow screenshots of the
    // journey a pull request cites as visual proof.
    screenshot: 'on',
    storageState: {
      cookies: [],
      origins: [
        {
          origin: acceptanceWebOrigin,
          localStorage: [{ name: 'prisma-prim.interface-locale', value: 'en' }],
        },
      ],
    },
  },
  projects: [
    {
      name: 'operational-acceptance-desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: 'operational-acceptance-narrow',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
      },
    },
  ],
  webServer: {
    command:
      process.env.PRISMA_ACCEPTANCE_PREBUILT === '1'
        ? `${preview} --strictPort`
        : `pnpm --filter @prisma-prim/api build && pnpm build --mode local-demo && ${preview}`,
    env: {
      ...acceptanceDemoEnvironment,
      ACCEPTANCE_API_URL: acceptanceApiOrigin,
    },
    url: acceptanceWebOrigin,
    reuseExistingServer: false,
    // The command builds the API and the web application before it serves:
    // CI took up to 64 s, over Playwright's 60 s default (#1317). Same budget
    // as the local startup plan in scripts/verify-local-browser.mjs.
    timeout: 180_000,
  },
});
