import { weeklyFuzzSummary } from './weekly-fuzz-summary.mjs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  CHAOS_JOURNEYS,
  nightOf,
  nightsInComment,
  parseChaosSummary,
  readChaosSummaries,
  renderWeek,
  reportNightlyUiChaos,
  weekOf,
  withNight,
} from './nightly-ui-chaos-report.mjs';

const sha = 'c0ffee12'.padEnd(40, '0');
const server = 'https://github.com';
const repository = 'owner/repo';

function summary(journey, runs, extra = {}) {
  return {
    schema: 'prisma-prim-journey-verification/v1',
    journey,
    status: runs.at(-1).status,
    chaosSeed: runs[0].chaosSeed,
    stoppedByBudget: false,
    message: null,
    runs: runs.map((run, index) => ({
      run: index + 1,
      replay: `ignored: rebuilt from the journey and seed`,
      failures: [],
      ...run,
    })),
    ...extra,
  };
}
const passingCertification = summary(
  'certification-journey',
  [
    { status: 'passed', chaosSeed: 11 },
    { status: 'passed', chaosSeed: 12 },
  ],
  { stoppedByBudget: true },
);
const failingHome = summary('multi-company-home', [
  { status: 'passed', chaosSeed: 21 },
  {
    status: 'failed',
    chaosSeed: 1376001,
    failures: [
      {
        title: 'multi-company-home.acceptance.spec.ts › uses summaries',
        project: 'operational-acceptance-narrow',
        error: 'Error: expect(locator).not.toContainText(`Primary`) @owner',
      },
    ],
  },
]);

const passingFinancial = summary('financial-action-sequences', [
  {
    status: 'passed',
    chaosSeed: 1422001,
    sequences: ['payment-observation', 'invoice-record'].flatMap((caseId) =>
      ['desktop', 'narrow'].map((width) => ({
        caseId,
        width,
        seed: 1422001,
        steps: 10,
        status: 'passed',
        runs: 2,
        shrinks: 0,
        durationMilliseconds: 1000,
        path: null,
        coverage: { 'locale:fr': 1 },
      })),
    ),
  },
]);
const passingAccess = summary('access-action-sequences', [
  {
    status: 'passed',
    chaosSeed: 1425001,
    sequences: ['workspace-access', 'company-context'].flatMap((caseId) =>
      ['desktop', 'narrow'].map((width) => ({
        caseId,
        width,
        seed: 1425001,
        steps: 10,
        status: 'passed',
        runs: 2,
        shrinks: 0,
        durationMilliseconds: 1000,
        path: null,
        coverage: { 'company:aba': 1 },
      })),
    ),
  },
]);

const passingDocuments = summary('document-action-sequences', [
  {
    status: 'passed',
    chaosSeed: 1427001,
    sequences: ['document-version', 'document-pdf', 'payment-evidence'].flatMap(
      (caseId) =>
        ['desktop', 'narrow'].map((width) => ({
          caseId,
          width,
          seed: 1427001,
          steps: 10,
          status: 'passed',
          runs: 2,
          shrinks: 0,
          durationMilliseconds: 1000,
          path: null,
          coverage: { 'retry-exact-command-with-double-admission': 1 },
        })),
    ),
  },
]);

const passingContract = summary('contract-action-sequences', [
  {
    status: 'passed',
    chaosSeed: 1431001,
    sequences: ['desktop', 'narrow'].map((width) => ({
      caseId: 'contract-signing',
      width,
      seed: 1431001,
      steps: 10,
      status: 'passed',
      runs: 2,
      shrinks: 0,
      durationMilliseconds: 1000,
      path: null,
      coverage: { 'retry-exact-contract-command-with-double-admission': 1 },
    })),
  },
]);

const passingMissionResults = summary('mission-result-action-sequences', [
  {
    status: 'passed',
    chaosSeed: 1461001,
    sequences: ['desktop', 'narrow'].map((width) => ({
      caseId: 'mission-task-result',
      width,
      seed: 1461001,
      steps: 10,
      status: 'passed',
      runs: 2,
      shrinks: 0,
      durationMilliseconds: 1000,
      path: null,
      coverage: { 'prepare-literal-mission-result': 1 },
    })),
  },
]);

const passingOfferOwners = summary('offer-owner-action-sequences', [
  {
    status: 'passed',
    chaosSeed: 1462001,
    sequences: ['desktop', 'narrow'].map((width) => ({
      caseId: 'offer-version-owner',
      width,
      seed: 1462001,
      steps: 10,
      status: 'passed',
      runs: 2,
      shrinks: 0,
      durationMilliseconds: 1000,
      path: null,
      coverage: { 'edit-literal-native-offer': 1 },
    })),
  },
]);

const passingPricingOwners = summary('pricing-owner-action-sequences', [
  {
    status: 'passed',
    chaosSeed: 1463001,
    sequences: ['desktop', 'narrow'].map((width) => ({
      caseId: 'pricing-snapshot-owner',
      width,
      seed: 1463001,
      steps: 10,
      status: 'passed',
      runs: 2,
      shrinks: 0,
      durationMilliseconds: 1000,
      path: null,
      coverage: { 'edit-literal-priced-quantity': 1 },
    })),
  },
]);

const passingProjects = summary('project-task-action-sequences', [
  {
    status: 'passed',
    chaosSeed: 1447001,
    sequences: ['desktop', 'narrow'].map((width) => ({
      caseId: 'project-task',
      width,
      seed: 1447001,
      steps: 10,
      status: 'passed',
      runs: 2,
      shrinks: 0,
      durationMilliseconds: 1000,
      path: null,
      coverage: { 'read-project-with-independent-task-draft': 1 },
    })),
  },
]);

const passingCertificationActions = summary('certification-action-sequences', [
  {
    status: 'passed',
    chaosSeed: 1422001,
    sequences: ['desktop', 'narrow'].map((width) => ({
      caseId: 'certification-recommendation',
      width,
      seed: 1422001,
      steps: 10,
      status: 'passed',
      runs: 2,
      shrinks: 0,
      durationMilliseconds: 1000,
      path: null,
      coverage: { 'retry-conserved-native-certification-recommendation': 1 },
    })),
  },
]);

const passingWorkingEvidence = summary('working-evidence-action-sequences', [
  {
    status: 'passed',
    chaosSeed: 1422001,
    sequences: ['desktop', 'narrow'].map((width) => ({
      caseId: 'working-evidence',
      width,
      seed: 1422001,
      steps: 10,
      status: 'passed',
      runs: 2,
      shrinks: 0,
      durationMilliseconds: 1000,
      path: null,
      coverage: { 'download-native-frozen-statement': 1 },
    })),
  },
]);

const passingRisk = summary('operational-risk-action-sequences', [
  {
    status: 'passed',
    chaosSeed: 1422010,
    sequences: ['desktop', 'narrow'].map((width) => ({
      caseId: 'operational-risk',
      width,
      seed: 1422010,
      steps: 10,
      status: 'passed',
      runs: 2,
      shrinks: 0,
      durationMilliseconds: 1000,
      path: null,
      coverage: { 'record-risk-with-lost-receipt': 1 },
    })),
  },
]);

const passingProfitabilityOwners = summary(
  'profitability-owner-action-sequences',
  [
    {
      status: 'passed',
      chaosSeed: 1464001,
      sequences: ['desktop', 'narrow'].map((width) => ({
        caseId: 'profitability-version-owner',
        width,
        seed: 1464001,
        steps: 10,
        status: 'passed',
        runs: 2,
        shrinks: 0,
        durationMilliseconds: 1000,
        path: null,
        coverage: { 'edit-explicit-cost-and-price': 1 },
      })),
    },
  ],
);

function workflowRun({
  id = 501,
  attempt = 1,
  startedAt = '2026-11-14T02:21:07Z',
  event = 'schedule',
} = {}) {
  return {
    id,
    run_attempt: attempt,
    event,
    head_sha: sha,
    run_started_at: startedAt,
  };
}
const jobs = [
  {
    name: 'chaos (certification-journey)',
    conclusion: 'success',
    started_at: '2026-11-14T02:21:30Z',
    completed_at: '2026-11-14T02:40:00Z',
  },
  {
    name: 'chaos (multi-company-home)',
    conclusion: 'failure',
    started_at: '2026-11-14T02:21:31Z',
    completed_at: '2026-11-14T02:33:31Z',
  },
  {
    name: 'chaos (financial-action-sequences)',
    conclusion: 'success',
    started_at: '2026-11-14T02:21:31Z',
    completed_at: '2026-11-14T02:25:31Z',
  },
  {
    name: 'chaos (access-action-sequences)',
    conclusion: 'success',
    started_at: '2026-11-14T02:21:31Z',
    completed_at: '2026-11-14T02:25:31Z',
  },
  {
    name: 'chaos (document-action-sequences)',
    conclusion: 'success',
    started_at: '2026-11-14T02:21:31Z',
    completed_at: '2026-11-14T02:25:31Z',
  },
  {
    name: 'chaos (contract-action-sequences)',
    conclusion: 'success',
    started_at: '2026-11-14T02:21:31Z',
    completed_at: '2026-11-14T02:25:31Z',
  },
  {
    name: 'chaos (mission-result-action-sequences)',
    conclusion: 'success',
    started_at: '2026-11-14T02:21:31Z',
    completed_at: '2026-11-14T02:25:31Z',
  },
  {
    name: 'chaos (offer-owner-action-sequences)',
    conclusion: 'success',
    started_at: '2026-11-14T02:21:31Z',
    completed_at: '2026-11-14T02:25:31Z',
  },
  {
    name: 'chaos (pricing-owner-action-sequences)',
    conclusion: 'success',
    started_at: '2026-11-14T02:21:31Z',
    completed_at: '2026-11-14T02:25:31Z',
  },
  {
    name: 'chaos (profitability-owner-action-sequences)',
    conclusion: 'success',
    started_at: '2026-11-14T02:21:31Z',
    completed_at: '2026-11-14T02:25:31Z',
  },
  { name: 'report', conclusion: null, started_at: null, completed_at: null },
  {
    name: 'chaos (project-task-action-sequences)',
    conclusion: 'success',
    started_at: '2026-11-14T02:21:31Z',
    completed_at: '2026-11-14T02:25:31Z',
  },
  {
    name: 'chaos (operational-risk-action-sequences)',
    conclusion: 'success',
    started_at: '2026-11-14T02:21:31Z',
    completed_at: '2026-11-14T02:25:31Z',
  },
  {
    name: 'chaos (working-evidence-action-sequences)',
    conclusion: 'success',
    started_at: '2026-11-14T02:21:31Z',
    completed_at: '2026-11-14T02:25:31Z',
  },
  {
    name: 'chaos (certification-action-sequences)',
    conclusion: 'success',
    started_at: '2026-11-14T02:21:31Z',
    completed_at: '2026-11-14T02:25:31Z',
  },
];
const summaries = () =>
  new Map([
    [
      'certification-journey',
      parseChaosSummary(JSON.stringify(passingCertification)),
    ],
    ['multi-company-home', parseChaosSummary(JSON.stringify(failingHome))],
    [
      'financial-action-sequences',
      parseChaosSummary(JSON.stringify(passingFinancial)),
    ],
    [
      'access-action-sequences',
      parseChaosSummary(JSON.stringify(passingAccess)),
    ],
    [
      'document-action-sequences',
      parseChaosSummary(JSON.stringify(passingDocuments)),
    ],
    [
      'contract-action-sequences',
      parseChaosSummary(JSON.stringify(passingContract)),
    ],
    [
      'mission-result-action-sequences',
      parseChaosSummary(JSON.stringify(passingMissionResults)),
    ],
    [
      'offer-owner-action-sequences',
      parseChaosSummary(JSON.stringify(passingOfferOwners)),
    ],
    [
      'pricing-owner-action-sequences',
      parseChaosSummary(JSON.stringify(passingPricingOwners)),
    ],
    [
      'profitability-owner-action-sequences',
      parseChaosSummary(JSON.stringify(passingProfitabilityOwners)),
    ],
    [
      'project-task-action-sequences',
      parseChaosSummary(JSON.stringify(passingProjects)),
    ],
    [
      'operational-risk-action-sequences',
      parseChaosSummary(JSON.stringify(passingRisk)),
    ],
    [
      'working-evidence-action-sequences',
      parseChaosSummary(JSON.stringify(passingWorkingEvidence)),
    ],
    [
      'certification-action-sequences',
      parseChaosSummary(JSON.stringify(passingCertificationActions)),
    ],
  ]);

/** An in-memory GitHub REST API that records every write. */
function github({
  comments = [],
  bugs = [],
  inspection = [{ number: 1132 }],
  run = workflowRun(),
} = {}) {
  const calls = [];
  async function api(method, path, body) {
    calls.push({ method, path, body });
    if (method === 'GET' && path === `actions/runs/${run.id}`) return run;
    if (
      method === 'GET' &&
      path ===
        `actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`
    )
      return { jobs };
    if (
      method === 'GET' &&
      path === 'issues?labels=weekly-inspection&state=open&per_page=100'
    )
      return inspection;
    if (
      method === 'GET' &&
      path.startsWith('issues?labels=fuzz-found&state=all&')
    )
      return bugs;
    if (method === 'GET' && /^issues\/(?!1132\/)\d+\/comments\?/u.test(path))
      return [];
    const listed = /^issues\/1132\/comments\?per_page=100&page=(\d+)$/u.exec(
      path,
    );
    if (method === 'GET' && listed)
      return comments.slice(
        (Number(listed[1]) - 1) * 100,
        Number(listed[1]) * 100,
      );
    if (method === 'POST' && path === 'issues/1132/comments') return { id: 77 };
    if (method === 'PATCH' && /^issues\/comments\/\d+$/u.test(path)) return {};
    throw new Error(`unexpected ${method} ${path}`);
  }
  const writes = () => calls.filter((call) => call.method !== 'GET');
  return { api, writes };
}
const quiet = () => {};
const report = (api, extra = {}) =>
  reportNightlyUiChaos({
    ref: 'refs/heads/main',
    runId: 501,
    summaries: summaries(),
    server,
    repository,
    api,
    log: quiet,
    ...extra,
  });

test('a summary is read only for a nightly journey with a seed on every run', () => {
  const parsed = parseChaosSummary(JSON.stringify(failingHome));
  assert.deepEqual(parsed, {
    journey: 'multi-company-home',
    status: 'failed',
    stoppedByBudget: false,
    runs: 2,
    passed: 1,
    message: null,
    failures: [
      {
        run: 2,
        seed: 1376001,
        project: 'operational-acceptance-narrow',
        title: 'multi-company-home.acceptance.spec.ts › uses summaries',
        error: 'Error: expect(locator).not.toContainText(`Primary`) @owner',
      },
    ],
  });
  for (const broken of [
    'not json',
    'null',
    JSON.stringify({ ...failingHome, journey: 'ideas' }),
    JSON.stringify({ ...failingHome, chaosSeed: null }),
    JSON.stringify({ ...failingHome, status: 'green' }),
    JSON.stringify({
      ...failingHome,
      runs: [{ run: 1, status: 'passed', chaosSeed: 0, failures: [] }],
    }),
    JSON.stringify({
      ...failingHome,
      runs: [
        { run: 1, status: 'failed', chaosSeed: 5, failures: [{ title: 1 }] },
      ],
    }),
  ])
    assert.equal(parseChaosSummary(broken), null, broken);
});

test("each journey's downloaded summary is found by journey", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'ui-chaos-summaries-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const [folder, content] of [
    [
      'nightly-ui-chaos-summary-certification-journey',
      JSON.stringify(passingCertification),
    ],
    [
      'nightly-ui-chaos-summary-multi-company-home',
      JSON.stringify(failingHome),
    ],
    [
      'nightly-ui-chaos-summary-financial-action-sequences',
      JSON.stringify(passingFinancial),
    ],
    [
      'nightly-ui-chaos-summary-access-action-sequences',
      JSON.stringify(passingAccess),
    ],
    [
      'nightly-ui-chaos-summary-document-action-sequences',
      JSON.stringify(passingDocuments),
    ],
    [
      'nightly-ui-chaos-summary-contract-action-sequences',
      JSON.stringify(passingContract),
    ],
    [
      'nightly-ui-chaos-summary-mission-result-action-sequences',
      JSON.stringify(passingMissionResults),
    ],
    [
      'nightly-ui-chaos-summary-offer-owner-action-sequences',
      JSON.stringify(passingOfferOwners),
    ],
    [
      'nightly-ui-chaos-summary-pricing-owner-action-sequences',
      JSON.stringify(passingPricingOwners),
    ],
    [
      'nightly-ui-chaos-summary-profitability-owner-action-sequences',
      JSON.stringify(passingProfitabilityOwners),
    ],
    [
      'nightly-ui-chaos-summary-project-task-action-sequences',
      JSON.stringify(passingProjects),
    ],
    [
      'nightly-ui-chaos-summary-operational-risk-action-sequences',
      JSON.stringify(passingRisk),
    ],
    [
      'nightly-ui-chaos-summary-working-evidence-action-sequences',
      JSON.stringify(passingWorkingEvidence),
    ],
    [
      'nightly-ui-chaos-summary-certification-action-sequences',
      JSON.stringify(passingCertificationActions),
    ],
    ['nightly-ui-chaos-summary-broken', '{'],
  ]) {
    await mkdir(join(directory, folder), { recursive: true });
    await writeFile(join(directory, folder, 'summary.json'), content);
  }
  const found = readChaosSummaries(directory);
  assert.deepEqual([...found.keys()].sort(), [...CHAOS_JOURNEYS].sort());
  assert.equal(readChaosSummaries(join(directory, 'missing')).size, 0);
});

test('a night keeps each journey job runtime, runs and failures', () => {
  const night = nightOf({ run: workflowRun(), jobs, summaries: summaries() });
  assert.equal(night.runId, 501);
  assert.equal(night.startedAt, '2026-11-14T02:21:07Z');
  assert.deepEqual(
    night.journeys.map(
      ({ journey, conclusion, jobMinutes, runs, passed, stoppedByBudget }) => [
        journey,
        conclusion,
        jobMinutes,
        runs,
        passed,
        stoppedByBudget,
      ],
    ),
    [
      ['certification-journey', 'success', 18.5, 2, 2, true],
      ['multi-company-home', 'failure', 12, 2, 1, false],
      ['financial-action-sequences', 'success', 4, 1, 1, false],
      ['access-action-sequences', 'success', 4, 1, 1, false],
      ['document-action-sequences', 'success', 4, 1, 1, false],
      ['contract-action-sequences', 'success', 4, 1, 1, false],
      ['mission-result-action-sequences', 'success', 4, 1, 1, false],
      ['offer-owner-action-sequences', 'success', 4, 1, 1, false],
      ['pricing-owner-action-sequences', 'success', 4, 1, 1, false],
      ['profitability-owner-action-sequences', 'success', 4, 1, 1, false],
      ['project-task-action-sequences', 'success', 4, 1, 1, false],
      ['operational-risk-action-sequences', 'success', 4, 1, 1, false],
      ['working-evidence-action-sequences', 'success', 4, 1, 1, false],
      ['certification-action-sequences', 'success', 4, 1, 1, false],
    ],
  );
  assert.equal(weekOf('2026-11-14T02:21:07Z'), '2026-11-09');
  assert.equal(weekOf('2026-11-16T00:00:00Z'), '2026-11-16');
  assert.equal(weekOf('2026-11-15T23:59:59Z'), '2026-11-09');
});

test('the first night of a week opens its comment with runtime, failure, seed, replay and triage', async () => {
  const { api, writes } = github();
  await report(api);
  const [post] = writes();
  assert.equal(post.method, 'POST');
  assert.equal(post.path, 'issues/1132/comments');
  const body = post.body.body;
  assert.ok(
    body.includes(
      '[run-501-attempt-1]: https://github.com/owner/repo/actions/runs/501/attempts/1',
    ),
  );
  assert.ok(
    body.includes(
      `[commit-${sha}]: https://github.com/owner/repo/commit/${sha}`,
    ),
  );
  assert.ok(
    body.startsWith(
      '<!-- nightly-ui-chaos week=2026-11-09 -->\n## Nightly UI chaos, week of 2026-11-09',
    ),
  );
  assert.ok(
    body.includes(
      '| 2026-11-14 02:21 | [nightly attempt 1][run-501-attempt-1] | [`c0ffee1`][commit-' +
        sha +
        '] | certification-journey | 2 of 2 (budget) | passed | 18.5 min |',
    ),
  );
  assert.ok(
    body.includes('| multi-company-home | 1 of 2 | failed | 12.0 min |'),
  );
  assert.ok(
    body.includes(
      '**Failures:** 1 in this comment, 0 confirmed product defects, 0 confirmed false alerts, 1 untriaged.',
    ),
  );
  assert.ok(
    body.includes(
      'Seed `1376001`; replay `pnpm verify:journey multi-company-home --chaos 1376001`. Triage: untriaged.',
    ),
  );
  // Run text never mentions anyone nor closes its code span.
  assert.ok(
    body.includes(
      "`Error: expect(locator).not.toContainText('Primary') (at)owner`",
    ),
  );
  assert.ok(!body.includes('@owner'));
  assert.deepEqual(
    nightsInComment(body, '2026-11-09').map((night) => night.runId),
    [501],
  );
});

test('reports new attempts in the same week without erasing previous failures or harness results', async () => {
  const first = github();
  await report(first.api);
  const existing = { id: 42, body: first.writes()[0].body.body, html_url: 'u' };

  const later = github({
    comments: [{ id: 41, body: 'Delivery metrics' }, existing],
    run: workflowRun({ id: 502, startedAt: '2026-11-15T02:20:00Z' }),
  });
  await reportNightlyUiChaos({
    ref: 'refs/heads/main',
    runId: 502,
    summaries: new Map([
      [
        'certification-journey',
        parseChaosSummary(JSON.stringify(passingCertification)),
      ],
    ]),
    server,
    repository,
    api: later.api,
    log: quiet,
  });
  const [patch] = later.writes();
  assert.equal(patch.method, 'PATCH');
  assert.equal(patch.path, 'issues/comments/42');
  const nights = nightsInComment(patch.body.body, '2026-11-09');
  assert.deepEqual(
    nights.map((night) => night.runId),
    [501, 502],
  );
  // The multi-company-home job of the later night left no summary.
  assert.ok(
    patch.body.body.includes(
      '**Could not run:** 2026-11-15 multi-company-home (failed without a summary); triage: untriaged; 2026-11-15 financial-action-sequences (success without a summary); 2026-11-15 access-action-sequences (success without a summary); 2026-11-15 document-action-sequences (success without a summary); 2026-11-15 contract-action-sequences (success without a summary); 2026-11-15 mission-result-action-sequences (success without a summary); 2026-11-15 offer-owner-action-sequences (success without a summary); 2026-11-15 pricing-owner-action-sequences (success without a summary); 2026-11-15 profitability-owner-action-sequences (success without a summary); 2026-11-15 project-task-action-sequences (success without a summary); 2026-11-15 operational-risk-action-sequences (success without a summary); 2026-11-15 working-evidence-action-sequences (success without a summary); 2026-11-15 certification-action-sequences (success without a summary).',
    ),
  );

  const rerun = github({
    comments: [{ ...existing, body: patch.body.body }],
    run: workflowRun({
      id: 502,
      attempt: 2,
      startedAt: '2026-11-15T03:00:00Z',
    }),
  });
  await reportNightlyUiChaos({
    ref: 'refs/heads/main',
    runId: 502,
    summaries: new Map([
      ...summaries(),
      [
        'multi-company-home',
        parseChaosSummary(
          JSON.stringify(
            summary('multi-company-home', [
              { status: 'passed', chaosSeed: 1376001 },
            ]),
          ),
        ),
      ],
    ]),
    server,
    repository,
    api: rerun.api,
    log: quiet,
  });
  const retainedAttempts = nightsInComment(
    rerun.writes()[0].body.body,
    '2026-11-09',
  );
  assert.deepEqual(
    retainedAttempts.map((night) => [night.runId, night.attempt]),
    [
      [501, 1],
      [502, 1],
      [502, 2],
    ],
  );
  const home = (attempt) =>
    attempt.journeys.find(({ journey }) => journey === 'multi-company-home');
  assert.equal(home(retainedAttempts[0]).failures[0].seed, 1376001);
  assert.equal(home(retainedAttempts[1]).status, null);
  assert.equal(home(retainedAttempts[1]).conclusion, 'failure');
  assert.equal(home(retainedAttempts[2]).status, 'passed');
  assert.match(
    rerun.writes()[0].body.body,
    /\/actions\/runs\/502\/attempts\/1[\s\S]*\/actions\/runs\/502\/attempts\/2/u,
  );
});

test('published nightly and weekly reports agree on the disposition of a recorded UI failure', async () => {
  const marker = (result) =>
    `<!-- fuzz-triage: nightly-ui-chaos 501 multi-company-home ${result} #1400 -->`;
  const source = (body, author_association = 'OWNER') => ({
    author_association,
    body,
    html_url: 'https://github.com/owner/repo/issues/1400',
    number: 1400,
    title: 'Investigate seed 1376001',
  });
  const falseAlert = source(marker('false-alert'));
  const defect = source(marker('product-defect'));
  const legacy = source(
    '<!-- triage-ui-chaos-501-multi-company-home -->\nThis is a test false alarm.',
  );
  for (const [bugs, comments, label, totals] of [
    [[source('Investigate seed 1376001')], [], 'untriaged', '0 | 0 | 1'],
    [[source(marker('product-defect'), 'NONE')], [], 'untriaged', '0 | 0 | 1'],
    [[], [legacy], 'confirmed false alert', '0 | 1 | 0'],
    [[falseAlert], [], 'confirmed false alert', '0 | 1 | 0'],
    [[defect], [], 'confirmed product defect', '1 | 0 | 0'],
    [[defect], [falseAlert], 'untriaged', '0 | 0 | 1'],
  ]) {
    const { api, writes } = github({ bugs, comments });
    await report(api);
    const daily = writes()[0].body.body;
    assert.ok(daily.includes(`Triage: ${label}`));
    if (label !== 'untriaged')
      assert.ok(
        daily.includes('[evidence](https://github.com/owner/repo/issues/1400)'),
      );
    const weekly = await weeklyFuzzSummary(
      async (path) => {
        if (path.startsWith('issues?labels=weekly-inspection'))
          return [{ number: 1132 }];
        if (path.startsWith('issues/1132/comments')) return comments;
        if (path.startsWith('actions/workflows/'))
          return {
            workflow_runs: path.includes('nightly-ui-chaos.yml')
              ? [{ id: 501 }]
              : [],
          };
        if (path.startsWith('actions/runs/501/jobs'))
          return {
            jobs: [
              {
                id: 1,
                name: 'chaos (multi-company-home)',
                conclusion: 'failure',
                started_at: '2026-11-14T02:20:00Z',
                completed_at: '2026-11-14T02:21:00Z',
              },
            ],
          };
        return api('GET', path);
      },
      '2026-11-09T00:00:00Z..2026-11-16T00:00:00Z',
      server + '/' + repository,
    );
    assert.ok(
      weekly.some((line) =>
        line.includes(`nightly-ui-chaos.yml) | ${totals} | 1.0 |`),
      ),
    );
  }
});

test('a late verdict remains visible after the first thousand inspection comments', async () => {
  const comments = Array.from({ length: 1000 }, () => ({
    body: 'Other inspection note',
  }));
  comments.push({
    author_association: 'MEMBER',
    body: '<!-- fuzz-triage: nightly-ui-chaos 501 multi-company-home false-alert -->',
  });
  const { api, writes } = github({ comments });
  await report(api);
  assert.match(writes()[0].body.body, /Triage: confirmed false alert/u);
});

test('a failing job with a passing journey summary retains the job disposition', async () => {
  const { api, writes } = github();
  const inputs = summaries();
  inputs.set(
    'multi-company-home',
    parseChaosSummary(
      JSON.stringify(
        summary('multi-company-home', [
          { status: 'passed', chaosSeed: 1376001 },
        ]),
      ),
    ),
  );
  await report(api, { summaries: inputs });
  assert.match(
    writes()[0].body.body,
    /multi-company-home \(job failure, journey passed\); triage: untriaged/u,
  );
});

test('a later attempt can use the diagnosis from the week its run was created', async () => {
  const firstWeek = '2026-11-14T01:00:00Z';
  const nextWeek = '2026-11-16T02:20:00Z';
  const source = github({
    run: {
      ...workflowRun({ attempt: 2, startedAt: nextWeek }),
      created_at: firstWeek,
    },
  });
  const api = async (method, path, body) => {
    if (
      path.includes('labels=fuzz-found') &&
      (!path.includes('since=') || decodeURIComponent(path).includes(firstWeek))
    ) {
      return [
        {
          number: 1400,
          author_association: 'COLLABORATOR',
          body: '<!-- fuzz-triage: nightly-ui-chaos 501 multi-company-home product-defect #1400 -->',
        },
      ];
    }
    return source.api(method, path, body);
  };
  await report(api);
  assert.match(
    source.writes()[0].body.body,
    /Triage: confirmed product defect #1400/u,
  );
});

test('different shrunk sequence paths keep distinct diagnoses when the seed repeats', async () => {
  const journey = 'working-evidence-action-sequences';
  const evidence = (path) => {
    const raw = summary(journey, [
      {
        status: 'failed',
        chaosSeed: 1422017,
        failures: [
          { title: 'Checks evidence', project: 'narrow', error: 'trace' },
        ],
        sequences: [
          {
            ...passingWorkingEvidence.runs[0].sequences[1],
            status: 'failed',
            seed: 1422017,
            path,
          },
        ],
      },
    ]);
    return new Map([[journey, parseChaosSummary(JSON.stringify(raw))]]);
  };
  const initial = github();
  await report(initial.api, { summaries: evidence('0:1') });
  const comments = [
    {
      id: 42,
      user: { login: 'github-actions[bot]' },
      body: initial.writes()[0].body.body,
    },
    {
      author_association: 'OWNER',
      body: '<!-- fuzz-triage: nightly-ui-chaos 501 working-evidence-action-sequences false-alert -->',
    },
  ];
  for (const [path, verdict] of [
    ['0:2', 'untriaged'],
    ['0:1', 'confirmed false alert'],
  ]) {
    const next = github({
      comments,
      run: workflowRun({ id: 502, startedAt: '2026-11-15T02:20:00Z' }),
    });
    await report(next.api, { runId: 502, summaries: evidence(path) });
    const line = next
      .writes()[0]
      .body.body.split('\n')
      .find((l) => l.startsWith('2. 2026-11-15'));
    assert.ok(line?.includes('Triage: ' + verdict + '.'));
  }
});

test('an unreadable comment of the week stays as it is and the night goes to a new one', async () => {
  const broken = {
    id: 42,
    html_url: 'https://github.com/owner/repo/issues/1132#issuecomment-42',
    body: '<!-- nightly-ui-chaos week=2026-11-09 -->\nedited by hand <!-- nightly-ui-chaos-data {oops} -->',
  };
  const { api, writes } = github({ comments: [broken] });
  await report(api);
  const [post] = writes();
  assert.equal(post.method, 'POST');
  assert.ok(
    post.body.body.includes(
      'The earlier comment of this week has unreadable data and stays as it is: [comment](https://github.com/owner/repo/issues/1132#issuecomment-42).',
    ),
  );
  assert.equal(nightsInComment(broken.body, '2026-11-09'), null);
  assert.deepEqual(nightsInComment('Delivery metrics', '2026-11-09'), []);
});

test('only main reports, and only to an open weekly-inspection issue', async () => {
  const branch = github();
  await report(branch.api, { ref: 'refs/heads/test/1376-ui-chaos-nightly' });
  assert.deepEqual(branch.writes(), []);

  const none = github({ inspection: [] });
  await assert.rejects(report(none.api), /No open weekly-inspection issue/u);
  assert.deepEqual(none.writes(), []);
});

test('the data block survives any run text', () => {
  const night = nightOf({ run: workflowRun(), jobs, summaries: summaries() });
  night.journeys[1].failures[0].error = 'a --> b <!-- c';
  const body = renderWeek({
    week: '2026-11-09',
    nights: withNight([], night),
    dispositions: new Map(),
    server,
    repository,
  });
  assert.deepEqual(nightsInComment(body, '2026-11-09'), [night]);
});

test('keeps financial sequence coverage, reductions and exact replay in the weekly inspection', () => {
  const raw = summary('financial-action-sequences', [
    {
      status: 'failed',
      chaosSeed: 1422001,
      failures: [
        {
          title: 'Generated Payment action sequences',
          project: 'operational-acceptance-narrow',
          error: 'A conserved amount changed.',
        },
      ],
      sequences: [
        {
          caseId: 'payment-observation',
          width: 'narrow',
          seed: 1422001,
          steps: 10,
          status: 'failed',
          runs: 1,
          shrinks: 3,
          durationMilliseconds: 1500,
          path: '0:2:1',
          coverage: { 'locale:fr': 2 },
          replay: 'untrusted command',
        },
      ],
    },
  ]);
  const parsed = parseChaosSummary(JSON.stringify(raw));
  assert.ok(parsed);
  assert.equal(parsed.sequences[0].shrinks, 3);
  const night = nightOf({
    run: workflowRun(),
    jobs: [
      {
        name: 'chaos (financial-action-sequences)',
        conclusion: 'failure',
        started_at: '2026-11-14T02:21:00Z',
        completed_at: '2026-11-14T02:25:00Z',
      },
    ],
    summaries: new Map([['financial-action-sequences', parsed]]),
  });
  const body = renderWeek({
    week: '2026-11-09',
    nights: [night],
    dispositions: new Map(),
    server,
    repository,
  });
  assert.ok(body.includes('payment-observation / narrow'));
  assert.ok(body.includes('locale:fr=2'));
  assert.ok(
    body.includes(
      "UI_SEQUENCE_REPLAY='payment-observation@narrow~10~0:2:1' pnpm verify:journey financial-action-sequences --chaos 1422001",
    ),
  );
  assert.ok(!body.includes('untrusted command'));
  assert.deepEqual(nightsInComment(body, '2026-11-09'), [night]);
});

test('a manual replay reports only the selected job and retains old two-journey comments', () => {
  const night = nightOf({
    run: workflowRun({ event: 'workflow_dispatch' }),
    jobs: jobs.filter(
      (entry) => entry.name === 'chaos (financial-action-sequences)',
    ),
    summaries: new Map([
      [
        'financial-action-sequences',
        parseChaosSummary(JSON.stringify(passingFinancial)),
      ],
    ]),
  });
  assert.deepEqual(
    night.journeys.map((entry) => entry.journey),
    ['financial-action-sequences'],
  );
  const historical = nightOf({
    run: workflowRun(),
    jobs,
    summaries: summaries(),
  });
  historical.journeys = historical.journeys.filter(
    (entry) => entry.journey !== 'financial-action-sequences',
  );
  const body = renderWeek({
    week: '2026-11-09',
    nights: [historical],
    dispositions: new Map(),
    server,
    repository,
  });
  assert.deepEqual(nightsInComment(body, '2026-11-09'), [historical]);
});

function financialWeekSample(day, repetitions) {
  const raw = summary(
    'financial-action-sequences',
    Array.from({ length: repetitions }, (_, index) => {
      const seed = 1422001 + day * 100 + index;
      return {
        status: 'passed',
        chaosSeed: seed,
        sequences: ['payment-observation', 'invoice-record'].flatMap((caseId) =>
          ['desktop', 'narrow'].map((width) => ({
            caseId,
            width,
            seed,
            steps: 10,
            status: 'passed',
            runs: 2,
            shrinks: 0,
            durationMilliseconds: 1000,
            path: null,
            coverage: {
              'locale:fr': 2,
              'open-recorded-observation': 1,
              'return-to-inventory': 1,
              'start-literal-draft': 1,
              'submit-and-lose-committed-reply': 1,
              'retry-identically-with-double-click': 1,
            },
          })),
        ),
      };
    }),
  );
  return raw;
}

test('the financial-only repetition week remains bounded within one GitHub comment', (t) => {
  for (const repetitions of [6, 20]) {
    const nights = Array.from({ length: 7 }, (_, day) => {
      const raw = financialWeekSample(day, repetitions);
      return nightOf({
        run: workflowRun({
          id: 501 + day,
          startedAt: `2026-11-${String(9 + day).padStart(2, '0')}T02:20:00Z`,
          // This historical three-job profile has explicit dispatch scope;
          // newly registered families must not become phantom missing jobs.
          event: 'workflow_dispatch',
        }),
        jobs: jobs.filter(
          (job) =>
            ![
              'chaos (access-action-sequences)',
              'chaos (document-action-sequences)',
              'chaos (contract-action-sequences)',
              'chaos (mission-result-action-sequences)',
              'chaos (offer-owner-action-sequences)',
              'chaos (pricing-owner-action-sequences)',
              'chaos (profitability-owner-action-sequences)',
              'chaos (project-task-action-sequences)',
              'chaos (operational-risk-action-sequences)',
              'chaos (working-evidence-action-sequences)',
              'chaos (certification-action-sequences)',
            ].includes(job.name),
        ),
        summaries: new Map([
          ...[...summaries()].filter(
            ([journey]) =>
              ![
                'access-action-sequences',
                'document-action-sequences',
                'contract-action-sequences',
                'mission-result-action-sequences',
                'offer-owner-action-sequences',
                'pricing-owner-action-sequences',
                'profitability-owner-action-sequences',
                'project-task-action-sequences',
                'operational-risk-action-sequences',
                'working-evidence-action-sequences',
                'certification-action-sequences',
              ].includes(journey),
          ),
          [
            'financial-action-sequences',
            parseChaosSummary(JSON.stringify(raw)),
          ],
        ]),
      });
    });
    const body = renderWeek({
      week: '2026-11-09',
      nights,
      dispositions: new Map(
        nights.map((night) => [
          `nightly-ui-chaos.yml:${night.runId}:multi-company-home`,
          { result: 'product-defect', reference: '1400' },
        ]),
      ),
      server,
      repository,
    });
    assert.ok(
      body.length <= 65536,
      `${repetitions} repetitions per night produced ${body.length} characters`,
    );
    t.diagnostic(
      `${repetitions} repetitions per night: ${body.length} characters`,
    );
    const retained = nightsInComment(body, '2026-11-09');
    assert.ok(retained);
    assert.equal(retained.length, 7);
    assert.deepEqual(retained, nights);
    assert.equal(
      retained
        .flatMap((night) => night.journeys)
        .flatMap((entry) => entry.failures).length,
      7,
    );
    assert.ok(
      body.includes(
        '7 confirmed product defects, 0 confirmed false alerts, 0 untriaged',
      ),
    );
    assert.ok(body.includes(String(1422001 + 600 + repetitions - 1)));
    assert.equal(
      retained
        .flatMap((night) => night.journeys)
        .filter((entry) => entry.journey === 'financial-action-sequences')
        .flatMap((entry) => entry.sequences ?? [])
        .reduce((total, sequence) => total + sequence.runs, 0),
      7 * repetitions * 4 * 2,
    );
  }
});

test('a larger multi-family week keeps every actual case in bounded linked comments', async () => {
  const comments = [];
  for (let day = 0; day < 7; day++) {
    const run = workflowRun({
      id: 501 + day,
      startedAt: `2026-11-${String(9 + day).padStart(2, '0')}T02:20:00Z`,
    });
    const target = github({
      comments: comments.map((comment) => ({ ...comment })),
      run,
    });
    await reportNightlyUiChaos({
      ref: 'refs/heads/main',
      runId: run.id,
      server,
      repository,
      api: target.api,
      log: quiet,
      summaries: new Map([
        ...summaries(),
        [
          'financial-action-sequences',
          parseChaosSummary(JSON.stringify(financialWeekSample(day, 20))),
        ],
      ]),
    });
    for (const write of target.writes()) {
      assert.ok(
        write.body.body.length <= 65536,
        'Every emitted body stays within the provider limit.',
      );
      if (write.method === 'POST')
        comments.push({ id: 1000 + comments.length, body: write.body.body });
      else {
        const id = Number(write.path.split('/').at(-1));
        const existing = comments.find((comment) => comment.id === id);
        assert.ok(existing, 'A rerender must update an existing owned part.');
        existing.body = write.body.body;
      }
    }
  }
  assert.ok(
    comments.length > 1,
    'The prepared multi-family week needs a continuation.',
  );
  const retained = comments.flatMap(
    (comment) => nightsInComment(comment.body, '2026-11-09') ?? [],
  );
  assert.deepEqual(
    retained.map((night) => night.runId).sort(),
    [501, 502, 503, 504, 505, 506, 507],
  );
  for (const night of retained) {
    const access = night.journeys.find(
      (journey) => journey.journey === 'access-action-sequences',
    );
    assert.ok(access);
    assert.deepEqual(
      access.sequences
        .map((sequence) => sequence.caseId + '@' + sequence.width)
        .sort(),
      [
        'company-context@desktop',
        'company-context@narrow',
        'workspace-access@desktop',
        'workspace-access@narrow',
      ],
    );
    const contract = night.journeys.find(
      (journey) => journey.journey === 'contract-action-sequences',
    );
    assert.ok(contract);
    assert.deepEqual(
      contract.sequences
        .map((sequence) => sequence.caseId + '@' + sequence.width)
        .sort(),
      ['contract-signing@desktop', 'contract-signing@narrow'],
    );
    const documents = night.journeys.find(
      (journey) => journey.journey === 'document-action-sequences',
    );
    assert.ok(documents);
    assert.deepEqual(
      documents.sequences
        .map((sequence) => sequence.caseId + '@' + sequence.width)
        .sort(),
      [
        'document-pdf@desktop',
        'document-pdf@narrow',
        'document-version@desktop',
        'document-version@narrow',
        'payment-evidence@desktop',
        'payment-evidence@narrow',
      ],
    );
  }
  assert.equal(
    retained
      .flatMap((night) => night.journeys)
      .filter((entry) => entry.journey === 'financial-action-sequences')
      .flatMap((entry) => entry.sequences)
      .reduce((total, sequence) => total + sequence.runs, 0),
    7 * 20 * 4 * 2,
  );
});

test('keeps pathless interruption evidence separate from successful aggregates', () => {
  const raw = summary('financial-action-sequences', [
    {
      status: 'interrupted',
      chaosSeed: 1422001,
      sequences: [
        {
          ...passingFinancial.runs[0].sequences[0],
          status: 'interrupted',
          runs: 0,
          coverage: {},
        },
      ],
    },
  ]);
  const parsed = parseChaosSummary(JSON.stringify(raw));
  assert.ok(parsed);
  const night = nightOf({
    run: workflowRun(),
    jobs,
    summaries: new Map([['financial-action-sequences', parsed]]),
  });
  const body = renderWeek({
    week: '2026-11-09',
    nights: [night],
    dispositions: new Map(),
    server,
    repository,
  });
  const retained = nightsInComment(body, '2026-11-09');
  assert.ok(retained);
  const financial = retained[0].journeys.find(
    (entry) => entry.journey === 'financial-action-sequences',
  );
  assert.ok(financial);
  assert.equal(financial.sequences[0].status, 'interrupted');
  assert.equal(financial.sequences[0].runs, 0);
  assert.equal(financial.sequences[0].repetitions, undefined);
  assert.ok(body.includes('seeds: `1422001`'));
  assert.ok(body.includes('could not run (interrupted)'));
});

test('generated failures keep replay evidence without publishing private trace diagnostics', () => {
  const trace =
    'Original action trace: /workspace/private/synthetic-evidence.json';
  const raw = summary('working-evidence-action-sequences', [
    {
      status: 'failed',
      chaosSeed: 1422017,
      failures: [
        {
          title: 'explores generated native Working Evidence action sequences',
          project: 'operational-acceptance-narrow',
          error: trace,
        },
      ],
      sequences: [
        {
          ...passingWorkingEvidence.runs[0].sequences[1],
          status: 'failed',
          seed: 1422017,
          path: '0:1',
        },
      ],
    },
  ]);
  const parsed = parseChaosSummary(JSON.stringify(raw));
  assert.ok(parsed);
  assert.equal(parsed.failures[0].error, trace);
  const night = nightOf({
    run: workflowRun(),
    jobs,
    summaries: new Map([['working-evidence-action-sequences', parsed]]),
  });
  const body = renderWeek({
    week: '2026-11-09',
    nights: [night],
    dispositions: new Map(),
    server,
    repository,
  });
  assert.doesNotMatch(body, /Original action trace|\/workspace\/private/u);
  assert.ok(
    body.includes("UI_SEQUENCE_REPLAY='working-evidence@narrow~10~0:1'"),
  );
  const generated = nightsInComment(body, '2026-11-09')[0].journeys.find(
    ({ journey }) => journey === 'working-evidence-action-sequences',
  );
  assert.equal(generated.failures[0].seed, 1422017);
  assert.equal(generated.failures[0].error, null);

  const republished = nightOf({
    run: workflowRun(),
    jobs,
    summaries: new Map(),
  });
  const preserved = withNight(nightsInComment(body, '2026-11-09'), republished);
  assert.equal(preserved.length, 1);
  const retained = preserved[0].journeys.find(
    ({ journey }) => journey === 'working-evidence-action-sequences',
  );
  assert.deepEqual(retained, generated);
});

test('an oversized week opens a bounded continuation and republishing an attempt updates its part', async () => {
  const large = structuredClone(failingHome);
  const diagnostic = 'Native diagnostic evidence '.repeat(800);
  large.runs[1].failures[0].error = diagnostic;
  const evidence = () =>
    new Map([
      ...summaries(),
      ['multi-company-home', parseChaosSummary(JSON.stringify(large))],
    ]);
  const first = github();
  await report(first.api, { summaries: evidence() });
  const earlier = {
    id: 42,
    html_url: 'https://github.com/owner/repo/issues/1132#issuecomment-42',
    body: first.writes()[0].body.body,
  };
  assert.ok(earlier.body.length <= 65536);
  assert.ok(
    earlier.body.includes('complete diagnostic in run data and artifacts'),
  );
  const later = github({
    comments: [earlier],
    run: workflowRun({ id: 502, startedAt: '2026-11-15T02:20:00Z' }),
  });
  await report(later.api, { runId: 502, summaries: evidence() });
  const [continuation] = later.writes();
  assert.equal(continuation.method, 'POST');
  assert.ok(continuation.body.body.length <= 65536);
  assert.ok(continuation.body.body.includes(earlier.html_url));
  const current = {
    id: 43,
    html_url: 'https://github.com/owner/repo/issues/1132#issuecomment-43',
    body: continuation.body.body,
  };
  const retained = [earlier, current].flatMap((comment) =>
    nightsInComment(comment.body, '2026-11-09'),
  );
  assert.deepEqual(
    retained.map((night) => night.runId),
    [501, 502],
  );
  assert.equal(
    retained
      .flatMap((night) => night.journeys)
      .flatMap((entry) => entry.failures).length,
    2,
  );
  assert.equal(retained[0].journeys[1].failures[0].error, diagnostic);
  const rerun = github({
    comments: [earlier, current],
    run: workflowRun({ id: 501, attempt: 1 }),
    bugs: [
      {
        number: 1400,
        author_association: 'OWNER',
        title: 'A confirmed defect',
        body: '<!-- fuzz-triage: nightly-ui-chaos 502 multi-company-home product-defect #1400 -->',
      },
    ],
  });
  await report(rerun.api, { summaries: evidence() });
  assert.equal(rerun.writes()[0].method, 'PATCH');
  assert.equal(rerun.writes()[0].path, 'issues/comments/42');
  assert.ok(rerun.writes()[0].body.body.length <= 65536);
  assert.ok(
    rerun
      .writes()
      .some(
        (write) =>
          write.path === 'issues/comments/43' &&
          write.body.body.includes('Triage: confirmed product defect #1400.'),
      ),
  );
  assert.ok(rerun.writes().every((write) => write.body.body.length <= 65536));
});

test('a later diagnosis still fits an earlier full part and preserves its replay and stored night', async () => {
  const raw = structuredClone(failingHome);
  raw.runs[1].failures[0].error = 'x'.repeat(10000);
  const oldReport = async () => {
    const source = github();
    await report(source.api, {
      summaries: new Map([
        ...summaries(),
        ['multi-company-home', parseChaosSummary(JSON.stringify(raw))],
      ]),
    });
    return source.writes()[0].body.body;
  };
  const initial = await oldReport();
  raw.runs[1].failures[0].error += 'x'.repeat(65520 - initial.length);
  const nearLimit = await oldReport();
  assert.equal(nearLimit.length, 65520);
  const second = github({
    run: workflowRun({ id: 502, startedAt: '2026-11-15T02:20:00Z' }),
  });
  await report(second.api, { runId: 502 });
  const retained = [
    { id: 42, body: nearLimit },
    { id: 43, body: second.writes()[0].body.body },
  ];
  const bug = {
    number: 1400,
    author_association: 'OWNER',
    html_url: 'https://github.com/owner/repo/issues/1400',
    body: '<!-- fuzz-triage: nightly-ui-chaos 501 multi-company-home product-defect #1400 -->',
  };
  const update = github({
    comments: retained,
    bugs: [bug],
    run: workflowRun({ id: 502, startedAt: '2026-11-15T02:20:00Z' }),
  });
  await report(update.api, { runId: 502 });
  const refreshed = update
    .writes()
    .find((call) => call.path === 'issues/comments/42').body.body;
  assert.ok(refreshed.length <= 65536);
  assert.match(refreshed, /Triage: confirmed product defect #1400/u);
  assert.match(
    refreshed,
    /pnpm verify:journey multi-company-home --chaos 1376001/u,
  );
  assert.deepEqual(
    nightsInComment(refreshed, '2026-11-09'),
    nightsInComment(nearLimit, '2026-11-09'),
  );
});

test('an oversized single night fails visibly without changing an earlier report', async () => {
  const first = github();
  await report(first.api);
  const existing = {
    id: 42,
    html_url: 'https://github.com/owner/repo/issues/1132#issuecomment-42',
    body: first.writes()[0].body.body,
  };
  const large = structuredClone(failingHome);
  large.runs[1].failures[0].error = 'Native diagnostic evidence '.repeat(3000);
  const next = github({ comments: [existing] });
  await assert.rejects(
    report(next.api, {
      summaries: new Map([
        ...summaries(),
        ['multi-company-home', parseChaosSummary(JSON.stringify(large))],
      ]),
    }),
    /complete evidence remains in the workflow artifacts/u,
  );
  assert.deepEqual(next.writes(), []);
  assert.equal(nightsInComment(existing.body, '2026-11-09').length, 1);
});
