import { execFile } from 'node:child_process';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { postgresEnvironment } from './postgres.mjs';

const execute = promisify(execFile);
export const initialSignatureUpdateTimeout = 10 * 60 * 1000;

export async function provisionScanner(root, profile) {
  const windows = process.platform === 'win32';
  const program = (name) =>
    join(root, 'scanner', windows ? `${name}.exe` : join('bin', name));
  const certificates = join(root, 'scanner', 'certs');
  const signatures = join(profile, 'scanner-signatures');
  const configuration = join(profile, 'freshclam.conf');
  await access(program('clamscan'));
  await mkdir(signatures, { mode: 0o700, recursive: true });
  await writeFile(
    configuration,
    'DatabaseMirror database.clamav.net\nMaxAttempts 1\n',
    { mode: 0o600 },
  );

  const controller = new AbortController();
  let running;
  function update() {
    running ??= execute(
      program('freshclam'),
      [
        `--config-file=${configuration}`,
        `--datadir=${signatures}`,
        `--log=${join(profile, 'scanner-update.log')}`,
      ],
      {
        timeout: initialSignatureUpdateTimeout,
        signal: controller.signal,
        windowsHide: true,
        env: { ...postgresEnvironment(), CVD_CERTS_DIR: certificates },
      },
    )
      .catch(() => {
        // Uploads still fail closed when signatures are absent or stale.
        // Retain already-installed definitions after a network interruption.
      })
      .finally(() => {
        running = undefined;
      });
  }
  update();
  const timer = setInterval(update, 12 * 60 * 60 * 1000);
  timer.unref();

  return {
    environment: {
      CVD_CERTS_DIR: certificates,
      PRISMA_DESKTOP_CLAMSCAN: program('clamscan'),
      PRISMA_DESKTOP_CLAM_SIGNATURES: signatures,
    },
    async stop() {
      clearInterval(timer);
      controller.abort();
      await running;
    },
  };
}
