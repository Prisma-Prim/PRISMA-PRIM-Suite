import { Buffer } from 'node:buffer';
import { setTimeout, clearTimeout } from 'node:timers';
import { createServer } from 'node:net';

/** The native Document PDF bound the API enforces before scanning (ADR 0008). */
const MAXIMUM_DOCUMENT_PDF_BYTES = 25 * 1024 * 1024;

/** Synthetic external provider for browser acceptance, never production malware proof. */
export async function startDocumentAcceptanceScanner() {
  const sockets = new Set();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    socket.setTimeout(10_000, () => socket.destroy());
    // The API sends a command, one length-prefixed body and a zero terminator.
    const header = Buffer.alloc(14);
    let received = 0;
    let body;
    socket.on('data', (chunk) => {
      if (!body) {
        const copied = chunk.copy(header, received);
        received += copied;
        if (header.subarray(0, received).equals(Buffer.from('zVERSION\0'))) {
          socket.end('ClamAV 0.0/DEMO deterministic boundary\0');
          return;
        }
        if (received < header.length) return;
        const size = header.readUInt32BE(10);
        if (
          !header.subarray(0, 10).equals(Buffer.from('zINSTREAM\0')) ||
          size === 0 ||
          size > MAXIMUM_DOCUMENT_PDF_BYTES
        ) {
          socket.destroy();
          return;
        }
        body = Buffer.alloc(size + 4);
        received = 0;
        chunk = chunk.subarray(copied);
      }
      if (chunk.length > body.length - received) {
        socket.destroy();
        return;
      }
      received += chunk.copy(body, received);
      if (received < body.length) return;
      // A valid synthetic PDF with this explicit marker exercises scanner unavailability.
      if (
        body.readUInt32BE(received - 4) !== 0 ||
        body.includes(Buffer.from('UNAV questionnaire A'))
      )
        socket.destroy();
      else socket.end('stream: OK\0');
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Missing acceptance scanner port.');
  return {
    host: '127.0.0.1',
    port: String(address.port),
    close: () =>
      new Promise((resolve, reject) => {
        for (const socket of sockets) socket.destroy();
        const timer = setTimeout(
          () => reject(new Error('Acceptance scanner cleanup timed out.')),
          1000,
        );
        server.close((error) => {
          clearTimeout(timer);
          if (error) reject(error);
          else resolve();
        });
      }),
  };
}
