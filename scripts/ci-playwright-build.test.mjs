import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { previewBudget } from './ci-preview-budget.mjs';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(
  new URL('./ci-playwright-build.mjs', import.meta.url),
);
function fixture(t) {
  const temp = mkdtempSync(join(tmpdir(), 'ci-demo-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const build = join(temp, 'built');
  const consumer = join(temp, 'checkout');
  for (const dir of [
    consumer,
    join(build, 'apps/api/dist'),
    join(build, 'apps/web/dist'),
  ])
    mkdirSync(dir, { recursive: true });
  writeFileSync(join(build, 'apps/api/dist/main.js'), 'api');
  writeFileSync(join(build, 'apps/web/dist/index.html'), 'demo');
  writeFileSync(join(build, 'unrelated'), 'excluded');
  const env = {
    PATH: process.env.PATH,
    RUNNER_TEMP: temp,
    GITHUB_OUTPUT: join(temp, 'outputs'),
    GITHUB_SHA: 'a'.repeat(40),
    GITHUB_RUN_ID: '123',
    PLAYWRIGHT_BUILD_STARTED_MS: String(Date.now() - 30000),
  };
  function invoke(mode, extra = {}) {
    return spawnSync(process.execPath, [cli, mode], {
      cwd: mode === 'pack' ? build : consumer,
      encoding: 'utf8',
      env: { ...env, ...extra },
    });
  }
  const packed = invoke('pack');
  assert.equal(packed.status, 0, packed.stderr);
  const output = Object.fromEntries(
    readFileSync(env.GITHUB_OUTPUT, 'utf8')
      .trim()
      .split('\n')
      .map((line) => line.split('=')),
  );
  const digest = output.digest;
  assert.ok(previewBudget(output.startup_ms) <= 150000);
  assert.match(digest, /^[0-9a-f]{64}$/u);
  return {
    consumer,
    temp,
    restore: (extra) =>
      invoke('restore', { PLAYWRIGHT_BUILD_DIGEST: digest, ...extra }),
  };
}
test('Playwright uses only the API and local demo built in the same workflow run and checkout', (t) => {
  const { consumer, restore } = fixture(t);
  const result = restore();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    readFileSync(join(consumer, 'apps/api/dist/main.js'), 'utf8'),
    'api',
  );
  assert.equal(
    readFileSync(join(consumer, 'apps/web/dist/index.html'), 'utf8'),
    'demo',
  );
  assert.equal(existsSync(join(consumer, 'unrelated')), false);
  assert.notEqual(restore().status, 0);
});
test('a different revision or run, missing digest or damaged preview stops the job before extraction', (t) => {
  const { consumer, temp, restore } = fixture(t);
  for (const extra of [
    { GITHUB_SHA: 'b'.repeat(40) },
    { GITHUB_RUN_ID: '124' },
    { PLAYWRIGHT_BUILD_DIGEST: '' },
  ])
    assert.notEqual(restore(extra).status, 0);
  writeFileSync(
    join(temp, 'playwright-build', 'playwright-build.tgz'),
    'broken',
  );
  assert.match(restore().stderr, /digest/u);
  assert.equal(existsSync(join(consumer, 'apps')), false);
});
test('sharing the compilation cannot extend the 180 second preview deadline', () => {
  for (const invalid of [undefined, '', '0', '-1', '123.5', '180001']) {
    assert.throws(() => previewBudget(invalid));
  }
  assert.equal(previewBudget('120000'), 120000);
});
