// Opt-in real inference, independent of the model-free script suite.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
import { env } from 'node:process';

const root = fileURLToPath(new URL('../../', import.meta.url));
const { test, expect } = createRequire(join(root, 'apps/web/package.json'))(
  '@playwright/test',
);
const { PDFDocument } = createRequire(join(root, 'apps/api/package.json'))(
  'pdf-lib',
);
const tool = fileURLToPath(new URL('.', import.meta.url));
const models = env.OCR_MODELS;
function prepare(source, language, number, output) {
  if (!models)
    throw Error(
      'Set OCR_MODELS to the absolute path of the pinned best weights.',
    );
  return spawnSync(
    'python3',
    [
      '-B',
      join(tool, 'review.py'),
      source,
      '--language',
      language,
      '--models',
      models,
      '--page',
      String(number),
      '--output',
      output,
    ],
    { encoding: 'utf8', timeout: 55000 },
  );
}

for (const language of ['ro', 'ru']) {
  test(
    'correct a fictional ' +
      language +
      ' scan and export both unverified readings offline',
    async ({ page, context }, info) => {
      const fixtures = info.outputPath('fixtures');
      execFileSync('python3', [
        '-B',
        join(tool, 'benchmark.py'),
        'generate',
        '--output',
        fixtures,
      ]);
      const labels = JSON.parse(
        readFileSync(join(fixtures, 'manifest.json'), 'utf8'),
      ).pages.find(({ id }) => id === language + '-clean');
      let source = join(fixtures, labels.path);
      let number = 1;
      if (language === 'ru') {
        const pdf = await PDFDocument.create();
        pdf.setCreationDate(new Date('2026-11-18T00:00:00Z'));
        pdf.setModificationDate(new Date('2026-11-18T00:00:00Z'));
        pdf.addPage().drawText('Readable first page');
        const scan = await pdf.embedPng(readFileSync(source));
        pdf.addPage([550, 700]).drawImage(scan, { width: 550, height: 700 });
        source = info.outputPath('mixed.pdf');
        writeFileSync(source, await pdf.save());
        number = 2;
      }
      const original = readFileSync(source);
      const sourceSha256 = createHash('sha256').update(original).digest('hex');
      const output = info.outputPath('review.html');
      const result = prepare(source, language, number, output);
      expect(result.status, result.stdout + result.stderr).toBe(0);
      const model = language === 'ro' ? 'ron' : 'rus';
      const identity = {
        page: number,
        language,
        sourceSha256,
        engineVersion: 'tesseract 5.5.0',
        variant: 'best',
        model,
        modelSha256: createHash('sha256')
          .update(readFileSync(join(models, model + '.traineddata')))
          .digest('hex'),
      };
      expect(JSON.parse(result.stdout)).toEqual({
        status: 'review_ready',
        ...identity,
      });
      expect(readFileSync(source).equals(original)).toBe(true);
      const requests = [];
      page.on('request', (request) => {
        if (/^https?:/.test(request.url())) requests.push(request.url());
      });
      await context.setOffline(true);
      await page.goto(pathToFileURL(output).href);
      const image = page.getByRole('img');
      await expect(image).toHaveJSProperty('naturalWidth', 1100);
      await expect(image).toHaveJSProperty('naturalHeight', 1400);
      const field = page.getByRole('textbox');
      const suggestion = await field.inputValue();
      for (const literal of [
        ...labels.critical,
        language === 'ro' ? 'Dosar fictiv — Știință' : 'Вымышленное дело',
      ])
        expect(suggestion).toContain(literal);
      await expect(page.getByText(sourceSha256)).toBeVisible();
      await expect(
        page.getByText(identity.engineVersion + ' · best · ' + model),
      ).toBeVisible();
      for (const [name, width, height] of [
        ['desktop', 1440, 900],
        ['narrow', 390, 844],
      ]) {
        await page.setViewportSize({ width, height });
        expect(
          await page.locator('html').evaluate((node) => node.scrollWidth),
        ).toBeLessThanOrEqual(width);
        await page.screenshot({
          path: info.outputPath(name + '.png'),
          fullPage: true,
        });
      }
      const zoom = page.getByRole('checkbox');
      await zoom.check();
      await expect(image).toHaveJSProperty('width', 1100);
      await zoom.uncheck();
      await field.fill(labels.text);
      await page.getByText('Original OCR suggestion').click();
      await expect(page.locator('pre')).toHaveText(suggestion);
      await expect(page.getByText('Unverified', { exact: true })).toBeVisible();
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: /Download/ }).click();
      const exportPath = info.outputPath('unverified.json');
      const file = await download;
      expect(file.suggestedFilename()).toBe(
        'ocr-' + language + '-' + number + '-best-unverified.json',
      );
      await file.saveAs(exportPath);
      const saved = JSON.parse(readFileSync(exportPath, 'utf8'));
      expect(saved).toEqual({
        schema: 'local-ocr-review/v1',
        status: 'unverified',
        ...identity,
        suggestion,
        reviewText: labels.text,
      });
      expect(requests).toEqual([]);
    },
  );
}

test('blank page produces no review', async ({ browserName }, info) => {
  const source = info.outputPath(browserName + '-blank.png');
  execFileSync('python3', [
    '-c',
    "from PIL import Image; import sys; Image.new('RGB',(800,800),'white').save(sys.argv[1])",
    source,
  ]);
  const output = info.outputPath('review.html');
  const result = prepare(source, 'ru', 1, output);
  expect(result.status).toBe(1);
  expect(JSON.parse(result.stdout).status).toBe('unreadable_page');
  expect(existsSync(output)).toBe(false);
});

test('corrupt and oversized PNGs are refused before recognition', async ({
  browserName,
}, info) => {
  const source = info.outputPath(browserName + '-input.png');
  const output = info.outputPath('review.html');
  for (const [width, height, truncate] of [
    [2500, 3500, 0],
    [4001, 10, 0],
    [800, 800, 7],
  ]) {
    execFileSync('python3', [
      '-c',
      "from PIL import Image; import sys; Image.new('RGB',tuple(map(int,sys.argv[2:])),'white').save(sys.argv[1])",
      source,
      String(width),
      String(height),
    ]);
    if (truncate)
      writeFileSync(source, readFileSync(source).subarray(0, -truncate));
    const result = prepare(source, 'ru', 1, output);
    expect(result.status).toBe(2);
    expect(JSON.parse(result.stdout).status).toBe('invalid_image');
    expect(existsSync(output)).toBe(false);
  }
});

test('replay the recorded Sol suggestion offline and keep the original mistake', async ({
  page,
  context,
}, info) => {
  const fixtures = info.outputPath('fictional');
  const output = info.outputPath('review.html');
  const runner = join(tool, 'vision_trial.py');
  execFileSync('python3', ['-B', runner, 'generate', fixtures]);
  const command = [
    '-B',
    runner,
    'review',
    fixtures,
    '--case',
    'p013',
    '--ui',
    'fr',
    '--output',
    output,
  ];
  const result = spawnSync('python3', command, { encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
  const identity = {
    page: 1,
    language: 'ro',
    model: 'gpt-6.2-sol',
    trialCase: 'p013',
    sourceSha256: createHash('sha256')
      .update(readFileSync(join(fixtures, 'p013.png')))
      .digest('hex'),
  };
  expect(JSON.parse(result.stdout)).toEqual({
    status: 'review_ready',
    ...identity,
  });
  const requests = [];
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) requests.push(req.url());
  });
  await context.setOffline(true);
  await page.goto(pathToFileURL(output).href);
  await expect(
    page.getByText(/Essai fictif enregistré .*gpt-6.2-sol.*p013/),
  ).toBeVisible();
  const field = page.getByRole('textbox');
  const suggestion = await field.inputValue();
  expect(suggestion).toContain('Stejar Nord');
  for (const [name, width, height] of [
    ['desktop', 1440, 900],
    ['narrow', 390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    expect(
      await page.locator('html').evaluate((node) => node.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: info.outputPath(name + '.png'),
      fullPage: true,
    });
  }
  const reviewText = suggestion.replace('Stejar Nord', 'Ștejar Nord');
  await field.fill(reviewText);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Télécharger/ }).click();
  const exported = info.outputPath('unverified.json');
  await (await download).saveAs(exported);
  expect(JSON.parse(readFileSync(exported, 'utf8'))).toEqual({
    schema: 'local-ocr-review/v1',
    status: 'unverified',
    ...identity,
    suggestion,
    reviewText,
  });
  expect(requests).toEqual([]);
  const original = readFileSync(output);
  expect(spawnSync('python3', command).status).toBe(2);
  expect(readFileSync(output).equals(original)).toBe(true);
  writeFileSync(
    join(fixtures, 'p013.png'),
    readFileSync(join(fixtures, 'p014.png')),
  );
  const wrong = info.outputPath('wrong.html');
  expect(spawnSync('python3', [...command.slice(0, -1), wrong]).status).toBe(2);
  expect(existsSync(wrong)).toBe(false);
});
