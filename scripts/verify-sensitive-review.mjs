import { appendFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// A positive inventory of the native business paths where mistakes have
// durable consequences. Use both sides of a rename and include deletions.
const sensitivePaths = [
  /^apps\/api\/drizzle\//u,
  /^apps\/api\/src\/(?:access|identity|accountability|audit-agent-mcp|audit-assistance|certification|documents|dossier-harness|payment)\//u,
  /^apps\/web\/src\/(?:certification|clarity\/(?:certification|agent-review))\//u,
  /^(?:\.github\/workflows\/ci\.yml|scripts\/verify-sensitive-review\.mjs)$/u,
];
const evidence = /^Independent verification evidence: \S[^\r\n]*$/mu;
const decisiveStates = new Set(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED']);
const loginPattern = /^[a-z0-9][a-z0-9-]{0,38}$/u;
const shaPattern = /^[a-f0-9]{40}$/u;

export function isSensitiveReviewPath(path) {
  // A test's presence is not a sensitive product change.
  return (
    !/\.(?:test|spec|fixture)\.[^/]+$/u.test(path) &&
    sensitivePaths.some((pattern) => pattern.test(path))
  );
}

function checkedLogin(value) {
  const lower = typeof value === 'string' ? value.toLowerCase() : '';
  return loginPattern.test(lower) ? lower : null;
}

function allowedReviewers(raw) {
  const names = raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (names.some((name) => !checkedLogin(name)))
    throw new Error('SENSITIVE_PR_REVIEWERS contains an invalid GitHub login.');
  return new Set(names.map(checkedLogin));
}

function matchingRevision(pull, expectedHead, expectedBase) {
  if (
    pull?.head?.sha !== expectedHead ||
    pull.state !== 'open' ||
    !checkedLogin(pull.user?.login)
  )
    throw new Error('Current open pull request does not match the CI head.');
  if (pull.base?.sha !== expectedBase)
    throw new Error('Current pull request base does not match the CI base.');
}

function matchingInventory(current, initial) {
  if (
    checkedLogin(current.user.login) !== checkedLogin(initial.user.login) ||
    current.changed_files !== initial.changed_files ||
    current.commits !== initial.commits
  )
    throw new Error(
      'Pull request scope changed during verification; rerun CI.',
    );
}

function counted(items, count, ceiling) {
  if (
    !Number.isSafeInteger(count) ||
    count < 0 ||
    count > ceiling ||
    items.length !== count
  )
    throw new Error('GitHub did not return a complete pull request inventory.');
  return items;
}

function selectReviews(reviews, head, allowlist, builders) {
  const verdicts = new Map();
  for (const review of reviews) {
    const reviewer = checkedLogin(review.user?.login);
    if (
      review.commit_id !== head ||
      review.user?.type !== 'User' ||
      !reviewer ||
      !allowlist.has(reviewer) ||
      builders.has(reviewer) ||
      !decisiveStates.has(review.state)
    )
      continue;
    const time = Date.parse(review.submitted_at ?? '');
    if (
      !Number.isSafeInteger(review.id) ||
      review.id < 1 ||
      !Number.isFinite(time)
    )
      throw new Error('GitHub returned an invalid submitted review.');
    const previous = verdicts.get(reviewer);
    if (
      !previous ||
      time > previous.time ||
      (time === previous.time && review.id > previous.review.id)
    )
      verdicts.set(reviewer, { reviewer, review, time });
  }
  return [...verdicts.values()];
}

export async function inspectSensitiveReview({
  source,
  number,
  expectedHead,
  expectedBase,
  reviewerLogins,
}) {
  if (!shaPattern.test(expectedHead))
    throw new Error('Expected the full CI pull-request head SHA.');
  if (!shaPattern.test(expectedBase))
    throw new Error('Expected the full CI pull-request base SHA.');
  const pull = await source.pullRequest(number);
  matchingRevision(pull, expectedHead, expectedBase);
  async function recheck() {
    const current = await source.pullRequest(number);
    matchingRevision(current, expectedHead, expectedBase);
    matchingInventory(current, pull);
  }
  const files = counted(await source.files(number), pull.changed_files, 3000);
  if (
    files.some(
      (file) =>
        typeof file.filename !== 'string' ||
        (file.status === 'renamed' &&
          typeof file.previous_filename !== 'string'),
    )
  )
    throw new Error('GitHub returned an incomplete changed-file entry.');
  const sensitive = files.some(
    ({ filename, previous_filename }) =>
      isSensitiveReviewPath(filename) ||
      (typeof previous_filename === 'string' &&
        isSensitiveReviewPath(previous_filename)),
  );
  await recheck();
  if (!sensitive) return { status: 'not-applicable' };

  const allowlist = allowedReviewers(reviewerLogins);
  if (!allowlist.size) return { status: 'reviewers-not-enrolled' };

  const [inventory, reviews] = await Promise.all([
    source.commits(number),
    source.reviews(number),
  ]);
  const commits = counted(inventory, pull.commits, 250);
  if (!commits.some(({ sha }) => sha === expectedHead))
    throw new Error(
      'GitHub did not include the CI head in the commit inventory.',
    );
  const builders = new Set([checkedLogin(pull.user.login)]);
  for (const commit of commits)
    for (const actor of [commit.author, commit.committer]) {
      const login = checkedLogin(actor?.login);
      if (login) builders.add(login);
    }
  await recheck();

  const verdicts = selectReviews(reviews, expectedHead, allowlist, builders);
  if (verdicts.some(({ review }) => review.state === 'CHANGES_REQUESTED'))
    return { status: 'changes-requested' };
  const pass = verdicts.find(
    ({ review }) =>
      review.state === 'APPROVED' && evidence.test(review.body ?? ''),
  );
  return pass
    ? { status: 'verified', reviewer: pass.reviewer, reviewId: pass.review.id }
    : { status: 'exact-head-review-missing' };
}

/** Read-only API calls. Stop rather than treating a truncated list as proof. */
export function reviewSource({ fetch, token, repository, apiUrl }) {
  async function request(route) {
    const response = await fetch(`${apiUrl}/repos/${repository}/${route}`, {
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'user-agent': 'prisma-sensitive-review-check',
        'x-github-api-version': '2022-11-28',
      },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok)
      throw new Error(
        `GitHub answered HTTP ${response.status} for review metadata.`,
      );
    return response.json();
  }

  async function list(route, limit) {
    const items = [];
    for (let page = 1; page <= limit; page += 1) {
      const batch = await request(`${route}?per_page=100&page=${page}`);
      if (!Array.isArray(batch))
        throw new Error('GitHub returned invalid review metadata.');
      items.push(...batch);
      if (batch.length < 100) return items;
    }
    throw new Error('GitHub review metadata exceeded the pagination limit.');
  }

  return {
    pullRequest: (number) => request(`pulls/${number}`),
    files: (number) => list(`pulls/${number}/files`, 30),
    commits: (number) => list(`pulls/${number}/commits`, 3),
    reviews: (number) => list(`pulls/${number}/reviews`, 20),
  };
}

export async function runSensitiveReview({
  env,
  fetch,
  log = console.log,
  summary = appendFile,
}) {
  if (env.GITHUB_EVENT_NAME !== 'pull_request') return 0;
  const mode = env.SENSITIVE_PR_REVIEW_MODE || 'observe';
  const enforcing = mode === 'enforce';
  const validMode = enforcing || mode === 'observe';
  let verdict;
  try {
    if (!validMode)
      throw new Error('SENSITIVE_PR_REVIEW_MODE must be observe or enforce.');
    if (
      !/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/iu.test(env.GITHUB_REPOSITORY ?? '') ||
      !/^[1-9][0-9]*$/u.test(env.PULL_REQUEST_NUMBER ?? '') ||
      !env.GH_TOKEN
    )
      throw new Error('Missing GitHub review check inputs.');
    verdict = await inspectSensitiveReview({
      source: reviewSource({
        fetch,
        token: env.GH_TOKEN,
        repository: env.GITHUB_REPOSITORY,
        apiUrl: env.GITHUB_API_URL ?? 'https://api.github.com',
      }),
      number: env.PULL_REQUEST_NUMBER,
      expectedHead: env.PULL_REQUEST_HEAD,
      expectedBase: env.PULL_REQUEST_BASE,
      reviewerLogins: env.SENSITIVE_PR_REVIEWERS ?? '',
    });
  } catch (error) {
    verdict = { status: 'unverified', reason: error.message };
  }
  const head = shaPattern.test(env.PULL_REQUEST_HEAD ?? '')
    ? env.PULL_REQUEST_HEAD
    : 'unavailable';
  const base = shaPattern.test(env.PULL_REQUEST_BASE ?? '')
    ? env.PULL_REQUEST_BASE
    : 'unavailable';
  const proof =
    verdict.status === 'verified'
      ? ` @${verdict.reviewer}: https://github.com/${env.GITHUB_REPOSITORY}/pull/${env.PULL_REQUEST_NUMBER}#pullrequestreview-${verdict.reviewId}`
      : '';
  const message = `Sensitive PR review: ${verdict.status} (${validMode ? mode : 'invalid configuration'}), head ${head}, base ${base}.${proof}${verdict.reason ? ` ${verdict.reason}` : ''}`;
  log(message);
  if (env.GITHUB_STEP_SUMMARY)
    await summary(env.GITHUB_STEP_SUMMARY, `${message}\n\n`);
  return !validMode ||
    (enforcing && !['verified', 'not-applicable'].includes(verdict.status))
    ? 1
    : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await runSensitiveReview({
    env: process.env,
    fetch: globalThis.fetch,
  });
}
