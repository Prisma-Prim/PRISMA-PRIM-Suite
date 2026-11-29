import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

// Refuses the return of the retired Prisme & lumière interface (#1528, #1548)
// to the web app: its paths, components, classes and custom-property
// prefixes, copy keys, fibre assets and the Three.js dependency. Builtins
// only, so the required `quality` job runs it right after checkout.

const USAGE = `Usage: node scripts/verify-retired-interface.mjs [--root <dir>]

Fails when a trace of the retired Prisme & lumière interface is back under
<root>/apps/web: a file or folder name, a text line, or a Three.js dependency
of apps/web/package.json. <root> defaults to the repository root.

Rules:
  retired-name        "prisme" or "lumière", in any case: the Prisme folders
                      and files, .prisme-shell classes, --prisme-* custom
                      properties, prismeCopy and usePrismeCopy copy keys
  retired-module      the old shell, fibre motion, floating language selector
                      and interface preference modules
  retired-identifier  ApplicationShell, FiberMotion, InterfaceLocaleSelect,
                      InterfacePreferenceProvider, useInterfacePreference
  retired-asset       the fibre wave images and the Three.js licence notice
  three-import        an import or require of three or three/examples
  three-dependency    three or @types/three in apps/web/package.json

Exit codes: 0 when nothing is found, 1 with one line per finding, 2 for an
invalid argument or a missing apps/web folder.`;

const defaultRoot = fileURLToPath(new URL('..', import.meta.url));

/** Generated or installed folders, never authored web app source. */
export const skippedDirectories = new Set([
  'node_modules',
  'dist',
  'test-results',
  'playwright-report',
  'blob-report',
  'coverage',
  '.vite',
  '.turbo',
]);

/** Files whose lines are read; any other file is checked by name only. */
export const textExtensions = new Set([
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.css',
  '.html',
  '.json',
  '.md',
  '.svg',
  '.txt',
  '.yml',
  '.yaml',
]);

const retiredName = /prisme|lumi(?:e|è|è)re/giu;
const retiredModule =
  /application-shell|fiber-motion|fiber-renderer|fiber-shaders|interface-preference/gu;
const retiredAsset = /wave-(?:light|dark)-(?:desktop|mobile)|three-LICENSE/giu;

/** Rules matched against the name of every file and folder. */
export const pathRules = [
  { id: 'retired-name', pattern: retiredName },
  {
    id: 'retired-module',
    pattern:
      /ApplicationShell|application-shell|FiberMotion|fiber-motion|fiber-renderer|fiber-shaders|InterfaceLocaleSelect|interface-preference|InterfacePreferenceProvider/gu,
  },
  { id: 'retired-asset', pattern: retiredAsset },
];

/** Rules matched against every line of a text file. */
export const contentRules = [
  { id: 'retired-name', pattern: retiredName },
  { id: 'retired-module', pattern: retiredModule },
  {
    id: 'retired-identifier',
    pattern:
      /\b(?:ApplicationShell|FiberMotion|InterfaceLocaleSelect|InterfacePreferenceProvider|useInterfacePreference)\b/gu,
  },
  { id: 'retired-asset', pattern: retiredAsset },
  {
    id: 'three-import',
    pattern:
      /\bfrom\s*['"]three(?:\/[^'"]*)?['"]|\bimport\s*['"]three(?:\/[^'"]*)?['"]|\b(?:import|require)\s*\(\s*['"]three(?:\/[^'"]*)?['"]\s*\)|\bthree\/examples\b/gu,
  },
];

const dependencyFields = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
];
const retiredPackages = ['three', '@types/three'];

// The one exception: links to the ADR that records the decision
// (docs/adr/0011-clarity-interface-replaces-the-previous-design.md). Web app READMEs
// cite it, and its file name holds the retired name.
const decisionRecordLink = /adr\/0011-[a-z0-9-]+\.md/gu;

function matches(pattern, text) {
  return [...text.matchAll(new RegExp(pattern.source, pattern.flags))].map(
    (match) => match[0],
  );
}

function byName(left, right) {
  if (left.name < right.name) return -1;
  return left.name > right.name ? 1 : 0;
}

async function walk(directory, relativeDirectory, visit) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries.sort(byName)) {
    const relativePath = `${relativeDirectory}/${entry.name}`;
    if (entry.isDirectory() && skippedDirectories.has(entry.name)) continue;
    await visit(entry, join(directory, entry.name), relativePath);
    if (entry.isDirectory())
      await walk(join(directory, entry.name), relativePath, visit);
  }
}

function contentFindings(path, text) {
  const findings = [];
  const lines = text.split(/\r?\n/u);
  for (const [index, line] of lines.entries()) {
    const checked = line.replace(decisionRecordLink, '');
    for (const rule of contentRules)
      for (const match of matches(rule.pattern, checked))
        findings.push({ path, line: index + 1, rule: rule.id, match });
  }
  return findings;
}

function dependencyFindings(path, text) {
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    throw new Error(`Cannot read ${path} as JSON.`);
  }
  const findings = [];
  for (const field of dependencyFields) {
    const declared = manifest?.[field];
    if (declared === null || typeof declared !== 'object') continue;
    for (const name of retiredPackages)
      if (Object.hasOwn(declared, name))
        findings.push({
          path,
          rule: 'three-dependency',
          match: `${field}.${name}`,
        });
  }
  return findings;
}

/**
 * Every retired Prisme & lumière trace under `<root>/apps/web`, in walking
 * order: `{ path, line?, rule, match }`, where `path` is relative to `root`
 * and `line` is absent for a file or folder name and a dependency.
 */
export async function findRetiredInterfaceTraces({ root }) {
  const webDirectory = join(root, 'apps', 'web');
  let web;
  try {
    web = await stat(webDirectory);
  } catch {
    web = undefined;
  }
  if (!web?.isDirectory())
    throw new Error(`Cannot check: ${webDirectory} is not a directory.`);

  const findings = [];
  await walk(webDirectory, 'apps/web', async (entry, absolutePath, path) => {
    for (const rule of pathRules)
      for (const match of matches(rule.pattern, entry.name))
        findings.push({ path, rule: rule.id, match });
    if (!entry.isFile()) return;
    if (!textExtensions.has(extname(entry.name).toLowerCase())) return;
    const text = await readFile(absolutePath, 'utf8');
    findings.push(...contentFindings(path, text));
    if (path === 'apps/web/package.json')
      findings.push(...dependencyFindings(path, text));
  });
  return findings;
}

/** One finding as one output line. */
export function formatFinding({ path, line, rule, match }) {
  return line === undefined
    ? `${path}: ${rule}: ${match}`
    : `${path}:${line}: ${rule}: ${match}`;
}

export async function main(
  argv = process.argv.slice(2),
  { stdout = process.stdout, stderr = process.stderr } = {},
) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        root: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch (error) {
    stderr.write(`${error.message}\n${USAGE}\n`);
    return 2;
  }
  if (values.help) {
    stdout.write(`${USAGE}\n`);
    return 0;
  }

  let findings;
  try {
    findings = await findRetiredInterfaceTraces({
      root: resolve(values.root ?? defaultRoot),
    });
  } catch (error) {
    stderr.write(`${error.message}\n`);
    return 2;
  }
  if (findings.length === 0) {
    stdout.write('No retired Prisme & lumière trace under apps/web.\n');
    return 0;
  }
  for (const finding of findings) stderr.write(`${formatFinding(finding)}\n`);
  stderr.write(
    `${findings.length} retired Prisme & lumière trace(s) under apps/web. ` +
      'The interface was retired by #1548; see ' +
      'docs/agents/review-rule-enforcement.md.\n',
  );
  return 1;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = await main();
}
