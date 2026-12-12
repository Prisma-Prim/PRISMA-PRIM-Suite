import { readFileSync } from 'node:fs';
import {
  acceptanceApiOrigin,
  acceptancePrebuilt,
  acceptanceWebOrigin,
  acceptanceWebPort,
} from './e2e/acceptance-servers.mjs';
import { acceptanceShard } from '../../scripts/run-ci-acceptance.mjs';
import config from './playwright.acceptance.config.ts';

const profile = JSON.parse(
  readFileSync(
    new URL('../../scripts/ci-acceptance-durations.json', import.meta.url),
    'utf8',
  ),
);
function pairedConfig(base) {
  const timeout = Number(process.env.CI_ACCEPTANCE_STARTUP_MS);
  if (
    !Number.isSafeInteger(timeout) ||
    timeout <= 0 ||
    timeout > base.webServer.timeout
  )
    throw new Error('Expected the remaining acceptance startup budget.');
  const state = base.use.storageState;
  return {
    ...base,
    use: {
      ...base.use,
      baseURL: acceptanceWebOrigin,
      storageState: {
        ...state,
        origins: state.origins.map((entry) => ({
          ...entry,
          origin: acceptanceWebOrigin,
        })),
      },
    },
    webServer: {
      ...base.webServer,
      command: `pnpm preview --host 127.0.0.1 --port ${acceptanceWebPort} --strictPort`,
      env: { ...base.webServer.env, ACCEPTANCE_API_URL: acceptanceApiOrigin },
      url: acceptanceWebOrigin,
      timeout,
    },
  };
}

export default acceptanceShard({
  config: acceptancePrebuilt ? pairedConfig(config) : config,
  web: import.meta.dirname,
  index: Number(process.env.CI_ACCEPTANCE_INDEX),
  count: Number(process.env.CI_ACCEPTANCE_COUNT),
  weights: profile.milliseconds,
});
