const hash = /^[a-f0-9]{64}$/u;
const id = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u;

function invalid(): never {
  throw new Error('Invalid Case recording response.');
}
function fields(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return new Map<string, unknown>(Object.entries(value));
}
function token(value: unknown, pattern: RegExp) {
  if (typeof value !== 'string' || !pattern.test(value)) invalid();
  return value;
}
function integer(value: unknown, max: number, min = 0) {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  )
    invalid();
  return value;
}

/** Never combine a clock, digest or link from different revisions or Cases. */
export function audioInventory(value: unknown, caseId: string) {
  const payload = fields(value);
  if (payload.get('current') === null) return null;
  const source = fields(payload.get('current'));
  const documentId = token(source.get('documentId'), id);
  const versionId = token(source.get('versionId'), id);
  const sha256 = token(source.get('sha256'), hash);
  const revision = integer(source.get('revision'), 3, 1);
  const durationMs = integer(source.get('durationMs'), 1_200_000, 1);
  const rows = payload.get('inspections');
  const truncated = payload.get('truncated');
  if (
    source.get('caseId') !== caseId ||
    !Array.isArray(rows) ||
    rows.length > 25 ||
    typeof truncated !== 'boolean'
  )
    invalid();
  const seen = new Set<string>();
  const receipts = rows.map((entry: unknown) => {
    const row = fields(entry);
    const clipId = token(row.get('clipId'), id);
    const clipStartMs = integer(row.get('clipStartMs'), durationMs);
    const clipDurationMs = integer(
      row.get('clipDurationMs'),
      Math.min(180_000, durationMs - clipStartMs),
      1,
    );
    const startMs = integer(row.get('startMs'), clipDurationMs);
    const endMs = integer(
      row.get('endMs'),
      Math.min(clipDurationMs, startMs + 30_000),
      startMs + 1,
    );
    const original = fields(row.get('original'));
    const frames = (endMs - startMs) * 8;
    const pcmSha256 = token(row.get('pcmSha256'), hash);
    if (
      seen.has(clipId) ||
      row.get('scope') !== 'pcm_bytes_only' ||
      row.get('caseId') !== caseId ||
      row.get('documentId') !== documentId ||
      row.get('versionId') !== versionId ||
      row.get('sha256') !== sha256 ||
      original.get('startMs') !== clipStartMs + startMs ||
      original.get('endMs') !== clipStartMs + endMs ||
      row.get('frames') !== frames
    )
      invalid();
    seen.add(clipId);
    return {
      selection: { documentId, versionId, sha256, clipId, startMs, endMs },
      clipStartMs,
      frames,
      pcmSha256,
    };
  });
  return { sha256, revision, durationMs, receipts, truncated };
}
export type AudioInventory = NonNullable<ReturnType<typeof audioInventory>>;
export type AudioReceipt = AudioInventory['receipts'][number];

export function position(ms: number) {
  return (
    String(Math.floor(ms / 60000)).padStart(2, '0') +
    ':' +
    String(Math.floor(ms / 1000) % 60).padStart(2, '0') +
    (ms % 1000 ? '.' + String(ms % 1000).padStart(3, '0') : '')
  );
}

function hex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
}

/** Validate the exact PCM encoding before handing server bytes to a media decoder. */
export async function matchesReceipt(
  blob: Blob,
  { frames, pcmSha256 }: AudioReceipt,
) {
  if (blob.type !== 'audio/wav' || blob.size !== 44 + frames) return false;
  const header = await blob.slice(0, 44).arrayBuffer();
  const view = new DataView(header);
  if (
    view.getUint32(0) !== 0x52494646 ||
    view.getUint32(4, true) !== frames + 36 ||
    hex(header.slice(8, 40)) !==
      '57415645666d74201000000001000100401f0000401f00000100080064617461' ||
    view.getUint32(40, true) !== frames
  )
    return false;
  const digest = await crypto.subtle.digest(
    'SHA-256',
    await blob.slice(44).arrayBuffer(),
  );
  return hex(digest) === pcmSha256;
}
