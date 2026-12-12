import { readFileSync } from 'node:fs';
import { acceptanceShard } from '../../scripts/run-ci-acceptance.mjs';
import config from './playwright.acceptance.config.ts';

const profile = JSON.parse(
  readFileSync(
    new URL('../../scripts/ci-acceptance-durations.json', import.meta.url),
    'utf8',
  ),
);
export default acceptanceShard({
  config,
  web: import.meta.dirname,
  index: Number(process.env.CI_ACCEPTANCE_INDEX),
  count: Number(process.env.CI_ACCEPTANCE_COUNT),
  weights: profile.milliseconds,
});
