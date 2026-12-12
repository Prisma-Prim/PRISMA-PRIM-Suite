import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Timings only decide placement. The live acceptance configuration owns both
// the spec convention and every project, including newly added journeys.
export function acceptanceShard({ config, web, index, count, weights }) {
  if (
    !config.projects.length ||
    !(config.testMatch instanceof RegExp) ||
    config.testMatch.global ||
    config.testMatch.sticky ||
    config.projects.some(
      (project) =>
        !project.name ||
        project.testMatch !== undefined ||
        project.testDir !== undefined,
    ) ||
    new Set(config.projects.map(({ name }) => name)).size !==
      config.projects.length
  )
    throw new Error('Unsupported acceptance project selection.');
  const root = resolve(web, config.testDir);
  const files = readdirSync(root, { recursive: true })
    .filter((file) => config.testMatch.test(join(root, file)))
    .sort();
  const values = Object.values(weights)
    .flatMap(Object.values)
    .sort((a, b) => a - b);
  if (
    !values.length ||
    values.some((value) => !Number.isSafeInteger(value) || value <= 0)
  )
    throw new Error('Invalid acceptance durations.');
  const fallback =
    (values[Math.floor((values.length - 1) / 2)] +
      values[Math.floor(values.length / 2)]) /
    2;
  // The global setup creates one database and synthetic clock. Give each
  // width its own set of runners so the widths never share mutable records.
  const perProject = count / config.projects.length;
  if (
    !Number.isInteger(index) ||
    !Number.isInteger(perProject) ||
    index < 1 ||
    index > count ||
    perProject > files.length
  )
    throw new Error('Invalid acceptance shard.');
  const project = config.projects[Math.floor((index - 1) / perProject)];
  const slot = (index - 1) % perProject;
  const groups = files.map((file) => ({
    file,
    duration: weights[project.name]?.[file] ?? fallback,
  }));
  // Longest first. A stable sort breaks equal times by path.
  const loads = Array(perProject).fill(0);
  const paths = [];
  for (const group of groups.sort((a, b) => b.duration - a.duration)) {
    const target = loads.indexOf(Math.min(...loads));
    loads[target] += group.duration;
    if (target === slot) paths.push(RegExp.escape(join(root, group.file)));
  }
  const matches = new RegExp('^(?:' + paths.join('|') + ')$', 'u');
  return {
    ...config,
    projects: config.projects.map((entry) => ({
      ...entry,
      testMatch: entry === project ? matches : /^$/u,
    })),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args.some((arg) => !/^[1-9]\d*$/u.test(arg))) {
    console.error('Usage: node scripts/run-ci-acceptance.mjs <index> <count>');
    process.exitCode = 1;
  } else {
    const web = new URL('../apps/web/', import.meta.url);
    const requireWeb = createRequire(new URL('package.json', web));
    const child = spawnSync(
      process.execPath,
      [
        requireWeb.resolve('@playwright/test/cli'),
        'test',
        '--config',
        'playwright.ci-acceptance.config.mjs',
      ],
      {
        cwd: web,
        env: {
          ...process.env,
          CI_ACCEPTANCE_INDEX: args[0],
          CI_ACCEPTANCE_COUNT: args[1],
        },
        stdio: 'inherit',
      },
    );
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
  }
}
