import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  inspectSensitiveReview,
  runSensitiveReview,
} from './verify-sensitive-review.mjs';

const head = 'a'.repeat(40);
const old = 'b'.repeat(40);
const pull = {
  head: { sha: head },
  base: { sha: old },
  state: 'open',
  user: { login: 'builder', type: 'User' },
  changed_files: 1,
  commits: 1,
};
const files = [{ filename: 'apps/api/src/certification/service.ts' }];
const commits = [{ sha: head, author: { login: 'pair-builder' } }];

function approval(overrides = {}) {
  return {
    id: 1,
    user: { login: 'independent', type: 'User' },
    commit_id: head,
    submitted_at: '2026-12-07T06:00:00Z',
    state: 'APPROVED',
    body: 'Independent verification evidence: Checked a synthetic certificate.',
    ...overrides,
  };
}

function check({
  metadata = pull,
  changed = files,
  authored = commits,
  reviews = [approval()],
  reviewerLogins = 'Independent, another',
} = {}) {
  return inspectSensitiveReview({
    number: 2,
    expectedHead: head,
    expectedBase: old,
    reviewerLogins,
    source: {
      pullRequest: async () =>
        typeof metadata === 'function' ? metadata() : metadata,
      files: async () => changed,
      commits: async () => authored,
      reviews: async () => reviews,
    },
  });
}

test('independent verified exact-head approval links the formal review', async () => {
  assert.deepEqual(await check(), {
    status: 'verified',
    reviewer: 'independent',
    reviewId: 1,
  });
});

test('ordinary, docs, and test-only changes need no additional review', async () => {
  for (const filename of [
    'README.md',
    'apps/api/src/certification/edge.test.ts',
    'apps/web/src/styles.css',
  ])
    assert.deepEqual(await check({ changed: [{ filename }] }), {
      status: 'not-applicable',
    });
});

test('both sides of a rename and a deleted migration count', async () => {
  for (const changed of [
    [{ filename: 'apps/web/src/clarity/agent-review/review-panel.tsx' }],
    [
      {
        filename: 'apps/api/src/moved.ts',
        previous_filename: 'apps/api/src/access/evaluation.ts',
        status: 'renamed',
      },
    ],
    [{ filename: 'apps/api/drizzle/001.sql', status: 'removed' }],
  ])
    assert.equal((await check({ changed })).status, 'verified');
});

test('no enrollment is distinct from an approval failure', async () => {
  assert.equal(
    (await check({ reviewerLogins: '' })).status,
    'reviewers-not-enrolled',
  );
  await assert.rejects(check({ reviewerLogins: '@independent' }), /invalid/);
});

test('does not count old, untrusted, unstructured, pending, comment or bot reviews', async () => {
  for (const review of [
    approval({ commit_id: old }),
    approval({ user: { login: 'guest', type: 'User' } }),
    approval({ body: 'LGTM' }),
    approval({ state: 'PENDING' }),
    approval({ state: 'COMMENTED' }),
    approval({ user: { login: 'independent', type: 'Bot' } }),
  ])
    assert.equal(
      (await check({ reviews: [review] })).status,
      'exact-head-review-missing',
    );
});

test('PR author, linked commit author and committer cannot certify their own change', async () => {
  for (const login of ['builder', 'pair-builder', 'pair-committer'])
    assert.equal(
      (
        await check({
          authored: [{ ...commits[0], committer: { login: 'PAIR-COMMITTER' } }],
          reviewerLogins: login,
          reviews: [approval({ user: { login, type: 'User' } })],
        })
      ).status,
      'exact-head-review-missing',
    );
});

test('latest decision wins; comments do not cancel outstanding negative reviews', async () => {
  const request = approval({ id: 2, state: 'CHANGES_REQUESTED' });
  assert.equal(
    (
      await check({
        reviews: [approval(), request, approval({ id: 3, state: 'COMMENTED' })],
      })
    ).status,
    'changes-requested',
  );
  assert.equal(
    (await check({ reviews: [approval({ id: 3 }), request] })).status,
    'verified',
  );
  assert.equal(
    (
      await check({
        reviews: [approval(), approval({ id: 2, state: 'DISMISSED' })],
      })
    ).status,
    'exact-head-review-missing',
  );
  assert.equal(
    (
      await check({
        reviews: [
          approval(),
          approval({
            id: 2,
            state: 'CHANGES_REQUESTED',
            user: { login: 'another', type: 'User' },
          }),
        ],
      })
    ).status,
    'changes-requested',
  );
});

test('fails closed for stale changes or incomplete GitHub inventory', async () => {
  let calls = 0;
  await assert.rejects(
    check({
      metadata: () => (calls++ === 0 ? pull : { ...pull, head: { sha: old } }),
    }),
    /match the CI head/,
  );
  await assert.rejects(
    check({ changed: [] }),
    /complete pull request inventory/,
  );
  await assert.rejects(
    check({ authored: [] }),
    /complete pull request inventory/,
  );
  await assert.rejects(
    check({ authored: [{ sha: old }] }),
    /include the CI head/,
  );
  await assert.rejects(
    check({ changed: [{ ...files[0], status: 'renamed' }] }),
    /incomplete changed-file/,
  );
});

test('base movement makes even early scope or enrollment results unverified', async () => {
  const changedBase = { ...pull, base: { sha: 'c'.repeat(40) } };
  await assert.rejects(
    check({ metadata: changedBase }),
    /does not match the CI base/,
  );
  for (const input of [
    { changed: [{ filename: 'README.md' }] },
    { reviewerLogins: '' },
    {},
  ]) {
    let calls = 0;
    await assert.rejects(
      check({
        ...input,
        metadata: () => (calls++ === 0 ? pull : changedBase),
      }),
      /does not match the CI base/,
    );
  }
  let calls = 0;
  await assert.rejects(
    check({
      metadata: () => (calls++ < 2 ? pull : changedBase),
    }),
    /does not match the CI base/,
  );
});

test('controlled REST fixture exercises observe, enforce, errors, and scope', async () => {
  const answers = new Map([
    ['/pulls/2', pull],
    ['/pulls/2/files', files],
    ['/pulls/2/reviews', []],
    ['/pulls/2/commits', commits],
  ]);
  const observe = {
    GITHUB_EVENT_NAME: 'pull_request',
    GITHUB_REPOSITORY: 'prisma/test-repo',
    GH_TOKEN: 'fixture-only',
    PULL_REQUEST_NUMBER: '2',
    PULL_REQUEST_HEAD: head,
    PULL_REQUEST_BASE: old,
    SENSITIVE_PR_REVIEWERS: 'independent',
    GITHUB_STEP_SUMMARY: 'summary fixture',
  };
  const notices = [];
  const summaries = [];
  async function run(env) {
    return runSensitiveReview({
      env,
      log: (msg) => notices.push(msg),
      summary: async (path, msg) => summaries.push([path, msg]),
      fetch: async (url) => {
        const path = new URL(url).pathname.replace(
          '/repos/prisma/test-repo',
          '',
        );
        const result = answers.get(path);
        assert.notEqual(result, undefined);
        return result instanceof Error
          ? { status: 503, ok: false }
          : { ok: true, json: async () => result };
      },
    });
  }
  const enforce = { ...observe, SENSITIVE_PR_REVIEW_MODE: 'enforce' };

  assert.equal(await run(observe), 0);
  assert.match(notices.at(-1), /exact-head-review-missing \(observe\)/);
  assert.match(summaries.at(-1)[1], new RegExp(head));
  assert.equal(await run(enforce), 1);
  assert.match(notices.at(-1), /exact-head-review-missing \(enforce\)/);

  answers.set('/pulls/2/reviews', [approval()]);
  assert.equal(await run(enforce), 0);
  assert.match(notices.at(-1), /#pullrequestreview-1/u);
  answers.set('/pulls/2/reviews', new Error('unavailable'));
  assert.equal(await run(enforce), 1);
  assert.equal(await run(observe), 0);
  assert.match(notices.at(-1), /unverified.*HTTP 503/);

  answers.set('/pulls/2/files', [{ filename: 'README.md' }]);
  assert.equal(await run(enforce), 0);
  assert.match(notices.at(-1), /not-applicable/);
  answers.set('/pulls/2', { ...pull, base: { sha: 'c'.repeat(40) } });
  assert.equal(await run(observe), 0);
  assert.match(notices.at(-1), /unverified.*does not match the CI base/);
  assert.equal(await run(enforce), 1);
  assert.equal(await run({ GITHUB_EVENT_NAME: 'merge_group' }), 0);
});

test(
  'quality runs the base verifier against the recorded merge parent',
  { skip: process.platform === 'win32' },
  async (t) => {
    const workflow = (
      await readFile(
        new URL('../.github/workflows/ci.yml', import.meta.url),
        'utf8',
      )
    ).replaceAll('\r\n', '\n');
    const step = workflow
      .split(
        '      - name: Verify independent review of sensitive changes\n',
      )[1]
      ?.split('\n      - name: ')[0];
    assert.ok(step);
    const command = step
      .split('        run: |\n')[1]
      .split('\n')
      .map((line) => line.replace(/^ {10}/u, ''))
      .join('\n');
    const cwd = await mkdtemp(join(tmpdir(), 'sensitive-review-test-'));
    t.after(() => rm(cwd, { force: true, recursive: true }));
    const env = {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.invalid',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      RUNNER_TEMP: cwd,
      GITHUB_STEP_SUMMARY: join(cwd, 'summary'),
      SENSITIVE_PR_REVIEW_MODE: 'enforce',
    };
    function git(...args) {
      const result = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      return result.stdout.trim();
    }

    await mkdir(join(cwd, 'scripts'));
    const verifier = join(cwd, 'scripts', 'verify-sensitive-review.mjs');
    git('init', '-b', 'main');
    git('commit', '--allow-empty', '-m', 'before verifier');
    const bootstrapBase = git('rev-parse', 'HEAD');
    await writeFile(verifier, "console.log('base verifier');\n");
    git('add', 'scripts');
    git('commit', '-m', 'base verifier');
    const baseSha = git('rev-parse', 'HEAD');
    git('checkout', '-b', 'candidate');
    await writeFile(verifier, "console.log('candidate verifier');\n");
    git('commit', '-am', 'candidate verifier');
    const headSha = git('rev-parse', 'HEAD');
    git('checkout', 'main');
    git('merge', '--no-ff', 'candidate', '-m', 'synthetic merge ref');

    function run(sha, mode = 'enforce', base = baseSha) {
      return spawnSync('bash', ['-e', '-o', 'pipefail', '-c', command], {
        cwd,
        env: {
          ...env,
          PULL_REQUEST_HEAD: sha,
          PULL_REQUEST_BASE: base,
          SENSITIVE_PR_REVIEW_MODE: mode,
        },
        encoding: 'utf8',
      });
    }

    const verified = run(headSha);
    assert.equal(verified.status, 0, verified.stderr);
    assert.match(verified.stdout, /^base verifier$/m);
    assert.doesNotMatch(verified.stdout, /candidate verifier/);
    const stale = run(old);
    assert.equal(stale.status, 1, stale.stderr);
    assert.match(stale.stdout, /does not match the PR head/);
    assert.equal(run(old, 'observe').status, 0);
    const wrongBase = run(headSha, 'enforce', bootstrapBase);
    assert.equal(wrongBase.status, 1, wrongBase.stderr);
    assert.match(wrongBase.stdout, /does not match the PR base/);
    assert.equal(run(headSha, 'observe', bootstrapBase).status, 0);

    git('checkout', '--detach', bootstrapBase);
    git('merge', '--no-ff', 'candidate', '-m', 'initial gate rollout');
    const bootstrap = run(headSha, 'observe', bootstrapBase);
    assert.equal(bootstrap.status, 0, bootstrap.stderr);
    assert.match(bootstrap.stdout, /bootstrap; verifier not yet on the base/);
    assert.equal(run(headSha, 'enforce', bootstrapBase).status, 1);
  },
);
