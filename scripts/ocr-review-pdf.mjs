// Private subprocess of the offline worker. No database or application boot.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extractDocumentText } from '../apps/api/src/document-text-extraction/index.ts';

// Node 24 reads this API TypeScript source as ESM. Supply the API's CommonJS
// resolver for the native parser worker in this one-shot process only.
const api = createRequire(new URL('../apps/api/package.json', import.meta.url));
globalThis.require = api;

async function render(bytes, number, output) {
  const { getDocument, OPS } = await import(
    api.resolve('pdfjs-dist/legacy/build/pdf.mjs')
  );
  const task = getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    useWorkerFetch: false,
    useSystemFonts: false,
    disableFontFace: true,
    stopAtErrors: true,
    // A4 at 300 dpi is 2480 × 3508. Match the desktop source image budget.
    maxImageSize: 9_000_000,
  });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(number);
    // A bounded decode can drop the image without rejecting page.render().
    // Never present an empty replacement as the requested scan.
    const operators = await page.getOperatorList();
    if (
      !operators.fnArray.some(
        (op) =>
          op === OPS.paintImageXObject ||
          op === OPS.paintInlineImageXObject ||
          op === OPS.paintImageMaskXObject ||
          op === OPS.paintJpegXObject,
      )
    )
      throw Error('Scan unavailable within image limits');
    const viewport = page.getViewport({ scale: 2 });
    const width = Math.ceil(viewport.width),
      height = Math.ceil(viewport.height);
    if (!(
      width > 0 &&
      height > 0 &&
      width <= 4000 &&
      height <= 4000 &&
      width * height <= 8_000_000
    ))
      throw Error('Unsupported page dimensions');
    const { canvas, context } = pdf.canvasFactory.create(width, height);
    await page.render({ canvasContext: context, viewport }).promise;
    writeFileSync(output, canvas.toBuffer('image/png'), {
      flag: 'wx',
      mode: 0o600,
    });
  } finally {
    await task.destroy();
  }
}

async function preparePage(bytes, page, output) {
  const result = await extractDocumentText({ kind: 'pdf', bytes });
  if (
    result.state === 'failed' ||
    result.unitsTotal > 200 ||
    page > result.unitsTotal
  )
    return 2;
  if (result.passages.some((passage) => passage.page === page)) return 0;
  const issues = result.issues
    .filter(({ locator }) => locator === 'page:' + page)
    .map(({ code }) => code);
  if (!issues.includes('image_content') || !issues.includes('no_native_text'))
    return 2;
  await render(bytes, page, output);
  return 3;
}

process.exitCode = await preparePage(
  readFileSync(0),
  Number(process.argv[2]),
  process.argv[3],
);
