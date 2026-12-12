import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { acceptanceShard } from './run-ci-acceptance.mjs';

test('acceptance isolates widths, balances files and covers a new nested spec once per project', (t) => {
  const web = mkdtempSync(join(tmpdir(), 'ci-acceptance-'));
  t.after(() => rmSync(web, { recursive: true, force: true }));
  const files = [
    'a.acceptance.spec.ts',
    'b.acceptance.spec.ts',
    'nested/a[1].acceptance.spec.ts',
    'a.spec.ts',
  ];
  const root = join(web, 'e2e');
  mkdirSync(join(root, 'nested'), { recursive: true });
  for (const file of files) writeFileSync(join(root, file), '');
  const config = {
    testDir: './e2e',
    testMatch: /\.acceptance\.spec\.ts$/u,
    projects: [{ name: 'desktop' }, { name: 'narrow' }],
    workers: 1,
    use: { screenshot: 'on', trace: 'retain-on-failure' },
  };
  const weights = {
    desktop: { [files[0]]: 8, [files[1]]: 7 },
    narrow: { [files[0]]: 2, [files[1]]: 3 },
  };
  const selected = [1, 2, 3, 4].map((index) => {
    const split = acceptanceShard({ config, web, index, count: 4, weights });
    assert.equal(split.workers, 1);
    assert.deepEqual(split.use, config.use);
    return split.projects.flatMap((project) =>
      files
        .filter((file) => project.testMatch.test(join(root, file)))
        .map((file) => [project.name, file]),
    );
  });
  assert.deepEqual(selected, [
    [['desktop', files[0]]],
    [
      ['desktop', files[1]],
      ['desktop', files[2]],
    ],
    [['narrow', files[2]]],
    [
      ['narrow', files[0]],
      ['narrow', files[1]],
    ],
  ]);
  assert.throws(
    () => acceptanceShard({ config, web, index: 1, count: 3, weights }),
    /Invalid acceptance shard/u,
  );
});

test('acceptance rejects impossible shards and conflicting project selectors', () => {
  const options = {
    config: {
      testDir: 'e2e',
      testMatch: /\.acceptance\.spec\.ts$/u,
      projects: [{ name: 'desktop' }],
    },
    web: fileURLToPath(new URL('../apps/web/', import.meta.url)),
    index: 1,
    count: 6,
    weights: { desktop: { 'a.acceptance.spec.ts': 5 } },
  };
  for (const [index, count] of [
    [0, 6],
    [1, 0],
    [7, 6],
    [1.5, 6],
    [1, 10000],
  ]) {
    assert.throws(
      () => acceptanceShard({ ...options, index, count }),
      /Invalid acceptance shard/,
    );
  }
  assert.throws(
    () =>
      acceptanceShard({
        ...options,
        config: {
          ...options.config,
          projects: [{ name: 'desktop', testMatch: /./u }],
        },
      }),
    /project selection/,
  );
  assert.throws(
    () => acceptanceShard({ ...options, weights: { desktop: { a: 0 } } }),
    /Invalid acceptance durations/,
  );
});

test('the CI launcher refuses extra arguments that could skip tests', () => {
  const result = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL('./run-ci-acceptance.mjs', import.meta.url)),
      '1',
      '6',
      '--list',
    ],
    { encoding: 'utf8' },
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Usage:/u);
});
