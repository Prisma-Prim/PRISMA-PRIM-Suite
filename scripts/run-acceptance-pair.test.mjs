import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  acceptancePair,
  verifyAcceptancePair,
} from './run-acceptance-pair.mjs';

const passingReport = JSON.stringify({
  suites: [{}],
  stats: { expected: 1, unexpected: 0, flaky: 0 },
});

test('four acceptance jobs cover eight distinct Playwright lanes and output paths', () => {
  const lanes = [1, 2, 3, 4].flatMap((job) =>
    acceptancePair(job, `/tmp/acceptance-${job}.json`),
  );
  assert.deepEqual(
    lanes.map(({ shard }) => shard).sort(),
    [1, 2, 3, 4, 5, 6, 7, 8].map((part) => `${part}/8`),
  );
  assert.equal(new Set(lanes.map(({ output }) => output)).size, 8);
  assert.equal(new Set(lanes.map(({ resultFile }) => resultFile)).size, 8);
  assert.deepEqual(
    lanes.map(({ companion }) => companion),
    ['0', '1', '0', '1', '0', '1', '0', '1'],
  );
});

test('an acceptance job awaits both lanes and rejects a missing report or failed lane', async () => {
  const lanes = acceptancePair(1, '/tmp/acceptance-1.json');
  const finished = [];
  const complete = async ({ shard }) => finished.push(shard);
  await verifyAcceptancePair(lanes, complete, async () => passingReport);
  assert.deepEqual(finished, ['1/8', '6/8']);

  await assert.rejects(
    verifyAcceptancePair(lanes, complete, async (file) => {
      if (file.endsWith('-companion.json')) throw new Error('missing report');
      return passingReport;
    }),
    /Acceptance 6\/8: missing report/u,
  );
  await assert.rejects(
    verifyAcceptancePair(
      lanes,
      async ({ shard }) => {
        if (shard === '6/8') throw new Error('Playwright exited with 1');
      },
      async () => passingReport,
    ),
    /Acceptance 6\/8: Playwright exited with 1/u,
  );
});
