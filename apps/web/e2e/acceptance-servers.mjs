import process from 'node:process';

// A second Playwright process on the same runner needs its own listeners.
export const acceptancePrebuilt =
  process.env.PRISMA_ACCEPTANCE_PREBUILT === '1';
const offset =
  acceptancePrebuilt && process.env.PRISMA_ACCEPTANCE_COMPANION === '1'
    ? 10
    : 0;
export const acceptanceWebPort = 4173 + offset;
export const acceptanceApiPort = 4174 + offset;
export const acceptancePilotPort = 4175 + offset;
export const acceptanceWebOrigin = `http://127.0.0.1:${acceptanceWebPort}`;
export const acceptanceApiOrigin = `http://127.0.0.1:${acceptanceApiPort}`;

export const acceptanceDemoEnvironment = {
  VITE_ACCESS_IDENTITY_MODE: 'local-demo',
  VITE_DEMO_EXTERNAL_PROVIDER: 'local-demo',
  VITE_DEMO_EXTERNAL_SUBJECT: 'local-demonstration-user',
  VITE_DEMO_DISPLAY_NAME: 'Ada Ionescu',
  VITE_DEMO_EMAIL: 'ada@example.test',
};
