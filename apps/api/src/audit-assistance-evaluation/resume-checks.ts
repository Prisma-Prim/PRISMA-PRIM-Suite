import type { Check } from './report.js';

/** One piece a reading step reports, as its receipt states it. */
export interface ProcessedPiece {
  pieceId: string;
  state: string;
  reason: string | null;
  /** The reading attempt this entry records, when the receipt states it. */
  attemptsUsed?: number;
}

/** What a dossier's reading left behind, for the resume checks. */
export interface ResumeEvidence {
  /** The pieces uploaded to the dossier. */
  uploads: number;
  /** The stored step receipts, in the order they were recorded. */
  receipts: readonly { key: string; processed: readonly ProcessedPiece[] }[];
  /** The stored reading ids of the dossier. */
  readings: readonly string[];
  /** The steps the client saw, in order. */
  steps: readonly { processed: readonly ProcessedPiece[] }[];
}

/**
 * The transient reading failures, as agent audit assistance PRD §6 states
 * them: each earns its piece one more reading, never more. The evaluation
 * keeps its own copy, so it judges the contract rather than the code.
 */
const RETRYABLE_FAILURES: ReadonlySet<string> = new Set([
  'time_limit',
  'parser_error',
]);

/**
 * Entries of a piece processed again, beyond the one retry a transient
 * failure earns: a piece is processed once, or twice when its first reading
 * failed transiently.
 */
export function repeatedPieces(
  entries: readonly ProcessedPiece[],
): ProcessedPiece[] {
  const earlier = new Map<string, ProcessedPiece[]>();
  const repeated: ProcessedPiece[] = [];
  // Receipts recorded at the same instant tie, so a piece's attempts are
  // ordered by their own attempt number; the sort is stable for the rest.
  const ordered = [...entries].sort(
    (left, right) => (left.attemptsUsed ?? 0) - (right.attemptsUsed ?? 0),
  );
  for (const entry of ordered) {
    const before = earlier.get(entry.pieceId) ?? [];
    const [first] = before;
    const retry =
      before.length === 1 &&
      first?.state === 'failed' &&
      first.reason !== null &&
      RETRYABLE_FAILURES.has(first.reason);
    if (before.length > 0 && !retry) repeated.push(entry);
    earlier.set(entry.pieceId, [...before, entry]);
  }
  return repeated;
}

/** Entries of `after` that process a piece of `before` again, beyond its one retry. */
export function rereadAfter(
  before: readonly ProcessedPiece[],
  after: readonly ProcessedPiece[],
): ProcessedPiece[] {
  const earlier = new Set(before.map((entry) => entry.pieceId));
  return repeatedPieces([...before, ...after]).filter(
    (entry) => after.includes(entry) && earlier.has(entry.pieceId),
  );
}

/** Resume proof: no piece read twice but for its one retry, one receipt per step key. */
export function resumeChecks(
  dossier: string,
  evidence: ResumeEvidence,
): Omit<Check, 'group'>[] {
  const processed = evidence.receipts.flatMap((receipt) => receipt.processed);
  const pieces = new Set(processed.map((entry) => entry.pieceId));
  const readings = evidence.readings;
  const keys = evidence.receipts.map((receipt) => receipt.key);
  const stepPieces = evidence.steps.flatMap((step) => step.processed);
  return [
    {
      subject: `${dossier}: each piece processed by one step receipt, or two for the one retry of a transient failure`,
      expected: String(evidence.uploads),
      actual: `${String(processed.length)} processed, ${String(pieces.size)} distinct`,
      met:
        pieces.size === evidence.uploads &&
        repeatedPieces(processed).length === 0,
    },
    {
      subject: `${dossier}: one reading per piece`,
      expected: String(evidence.uploads),
      actual: String(readings.length),
      met:
        readings.length === evidence.uploads &&
        new Set(readings).size === readings.length,
    },
    {
      subject: `${dossier}: one receipt per step key`,
      expected: 'distinct keys',
      actual: JSON.stringify(keys.length),
      met: new Set(keys).size === keys.length,
    },
    {
      subject: `${dossier}: steps seen by the resuming client never repeat a piece, but for the one retry of a transient failure`,
      expected: 'disjoint',
      actual: JSON.stringify(stepPieces.length),
      met: repeatedPieces(stepPieces).length === 0,
    },
  ];
}
