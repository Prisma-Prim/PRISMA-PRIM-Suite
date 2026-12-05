import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { acceptanceDemoEnvironment } from '../apps/web/e2e/acceptance-servers.mjs';

const web = new URL('../apps/web/', import.meta.url);
const requireWeb = createRequire(new URL('package.json', web));
// Match the longest observed lanes with shorter companions (run 47428399041).
const companionShards = [6, 5, 7, 8];
const jobCount = companionShards.length;

function run(command, args, { cwd, env }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: 'inherit' });
    child.once('error', reject);
    child.once('close', (status, signal) => {
      if (status === 0) resolve();
      else reject(new Error(`${command} exited with ${signal ?? status}`));
    });
  });
}

export function acceptancePair(shard, resultFile) {
  if (!Number.isInteger(shard) || shard < 1 || shard > jobCount)
    throw new Error('Expected an acceptance job index from 1 to 4.');
  if (!resultFile?.endsWith(`acceptance-${shard}.json`))
    throw new Error(`Missing acceptance-${shard}.json result path.`);

  return [shard, companionShards[shard - 1]].map((part, index) => ({
    shard: `${part}/${jobCount * 2}`,
    output: `test-results/acceptance/shard-${part}`,
    resultFile:
      index === 0
        ? resultFile
        : resultFile.replace(/\.json$/u, '-companion.json'),
    companion: String(index),
  }));
}

export async function verifyAcceptancePair(lanes, execute, load = readFile) {
  const results = await Promise.allSettled(
    lanes.map(async (lane) => {
      try {
        await execute(lane);
        const report = JSON.parse(await load(lane.resultFile, 'utf8'));
        if (
          !Array.isArray(report.suites) ||
          report.suites.length === 0 ||
          !Number.isInteger(report.stats?.expected) ||
          report.stats.expected === 0 ||
          report.stats.unexpected !== 0 ||
          report.stats.flaky !== 0
        )
          throw new Error('Expected a non-empty successful Playwright report.');
      } catch (error) {
        throw new Error(`Acceptance ${lane.shard}: ${error.message}`, {
          cause: error,
        });
      }
    }),
  );
  const failures = results.flatMap((result) =>
    result.status === 'rejected' ? [result.reason.message] : [],
  );
  if (failures.length) throw new Error(failures.join('\n'));
}

async function main() {
  const lanes = acceptancePair(
    Number(process.argv[2]),
    process.env.CI_TEST_RESULTS_FILE,
  );
  const buildOptions = {
    cwd: web,
    env: { ...process.env, ...acceptanceDemoEnvironment },
  };
  await run('pnpm', ['--filter', '@prisma-prim/api', 'build'], buildOptions);
  await run('pnpm', ['build', '--mode', 'local-demo'], buildOptions);
  const playwright = requireWeb.resolve('@playwright/test/cli');
  // Playwright writes transformed modules directly into its per-user cache.
  // Two independent processes can race while reading the same cold file.
  const cacheRoot = await mkdtemp(join(tmpdir(), 'prisma-acceptance-cache-'));
  try {
    await verifyAcceptancePair(lanes, (lane) =>
      run(
        process.execPath,
        [
          playwright,
          'test',
          '--config',
          'playwright.acceptance.config.ts',
          '--shard',
          lane.shard,
          '--output',
          lane.output,
        ],
        {
          cwd: web,
          env: {
            ...process.env,
            PRISMA_ACCEPTANCE_PREBUILT: '1',
            PRISMA_ACCEPTANCE_COMPANION: lane.companion,
            PWTEST_CACHE_DIR: join(cacheRoot, lane.companion),
            CI_TEST_RESULTS_FILE: lane.resultFile,
          },
        },
      ),
    );
  } finally {
    await rm(cacheRoot, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
