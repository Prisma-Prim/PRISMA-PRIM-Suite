import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  findRetiredInterfaceTraces,
  formatFinding,
} from './verify-retired-interface.mjs';

const check = fileURLToPath(
  new URL('./verify-retired-interface.mjs', import.meta.url),
);

const cleanManifest = JSON.stringify(
  {
    name: '@prisma-prim/web',
    dependencies: { react: '19.2.8', 'lucide-react': '0.468.0' },
    devDependencies: { vitest: '4.1.10' },
  },
  null,
  2,
);

// A switched web app: Clarity only, with the files every check reads.
const cleanFiles = {
  'apps/web/package.json': cleanManifest,
  'apps/web/index.html': '<!doctype html><title>PRISMA-PRIM</title>\n',
  'apps/web/src/App.tsx':
    "import { ClarityFrame } from './clarity/ClarityFrame';\nexport const App = () => ClarityFrame;\n",
  'apps/web/src/clarity/clarity-tokens.css':
    '.clarity-frame {\n  --clarity-ink: #1d2433;\n}\n',
  'apps/web/public/clarity/fonts/dm-sans.ttf': 'binary font bytes',
};

async function webApp(t, files = {}) {
  const root = await mkdtemp(join(tmpdir(), 'retired-interface-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [path, content] of Object.entries({ ...cleanFiles, ...files })) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return root;
}

async function findingLines(root) {
  return (await findRetiredInterfaceTraces({ root })).map(formatFinding);
}

function runCheck(...args) {
  return spawnSync(process.execPath, [check, ...args], { encoding: 'utf8' });
}

test('passes on a switched web app with Clarity only', async (t) => {
  const root = await webApp(t);
  assert.deepEqual(await findingLines(root), []);
});

test('fails on a reintroduced Prisme file by its folder and file names', async (t) => {
  const root = await webApp(t, {
    'apps/web/src/production-shell/prisme/PrismeOverview.tsx':
      'export function Overview() {\n  return null;\n}\n',
  });
  assert.deepEqual(await findingLines(root), [
    'apps/web/src/production-shell/prisme: retired-name: prisme',
    'apps/web/src/production-shell/prisme/PrismeOverview.tsx: retired-name: Prisme',
  ]);
});

test('fails on a Prisme class prefix and custom-property prefix in CSS', async (t) => {
  const root = await webApp(t, {
    'apps/web/src/client/client-directory.css':
      '.prisme-shell .client-workspace {\n  color: var(--prisme-ink);\n}\n',
  });
  assert.deepEqual(await findingLines(root), [
    'apps/web/src/client/client-directory.css:1: retired-name: prisme',
    'apps/web/src/client/client-directory.css:2: retired-name: prisme',
  ]);
});

test('fails on a Prisme copy key', async (t) => {
  const root = await webApp(t, {
    'apps/web/src/Sections.tsx':
      'const copy = usePrismeCopy();\nexport const label = copy.sections.clients.label;\n',
  });
  assert.deepEqual(await findingLines(root), [
    'apps/web/src/Sections.tsx:1: retired-name: Prisme',
  ]);
});

test('fails on a fibre wave asset and the Three.js licence notice', async (t) => {
  const root = await webApp(t, {
    'apps/web/public/prisme/wave-light-desktop.png': 'binary image bytes',
    'apps/web/public/assets/three-LICENSE.txt': 'MIT\n',
  });
  assert.deepEqual(await findingLines(root), [
    'apps/web/public/assets/three-LICENSE.txt: retired-asset: three-LICENSE',
    'apps/web/public/prisme: retired-name: prisme',
    'apps/web/public/prisme/wave-light-desktop.png: retired-asset: wave-light-desktop',
  ]);
});

test('fails on a Three.js dependency in the web app manifest', async (t) => {
  const root = await webApp(t, {
    'apps/web/package.json': JSON.stringify(
      {
        name: '@prisma-prim/web',
        dependencies: { react: '19.2.8', three: '0.178.0' },
        devDependencies: { '@types/three': '0.178.1' },
      },
      null,
      2,
    ),
  });
  assert.deepEqual(await findingLines(root), [
    'apps/web/package.json: three-dependency: dependencies.three',
    'apps/web/package.json: three-dependency: devDependencies.@types/three',
  ]);
});

test('fails on a Three.js import, dynamic import, require or example module', async (t) => {
  const root = await webApp(t, {
    'apps/web/src/motion/renderer.ts': [
      "import * as THREE from 'three';",
      "import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';",
      "const lazy = import('three');",
      'const eager = require("three");',
      "import 'three';",
    ].join('\n'),
  });
  assert.deepEqual(await findingLines(root), [
    "apps/web/src/motion/renderer.ts:1: three-import: from 'three'",
    "apps/web/src/motion/renderer.ts:2: three-import: from 'three/examples/jsm/controls/OrbitControls.js'",
    "apps/web/src/motion/renderer.ts:3: three-import: import('three')",
    'apps/web/src/motion/renderer.ts:4: three-import: require("three")',
    "apps/web/src/motion/renderer.ts:5: three-import: import 'three'",
  ]);
});

test('fails on the old shell, fibre motion, floating selector and preference modules', async (t) => {
  const root = await webApp(t, {
    'apps/web/src/production-shell/ApplicationShell.tsx':
      "import './application-shell.css';\nexport function ApplicationShell() {}\n",
    'apps/web/src/Root.tsx': [
      "import { FiberMotion } from './production-shell/fiber/FiberMotion';",
      "import { InterfaceLocaleSelect } from './localization/InterfaceLocaleSelect';",
      "import { useInterfacePreference } from './clarity/InterfacePreferenceProvider';",
    ].join('\n'),
  });
  assert.deepEqual(await findingLines(root), [
    'apps/web/src/Root.tsx:1: retired-identifier: FiberMotion',
    'apps/web/src/Root.tsx:1: retired-identifier: FiberMotion',
    'apps/web/src/Root.tsx:2: retired-identifier: InterfaceLocaleSelect',
    'apps/web/src/Root.tsx:2: retired-identifier: InterfaceLocaleSelect',
    'apps/web/src/Root.tsx:3: retired-identifier: useInterfacePreference',
    'apps/web/src/Root.tsx:3: retired-identifier: InterfacePreferenceProvider',
    'apps/web/src/production-shell/ApplicationShell.tsx: retired-module: ApplicationShell',
    'apps/web/src/production-shell/ApplicationShell.tsx:1: retired-module: application-shell',
    'apps/web/src/production-shell/ApplicationShell.tsx:2: retired-identifier: ApplicationShell',
  ]);
});

test('passes on a README that links the ADR recording the decision', async (t) => {
  const root = await webApp(t, {
    'apps/web/src/clarity/README.md':
      '# Clarity interface\n\n[ADR 0011](../../../../docs/adr/0011-clarity-interface-replaces-the-previous-design.md) records the decision.\n',
  });
  assert.deepEqual(await findingLines(root), []);
});

test('still fails on the retired name beside the ADR link on the same line', async (t) => {
  const root = await webApp(t, {
    'apps/web/src/clarity/README.md':
      'See [ADR 0011](../../../../docs/adr/0011-clarity-interface-replaces-the-previous-design.md) and .prisme-shell.\n',
  });
  assert.deepEqual(await findingLines(root), [
    'apps/web/src/clarity/README.md:1: retired-name: prisme',
  ]);
});

test('ignores installed and generated folders such as node_modules/three', async (t) => {
  const root = await webApp(t, {
    'apps/web/node_modules/three/package.json': '{"name":"three"}\n',
    'apps/web/node_modules/three/src/Three.js':
      "export * from 'three/examples';\n",
    'apps/web/dist/assets/prisme-frame.css': '.prisme-shell {}\n',
    'apps/web/test-results/browser/prisme-frame/trace.txt': 'prisme\n',
  });
  assert.deepEqual(await findingLines(root), []);
});

test('the command exits 0 on a switched web app', async (t) => {
  const root = await webApp(t);
  const result = runCheck('--root', root);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(
    result.stdout,
    'No retired Prisme & lumière trace under apps/web.\n',
  );
});

test('the command exits 1 with one line per finding on a reintroduced Prisme class', async (t) => {
  const root = await webApp(t, {
    'apps/web/src/styles.css': '.prisme-shell .x {}\n',
  });
  const result = runCheck('--root', root);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(
    result.stderr,
    /^apps\/web\/src\/styles\.css:1: retired-name: prisme\n1 retired Prisme & lumière trace\(s\) under apps\/web\./u,
  );
});

test('the command exits 2 on an unknown option or a missing apps/web folder', async (t) => {
  const unknown = runCheck('--fix');
  assert.equal(unknown.status, 2);
  assert.match(
    unknown.stderr,
    /Usage: node scripts\/verify-retired-interface\.mjs/u,
  );

  const empty = await mkdtemp(join(tmpdir(), 'retired-interface-empty-'));
  t.after(() => rm(empty, { recursive: true, force: true }));
  const missing = runCheck('--root', empty);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /is not a directory/u);
});

test('the command prints its usage with --help', () => {
  const result = runCheck('--help');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /three-dependency/u);
});
