import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  acceptanceFileFilter,
  planAcceptanceShards,
  verifyAcceptanceInventory,
  verifyAcceptanceReports,
} from './ci-acceptance-shards.mjs';

const desktop = 'operational-acceptance-desktop';
const narrow = 'operational-acceptance-narrow';
const fixture = (entries) => ({
  errors: [],
  suites: [
    {
      specs: [],
      suites: entries.map(([file, id, projects]) => ({
        specs: [
          { file, id, tests: projects.map((projectName) => ({ projectName })) },
        ],
      })),
    },
  ],
});

test('duration balancing assigns every acceptance file once, including a new file', () => {
  const first = 'first.acceptance.spec.ts';
  const second = 'second.acceptance.spec.ts';
  const third = 'third.acceptance.spec.ts';
  const added = 'nested/new+scenario.acceptance.spec.ts';
  assert.deepEqual(
    planAcceptanceShards([added, third, second, first], 2, {
      [first]: 100,
      [second]: 70,
      [third]: 25,
    }),
    [
      [first, third],
      [added, second],
    ],
  );
  const filter = new RegExp(acceptanceFileFilter(added));
  assert.equal(
    filter.test('/runner/apps/web/e2e/nested/new+scenario.acceptance.spec.ts'),
    true,
  );
  assert.equal(
    filter.test('/runner/apps/web/e2e/nested/newwscenario.acceptance.spec.ts'),
    false,
  );
  assert.equal(
    filter.test(
      '/runner/apps/web/e2e/nested/new+scenario.acceptance.spec.ts.backup',
    ),
    false,
  );
  assert.throws(() => planAcceptanceShards([first], 2, {}), /empty shard/);
});

test('the shard must execute the same test inventory and both viewport projects', () => {
  const first = 'first.acceptance.spec.ts';
  const second = 'second.acceptance.spec.ts';
  const listed = fixture([
    [first, 'journey', [desktop, narrow]],
    [second, 'other', [desktop, narrow]],
  ]);
  const executed = fixture([[first, 'journey', [desktop, narrow]]]);

  assert.doesNotThrow(() =>
    verifyAcceptanceInventory(listed, executed, [first]),
  );
  assert.throws(
    () =>
      verifyAcceptanceInventory(
        listed,
        fixture([[first, 'journey', [desktop]]]),
        [first],
      ),
    /inventory differs/,
  );
  assert.throws(
    () => verifyAcceptanceInventory(listed, executed, [second]),
    /inventory differs/,
  );
  assert.throws(
    () =>
      verifyAcceptanceInventory(listed, executed, [
        first,
        'ghost.acceptance.spec.ts',
      ]),
    /no listed tests/,
  );
});

test('complete CI evidence requires a report for every shard and rejects duplicate tests', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'ci-acceptance-reports-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const save = (shard, report) =>
    writeFile(join(folder, `acceptance-${shard}.json`), JSON.stringify(report));
  const first = fixture([
    ['first.acceptance.spec.ts', 'first', [desktop, narrow]],
  ]);
  const second = fixture([
    ['second.acceptance.spec.ts', 'second', [desktop, narrow]],
  ]);
  await save(1, first);

  await assert.rejects(
    verifyAcceptanceReports(folder, 2),
    /acceptance-2\.json/,
  );
  await save(2, first);
  await assert.rejects(verifyAcceptanceReports(folder, 2), /duplicate/);
  await save(2, second);
  await assert.doesNotReject(verifyAcceptanceReports(folder, 2));
});
