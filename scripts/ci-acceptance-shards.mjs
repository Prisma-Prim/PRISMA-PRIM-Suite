import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const testDirectory = 'apps/web/e2e';
const acceptanceFile = /\.acceptance\.spec\.ts$/u;
const playwright = ['--filter', '@prisma-prim/web', 'test:browser:acceptance'];

export function planAcceptanceShards(files, count, weights) {
  if (!Number.isInteger(count) || count < 1 || count > files.length)
    throw new Error('The acceptance plan would contain an empty shard.');
  if (new Set(files).size !== files.length)
    throw new Error('The acceptance file list contains duplicates.');

  const measured = Object.values(weights).sort((left, right) => left - right);
  if (measured.some((seconds) => !Number.isFinite(seconds) || seconds <= 0))
    throw new Error('Acceptance weights must be positive durations.');
  const fallback = measured[Math.floor(measured.length / 2)] ?? 1;
  const seconds = (file) =>
    Object.hasOwn(weights, file) ? weights[file] : fallback;
  const ordered = [...files].sort(
    (left, right) => seconds(right) - seconds(left) || (left < right ? -1 : 1),
  );
  const bins = Array.from({ length: count }, () => ({ files: [], seconds: 0 }));
  for (const file of ordered) {
    const shortest = bins.reduce((first, bin) =>
      bin.seconds < first.seconds ? bin : first,
    );
    shortest.files.push(file);
    shortest.seconds += seconds(file);
  }
  return bins.map((bin) => bin.files);
}

export function acceptanceFileFilter(file) {
  return `(?:^|/)e2e/${RegExp.escape(file)}$`;
}

function* identities(suite) {
  for (const spec of suite.specs ?? []) {
    for (const task of spec.tests ?? []) {
      if (!spec.file || !spec.id || !task.projectName)
        throw new Error(
          'Invalid Playwright test identity in the acceptance report.',
        );
      yield {
        file: spec.file,
        key: JSON.stringify([spec.file, spec.id, task.projectName]),
      };
    }
  }
  for (const child of suite.suites ?? []) yield* identities(child);
}

function acceptanceTests(report) {
  if (!Array.isArray(report.suites) || report.errors?.length !== 0)
    throw new Error('The Playwright acceptance report is incomplete.');
  const tests = [...identities(report)];
  if (tests.length === 0)
    throw new Error('The Playwright acceptance report contains no results.');
  if (new Set(tests.map((task) => task.key)).size !== tests.length)
    throw new Error(
      'The Playwright acceptance report contains duplicate tests.',
    );
  return tests;
}

export function verifyAcceptanceInventory(listed, executed, files) {
  const selected = new Set(files);
  const expected = acceptanceTests(listed).filter((task) =>
    selected.has(task.file),
  );
  const covered = new Set(expected.map((task) => task.file));
  if (covered.size !== selected.size)
    throw new Error('An assigned acceptance file has no listed tests.');
  const resultKeys = new Set(acceptanceTests(executed).map((task) => task.key));
  if (
    resultKeys.size !== expected.length ||
    expected.some((task) => !resultKeys.has(task.key))
  )
    throw new Error(
      'The executed acceptance test inventory differs from the shard plan.',
    );
  return expected.length;
}

export async function verifyAcceptanceReports(directory, count) {
  const seen = new Set();
  for (let shard = 1; shard <= count; shard += 1) {
    const file = join(directory, `acceptance-${shard}.json`);
    const report = JSON.parse(await readFile(file, 'utf8'));
    for (const { key } of acceptanceTests(report)) {
      if (seen.has(key))
        throw new Error(
          'The acceptance reports contain duplicate tests across shards.',
        );
      seen.add(key);
    }
  }
  return seen.size;
}

async function runShard(part) {
  const match = /^(\d+)\/(\d+)$/u.exec(part);
  if (!match || Number(match[1]) < 1 || Number(match[1]) > Number(match[2]))
    throw new Error(
      'Expected an acceptance shard number in the form index/total.',
    );
  const reportPath = process.env.CI_TEST_RESULTS_FILE;
  if (!reportPath || existsSync(reportPath))
    throw new Error('Expected a fresh CI_TEST_RESULTS_FILE path.');

  const tracked = execFileSync('git', ['ls-files', '-z', '--', testDirectory], {
    encoding: 'utf8',
  });
  const prefix = testDirectory.length + 1;
  const files = tracked
    .split('\0')
    .filter((file) => acceptanceFile.test(file))
    .map((file) => file.slice(prefix));
  // Median per-file test time across complete runs 46204913481, 46204747005
  // and 46202329584, summed over both viewport projects in each run.
  const weights = JSON.parse(
    await readFile(
      new URL('./ci-acceptance-seconds.json', import.meta.url),
      'utf8',
    ),
  );
  const plan = planAcceptanceShards(files, Number(match[2]), weights);
  const selected = plan[Number(match[1]) - 1];
  const result = spawnSync(
    'pnpm',
    [...playwright, ...selected.map(acceptanceFileFilter)],
    { stdio: 'inherit' },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) return result.status ?? 1;

  // A run builds the API before loading specs. Check the full discovery
  // afterward so --list can resolve the compiled test support on a fresh runner.
  const discovery = execFileSync(
    'pnpm',
    ['--silent', ...playwright, '--list', '--reporter=json'],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  const listed = JSON.parse(discovery);
  const discoveredFiles = new Set(
    acceptanceTests(listed).map((task) => task.file),
  );
  if (
    discoveredFiles.size !== files.length ||
    !files.every((file) => discoveredFiles.has(file))
  )
    throw new Error(
      'The tracked acceptance files differ from unfiltered Playwright discovery.',
    );
  const executed = JSON.parse(await readFile(reportPath, 'utf8'));
  const count = verifyAcceptanceInventory(listed, executed, selected);
  console.log(`Verified ${count} acceptance tests in shard ${part}.`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , command, directory, count] = process.argv;
  try {
    if (command === 'verify-reports') {
      if (!directory || !/^[1-9]\d*$/u.test(count))
        throw new Error('Expected a directory and a positive shard count.');
      const total = await verifyAcceptanceReports(directory, Number(count));
      console.log(
        `Verified ${total} acceptance results across ${count} shards.`,
      );
    } else {
      process.exitCode = await runShard(command ?? '');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
