import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { chooseReuse } from './ci-proof-reuse.mjs';

const sha = 'a'.repeat(40);
const tree = 'b'.repeat(40);
const head = 'c'.repeat(40);
const treePath = (hash) => `git/trees/${hash}?recursive=1`;
const ledgerRecord = 'docs/agents/verification-cost/records/pull-request.json';
const now = Date.parse('2026-10-17T10:00:00Z');
const names = [
  'checks',
  'scope',
  'postgres_image',
  'api (1/6)',
  'api (2/6)',
  'api (3/6)',
  'api (4/6)',
  'api (5/6)',
  'api (6/6)',
  'api (serial)',
  'web_unit (1)',
  'web_unit (2)',
  'browser (1)',
  'browser (2)',
  'browser (3)',
  'acceptance (1)',
  'acceptance (2)',
  'acceptance (3)',
  'acceptance (4)',
  'acceptance (5)',
  'acceptance (6)',
  'build',
  'packaging',
  'quality',
  'worktree_windows',
];

test('the proof fixture matches the jobs and static matrices in CI', async () => {
  const workflow = await readFile(
    new URL('../.github/workflows/ci.yml', import.meta.url),
    'utf8',
  );
  const [, jobSection] = workflow.replaceAll('\r\n', '\n').split('\njobs:\n');
  assert.ok(jobSection, 'CI workflow needs a jobs section');
  const headers = [...jobSection.matchAll(/^ {2}([^#\s][^\n]*)$/gmu)];
  const workflowNames = [];
  for (const [index, header] of headers.entries()) {
    const definition = /^([a-z_][a-z_0-9-]*):[ \t]*(?:#.*)?$/iu.exec(header[1]);
    assert.ok(definition, `Update the fixture for ${header[1]}`);
    const [, job] = definition;
    if (job === 'flaky_guard') continue; // Variable, checked separately.
    const block = jobSection.slice(header.index, headers[index + 1]?.index);
    assert.doesNotMatch(block, /^ {4}name:/mu, `Update the fixture for ${job}`);
    if (!/^ {6}matrix:/mu.test(block)) {
      workflowNames.push(job);
      continue;
    }
    // CI uses one inline axis per static matrix. A new shape needs an explicit
    // fixture update so it cannot silently change which jobs qualify as proof.
    const axis = /^ {6}matrix:\n {8}\w+: \[([^\n]+)\]\n(?= {0,6}\S|$)/mu.exec(
      block,
    );
    assert.ok(axis, `Update the fixture for the ${job} matrix`);
    for (const value of axis[1].split(',')) {
      workflowNames.push(`${job} (${value.trim().replaceAll("'", '')})`);
    }
  }
  assert.deepEqual(workflowNames.sort(), [...names].sort());
});
function fixture() {
  const run = {
    id: 12,
    repository: { full_name: 'owner/repo' },
    head_repository: { full_name: 'owner/repo' },
    path: '.github/workflows/ci.yml',
    status: 'completed',
    conclusion: 'success',
    event: 'pull_request',
    head_sha: head,
    created_at: '2026-10-17T09:00:00Z',
  };
  const jobs = names.map((name, i) => ({
    id: i + 1,
    name,
    conclusion: 'success',
    runner_name: 'hosted',
    steps: [{ conclusion: 'success' }],
  }));
  const data = {
    'actions/workflows/ci.yml/runs?status=success&per_page=30': {
      workflow_runs: [run],
    },
    'actions/runs/12/jobs?filter=latest&per_page=100': {
      total_count: jobs.length,
      jobs,
    },
    'actions/jobs/2/logs': `2026-10-17T09:00:01Z CI_CHECKOUT=${sha}\n2026-10-17T09:00:02Z CI_ENVIRONMENT=ubuntu24/20261010/node24\n`,
    [`git/commits/${sha}`]: {
      sha,
      tree: { sha: tree },
      parents: [{ sha: 'd'.repeat(40) }, { sha: head }],
    },
    [treePath(tree)]: {
      tree: [
        {
          path: '.github/workflows/ci.yml',
          mode: '100644',
          type: 'blob',
          sha: '1'.repeat(40),
        },
        { path: 'apps', mode: '040000', type: 'tree', sha: '2'.repeat(40) },
        {
          path: 'apps/api/input.txt',
          mode: '100644',
          type: 'blob',
          sha: '3'.repeat(40),
        },
        {
          path: 'apps/web/package.json',
          mode: '100644',
          type: 'blob',
          sha: '5'.repeat(40),
        },
      ],
      truncated: false,
    },
  };
  return {
    data,
    run,
    jobs,
    api: async (path) => {
      if (!(path in data)) throw new Error('Unavailable API');
      return data[path];
    },
  };
}
const current = {
  environment: 'ubuntu24/20261010/node24',
  tree,
  inputs: [
    '100644 blob ' + '1'.repeat(40) + ' .github/workflows/ci.yml',
    '100644 blob ' + '3'.repeat(40) + ' apps/api/input.txt',
    '100644 blob ' + '5'.repeat(40) + ' apps/web/package.json',
  ],
};
const options = {
  repository: 'owner/repo',
  event: 'push',
  ref: 'refs/heads/main',
  runId: 99,
  current,
  now,
};

test('main reuses a completed full run only for the exact tested tree', async () => {
  const f = fixture();
  assert.deepEqual(await chooseReuse({ ...options, api: f.api }), {
    all: true,
    api: true,
    source: 12,
    testedSha: sha,
  });
});

test('a PR reuses API for identical non-web inputs but still runs frontend suites', async () => {
  const f = fixture();
  assert.deepEqual(
    await chooseReuse({
      ...options,
      event: 'pull_request',
      current: { ...current, tree: 'e'.repeat(40) },
      api: f.api,
    }),
    { all: false, api: true, source: 12, testedSha: sha },
  );
});

test('only regular cost records are ignored in API proof comparisons', async () => {
  for (const [path, mode, canReuse] of [
    [ledgerRecord, '100644', true],
    [ledgerRecord, '120000', false],
    [ledgerRecord, '100755', false],
    [
      'docs/agents/verification-cost/records/nested/record.json',
      '100644',
      false,
    ],
    ['docs/agents/verification-cost/price-tables/prices.json', '100644', false],
    ['docs/product/first-tenant-substitution-register.csv', '100644', false],
  ]) {
    const f = fixture();
    f.data[treePath(tree)].tree.push({
      path,
      mode,
      type: 'blob',
      sha: '6'.repeat(40),
    });
    const decision = await chooseReuse({
      ...options,
      event: 'pull_request',
      api: f.api,
    });
    assert.equal(decision.api, canReuse, `${mode} ${path}`);
    assert.equal(decision.all, false);
  }
});

const executedJob = (name, id) => ({
  id,
  name,
  conclusion: 'success',
  runner_name: 'hosted',
  steps: [{ conclusion: 'success' }],
});
const skippedJob = (name, id) => ({
  id,
  name,
  conclusion: 'skipped',
  runner_name: null,
  steps: [],
});
function withGuardJobs(guards) {
  const f = fixture();
  const jobs = [...f.jobs, ...guards];
  f.data['actions/runs/12/jobs?filter=latest&per_page=100'] = {
    total_count: jobs.length,
    jobs,
  };
  return f;
}

test('a proof run stays valid whether flaky_guard was skipped or ran its parallel jobs', async () => {
  for (const guards of [
    [skippedJob('flaky_guard', 101)],
    [skippedJob('flaky_guard (${{ matrix.label }})', 101)],
    [
      executedJob('flaky_guard (api 1/2)', 101),
      executedJob('flaky_guard (api 2/2)', 102),
      executedJob('flaky_guard (browser)', 103),
    ],
  ]) {
    const f = withGuardJobs(guards);
    assert.deepEqual(
      await chooseReuse({
        ...options,
        event: 'pull_request',
        current: { ...current, tree: 'e'.repeat(40) },
        api: f.api,
      }),
      { all: false, api: true, source: 12, testedSha: sha },
      guards.map((job) => job.name).join(),
    );
  }
});

test('a flaky_guard that neither succeeded nor was skipped, or a lookalike job, is no proof', async () => {
  for (const guards of [
    [{ ...executedJob('flaky_guard (web)', 101), conclusion: 'failure' }],
    [{ ...executedJob('flaky_guard (web)', 101), conclusion: 'cancelled' }],
    [executedJob('flaky_guard_extra', 101)],
  ]) {
    const f = withGuardJobs(guards);
    assert.deepEqual(
      await chooseReuse({
        ...options,
        event: 'pull_request',
        current: { ...current, tree: 'e'.repeat(40) },
        api: f.api,
      }),
      { all: false, api: false, source: null, testedSha: null },
      guards[0].name,
    );
  }
});

const noReuse = { all: false, api: false, source: null, testedSha: null };
for (const [label, alter] of [
  [
    'failed run',
    (f) => {
      f.run.conclusion = 'failure';
    },
  ],
  [
    'unfinished run',
    (f) => {
      f.run.status = 'in_progress';
    },
  ],
  [
    'foreign repository',
    (f) => {
      f.run.repository.full_name = 'attacker/repo';
    },
  ],
  [
    'fork',
    (f) => {
      f.run.head_repository.full_name = 'attacker/repo';
    },
  ],
  [
    'different workflow',
    (f) => {
      f.run.path = '.github/workflows/other.yml';
    },
  ],
  [
    'old proof',
    (f) => {
      f.run.created_at = '2026-10-15T09:00:00Z';
    },
  ],
  [
    'future proof',
    (f) => {
      f.run.created_at = '2026-10-18T09:00:00Z';
    },
  ],
  ...['api (6/6)', 'web_unit (2)', 'acceptance (6)'].map((name) => [
    `missing ${name}`,
    (f) => {
      f.jobs.splice(
        f.jobs.findIndex((job) => job.name === name),
        1,
      );
      f.data['actions/runs/12/jobs?filter=latest&per_page=100'].total_count =
        f.jobs.length;
    },
  ]),
  [
    'missing Windows job',
    (f) => {
      f.jobs.pop();
    },
  ],
  [
    'failed Windows job',
    (f) => {
      f.jobs.find((job) => job.name === 'worktree_windows').conclusion =
        'failure';
    },
  ],
  [
    'skipped API',
    (f) => {
      f.jobs[3].conclusion = 'skipped';
    },
  ],
  [
    'failed browser',
    (f) => {
      f.jobs.find((job) => job.name === 'browser (1)').conclusion = 'failure';
    },
  ],
  [
    'cancelled acceptance',
    (f) => {
      f.jobs.find((job) => job.name === 'acceptance (6)').conclusion =
        'cancelled';
    },
  ],
  [
    'unallocated job',
    (f) => {
      f.jobs[3].runner_name = '';
    },
  ],
  [
    'no executed steps',
    (f) => {
      f.jobs[3].steps = [];
    },
  ],
  [
    'unavailable logs',
    (f) => {
      delete f.data['actions/jobs/2/logs'];
    },
  ],
  [
    'ambiguous logs',
    (f) => {
      f.data['actions/jobs/2/logs'] += f.data['actions/jobs/2/logs'];
    },
  ],
  [
    'wrong tested head',
    (f) => {
      f.data[`git/commits/${sha}`].parents[1].sha = 'e'.repeat(40);
    },
  ],
  [
    'invalid tree',
    (f) => {
      f.data[`git/commits/${sha}`].tree.sha = 'broken';
    },
  ],
]) {
  test(`full verification when ${label}`, async () => {
    const f = fixture();
    alter(f);
    assert.deepEqual(await chooseReuse({ ...options, api: f.api }), noReuse);
  });
}

test('main runs everything when merge integration changes the tested tree', async () => {
  const f = fixture();
  assert.deepEqual(
    await chooseReuse({
      ...options,
      current: { ...current, tree: 'e'.repeat(40) },
      api: f.api,
    }),
    noReuse,
  );
});
for (const input of [
  'apps/api',
  '.github',
  'pnpm-lock.yaml',
  'scripts',
  'packages',
]) {
  test(`changed ${input} prevents API reuse`, async () => {
    const f = fixture();
    assert.deepEqual(
      await chooseReuse({
        ...options,
        event: 'pull_request',
        current: {
          ...current,
          inputs: [...current.inputs, `100644 blob ${'e'.repeat(40)} ${input}`],
        },
        api: f.api,
      }),
      noReuse,
    );
  });
}
test('an incomplete tree prevents API reuse', async () => {
  const f = fixture();
  f.data[treePath(tree)].truncated = true;
  assert.deepEqual(
    await chooseReuse({ ...options, event: 'pull_request', api: f.api }),
    noReuse,
  );
});
test('API failure defaults to complete verification', async () => {
  assert.deepEqual(
    await chooseReuse({
      ...options,
      api: async () => {
        throw new Error('403');
      },
    }),
    noReuse,
  );
});
test('unsupported event and main sibling branches cannot reuse proof', async () => {
  const f = fixture();
  for (const override of [
    { event: 'workflow_dispatch' },
    { ref: 'refs/heads/other' },
    { runId: 12 },
  ])
    assert.deepEqual(
      await chooseReuse({ ...options, ...override, api: f.api }),
      noReuse,
    );
});

test('the CLI compares real Git inputs and emits its verified decision', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } =
    await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { execFileSync, spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const dir = mkdtempSync(join(tmpdir(), 'ci-proof-cli-'));
  const git = (...args) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  try {
    git('init', '-q');
    git('config', 'user.name', 'Synthetic test');
    git('config', 'user.email', 'test@example.invalid');
    mkdirSync(join(dir, 'apps/api'), { recursive: true });
    mkdirSync(join(dir, 'apps/web'), { recursive: true });
    writeFileSync(join(dir, 'apps/api/input.txt'), 'backend');
    writeFileSync(
      join(dir, 'apps/web/package.json'),
      '{"name":"synthetic-web","version":"0.1.0"}',
    );
    writeFileSync(join(dir, 'apps/web/input.txt'), 'before');
    git('add', '.');
    git('commit', '-qm', 'Synthetic base');
    const tested = git('rev-parse', 'HEAD');
    const testedTree = git('rev-parse', 'HEAD^{tree}');
    const f = fixture();
    f.run.event = 'push';
    f.run.head_branch = 'main';
    f.run.head_sha = tested;
    f.data['actions/jobs/2/logs'] =
      `2026-10-17T09:00:01Z CI_CHECKOUT=${tested}\n2026-10-17T09:00:02Z CI_ENVIRONMENT=ubuntu24/test-image/${process.version}\n`;
    // Use today's timestamp so the production CLI's actual clock is exercised.
    f.run.created_at = new Date().toISOString();
    f.data[`git/commits/${tested}`] = {
      sha: tested,
      tree: { sha: testedTree },
    };
    f.data[treePath(testedTree)] = {
      truncated: false,
      tree: [
        'apps/api/input.txt',
        'apps/web/package.json',
        'apps/web/input.txt',
      ].map((path) => ({
        path,
        mode: '100644',
        type: 'blob',
        sha: git('rev-parse', `HEAD:${path}`),
      })),
    };
    writeFileSync(join(dir, 'apps/web/input.txt'), 'after');
    mkdirSync(join(dir, 'docs/agents/verification-cost/records'), {
      recursive: true,
    });
    writeFileSync(join(dir, ledgerRecord), '{}');
    git('add', 'apps/web/input.txt', ledgerRecord);
    git('commit', '-qm', 'Synthetic frontend change and cost record');
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    writeFileSync(
      join(bin, 'gh'),
      `#!${process.execPath}\nif (process.env.PROOF_ERROR) { process.stderr.write(process.env.PROOF_ERROR); process.exit(1); } const data = JSON.parse(process.env.PROOF_FIXTURE); const key = process.argv[3].replace('repos/owner/repo/', ''); const value = data[key]; if (value === undefined) process.exit(1); if (process.env.PROOF_TERMINAL_GUARD && typeof value === 'string' && value.includes('\\x1b') && !process.argv.includes('--allow-escape-sequences')) { process.stderr.write('the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway'); process.exit(1); } process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value));\n`,
      { mode: 0o700 },
    );
    const output = join(dir, 'output');
    const summary = join(dir, 'summary');
    const invokeCli = (extraEnv = {}) =>
      spawnSync(
        process.execPath,
        [fileURLToPath(new URL('./ci-proof-reuse.mjs', import.meta.url))],
        {
          cwd: dir,
          encoding: 'utf8',
          env: {
            ...process.env,
            PATH: `${bin}:${process.env.PATH}`,
            GITHUB_REPOSITORY: 'owner/repo',
            GITHUB_EVENT_NAME: 'pull_request',
            GITHUB_RUN_ID: '99',
            GITHUB_OUTPUT: output,
            GITHUB_STEP_SUMMARY: summary,
            ImageOS: 'ubuntu24',
            ImageVersion: 'test-image',
            PROOF_FIXTURE: JSON.stringify(f.data),
            ...extraEnv,
          },
        },
      );
    const child = invokeCli();
    assert.equal(child.status, 0, child.stderr);
    assert.equal(
      readFileSync(output, 'utf8'),
      'reuse_all=false\nreuse_api=true\nproof_run=12\n',
    );
    assert.match(readFileSync(summary, 'utf8'), /actions\/runs\/12/);
    f.data['actions/jobs/2/logs'] +=
      '2026-10-17T09:00:03Z \x1b[36;1mnode scripts/ci-proof-reuse.mjs\x1b[0m\n';
    writeFileSync(output, '');
    const guardedLogs = invokeCli({ PROOF_TERMINAL_GUARD: 'true' });
    assert.equal(guardedLogs.status, 0, guardedLogs.stderr);
    assert.equal(
      readFileSync(output, 'utf8'),
      'reuse_all=false\nreuse_api=true\nproof_run=12\n',
      'current gh must allow captured colored logs without changing the proof',
    );
    assert.match(
      guardedLogs.stdout,
      /CI_PROOF_API_RETRY operation=job-logs reason=terminal-escapes/,
    );
    assert.equal(
      (guardedLogs.stdout + guardedLogs.stderr).includes('\x1b'),
      false,
    );
    writeFileSync(output, '');
    const failure = invokeCli({
      PROOF_ERROR:
        'gh: Forbidden (HTTP 403) token=synthetic-sensitive https://logs.invalid/?signature=synthetic-private',
    });
    assert.equal(failure.status, 0, failure.stderr);
    assert.match(
      failure.stderr,
      /CI_PROOF_API_FAILURE operation=workflow-runs category=http status=403/,
    );
    assert.doesNotMatch(
      failure.stdout + failure.stderr + readFileSync(summary, 'utf8'),
      /synthetic-sensitive|synthetic-private|logs\.invalid/,
    );
    assert.equal(
      readFileSync(output, 'utf8'),
      'reuse_all=false\nreuse_api=false\nproof_run=\n',
    );
    writeFileSync(
      join(dir, 'apps/web/package.json'),
      '{"name":"synthetic-web","version":"0.2.0"}',
    );
    git('add', 'apps/web/package.json');
    git('commit', '-qm', 'Synthetic manifest change');
    writeFileSync(output, '');
    const changedManifest = invokeCli();
    assert.equal(changedManifest.status, 0, changedManifest.stderr);
    assert.equal(
      readFileSync(output, 'utf8'),
      'reuse_all=false\nreuse_api=false\nproof_run=\n',
    );
    git('rm', '-q', 'apps/web/package.json');
    git('commit', '-qm', 'Synthetic missing install input');
    writeFileSync(output, '');
    const unknownInput = invokeCli();
    assert.equal(unknownInput.status, 0, unknownInput.stderr);
    assert.equal(
      readFileSync(output, 'utf8'),
      'reuse_all=false\nreuse_api=false\nproof_run=\n',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function apiReuseFixture() {
  const f = fixture();
  const apiRun = structuredClone(f.run);
  apiRun.id = 11;
  apiRun.head_sha = 'f'.repeat(40);
  const apiJobs = structuredClone(f.jobs);
  // Actual GitHub response: the job condition skips the entire matrix before
  // expansion, so a single unassigned parent replaces all API children.
  f.data['actions/runs/12/jobs?filter=latest&per_page=100'] = {
    total_count:
      f.jobs.filter((job) => !job.name.startsWith('api (')).length + 1,
    jobs: [
      ...f.jobs.filter((job) => !job.name.startsWith('api (')),
      {
        id: 99,
        name: 'api',
        status: 'completed',
        conclusion: 'skipped',
        runner_id: null,
        runner_name: null,
        steps: [],
      },
    ],
  };
  f.data['actions/jobs/2/logs'] +=
    '2026-10-17T09:00:03Z reuse_all=false\n2026-10-17T09:00:03Z reuse_api=true\n2026-10-17T09:00:03Z proof_run=11\n';
  f.data['actions/runs/11'] = apiRun;
  f.data['actions/runs/11/jobs?filter=latest&per_page=100'] = {
    total_count: apiJobs.length,
    jobs: apiJobs.map((j) => ({ ...j, id: j.id + 100 })),
  };
  const apiSha = 'e'.repeat(40);
  f.data['actions/jobs/102/logs'] =
    `2026-10-17T09:00:01Z CI_CHECKOUT=${apiSha}\n2026-10-17T09:00:02Z CI_ENVIRONMENT=${current.environment}\n`;
  f.data[`git/commits/${apiSha}`] = {
    sha: apiSha,
    tree: { sha: tree },
    parents: [{ sha }, { sha: apiRun.head_sha }],
  };
  return { ...f, apiSha };
}

test('main combines a PR frontend run with its directly verified full API source', async () => {
  const f = apiReuseFixture();
  assert.deepEqual(await chooseReuse({ ...options, api: f.api }), {
    all: true,
    api: true,
    source: 12,
    testedSha: sha,
    apiSource: 11,
  });
  f.data['actions/runs/11/jobs?filter=latest&per_page=100'].jobs[3].conclusion =
    'skipped';
  assert.deepEqual(
    await chooseReuse({ ...options, api: f.api }),
    noReuse,
    'a second level of reused API proof is rejected',
  );
});

for (const [label, alter] of [
  [
    'assigned API parent',
    (r) => {
      r.jobs.at(-1).runner_id = 1;
    },
  ],
  [
    'named API runner',
    (r) => {
      r.jobs.at(-1).runner_name = 'hosted';
    },
  ],
  [
    'executed API parent',
    (r) => {
      r.jobs.at(-1).steps = [{ conclusion: 'success' }];
    },
  ],
  [
    'unfinished API parent',
    (r) => {
      r.jobs.at(-1).status = 'queued';
    },
  ],
  [
    'unknown API assignment',
    (r) => {
      delete r.jobs.at(-1).runner_id;
    },
  ],
  [
    'failed frontend',
    (r) => {
      r.jobs.find((j) => j.name === 'browser (1)').conclusion = 'failure';
    },
  ],
  [
    'cancelled frontend',
    (r) => {
      r.jobs.find((j) => j.name === 'browser (1)').conclusion = 'cancelled';
    },
  ],
  [
    'unassigned frontend',
    (r) => {
      r.jobs.find((j) => j.name === 'browser (1)').runner_name = null;
    },
  ],
  [
    'unexecuted frontend',
    (r) => {
      r.jobs.find((j) => j.name === 'browser (1)').steps = [];
    },
  ],
  [
    'missing frontend',
    (r) => {
      r.jobs.splice(
        r.jobs.findIndex((j) => j.name === 'browser (1)'),
        1,
      );
      r.total_count = r.jobs.length;
    },
  ],
  [
    'duplicate frontend',
    (r) => {
      r.jobs.find((j) => j.name === 'browser (1)').name = 'checks';
    },
  ],
  [
    'extra unknown job',
    (r) => {
      r.jobs.push({
        name: 'unknown',
        conclusion: 'success',
        runner_name: 'hosted',
        steps: [{ conclusion: 'success' }],
      });
      r.total_count = r.jobs.length;
    },
  ],
]) {
  test(`composed proof rejects ${label}`, async () => {
    const f = apiReuseFixture();
    alter(f.data['actions/runs/12/jobs?filter=latest&per_page=100']);
    assert.deepEqual(await chooseReuse({ ...options, api: f.api }), noReuse);
  });
}

test('composed proof rejects a direct API source with different backend inputs', async () => {
  const f = apiReuseFixture();
  const otherTree = '9'.repeat(40);
  f.data[`git/commits/${f.apiSha}`].tree.sha = otherTree;
  f.data[treePath(otherTree)] = structuredClone(f.data[treePath(tree)]);
  f.data[treePath(otherTree)].tree.push({
    path: 'README.md',
    mode: '100644',
    type: 'blob',
    sha: '8'.repeat(40),
  });
  assert.deepEqual(await chooseReuse({ ...options, api: f.api }), noReuse);
});

test('composed proof accepts a direct API source with only a different cost record', async () => {
  const f = apiReuseFixture();
  const otherTree = '9'.repeat(40);
  f.data[`git/commits/${f.apiSha}`].tree.sha = otherTree;
  f.data[treePath(otherTree)] = structuredClone(f.data[treePath(tree)]);
  f.data[treePath(otherTree)].tree.push({
    path: ledgerRecord,
    mode: '100644',
    type: 'blob',
    sha: '8'.repeat(40),
  });
  assert.deepEqual(await chooseReuse({ ...options, api: f.api }), {
    all: true,
    api: true,
    source: 12,
    testedSha: sha,
    apiSource: 11,
  });
});

test('changed or unknown observed runner/toolchain always executes the suites', async () => {
  const f = fixture();
  for (const environment of [
    undefined,
    'ubuntu24/different-image/node24',
    'ubuntu24/20261010/different-node',
  ]) {
    assert.deepEqual(
      await chooseReuse({
        ...options,
        current: { ...current, environment },
        api: f.api,
      }),
      noReuse,
    );
  }
});
