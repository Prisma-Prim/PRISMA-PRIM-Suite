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
