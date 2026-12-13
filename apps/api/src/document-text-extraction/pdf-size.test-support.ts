/** PDF whitespace before startxref leaves the cross-reference offset intact. */
export function pdfAtSize(source: Uint8Array, size: number): Buffer {
  const pdf = Buffer.from(source);
  const offset = pdf.lastIndexOf('startxref');
  if (offset < 0 || size < pdf.length)
    throw new Error('Expected a smaller PDF with a cross-reference table.');
  const bytes = Buffer.alloc(size, 0x20);
  pdf.copy(bytes, 0, 0, offset);
  pdf.copy(bytes, bytes.length - pdf.length + offset, offset);
  return bytes;
}
