import { describe, expect, it } from 'vitest';
import { qualifyAudioLocator } from './audio-locator.js';

const source = {
  documentId: 'fixture-audio',
  versionId: 'fixture-v3',
  sha256: 'a'.repeat(64),
  durationMs: 1_800_000,
};
const inspection = {
  source,
  clipId: 'fixture-clip',
  clipStartMs: 900_000,
  clipDurationMs: 240_000,
  inspected: [
    { startMs: 120_000, endMs: 150_000 },
    { startMs: 180_000, endMs: 230_000 },
  ],
};
const proposal = {
  documentId: source.documentId,
  versionId: source.versionId,
  sha256: source.sha256,
  clipId: inspection.clipId,
  startMs: 130_000,
  endMs: 144_000,
};
const input = { enabled: true, source, inspection, proposal };

describe('isolated audio locator qualification', () => {
  it('is disabled unless deliberately enabled', () => {
    expect(qualifyAudioLocator({ source, inspection, proposal })).toEqual({
      kind: 'disabled',
    });
  });

  it('converts 02:10 from a clip starting at 15:00 to 17:10 in the same original', () => {
    const { documentId, versionId, sha256 } = source;
    expect(qualifyAudioLocator(input)).toEqual({
      kind: 'located',
      locator: {
        documentId,
        versionId,
        sha256,
        clipId: inspection.clipId,
        original: { startMs: 1_030_000, endMs: 1_044_000 },
        inspected: { startMs: 1_020_000, endMs: 1_050_000 },
      },
    });
  });

  it.each([
    { documentId: 'same-name-other-document' },
    { versionId: 'fixture-v2' },
    { sha256: 'b'.repeat(64) },
  ])(
    'does not silently relocate evidence from a different source (%o)',
    (change) => {
      expect(
        qualifyAudioLocator({ ...input, proposal: { ...proposal, ...change } }),
      ).toEqual({
        kind: 'invalid',
        reason: 'source_mismatch',
      });
    },
  );

  it('does not resolve a stale inspection even when the proposal names the current source', () => {
    expect(
      qualifyAudioLocator({
        ...input,
        inspection: {
          ...inspection,
          source: { ...source, versionId: 'fixture-v2' },
        },
      }),
    ).toEqual({ kind: 'invalid', reason: 'source_mismatch' });
  });

  it('does not reinterpret a timestamp proposed for a different clip', () => {
    expect(
      qualifyAudioLocator({
        ...input,
        proposal: { ...proposal, clipId: 'other-clip' },
      }),
    ).toEqual({ kind: 'invalid', reason: 'clip_mismatch' });
  });

  it.each([
    { startMs: -1 },
    { startMs: 130_000.1 },
    { startMs: NaN },
    { startMs: '130000' },
    { endMs: Infinity },
    { endMs: 130_000 },
    { endMs: 129_999 },
    { endMs: 240_001 },
    { endMs: Number.MAX_SAFE_INTEGER + 1 },
  ])('rejects invalid millisecond coordinates (%o)', (change) => {
    expect(
      qualifyAudioLocator({ ...input, proposal: { ...proposal, ...change } }),
    ).toEqual({
      kind: 'invalid',
      reason: 'invalid_proposal',
    });
  });

  it('rejects an incorrect digest representation and refuses provider-supplied approval', () => {
    for (const changes of [{ sha256: 'A'.repeat(64) }, { verified: true }]) {
      expect(
        qualifyAudioLocator({
          ...input,
          proposal: { ...proposal, ...changes },
        }),
      ).toEqual({ kind: 'invalid', reason: 'invalid_proposal' });
    }
  });

  it('rejects a clip past the original duration', () => {
    expect(
      qualifyAudioLocator({
        ...input,
        inspection: { ...inspection, clipStartMs: 1_700_000 },
      }),
    ).toEqual({ kind: 'invalid', reason: 'invalid_inspection' });
  });

  it('rejects impossible inspected metadata rather than dropping the invalid parts', () => {
    expect(
      qualifyAudioLocator({
        ...input,
        inspection: {
          ...inspection,
          inspected: [...inspection.inspected, { startMs: 0, endMs: 240_001 }],
        },
      }),
    ).toEqual({ kind: 'invalid', reason: 'invalid_inspection' });
  });

  it.each([
    [{ startMs: 110_000, endMs: 130_000 }, inspection.inspected],
    [{ startMs: 140_000, endMs: 190_000 }, inspection.inspected],
    [{ startMs: 150_000, endMs: 180_000 }, inspection.inspected],
    [{ startMs: 130_000, endMs: 144_000 }, []],
  ])(
    'reports any uncovered portion as not inspected (%o)',
    (range, inspected) => {
      expect(
        qualifyAudioLocator({
          ...input,
          inspection: { ...inspection, inspected },
          proposal: { ...proposal, ...range },
        }),
      ).toEqual({ kind: 'not_inspected' });
    },
  );

  it('treats a one-millisecond gap between two inspected spans as uninspected', () => {
    expect(
      qualifyAudioLocator({
        ...input,
        inspection: {
          ...inspection,
          inspected: [
            { startMs: 120_000, endMs: 138_000 },
            { startMs: 138_001, endMs: 150_000 },
          ],
        },
      }),
    ).toEqual({ kind: 'not_inspected' });
  });

  it('rejects sparse or excessively fragmented inspection metadata', () => {
    const sparse = [...inspection.inspected];
    sparse.length = 5;
    for (const inspected of [
      sparse,
      Array.from({ length: 257 }, () => ({ startMs: 0, endMs: 1 })),
    ]) {
      expect(
        qualifyAudioLocator({
          ...input,
          inspection: { ...inspection, inspected },
        }),
      ).toEqual({ kind: 'invalid', reason: 'invalid_inspection' });
    }
  });

  it('uses the union of adjacent or overlapping inspected spans but never bridges a hole', () => {
    const located = qualifyAudioLocator({
      ...input,
      inspection: {
        ...inspection,
        inspected: [
          { startMs: 140_000, endMs: 150_000 },
          { startMs: 120_000, endMs: 135_000 },
          { startMs: 132_000, endMs: 140_000 },
        ],
      },
    });
    expect(located).toMatchObject({
      kind: 'located',
      locator: { inspected: { startMs: 1_020_000, endMs: 1_050_000 } },
    });
  });

  it('allows the half-open end exactly at the end of the original', () => {
    const located = qualifyAudioLocator({
      ...input,
      inspection: {
        ...inspection,
        clipStartMs: 1_560_000,
        inspected: [{ startMs: 0, endMs: 240_000 }],
      },
      proposal: { ...proposal, startMs: 0, endMs: 240_000 },
    });
    expect(located).toMatchObject({
      kind: 'located',
      locator: { original: { startMs: 1_560_000, endMs: source.durationMs } },
    });
  });
});
