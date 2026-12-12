/**
 * Fictional documents whose native text a JSON store would refuse as such.
 * pdf.js returns U+0000 for a glyph that a font's ToUnicode map sends to it,
 * and PostgreSQL `jsonb` refuses that character in a string.
 */

/** A PDF body from its numbered objects, with an exact cross-reference table. */
function rawPdf(objects: readonly string[]): Uint8Array<ArrayBuffer> {
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets)
    out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}

function stream(body: string): string {
  return `<< /Length ${Buffer.byteLength(body, 'latin1')} >>\nstream\n${body}\nendstream`;
}

/**
 * One page showing `Lactis`, a glyph mapped to U+0000, then `Demo`: pdf.js
 * reads it as "Lactis\u0000Demo".
 */
export function pdfWithNulGlyph(): Uint8Array<ArrayBuffer> {
  const shown = 'Lactis\u0001Demo';
  const letters = [...new Set(shown.replace('\u0001', ''))];
  const hex = (value: string) =>
    Buffer.from(value, 'latin1').toString('hex').toUpperCase();
  const toUnicode = [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Fictional-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<00> <FF>',
    'endcodespacerange',
    `${letters.length + 1} beginbfchar`,
    ...letters.map((letter) => `<${hex(letter)}> <00${hex(letter)}>`),
    '<01> <0000>',
    'endbfchar',
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n');
  return rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 5 0 R >>',
    stream(toUnicode),
    stream(`BT /F1 12 Tf 72 720 Td <${hex(shown)}> Tj ET`),
  ]);
}
