// @vitest-environment node

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const moduleRoot = fileURLToPath(new URL('.', import.meta.url));
const headingFont = /font-family:\s*var\(--clarity-font-heading\)/u;
const headingWordSpacing =
  /word-spacing:\s*var\(--clarity-heading-word-spacing\)/u;

type DeclarationBlock = Readonly<{
  file: string;
  selector: string;
  body: string;
}>;

/** Every declaration block of every Clarity stylesheet, with its selector. */
function declarationBlocks(): DeclarationBlock[] {
  return readdirSync(moduleRoot, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.css'))
    .flatMap((path) => {
      const css = readFileSync(join(moduleRoot, path), 'utf8').replace(
        /\/\*[\s\S]*?\*\//gu,
        '',
      );
      return [...css.matchAll(/([^{}]*)\{([^{}]*)\}/gu)].map((match) => ({
        file: path.replaceAll('\\', '/'),
        selector: (match[1] ?? '').trim().replace(/\s+/gu, ' '),
        body: match[2] ?? '',
      }));
    });
}

// Manrope, the Clarity heading font, draws its space at 0.2em, so two words
// with a narrow join ("mission work", "Evidence Cases") read as one (#1680).
// Every rule that sets the heading font restores the word gap with it.
it('restores the word gap wherever Clarity sets its heading font', () => {
  const headingRules = declarationBlocks().filter((block) =>
    headingFont.test(block.body),
  );
  const missing = headingRules
    .filter((block) => !headingWordSpacing.test(block.body))
    .map((block) => `${block.file}: ${block.selector}`);

  expect(headingRules.map((block) => block.selector)).toEqual(
    expect.arrayContaining([
      '.clarity-frame h1, .clarity-frame h2, .clarity-frame h3, .clarity-frame h4',
      '.clarity-mission-work-view :is(h3, h4, h5)',
    ]),
  );
  expect(missing).toEqual([]);
});
