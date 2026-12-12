import { previewBudget } from '../../scripts/ci-preview-budget.mjs';
import config from './playwright.config.ts';
import { acceptanceDemoEnvironment } from './e2e/acceptance-servers.mjs';

const preview = 'pnpm preview --host 127.0.0.1 --port 4173';
const server = config.webServer;
if (
  server.command !== `pnpm build --mode local-demo && ${preview}` ||
  server.reuseExistingServer !== false ||
  server.timeout !== 180_000 ||
  Object.keys(server.env).length !==
    Object.keys(acceptanceDemoEnvironment).length ||
  Object.entries(acceptanceDemoEnvironment).some(
    ([key, value]) => server.env[key] !== value,
  )
)
  throw new Error('Unexpected mocked browser startup contract.');

export default {
  ...config,
  webServer: {
    ...server,
    timeout: previewBudget(process.env.PLAYWRIGHT_STARTUP_MS),
    command: preview + ' --strictPort',
  },
};
