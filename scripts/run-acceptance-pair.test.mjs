import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  acceptancePair,
  verifyAcceptancePair,
} from './run-acceptance-pair.mjs';

function passingReport(file) {
  const width = file.endsWith('-1.json') ? 'desktop' : 'narrow';
  return JSON.stringify({
    suites: [
      {
        specs: [
          {
            file: 'journey.acceptance.spec.ts',
            title: 'journey',
            tests: [
              {
                projectName: 'operational-acceptance-' + width,
                status: 'expected',
                results: [{ status: 'passed' }],
              },
            ],
          },
        ],
      },
    ],
    stats: { expected: 1, skipped: 0, unexpected: 0, flaky: 0 },
  });
}

test('six acceptance jobs cover twelve distinct Playwright lanes and output paths', () => {
  const lanes = [1, 2, 3, 4, 5, 6].flatMap((job) =>
    acceptancePair(job, `/tmp/acceptance-${job}.json`),
  );
  assert.deepEqual(
    lanes.map(({ shard }) => shard).sort(),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((part) => `${part}/12`).sort(),
  );
  assert.equal(new Set(lanes.map(({ output }) => output)).size, 12);
  assert.equal(new Set(lanes.map(({ resultFile }) => resultFile)).size, 12);
  assert.deepEqual(
    lanes.map(({ companion }) => companion),
    Array(6).fill(['0', '1']).flat(),
  );
});

test('an acceptance job awaits both lanes and rejects a missing report or failed lane', async () => {
  const lanes = acceptancePair(1, '/tmp/acceptance-1.json');
  const finished = [];
  const complete = async ({ shard }) => finished.push(shard);
  await verifyAcceptancePair(lanes, complete, async (file) =>
    passingReport(file),
  );
  assert.deepEqual(finished, ['1/12', '7/12']);

  await assert.rejects(
    verifyAcceptancePair(lanes, complete, async (file) => {
      if (file.endsWith('-7.json')) throw new Error('missing report');
      return passingReport(file);
    }),
    /Acceptance 7\/12: missing report/u,
  );
  await assert.rejects(
    verifyAcceptancePair(
      lanes,
      async ({ shard }) => {
        if (shard === '7/12') throw new Error('Playwright exited with 1');
      },
      async (file) => passingReport(file),
    ),
    /Acceptance 7\/12: Playwright exited with 1/u,
  );
});

test('an invalid index or ambiguous report path cannot start either process', () => {
  for (const index of [0, 7, 1.5, NaN])
    assert.throws(() => acceptancePair(index, '/tmp/acceptance-1.json'));
  assert.throws(() => acceptancePair(1, '/tmp/other.json'));
});

test('both processes must report successful executed tests without retries', async () => {
  for (const report of [
    {
      suites: [{}],
      stats: { expected: 1, skipped: 0, unexpected: 0, flaky: 0 },
    },
    JSON.parse(
      passingReport('acceptance-1.json').replace('"passed"', '"failed"'),
    ),
    JSON.parse(passingReport('acceptance-1.json')),

    { suites: [], stats: { expected: 1, unexpected: 0, flaky: 0 } },
    { suites: [{}], stats: { expected: 0, unexpected: 0, flaky: 0 } },
    { suites: [{}], stats: { expected: 1, unexpected: 0, flaky: 1 } },
    { suites: [{}], stats: { expected: 1, unexpected: 1, flaky: 0 } },
  ])
    await assert.rejects(
      verifyAcceptancePair(
        acceptancePair(2, '/tmp/acceptance-2.json'),
        async () => {},
        async () => JSON.stringify(report),
      ),
      /Acceptance/u,
    );
});
