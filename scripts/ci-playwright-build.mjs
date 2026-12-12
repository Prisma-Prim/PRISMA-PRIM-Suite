import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  appendFileSync,
  existsSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { join } from 'node:path';
import { previewBudget } from './ci-preview-budget.mjs';
import { acceptanceDemoEnvironment } from '../apps/web/e2e/acceptance-servers.mjs';

const outputs = ['apps/api/dist', 'apps/web/dist'];
const {
  GITHUB_RUN_ID: runId,
  GITHUB_SHA: sha,
  RUNNER_TEMP: temp,
} = process.env;

function digest(file) {
  if (!/^[a-f0-9]{40}$/u.test(sha ?? '') || !/^[1-9]\d*$/u.test(runId ?? ''))
    throw new Error('Missing workflow identity.');
  return createHash('sha256')
    .update(runId + '\n' + sha + '\n')
    .update(readFileSync(file))
    .digest('hex');
}
function requireBuild() {
  for (const path of ['apps/api/dist/main.js', 'apps/web/dist/index.html']) {
    const file = statSync(path);
    if (!file.isFile() || file.size === 0)
      throw new Error('Missing build output: ' + path);
  }
}

function main(mode) {
  if (mode === 'demo') {
    // The mandatory production build has already compiled Nest and run tsc -b.
    // Run the same Vite bundler again with the two projects' demo identity.
    execFileSync(
      'pnpm',
      [
        '--filter',
        '@prisma-prim/web',
        'exec',
        'vite',
        'build',
        '--mode',
        'local-demo',
        '--emptyOutDir',
      ],
      {
        env: { ...process.env, ...acceptanceDemoEnvironment },
        stdio: 'inherit',
      },
    );
    return;
  }
  const file = join(temp, 'playwright-build', 'playwright-build.tgz');
  if (mode === 'pack') {
    const elapsed =
      Date.now() - Number(process.env.PLAYWRIGHT_BUILD_STARTED_MS);
    const remaining = previewBudget(180_000 - elapsed);
    requireBuild();
    mkdirSync(join(temp, 'playwright-build'), { recursive: true });
    execFileSync('tar', ['-czf', file, ...outputs]);
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `digest=${digest(file)}\nstartup_ms=${remaining}\n`,
    );
    return;
  }
  if (mode !== 'restore') throw new Error('Expected demo, pack or restore.');
  // No other run or cache is eligible. Verify the producer's output before extraction.
  if (digest(file) !== process.env.PLAYWRIGHT_BUILD_DIGEST)
    throw new Error('Playwright build digest mismatch.');
  if (outputs.some((path) => existsSync(path)))
    throw new Error(
      'Expected a clean checkout before restoring the Playwright build.',
    );
  execFileSync('tar', ['-xzf', file, ...outputs]);
  requireBuild();
}
main(process.argv[2]);
