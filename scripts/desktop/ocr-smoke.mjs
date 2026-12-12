import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The native workflow executes this script with the installed Node binary.
function readPage(directory, path, language, variant, expectedCode = 0) {
  const result = spawnSync(
    process.execPath,
    [
      join(directory, 'read.mjs'),
      path,
      language,
      ...(variant ? [variant] : []),
    ],
    {
      env: { PATH: '' },
      encoding: 'utf8',
      timeout: 45000,
      maxBuffer: 256 * 1024,
    },
  );
  assert.equal(result.status, expectedCode, result.stderr || result.stdout);
  assert.equal(result.stderr, '');
  return JSON.parse(result.stdout);
}

export async function verifyInstalledOcr(root, temporary) {
  const directory = join(root, 'desktop', 'ocr');
  assert.match(
    await readFile(join(directory, 'LICENSE.txt'), 'utf8'),
    /Apache License/,
  );
  assert.match(
    await readFile(join(directory, 'NOTICE.txt'), 'utf8'),
    /tesseract.js-core 6\.1\.2/,
  );
  for (const [language, text] of [
    ['ro', 'Exemplu Fictiv'],
    ['ru', 'ООО Пример'],
  ]) {
    const path = fileURLToPath(
      new URL(
        '../fixtures/desktop-ocr/' + language + '-clean.png',
        import.meta.url,
      ),
    );
    const hash = createHash('sha256')
      .update(await readFile(path))
      .digest('hex');
    const best = readPage(directory, path, language);
    const fast = readPage(directory, path, language, 'fast');
    const pair = readPage(directory, path, language, 'compare');
    assert.equal(best.variant, 'best');
    assert.equal(fast.variant, 'fast');
    assert.equal(pair.variant, 'compare');
    for (const result of [best, fast, pair]) {
      assert.equal(result.sourceSha256, hash);
      assert.equal(result.language, language);
      assert.equal(result.status, 'unverified');
      assert.equal(result.engine, 'tesseract.js-core/6.1.2');
    }
    for (const result of [best, fast]) {
      assert.ok(result.suggestion.includes(text));
      assert.ok(result.suggestion.includes('0012345678901'));
      assert.ok(result.suggestion.includes('18.11.2026'));
    }
    assert.equal(pair.suggestion, undefined);
    assert.deepEqual(pair.suggestions, {
      best: best.suggestion,
      fast: fast.suggestion,
    });
    assert.equal(pair.agreement, language === 'ro' ? 'different' : 'match');
  }
  // The trusted application supplies an authorized reader. This fixture uses
  // a fictional connection and never makes a model request.
  const { readOcrPage } = await import(
    pathToFileURL(join(directory, 'read.mjs'))
  );
  const a4 = fileURLToPath(
    new URL('../fixtures/desktop-ocr/ro-a4.png', import.meta.url),
  );
  const offline = await readOcrPage(a4, 'ro');
  assert.equal(offline.fallback, 'disconnected');
  assert.equal(offline.status, 'unverified');
  assert.equal(offline.variant, 'best');
  assert.ok(offline.suggestion.includes('0012345678901'));
  assert.ok(offline.suggestion.includes('18.11.2026'));
  const scan = fileURLToPath(
    new URL('../fixtures/desktop-ocr/ro-clean.png', import.meta.url),
  );
  const model = 'gpt-6.2-sol';
  let connected = true;
  let calls = 0;
  const connection = {
    async status({ sourceSha256 }) {
      return {
        state: connected ? 'connected' : 'disconnected',
        models: [{ id: model }],
        imageGrant: { sourceSha256, model },
      };
    },
    async readImage({ sourceSha256, model: requested }) {
      calls++;
      return {
        sourceSha256,
        model: requested,
        suggestion: 'Fictional Sol transcription',
      };
    },
  };
  const assisted = await readOcrPage(scan, 'ro', connection);
  assert.equal(assisted.status, 'unverified');
  assert.equal(assisted.model, model);
  assert.equal(assisted.suggestion, 'Fictional Sol transcription');
  assert.equal(assisted.agreement, 'different');
  assert.equal(assisted.localCheck.variant, 'best');
  assert.equal(assisted.localCheck.sourceSha256, assisted.sourceSha256);
  connected = false;
  const local = await readOcrPage(scan, 'ro', connection);
  assert.deepEqual(local, { ...assisted.localCheck, fallback: 'disconnected' });
  assert.equal(calls, 1);
  // Exercise missing and damaged files on a disposable copy, leaving signed assets intact.
  const damaged = join(temporary, 'incomplete OCR');
  await mkdir(join(damaged, 'best'), { recursive: true });
  await mkdir(join(damaged, 'fast'));
  for (const file of ['read.mjs', 'models.json', 'best/ron.traineddata']) {
    await copyFile(join(directory, file), join(damaged, file));
  }
  const sample = fileURLToPath(
    new URL('../fixtures/desktop-ocr/ro-clean.png', import.meta.url),
  );
  assert.deepEqual(readPage(damaged, sample, 'ro', 'compare', 1), {
    status: 'unavailable',
    reason: 'model_missing',
  });
  await writeFile(join(damaged, 'fast', 'ron.traineddata'), 'damaged');
  assert.deepEqual(readPage(damaged, sample, 'ro', 'compare', 1), {
    status: 'unavailable',
    reason: 'model_mismatch',
  });
  console.log(
    'The installed offline reader recognized both languages, compared the variants and refused incomplete models.',
  );
}
