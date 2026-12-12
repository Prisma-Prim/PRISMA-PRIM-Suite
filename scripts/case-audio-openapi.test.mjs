import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

// Reuse the repository's locked API toolchain, without installing test packages.
const apiRequire = createRequire(
  new URL('../apps/api/package.json', import.meta.url),
);
const cliRequire = createRequire(
  apiRequire.resolve('@nestjs/cli/package.json'),
);
const coreRequire = createRequire(cliRequire.resolve('@angular-devkit/core'));
const checkerRequire = createRequire(
  cliRequire.resolve('fork-ts-checker-webpack-plugin'),
);
const configRequire = createRequire(checkerRequire.resolve('cosmiconfig'));
const { load } = configRequire('js-yaml');
const { default: Ajv } = coreRequire('ajv/dist/2020.js');
const addFormats = coreRequire('ajv-formats');
const contract = load(
  readFileSync(new URL('../apps/api/openapi.yaml', import.meta.url), 'utf8'),
);
const ajv = new Ajv({ strict: false, allErrors: true });
addFormats(ajv);
ajv.addFormat('int32', { type: 'number', validate: Number.isInteger });
function validator(name) {
  return ajv.compile({
    $ref: `#/components/schemas/${name}`,
    components: contract.components,
  });
}
const id = '14670000-0000-4000-8000-000000000001';
const root = '/api/audit-assistance/cases/{caseId}/audio';
const { get: inventory, post: upload } = contract.paths[root];
const inspect = contract.paths[root + '/inspections'].post;
const play = contract.paths[root + '/playback'].post;

test('all four human Case audio operations require Company scope and document closed refusal shapes', () => {
  for (const operation of [inventory, upload, inspect, play]) {
    assert.ok(
      operation.parameters.some(
        (p) => p.$ref === '#/components/parameters/RequiredCompanyContextId',
      ),
    );
    assert.ok(
      operation.parameters.some(
        (p) => p.name === 'caseId' && p.required && p.in === 'path',
      ),
    );
    assert.equal(
      operation.parameters.some(
        (p) => p.$ref === '#/components/parameters/IdempotencyKey',
      ),
      operation === upload || operation === inspect,
    );
    for (const code of ['401', '403', '404'])
      assert.ok(operation.responses[code]);
    for (const [code, response] of Object.entries(operation.responses)) {
      assert.ok(response.description?.trim());
      if (Number(code) >= 400)
        assert.deepEqual(
          Object.keys(response),
          ['description'],
          operation.operationId + ' ' + code,
        );
    }
  }
});

test('registration and playback are restricted to their individual WAV budgets', () => {
  const input = upload.requestBody.content;
  const output = play.responses['200'].content;
  for (const [body, bound] of [
    [input, 9_600_044],
    [output, 240_044],
  ]) {
    assert.deepEqual(Object.keys(body), ['audio/wav']);
    assert.equal(body['audio/wav'].schema.maxLength, bound);
  }
  assert.equal(
    inventory.responses['200'].content['application/json'].schema.oneOf[1]
      .properties.inspections.maxItems,
    25,
  );
  for (const name of ['X-Audio-Start-Ms', 'X-Audio-End-Ms'])
    assert.ok(play.responses['200'].headers[name]);
});

test('a caller cannot declare inspection, copy an approval or send an absolute clock as a local locator', () => {
  const source = { documentId: id, versionId: id, sha256: 'f'.repeat(64) };
  const reference = { ...source, startMs: 130000, endMs: 144000 };
  const window = { ...reference, clipStartMs: 900000, clipDurationMs: 150000 };
  const locator = { ...reference, clipId: id };
  const receipt = {
    ...window,
    clipId: id,
    caseId: id,
    scope: 'pcm_bytes_only',
    original: { startMs: 1030000, endMs: 1044000 },
    frames: 112000,
    pcmSha256: 'c'.repeat(64),
  };
  for (const [name, valid] of [
    [
      'CaseAudioVersion',
      { ...source, caseId: id, revision: 1, durationMs: 1050000 },
    ],
    ['CaseAudioWindow', window],
    ['CaseAudioLocator', locator],
    ['CaseAudioInspection', receipt],
  ]) {
    const validate = validator(name);
    assert.equal(validate(valid), true, JSON.stringify(validate.errors));
    assert.equal(validate({ ...valid, approved: true }), false);
    assert.equal(validate({ ...valid, inspected: [] }), false);
    assert.equal(validate({ ...valid, sha256: 'unknown' }), false);
  }
  assert.equal(
    validator('CaseAudioLocator')({ ...locator, ...receipt.original }),
    false,
  );
  assert.equal(
    validator('CaseAudioInspection')({ ...receipt, scope: 'approved' }),
    false,
  );
});
