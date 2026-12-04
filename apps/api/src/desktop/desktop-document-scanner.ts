import { execFile } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import type { PrivateDocumentScanner } from '../documents/document-malware-scanner.js';

type ScanResult = Awaited<ReturnType<PrivateDocumentScanner['scan']>>;

export async function desktopVirusDefinitionsPresent(
  directory: string,
): Promise<boolean> {
  try {
    const files = await readdir(directory);
    return ['main', 'daily', 'bytecode'].every(
      (name) => files.includes(`${name}.cvd`) || files.includes(`${name}.cld`),
    );
  } catch {
    return false;
  }
}

export class DesktopDocumentScanner implements PrivateDocumentScanner {
  private current = Promise.resolve();

  constructor(
    private readonly runtime:
      { executable: string; signatures: string } | undefined,
  ) {}

  async scan(bytes: Buffer): Promise<ScanResult> {
    const runtime = this.runtime;
    if (!runtime) return 'unavailable';
    const result = this.current.then(() => this.run(runtime, bytes));
    this.current = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async run(
    runtime: { executable: string; signatures: string },
    bytes: Buffer,
  ): Promise<ScanResult> {
    if (!(await desktopVirusDefinitionsPresent(runtime.signatures)))
      return 'unavailable';
    return new Promise((resolve) => {
      const child = execFile(
        runtime.executable,
        [
          `--database=${runtime.signatures}`,
          '--official-db-only',
          '--fail-if-cvd-older-than=7',
          '--alert-exceeds-max',
          '--no-summary',
          '--stdout',
          '-',
        ],
        {
          encoding: 'utf8',
          maxBuffer: 16_384,
          timeout: 60_000,
          windowsHide: true,
        },
        (error, stdout) => {
          const output = stdout.trim();
          if (!error && output === 'stdin: OK') {
            resolve({
              outcome: 'clean',
              engine: 'ClamAV (local)',
              scannedAt: new Date(),
            });
          } else if (
            error?.code === 1 &&
            /^stdin: [^\r\n]+ FOUND$/.test(output)
          ) {
            resolve('threat');
          } else {
            resolve('unavailable');
          }
        },
      );
      // The executable can stop before it consumes stdin (for example if its
      // signature files are unavailable). Only its complete verdict is accepted.
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(bytes);
    });
  }
}
