import {
  execFile,
  type ExecFileException,
  type ExecFileOptionsWithStringEncoding,
} from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { MAXIMUM_DOCUMENT_PDF_BYTES } from '../documents/document-pdf.types.js';
import { DesktopDocumentScanner } from './desktop-document-scanner.js';

const delayedReply = 'setTimeout(() => console.log("stdin: OK"), 500)';
const largePdfBytes = 25 * 1024 * 1024;

function originalBytes(size: number) {
  const bytes = Buffer.alloc(size, 0xab);
  bytes.write('%PDF-1.7\n');
  bytes.write('%%EOF', bytes.length - 5);
  return bytes;
}

function sha256(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

// Substitute a Node program for ClamAV, keeping real pipes and exit codes.
// Only the delayed reply uses a shorter process deadline.
vi.mock('node:child_process', async (importOriginal) => {
  const child = await importOriginal<typeof import('node:child_process')>();
  return {
    ...child,
    execFile: vi.fn(
      (
        program: string,
        args: string[],
        options: ExecFileOptionsWithStringEncoding,
        done: (error: ExecFileException | null, stdout: string) => void,
      ) => {
        expect(args.at(-1)).toBe('-');
        return child.execFile(
          process.execPath,
          ['-e', program],
          program === delayedReply ? { ...options, timeout: 50 } : options,
          done,
        );
      },
    ),
  };
});

async function scanner(
  executable: string,
  definitions = ['main.cvd', 'daily.cld', 'bytecode.cvd'],
) {
  const signatures = await mkdtemp(join(tmpdir(), 'PRISMA signatures '));
  onTestFinished(() => rm(signatures, { recursive: true, force: true }));
  for (const name of definitions) await writeFile(join(signatures, name), '');
  return new DesktopDocumentScanner({ executable, signatures });
}

describe('Desktop document scanner', () => {
  beforeEach(() => {
    vi.mocked(execFile).mockClear();
  });

  it.each([...new Set([MAXIMUM_DOCUMENT_PDF_BYTES, largePdfBytes])])(
    'delivers exactly the original %i bytes to the scanner before accepting its clean verdict',
    async (size) => {
      const bytes = originalBytes(size);
      const expected = sha256(bytes);
      const local = await scanner(`
      const digest = require('node:crypto').createHash('sha256');
      process.stdin.on('data', chunk => digest.update(chunk));
      process.stdin.on('end', () => {
        if (digest.digest('hex') === '${expected}') console.log('stdin: OK');
      });
    `);
      await expect(local.scan(bytes)).resolves.toEqual({
        outcome: 'clean',
        engine: 'ClamAV (local)',
        scannedAt: expect.any(Date),
      });
      expect(execFile).toHaveBeenCalledTimes(1);
      expect(sha256(bytes)).toBe(expected);
    },
  );

  it('refuses a failed scan of a 25 MiB original without retrying or mutating it', async () => {
    const bytes = originalBytes(largePdfBytes);
    const expected = sha256(bytes);
    const local = await scanner(`
      process.stdin.once('data', () => process.exit(2));
    `);
    await expect(local.scan(bytes)).resolves.toBe('unavailable');
    expect(execFile).toHaveBeenCalledTimes(1);
    expect(sha256(bytes)).toBe(expected);
  });

  it.each([
    ['', 0, 'unavailable'],
    ['OK', 0, 'unavailable'],
    ['stdin: OK\nextra output', 0, 'unavailable'],
    ['stdin: OK', 2, 'unavailable'],
    ['stdin: OK', 1, 'unavailable'],
    ['stdin: Example FOUND', 0, 'unavailable'],
    ['stdin: Example FOUND', 1, 'threat'],
  ])('maps stdout %j and exit code %i to %s', async (stdout, code, result) => {
    const local = await scanner(`
      process.stdin.resume();
      process.stdout.write(${JSON.stringify(stdout)});
      process.exitCode = ${code};
    `);
    await expect(local.scan(Buffer.from('sample'))).resolves.toBe(result);
  });

  it('refuses a verdict after the configured deadline', async () => {
    const local = await scanner(delayedReply);
    await expect(local.scan(Buffer.from('sample'))).resolves.toBe(
      'unavailable',
    );
    expect(execFile).toHaveBeenCalledWith(
      delayedReply,
      expect.any(Array),
      expect.objectContaining({ timeout: 60_000 }),
      expect.any(Function),
    );
  });

  it('does not start a process without a runtime or complete definitions', async () => {
    const bytes = Buffer.from('sample');
    const absent = new DesktopDocumentScanner(undefined);
    const incomplete = await scanner('console.log("stdin: OK")', [
      'main.cvd',
      'daily.cld',
    ]);
    await expect(absent.scan(bytes)).resolves.toBe('unavailable');
    await expect(incomplete.scan(bytes)).resolves.toBe('unavailable');
    expect(execFile).not.toHaveBeenCalled();
  });
});
