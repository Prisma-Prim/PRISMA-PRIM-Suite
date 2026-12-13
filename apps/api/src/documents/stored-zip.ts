import { Zip, ZipPassThrough } from 'fflate';
import { Readable } from 'node:stream';

// Finish authorization, integrity checks and the whole ZIP before sending any
// headers. Stored entries reuse each original without another 100 MiB buffer.
export function storedZip(
  files: Readonly<Record<string, Uint8Array>>,
  maximumBytes: number,
  tooLarge: () => Error,
) {
  const chunks: Uint8Array[] = [];
  let length = 0;
  let complete = false;
  const archive = new Zip((error, chunk, final) => {
    if (error) throw error;
    length += chunk.byteLength;
    if (length > maximumBytes) throw tooLarge();
    chunks.push(chunk);
    complete = final;
  });
  for (const [path, bytes] of Object.entries(files)) {
    const file = new ZipPassThrough(path);
    archive.add(file);
    file.push(bytes, true);
  }
  archive.end();
  if (!complete) throw new Error('Incomplete ZIP archive.');
  return { stream: Readable.from(chunks, { objectMode: false }), length };
}
