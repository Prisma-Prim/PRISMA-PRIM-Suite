// @vitest-environment node
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { audioInventory, matchesReceipt, position } from './case-audio';

const caseId = '00000000-0000-4000-8000-000000000001';
const identity = {
  caseId,
  documentId: '00000000-0000-4000-8000-000000000002',
  versionId: '00000000-0000-4000-8000-000000000003',
  sha256: 'b'.repeat(64),
};
const original = { startMs: 1_030_000, endMs: 1_030_001 };
const pcm = Buffer.from('0102030405060708', 'hex');
const wave = Buffer.concat([
  Buffer.from(
    '524946462c00000057415645666d74201000000001000100401f0000401f0000010008006461746108000000',
    'hex',
  ),
  pcm,
]);
const row = {
  ...identity,
  scope: 'pcm_bytes_only',
  clipId: '00000000-0000-4000-8000-000000000004',
  clipStartMs: 900_000,
  clipDurationMs: 150_000,
  startMs: 130_000,
  endMs: 130_001,
  original,
  frames: 8,
  pcmSha256: createHash('sha256').update(pcm).digest('hex'),
};
const inventory = {
  current: { ...identity, durationMs: 1_050_000, revision: 2 },
  inspections: [row],
  truncated: false,
};

it('preserves fractional coordinates and sends only the locked source and local range', () => {
  const entry = audioInventory(inventory, caseId)?.receipts[0];
  expect(entry?.selection).toEqual({
    documentId: identity.documentId,
    versionId: identity.versionId,
    sha256: identity.sha256,
    clipId: row.clipId,
    startMs: 130_000,
    endMs: 130_001,
  });
  expect(position(original.startMs)).toBe('17:10');
  expect(position(original.endMs)).toBe('17:10.001');
  expect(audioInventory({ current: null }, caseId)).toBeNull();
  expect(
    audioInventory({ ...inventory, inspections: [] }, caseId)?.receipts,
  ).toHaveLength(0);
});

it.each([
  { caseId: identity.versionId },
  { documentId: caseId },
  { versionId: identity.documentId },
  { sha256: 'c'.repeat(64) },
  { original: { ...original, startMs: 130_000 } },
  { scope: 'approved' },
  { clipId: '' },
  { clipDurationMs: 150_001 },
  { frames: 9 },
  { pcmSha256: 'not-a-digest' },
  { startMs: 130000.1 },
  { endMs: 130_000 },
])('rejects a mismatched inspection %j', (change) => {
  expect(() =>
    audioInventory(
      { ...inventory, inspections: [{ ...row, ...change }] },
      caseId,
    ),
  ).toThrow();
});

it('does not render a duplicate, a cross-Case inventory or a list beyond its limit', () => {
  expect(() =>
    audioInventory({ ...inventory, inspections: [row, row] }, caseId),
  ).toThrow();
  expect(() => audioInventory(inventory, identity.documentId)).toThrow();
  expect(() =>
    audioInventory(
      { ...inventory, inspections: Array.from({ length: 26 }, () => row) },
      caseId,
    ),
  ).toThrow();
});

it('checks canonical header, type, length and PCM hash before decoding', async () => {
  const receipt = audioInventory(inventory, caseId)?.receipts[0];
  if (!receipt) throw new Error('Missing fixture receipt');
  const verify = (bytes: Buffer, type = 'audio/wav') =>
    matchesReceipt(new Blob([new Uint8Array(bytes)], { type }), receipt);
  expect(await verify(wave)).toBe(true);
  expect(await verify(wave, 'text/plain')).toBe(false);
  expect(await verify(wave.subarray(0, -1))).toBe(false);
  for (const offset of [0, 4, 8, 22, 24, 34, 40, 44, 51]) {
    const changed = Buffer.from(wave);
    changed.writeUInt8(changed.readUInt8(offset) ^ 1, offset);
    expect(await verify(changed)).toBe(false);
  }
});
