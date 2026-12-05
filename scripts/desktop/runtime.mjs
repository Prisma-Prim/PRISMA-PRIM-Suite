import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

const nodeVersion = '24.19.0';
const nodeArchives = {
  'darwin-arm64': {
    extension: 'tar.gz',
    sha256: '8294b7aa9b03997481c06babf1e8b270c859358f27da57a11509afe537ac381d',
  },
  'darwin-x64': {
    extension: 'tar.gz',
    sha256: 'd1b5e999db158c62fe8f7267a4476b035d8bd93b1a605bac24a3f0dd166e3316',
  },
  'win-x64': {
    extension: 'zip',
    sha256: '57f71ab3652e797d84acddc79c81cc9ff1c6ddb2a1974cdb83f00fee9bff4c73',
  },
};

// Match the application's documented major version. The source archive is
// portable; each distribution builds or stages its own native executables.
const postgresVersion = '17.12';
const postgres = {
  url: `https://ftp.postgresql.org/pub/source/v${postgresVersion}/postgresql-${postgresVersion}.tar.bz2`,
  sha256: '9cf136a703d8ee2f83465c43be4e9e8e7930c82b0bfba13be7e2537be769ac55',
};

const clamVersion = '1.5.5';
const clamRoot = `https://github.com/Cisco-Talos/clamav/releases/download/clamav-${clamVersion}/clamav-${clamVersion}`;

export const scannerSource = {
  url: `${clamRoot}.tar.gz`,
  sha256: '90284644e5568732c15fc4f4312fd0f09ac14c14e5b29fba3909d4da4e281b1e',
};

export function runtimeSources(platform, arch) {
  const key = `${platform === 'win32' ? 'win' : platform}-${arch}`;
  const archive = nodeArchives[key];
  if (!archive)
    throw new Error(`Unsupported desktop target ${platform}/${arch}.`);
  const name = `node-v${nodeVersion}-${key}`;
  return {
    node: {
      name,
      url: `https://nodejs.org/dist/v${nodeVersion}/${name}.${archive.extension}`,
      sha256: archive.sha256,
    },
    postgres: { ...postgres },
    scanner:
      platform === 'win32'
        ? {
            url: `${clamRoot}.win.x64.zip`,
            sha256:
              '90169f5e551010bfbd0208b50d9b2fa8988ef396cccbd46b0cc8cae03e22a4a4',
          }
        : {
            url: `${clamRoot}.macos.universal.pkg`,
            sha256:
              'b69eecbfc4eba394d7ee44b07abe9d0215801c14819465876b6e5c739205fb51',
          },
  };
}

export async function verifyArchive(file, expected) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) {
    hash.update(chunk);
  }
  if (hash.digest('hex') !== expected) {
    throw new Error(`SHA-256 mismatch for ${file}.`);
  }
}
