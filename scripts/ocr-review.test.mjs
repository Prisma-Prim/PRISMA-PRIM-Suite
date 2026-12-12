import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const { PDFDocument, drawObject, scale } = createRequire(
  join(root, 'apps/api/package.json'),
)('pdf-lib');
const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ocr-review-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function review(dir, source, page, language, code) {
  const result = spawnSync(
    'python3',
    [
      '-B',
      'tools/ocr-benchmark/review.py',
      join(dir, source),
      '--page',
      String(page),
      '--language',
      language,
      '--models',
      dir,
      '--output',
      join(dir, 'review.html'),
    ],
    { cwd: root, encoding: 'utf8', timeout: 30000 },
  );
  assert.equal(result.status, code, result.stderr || result.stdout);
  assert.equal(result.stderr, '');
  return JSON.parse(result.stdout);
}

test('local OCR skips native text and identifies the missing model for each image-only page', async (t) => {
  const dir = workspace(t);
  const pdf = await PDFDocument.create();
  const image = await pdf.embedPng(pixel);
  const first = pdf.addPage();
  first.drawImage(image);
  first.drawText('Native text remains authoritative');
  pdf.addPage().drawImage(image, { width: 100, height: 100 });
  const bytes = await pdf.save();
  const path = join(dir, 'mixed.pdf');
  writeFileSync(path, bytes);
  const sourceSha256 = createHash('sha256').update(bytes).digest('hex');
  assert.deepEqual(review(dir, 'mixed.pdf', 1, 'ro', 0), {
    status: 'skipped_native_text',
    page: 1,
    language: 'ro',
    sourceSha256,
  });
  for (const [language, model] of [
    ['ro', 'ron'],
    ['ru', 'rus'],
  ]) {
    assert.deepEqual(review(dir, 'mixed.pdf', 2, language, 2), {
      status: 'model_missing',
      model,
      page: 2,
      language,
      sourceSha256,
    });
  }
  assert.deepEqual(readFileSync(path), Buffer.from(bytes));
  assert.equal(existsSync(join(dir, 'review.html')), false);
});

test('local OCR accepts a 25 MiB PDF and rejects one extra byte', async (t) => {
  const dir = workspace(t);
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText('Readable first page');
  pdf
    .addPage()
    .drawImage(await pdf.embedPng(pixel), { width: 100, height: 100 });
  const bytes = Buffer.from(await pdf.save());
  // Whitespace before startxref preserves every object and cross-reference offset.
  const trailer = bytes.lastIndexOf('startxref');
  assert.ok(trailer > 0);
  const source = Buffer.alloc(25 * 1024 * 1024, 0x20);
  bytes.copy(source, 0, 0, trailer);
  bytes.copy(source, source.length - (bytes.length - trailer), trailer);
  const path = join(dir, 'limit.PDF');
  writeFileSync(path, source);
  const sourceSha256 = createHash('sha256').update(source).digest('hex');
  assert.deepEqual(review(dir, 'limit.PDF', 1, 'ro', 0), {
    status: 'skipped_native_text',
    page: 1,
    language: 'ro',
    sourceSha256,
  });
  assert.deepEqual(review(dir, 'limit.PDF', 2, 'ru', 2), {
    status: 'model_missing',
    page: 2,
    language: 'ru',
    model: 'rus',
    sourceSha256,
  });
  appendFileSync(path, '\n');
  assert.equal(review(dir, 'limit.PDF', 1, 'ro', 2).status, 'invalid_source');
  assert.equal(existsSync(join(dir, 'review.html')), false);
});

test('local OCR keeps a 300 dpi A4 scan and refuses a discarded oversized scan', async (t) => {
  const dir = workspace(t);
  const pdf = await PDFDocument.create();
  for (const [width, height] of [
    [2480, 3508],
    [3000, 3001],
  ]) {
    const page = pdf.addPage([595, 842]);
    const image = pdf.context.flateStream(Buffer.alloc(width * height, 128), {
      Type: 'XObject',
      Subtype: 'Image',
      ColorSpace: 'DeviceGray',
      Width: width,
      Height: height,
      BitsPerComponent: 8,
    });
    const name = page.node.newXObject('scan', pdf.context.register(image));
    page.pushOperators(scale(595, 842), drawObject(name));
  }
  writeFileSync(join(dir, 'scans.pdf'), await pdf.save());
  // No models in this workspace: only a complete page reaches model selection.
  assert.equal(review(dir, 'scans.pdf', 1, 'ro', 2).status, 'model_missing');
  assert.equal(
    review(dir, 'scans.pdf', 2, 'ro', 2).status,
    'unreadable_pdf_page',
  );
  assert.equal(existsSync(join(dir, 'review.html')), false);
});

test('local OCR rejects unsupported, oversized, malformed and unreadable pages without writing a review', async (t) => {
  const dir = workspace(t);
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const blank = await pdf.save();
  const native = await PDFDocument.create();
  native.addPage().drawText('Readable page');
  const readable = await native.save();
  for (const [file, bytes, page, status] of [
    ['wrong.jpg', pixel, 1, 'unsupported_input'],
    ['large.png', Buffer.alloc(5 * 1024 * 1024 + 1), 1, 'invalid_source'],
    [
      'malformed.pdf',
      Buffer.from('%PDF-1.6\nunused\n%%EOF'),
      1,
      'unreadable_pdf_page',
    ],
    ['blank.pdf', blank, 1, 'unreadable_pdf_page'],
    ['blank.pdf', blank, 2, 'unreadable_pdf_page'],
    ['blank.pdf', blank, 0, 'invalid_page'],
    [
      'concatenated.pdf',
      Buffer.concat([readable, readable]),
      1,
      'unreadable_pdf_page',
    ],
    ['source.png', pixel, 2, 'invalid_page'],
    ['empty.png', Buffer.alloc(0), 1, 'invalid_source'],
    ['other.png', blank, 1, 'unsupported_input'],
    ['truncated.png', pixel.subarray(0, -1), 1, 'invalid_image'],
    ['concatenated.png', Buffer.concat([pixel, pixel]), 1, 'invalid_image'],
  ]) {
    writeFileSync(join(dir, file), bytes);
    assert.equal(review(dir, file, page, 'ru', 2).status, status, file);
    assert.equal(existsSync(join(dir, 'review.html')), false);
  }
  symlinkSync('source.png', join(dir, 'link.png'));
  assert.equal(review(dir, 'link.png', 1, 'ro', 2).status, 'invalid_source');
  writeFileSync(join(dir, 'ron.traineddata'), 'unknown model');
  assert.equal(
    review(dir, 'source.png', 1, 'ro', 2).status,
    'model_hash_mismatch',
  );
  assert.equal(existsSync(join(dir, 'review.html')), false);
  writeFileSync(join(dir, 'review.html'), 'Previous review');
  writeFileSync(join(dir, 'source.png'), pixel);
  assert.equal(review(dir, 'source.png', 1, 'ro', 2).status, 'output_exists');
  assert.equal(
    readFileSync(join(dir, 'review.html'), 'utf8'),
    'Previous review',
  );
});

test('the offline review keeps literal suggestions and exports human edits as unverified material', () => {
  const { JSDOM } = createRequire(join(root, 'apps/web/package.json'))('jsdom');
  const identity = {
    page: 7,
    language: 'ru',
    sourceSha256: 'c'.repeat(64),
    engineVersion: 'tesseract 5.5.0',
    variant: 'fast',
    model: 'rus',
    modelSha256: 'e'.repeat(64),
  };
  const suggestion =
    'Номер 001&02\n</textarea><img src="https://invalid.example/">Știință';
  const reviewText = 'Număr 001 & 02\nДата аудита 28.09.2026';
  for (const ui of ['ro', 'ru', 'fr', 'en']) {
    const result = spawnSync(
      'python3',
      [
        '-B',
        '-c',
        [
          'from review import review_html',
          'import base64, json, sys',
          'identity, data, text, ui = json.load(sys.stdin)',
          'print(review_html(identity,base64.b64decode(data),text,ui))',
        ].join('\n'),
      ],
      {
        cwd: join(root, 'tools/ocr-benchmark'),
        encoding: 'utf8',
        timeout: 5000,
        input: JSON.stringify([
          identity,
          pixel.toString('base64'),
          suggestion,
          ui,
        ]),
      },
    );
    assert.equal(result.status, 0, result.stderr);
    const { window } = new JSDOM(result.stdout, { runScripts: 'dangerously' });
    try {
      const { document } = window;
      assert.equal(document.documentElement.lang, ui);
      assert.equal(document.images.length, 1);
      assert.equal(
        document.images[0].src,
        'data:image/png;base64,' + pixel.toString('base64'),
      );
      const editor = document.querySelector('textarea');
      assert.equal(editor.value, suggestion);
      editor.value = reviewText;
      assert.equal(document.querySelector('pre').textContent, suggestion);
      let download;
      window.HTMLAnchorElement.prototype.click = function () {
        assert.equal(this.download, 'ocr-ru-7-fast-unverified.json');
        download = this.href;
      };
      document.querySelector('button').click();
      assert.match(download, /^data:application\/json;charset=utf-8,/);
      assert.deepEqual(JSON.parse(decodeURIComponent(download.split(',')[1])), {
        schema: 'local-ocr-review/v1',
        status: 'unverified',
        ...identity,
        suggestion,
        reviewText,
      });
    } finally {
      window.close();
    }
  }
});
