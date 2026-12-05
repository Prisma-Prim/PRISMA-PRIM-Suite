import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runtimeSources, verifyArchive } from './desktop/runtime.mjs';

test('selects independently pinned native Node downloads and the PostgreSQL 17 source', () => {
  const silicon = runtimeSources('darwin', 'arm64');
  const intel = runtimeSources('darwin', 'x64');
  const windows = runtimeSources('win32', 'x64');

  assert.match(silicon.node.url, /node-v24\..*-darwin-arm64\.tar\.gz$/);
  assert.match(intel.node.url, /node-v24\..*-darwin-x64\.tar\.gz$/);
  assert.match(windows.node.url, /node-v24\..*-win-x64\.zip$/);
  assert.equal(
    new Set([silicon.node.sha256, intel.node.sha256, windows.node.sha256]).size,
    3,
  );
  assert.match(silicon.postgres.url, /postgresql-17\..*\.tar\.bz2$/);
  assert.deepEqual(intel.postgres, silicon.postgres);
  assert.deepEqual(windows.postgres, silicon.postgres);
  assert.throws(
    () => runtimeSources('win32', 'arm64'),
    /unsupported desktop target/i,
  );
});

test('refuses a downloaded archive when its content differs from the pin', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'prisma desktop archives '));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const archive = join(directory, 'fixture');
  const expected =
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  await writeFile(archive, 'abc');
  await verifyArchive(archive, expected);

  await writeFile(archive, 'abcd');
  await assert.rejects(verifyArchive(archive, expected), /SHA-256 mismatch/);
});
