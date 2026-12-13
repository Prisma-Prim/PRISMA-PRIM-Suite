import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const engine = {
  url: 'https://registry.npmjs.org/tesseract.js-core/-/tesseract.js-core-6.1.2.tgz',
  sha256: '1b5863e7d912de9fc639222a38ede7876b2344565f8ad8d9527b242b0d793e24',
};

export async function languageSources() {
  const { configurations } = JSON.parse(
    await readFile(
      new URL('../../tools/ocr-benchmark/models.json', import.meta.url),
    ),
  );
  return ['fast', 'best'].flatMap((variant) =>
    ['ron', 'rus'].map((language) => ({
      variant,
      language,
      url: `https://raw.githubusercontent.com/tesseract-ocr/tessdata_${variant}/${configurations[variant].commit}/${language}.traineddata`,
      sha256: configurations[variant][language],
    })),
  );
}

export async function assembleOcr(scratch, payload, download, run) {
  const target = join(payload, 'desktop', 'ocr');
  const archive = join(scratch, 'ocr.tgz');
  const unpacked = join(scratch, 'ocr-unpacked');
  await mkdir(unpacked);
  await mkdir(target);
  await download(engine, archive);
  await run('tar', [
    '-xf',
    archive,
    '-C',
    unpacked,
    'package/tesseract-core-lstm.wasm.js',
    'package/LICENSE',
  ]);
  const core = join(unpacked, 'package', 'tesseract-core-lstm.wasm.js');
  await copyFile(core, join(target, 'core.cjs'));
  await copyFile(
    join(unpacked, 'package', 'LICENSE'),
    join(target, 'LICENSE.txt'),
  );
  await copyFile(
    new URL('../../desktop/ocr-notices.txt', import.meta.url),
    join(target, 'NOTICE.txt'),
  );
  await copyFile(
    new URL('./ocr-read.mjs', import.meta.url),
    join(target, 'read.mjs'),
  );
  const manifest = { fast: {}, best: {} };
  for (const name of Object.keys(manifest)) await mkdir(join(target, name));
  await Promise.all(
    (await languageSources()).map((source) => {
      const { variant, language, sha256 } = source;
      manifest[variant][language] = sha256;
      return download(source, join(target, variant, language + '.traineddata'));
    }),
  );
  await writeFile(join(target, 'models.json'), JSON.stringify(manifest));
}
