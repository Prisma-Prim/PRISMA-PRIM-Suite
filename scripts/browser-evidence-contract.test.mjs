import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const mockedConfigUrl = new URL(
  '../apps/web/playwright.config.ts',
  import.meta.url,
);
const acceptanceConfigUrl = new URL(
  '../apps/web/playwright.acceptance.config.ts',
  import.meta.url,
);
const workflowUrl = new URL('../.github/workflows/ci.yml', import.meta.url);
const uploadedEvidenceRoot = 'test-results';
const evidenceProbeConfigUrl = new URL(
  '../apps/web/playwright.evidence.config.ts',
  import.meta.url,
);

async function readOutputDirectory(configUrl, suite) {
  const config = (await readFile(configUrl, 'utf8')).replaceAll('\r\n', '\n');
  const declaration = /^ {2}outputDir: '([^']+)',$/mu.exec(config);
  assert.ok(
    declaration,
    `the ${suite} suite must declare its own top-level outputDir`,
  );
  return declaration[1].replace(/^\.\//u, '').replace(/\/$/u, '');
}

function contains(directory, other) {
  return other === directory || other.startsWith(`${directory}/`);
}

test('the two browser suites write evidence into disjoint output directories', async () => {
  const mocked = await readOutputDirectory(mockedConfigUrl, 'mocked browser');
  const acceptance = await readOutputDirectory(
    acceptanceConfigUrl,
    'real acceptance',
  );

  assert.notEqual(
    mocked,
    acceptance,
    'a shared output directory lets the later suite clean the earlier evidence',
  );
  assert.ok(
    !contains(mocked, acceptance) && !contains(acceptance, mocked),
    `neither output directory may contain the other: ${mocked} and ${acceptance}`,
  );
  const probe = await readOutputDirectory(
    evidenceProbeConfigUrl,
    'failure evidence probe',
  );
  for (const directory of [mocked, acceptance])
    assert.ok(
      !contains(directory, probe) && !contains(probe, directory),
      'the induced failure probe must not erase either real suite evidence directory',
    );
});

test('both suite directories stay under the uploaded evidence root', async () => {
  for (const [configUrl, suite] of [
    [mockedConfigUrl, 'mocked browser'],
    [acceptanceConfigUrl, 'real acceptance'],
    [evidenceProbeConfigUrl, 'failure evidence probe'],
  ]) {
    const outputDirectory = await readOutputDirectory(configUrl, suite);
    assert.ok(
      contains(uploadedEvidenceRoot, outputDirectory) &&
        outputDirectory !== uploadedEvidenceRoot,
      `the ${suite} suite must write below ${uploadedEvidenceRoot}, not ${outputDirectory}`,
    );
  }
});

test('CI uploads every evidence directory independently, including after failures', async () => {
  const workflow = (await readFile(workflowUrl, 'utf8')).replaceAll(
    '\r\n',
    '\n',
  );
  for (const [step, family] of [
    ['Upload browser evidence', 'browser'],
    ['Upload acceptance evidence', 'acceptance'],
  ]) {
    const start = workflow.indexOf(`- name: ${step}\n`);
    const end = start + workflow.slice(start).search(/\n {2}[a-z_]+:\n/u);
    const upload = workflow.slice(start, end);
    assert.match(
      upload,
      /if: \$\{\{ always\(\) && \(github\.event_name == 'pull_request' \|\| github\.event_name == 'workflow_dispatch'\) \}\}/u,
    );
    assert.ok(
      upload.includes(
        `name: browser-evidence-part-${family}-\${{ matrix.shard }}-\${{ github.run_id }}`,
      ),
    );
    assert.match(upload, /overwrite: true/u);
    assert.doesNotMatch(upload, /github\.run_attempt/u);
    assert.ok(
      upload.includes(`path: apps/web/${uploadedEvidenceRoot}/\n`),
      'upload the whole evidence root, preserving browser, acceptance and probe directory names',
    );
    assert.match(upload, /retention-days: 14/u);
  }
});

test('CI merges disjoint evidence under the established PR artifact name', async () => {
  const workflow = (await readFile(workflowUrl, 'utf8')).replaceAll(
    '\r\n',
    '\n',
  );
  const quality = workflow.slice(workflow.indexOf('\n  quality:\n'));
  assert.match(
    quality,
    /name: Download complete browser evidence\n {8}if: \$\{\{ always\(\) && \(github\.event_name == 'pull_request' \|\| github\.event_name == 'workflow_dispatch'\) \}\}/u,
  );
  assert.match(quality, /uses: actions\/download-artifact@v4/u);
  assert.match(
    quality,
    /pattern: browser-evidence-part-\*-\$\{\{ github\.run_id \}\}/u,
  );
  assert.match(quality, /path: browser-evidence\/\n {10}merge-multiple: true/u);
  assert.match(
    quality,
    /name: Upload complete browser evidence\n {8}if: \$\{\{ always\(\) && \(github\.event_name == 'pull_request' \|\| github\.event_name == 'workflow_dispatch'\) \}\}/u,
  );
  assert.match(
    quality,
    /name: browser-evidence-pr-\$\{\{ github\.event\.pull_request\.number \|\| github\.run_id \}\}/u,
  );
  assert.match(quality, /overwrite: true/u);
  assert.match(
    quality,
    /path: browser-evidence\/\n {10}if-no-files-found: warn\n {10}retention-days: 14/u,
  );
});

const e2eDirectoryUrl = new URL('../apps/web/e2e/', import.meta.url);

/** Rebuilds the regular expression a Playwright config declares as a literal. */
function declaredPattern(literal) {
  const closing = literal.lastIndexOf('/');
  return new RegExp(literal.slice(1, closing), literal.slice(closing + 1));
}

test('every acceptance spec is selected by file-name convention, not by a list', async () => {
  const acceptanceConfig = (
    await readFile(acceptanceConfigUrl, 'utf8')
  ).replaceAll('\r\n', '\n');
  const selection = /^ {2}testMatch:\s*(\/.+\/u),$/mu.exec(acceptanceConfig);
  assert.ok(
    selection,
    'the acceptance suite must declare one top-level regular-expression testMatch',
  );
  assert.doesNotMatch(
    selection[1],
    /\|/u,
    'a hand-maintained list of spec names silently drops every spec nobody registered',
  );
  const selects = declaredPattern(selection[1]);

  const mockedConfig = (await readFile(mockedConfigUrl, 'utf8')).replaceAll(
    '\r\n',
    '\n',
  );
  const ignores = [
    ...mockedConfig.matchAll(/^ {6}testIgnore: (\/.+\/u),$/gmu),
  ].map((match) => declaredPattern(match[1]));
  assert.equal(
    ignores.length,
    2,
    'the desktop and narrow mocked projects must both ignore acceptance specs',
  );

  const convention = /\.acceptance\.spec\.ts$/u;
  const inE2e = (name) => fileURLToPath(new URL(name, e2eDirectoryUrl));
  const files = (await readdir(e2eDirectoryUrl, { recursive: true })).map(
    inE2e,
  );
  assert.ok(
    files.some((file) => convention.test(file)),
    'the e2e directory must contain acceptance specs',
  );
  const candidates = [
    ...files,
    // A spec added tomorrow must be picked up without editing the config.
    inE2e('brand-new-feature.acceptance.spec.ts'),
    inE2e('nested/brand-new-feature.acceptance.spec.ts'),
    // Neighbours that must stay out of the real PostgreSQL suite.
    inE2e('brand-new-feature.acceptance.fixture.ts'),
    inE2e('brand-new-feature.spec.ts'),
    inE2e('brand-new-feature-acceptance.spec.ts'),
    inE2e('brand-new-feature.acceptance.spec.ts.snap'),
  ];
  for (const file of candidates) {
    assert.equal(
      selects.test(file),
      convention.test(file),
      `${file}: acceptance selection must equal the *.acceptance.spec.ts convention`,
    );
    if (convention.test(file))
      assert.ok(
        ignores.every((ignore) => ignore.test(file)),
        `${file}: an acceptance spec must be ignored by the mocked browser projects so it runs in exactly one suite`,
      );
  }
});

test('acceptance failures retain first-attempt evidence without a retry', async () => {
  const config = await readFile(acceptanceConfigUrl, 'utf8');
  assert.match(config, /trace: 'retain-on-failure'/u);
  // Every journey, passing or failing, keeps a final screenshot per width:
  // the acceptance-proof check requires desktop and narrow screenshots of the
  // journey cited as visual proof.
  assert.match(config, /screenshot: 'on'/u);
  assert.doesNotMatch(config, /retries:\s*[1-9]/u);

  const workflow = (await readFile(workflowUrl, 'utf8')).replaceAll(
    '\r\n',
    '\n',
  );
  assert.match(workflow, /node scripts\/verify-acceptance-evidence\.mjs/u);
  assert.match(workflow, /id: repository_tests/u);
  const probeStep = workflow.slice(
    workflow.indexOf('- name: Verify acceptance failure evidence'),
    workflow.indexOf('- name: Upload acceptance evidence'),
  );
  assert.match(
    probeStep,
    /if: \$\{\{ matrix\.shard == 1 && !cancelled\(\) && \(steps\.repository_tests\.outcome == 'success' \|\| steps\.repository_tests\.outcome == 'failure'\) \}\}/u,
    'the isolated evidence probe must run once per run, in acceptance shard 1, after a failed product test, but not after cancellation or skipped tests',
  );
});

test('each shard keeps its own Playwright run metadata in the merged evidence', async () => {
  const workflow = (await readFile(workflowUrl, 'utf8')).replaceAll(
    '\r\n',
    '\n',
  );
  for (const family of ['browser', 'acceptance']) {
    const start = workflow.indexOf(
      `- name: Namespace ${family} run metadata\n`,
    );
    assert.notEqual(start, -1, `missing ${family} metadata step`);
    const upload = workflow.indexOf(`- name: Upload ${family} evidence\n`);
    assert.ok(start < upload, 'metadata is renamed before the upload');
    const body = workflow.slice(start, upload);
    assert.match(
      body,
      /if: \$\{\{ always\(\) && \(github\.event_name == 'pull_request' \|\| github\.event_name == 'workflow_dispatch'\) \}\}/u,
    );
    if (family === 'acceptance') {
      assert.ok(
        body.includes(
          'for directory in apps/web/test-results/acceptance/shard-*; do',
        ),
      );
      assert.ok(
        body.includes(
          'mv "$directory/.last-run.json" "$directory/last-run.json"',
        ),
      );
    } else {
      assert.ok(body.includes('apps/web/test-results/browser/.last-run.json'));
      assert.ok(
        body.includes(
          'apps/web/test-results/browser/last-run-shard-${{ matrix.shard }}.json',
        ),
      );
    }
  }
});
