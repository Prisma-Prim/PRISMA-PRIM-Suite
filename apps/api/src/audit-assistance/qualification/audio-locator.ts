interface AudioSourceIdentity {
  readonly documentId: string;
  readonly versionId: string;
  readonly sha256: string;
}

/** Integer milliseconds, with an inclusive start and exclusive end. */
interface MillisecondSpan {
  readonly startMs: number;
  readonly endMs: number;
}

interface AudioSource extends AudioSourceIdentity {
  readonly durationMs: number;
}

interface AudioInspection {
  readonly source: AudioSourceIdentity;
  readonly clipId: string;
  readonly clipStartMs: number;
  readonly clipDurationMs: number;
  /** Clip-relative ranges actually inspected, not the ranges merely requested. */
  readonly inspected: readonly MillisecondSpan[];
}

interface AudioLocatorProposal extends AudioSourceIdentity, MillisecondSpan {
  readonly clipId: string;
}

interface LocatorInput {
  readonly enabled?: boolean;
  readonly source: AudioSource;
  readonly inspection: AudioInspection;
  readonly proposal: unknown;
}

type AudioLocatorResult =
  | { kind: 'disabled' }
  | {
      kind: 'invalid';
      reason:
        | 'invalid_inspection'
        | 'invalid_proposal'
        | 'source_mismatch'
        | 'clip_mismatch';
    }
  | { kind: 'not_inspected' }
  | {
      kind: 'located';
      locator: AudioSourceIdentity & {
        clipId: string;
        original: MillisecondSpan;
        inspected: MillisecondSpan;
      };
    };

const MAX_INSPECTED_SPANS = 256;
const PROPOSAL_FIELDS = [
  'documentId',
  'versionId',
  'sha256',
  'clipId',
  'startMs',
  'endMs',
];

function isIdentifier(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value)
  );
}

function isSha256(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

function isMillisecond(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isSpan(value: unknown, durationMs: number): boolean {
  if (!isRecord(value)) return false;
  const { startMs, endMs } = value;
  return (
    isMillisecond(startMs) &&
    isMillisecond(endMs) &&
    startMs < endMs &&
    endMs <= durationMs
  );
}

function sameSource(
  left: AudioSourceIdentity,
  right: AudioSourceIdentity,
): boolean {
  return (
    left.documentId === right.documentId &&
    left.versionId === right.versionId &&
    left.sha256 === right.sha256
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseProposal(
  value: unknown,
  durationMs: number,
): AudioLocatorProposal | undefined {
  if (
    !isRecord(value) ||
    Object.keys(value).length !== PROPOSAL_FIELDS.length ||
    !PROPOSAL_FIELDS.every((field) => Object.hasOwn(value, field))
  )
    return undefined;

  const { documentId, versionId, sha256, clipId, startMs, endMs } = value;
  if (
    !isIdentifier(documentId) ||
    !isIdentifier(versionId) ||
    !isSha256(sha256) ||
    !isIdentifier(clipId) ||
    !isMillisecond(startMs) ||
    !isMillisecond(endMs) ||
    startMs >= endMs ||
    endMs > durationMs
  )
    return undefined;
  return { documentId, versionId, sha256, clipId, startMs, endMs };
}

function coveringSpan(
  ranges: readonly MillisecondSpan[],
  requested: MillisecondSpan,
): MillisecondSpan | undefined {
  let combined: MillisecondSpan | undefined;
  for (const range of [...ranges].sort((a, b) => a.startMs - b.startMs)) {
    if (!combined || range.startMs > combined.endMs) {
      if (
        combined &&
        combined.startMs <= requested.startMs &&
        combined.endMs >= requested.endMs
      )
        return combined;
      combined = range;
    } else {
      combined = {
        startMs: combined.startMs,
        endMs: Math.max(combined.endMs, range.endMs),
      };
    }
  }
  return combined &&
    combined.startMs <= requested.startMs &&
    combined.endMs >= requested.endMs
    ? combined
    : undefined;
}

/**
 * Disabled pilot seam. The caller must attest the current, authorized source and
 * the clip inspection independently of the untrusted proposal. This qualifies
 * coordinates only; it neither checks media bytes nor validates what they prove.
 */
export function qualifyAudioLocator({
  enabled = false,
  source,
  inspection,
  proposal,
}: LocatorInput): AudioLocatorResult {
  if (enabled !== true) return { kind: 'disabled' };
  const { documentId, versionId, sha256, durationMs } = source;
  const { clipId, clipStartMs, clipDurationMs, inspected } = inspection;
  if (
    !isIdentifier(documentId) ||
    !isIdentifier(versionId) ||
    !isSha256(sha256) ||
    !isIdentifier(clipId) ||
    !isMillisecond(durationMs) ||
    !isMillisecond(clipStartMs) ||
    !isMillisecond(clipDurationMs) ||
    clipDurationMs === 0 ||
    clipStartMs > durationMs - clipDurationMs ||
    !Array.isArray(inspected) ||
    inspected.length > MAX_INSPECTED_SPANS
  )
    return { kind: 'invalid', reason: 'invalid_inspection' };
  for (const span of inspected) {
    if (!isSpan(span, clipDurationMs))
      return { kind: 'invalid', reason: 'invalid_inspection' };
  }

  const parsed = parseProposal(proposal, clipDurationMs);
  if (!parsed) return { kind: 'invalid', reason: 'invalid_proposal' };
  if (!sameSource(source, inspection.source) || !sameSource(source, parsed))
    return { kind: 'invalid', reason: 'source_mismatch' };
  if (parsed.clipId !== clipId)
    return { kind: 'invalid', reason: 'clip_mismatch' };

  const coverage = coveringSpan(inspected, parsed);
  if (!coverage) return { kind: 'not_inspected' };
  const inOriginal = ({
    startMs,
    endMs,
  }: MillisecondSpan): MillisecondSpan => ({
    startMs: clipStartMs + startMs,
    endMs: clipStartMs + endMs,
  });
  return {
    kind: 'located',
    locator: {
      documentId,
      versionId,
      sha256,
      clipId,
      original: inOriginal(parsed),
      inspected: inOriginal(coverage),
    },
  };
}
