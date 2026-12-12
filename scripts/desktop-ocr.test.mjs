import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { crc32 } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const at = (name) => fileURLToPath(new URL(name, import.meta.url));
const sample = at('./fixtures/desktop-ocr/ro-clean.png');

async function fakeInstall(t) {
  const root = await mkdtemp(join(tmpdir(), 'PRISMA offline OCR '));
  t.after(() => rm(root, { recursive: true, force: true }));
  await copyFile(at('./desktop/ocr-read.mjs'), join(root, 'read.mjs'));
  const { configurations } = JSON.parse(
    await readFile(at('../tools/ocr-benchmark/models.json')),
  );
  await writeFile(join(root, 'models.json'), JSON.stringify(configurations));
  await mkdir(join(root, 'best'));
  return root;
}

function rejected(root, args, reason) {
  const result = spawnSync(
    process.execPath,
    [join(root, 'read.mjs'), ...args],
    { env: { PATH: '' }, encoding: 'utf8', timeout: 15000 },
  );
  assert.equal(result.status, 1, result.stderr);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), {
    status: 'unavailable',
    reason,
  });
}

test('the installed reader refuses missing or altered Romanian data without using system OCR', async (t) => {
  const root = await fakeInstall(t);
  rejected(root, [sample, 'ro'], 'model_missing');
  await writeFile(join(root, 'best', 'ron.traineddata'), 'wrong');
  rejected(root, [sample, 'ro'], 'model_mismatch');
});

test('the installed reader refuses a malformed or oversized PNG and unsupported model choices', async (t) => {
  const root = await fakeInstall(t);
  rejected(root, [sample, 'xx'], 'invalid_request');
  rejected(root, [sample, 'ru', 'other'], 'invalid_request');
  const bytes = await readFile(sample);
  const input = join(root, 'page.png');
  await writeFile(input, bytes.subarray(0, bytes.length - 1));
  rejected(root, [input, 'ro'], 'invalid_image');
  bytes.writeUInt32BE(50000, 16);
  await writeFile(input, bytes);
  rejected(root, [input, 'ro'], 'invalid_image');
});

test('the OCR installation uses the qualified fast and best data for both languages', async () => {
  const { languageSources } = await import('./desktop/ocr-package.mjs');
  const pins = JSON.parse(
    await readFile(at('../tools/ocr-benchmark/models.json')),
  ).configurations;
  const inputs = await languageSources();
  assert.equal(inputs.length, 4);
  for (const variant of ['fast', 'best']) {
    for (const language of ['ron', 'rus']) {
      const entry = inputs.find(
        (item) => item.variant === variant && item.language === language,
      );
      assert.equal(entry.sha256, pins[variant][language]);
      assert.equal(
        entry.url,
        'https://raw.githubusercontent.com/tesseract-ocr/tessdata_' +
          variant +
          '/' +
          pins[variant].commit +
          '/' +
          language +
          '.traineddata',
      );
    }
  }
});

test('the offline comparison refuses an unavailable variant without returning a partial suggestion', async (t) => {
  const root = await fakeInstall(t);
  rejected(root, [sample, 'ro', 'compare'], 'model_missing');
});

test('the size gate accepts A4 at 300 dpi and refuses larger rasters above 9 MP', async (t) => {
  const root = await fakeInstall(t);
  const bytes = await readFile(sample);
  const input = join(root, 'dimensions.png');
  // Exercise just the header gate. No model is present to decode the pixels.
  for (const [width, height, reason] of [
    [2480, 3508, 'model_missing'],
    [3000, 3001, 'invalid_image'],
  ]) {
    bytes.writeUInt32BE(width, 16);
    bytes.writeUInt32BE(height, 20);
    bytes.writeUInt32BE(crc32(bytes.subarray(12, 29)), 29);
    await writeFile(input, bytes);
    rejected(root, [input, 'ro'], reason);
  }
});

test('automatic OCR requires a connected account, exact Sol ID and image authorization for this page', async (t) => {
  const { pathToFileURL } = await import('node:url');
  const root = await fakeInstall(t);
  const { readOcrPage } = await import(pathToFileURL(join(root, 'read.mjs')));
  const noAccount = await readOcrPage(sample, 'ro');
  assert.deepEqual(noAccount, {
    status: 'unavailable',
    reason: 'model_missing',
    fallback: 'disconnected',
  });
  const id = 'gpt-6.2-sol';
  const enabled = { state: 'connected', models: [{ id: 'other' }, { id }] };
  let calls = 0;
  let state = enabled;
  let response = 'example';
  const plan = {
    async status({ sourceSha256 }) {
      return { imageGrant: { model: id, sourceSha256 }, ...state };
    },
    async readImage({ model, png, sourceSha256, language }) {
      calls++;
      assert.equal(model, id);
      assert.equal(language, 'ro');
      assert.deepEqual(png, await readFile(sample));
      if (response === 'quota') throw new Error('quota');
      return { model, sourceSha256, suggestion: response };
    },
  };
  const page = await readOcrPage(sample, 'ro', plan);
  assert.equal(page.model, id);
  assert.equal(page.suggestion, 'example');
  assert.equal(page.status, 'unverified');
  assert.equal(page.localCheck.reason, 'model_missing');
  for (const [status, reason] of [
    [{ state: 'disconnected' }, 'disconnected'],
    [{ state: 'configuration_required' }, 'disconnected'],
    [
      { ...enabled, models: [{ id: 'gpt-6.2-sol-mini', label: id }] },
      'sol_unavailable',
    ],
    [{ ...enabled, imageGrant: null }, 'image_not_authorized'],
    [
      { ...enabled, imageGrant: { model: id, sourceSha256: 'changed' } },
      'image_not_authorized',
    ],
  ]) {
    state = status;
    const local = await readOcrPage(sample, 'ro', plan);
    assert.equal(local.fallback, reason);
    assert.equal(local.reason, 'model_missing');
    assert.equal(local.status, 'unavailable');
  }
  assert.equal(calls, 1);
  state = enabled;
  response = 'quota';
  const interruption = await readOcrPage(sample, 'ro', plan);
  assert.equal(interruption.fallback, 'sol_interrupted');
  assert.equal(calls, 2);
  response = '  ';
  assert.equal((await readOcrPage(sample, 'ro', plan)).fallback, 'sol_invalid');
  assert.equal(calls, 3);
  assert.equal(
    (await readOcrPage(sample, 'xx', plan)).reason,
    'invalid_request',
  );
  assert.equal(calls, 3);
});
