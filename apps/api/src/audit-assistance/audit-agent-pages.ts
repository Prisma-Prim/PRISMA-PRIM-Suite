import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { FieldFinding } from './findings.js';

/**
 * The bounds of the agent channel's read replies. A reader (the MCP server,
 * the OpenAPI contract) accepts at least these: a list cut here says so with
 * its truncated flag, and a cursor continues it.
 */
export const AGENT_READ_LIMITS = {
  /** Dossiers per page of the dossier list. */
  dossiers: 25,
  /** Pieces per page of the piece inventory. */
  pieces: 25,
  /** Blocking pieces listed with each inventory page. */
  blockers: 200,
  /** Reading issues listed per piece; `issueCounts` counts them all. */
  pieceIssues: 50,
  /** Issue codes counted per piece. */
  pieceIssueCodes: 50,
  /** Passage locators listed per piece; `list_piece_passages` lists them all. */
  pieceLocators: 50,
  /** Candidates of one field per findings page. */
  findingCandidates: 200,
  /** Comparisons of one field per findings page. */
  findingComparisons: 500,
  /** Serialized candidates and comparisons per findings page. */
  findingPageBytes: 1024 * 1024,
  /** Passages per page of a piece's passage list. */
  passages: 100,
  /** UTF-16 code units of a passage preview. */
  passagePreview: 280,
  /**
   * UTF-16 code units of one part of a passage read: even at six JSON bytes
   * a unit (an escaped control character), a part stays well under the MCP
   * server's 2 MiB reply limit, while a stored passage may hold 2 MiB.
   */
  passagePart: 64 * 1024,
  /** Hits per page of a dossier text search. */
  searchHits: 20,
  /** UTF-16 code units of context on each side of a search match. */
  searchContext: 120,
  /** UTF-16 code units of a search query. */
  searchQuery: 200,
} as const;

export function invalidCursor(): BadRequestException {
  return new BadRequestException({
    code: 'invalid_cursor',
    message: 'The cursor is not one this request returned.',
  });
}

/** A page cursor made on another reading of the dossier. */
export function staleReadingPage(): ConflictException {
  return new ConflictException({
    code: 'stale_reading',
    message: 'The dossier reading changed; start again from the first page.',
  });
}

const CURSOR = /^[A-Za-z0-9_-]{1,512}$/u;

/** An opaque position: base64url JSON of identifiers and offsets already shown. */
export function encodeCursor(parts: readonly (string | number)[]): string {
  return Buffer.from(JSON.stringify(parts), 'utf8').toString('base64url');
}

function decodeCursor(value: unknown): unknown[] {
  if (typeof value !== 'string' || !CURSOR.test(value)) throw invalidCursor();
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  if (!Array.isArray(parsed)) throw invalidCursor();
  return parsed;
}

function offset(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw invalidCursor();
  return value;
}

/** The reading a cursor was made on: a page never mixes two readings. */
function readingMark(readingSnapshotHash: string): string {
  return readingSnapshotHash.slice(0, 16);
}

/**
 * Offsets of a page cursor bound to one reading of the dossier and to one
 * request shape (`scope`); `count` offsets follow the two marks.
 */
export function readingCursor(
  value: unknown,
  readingSnapshotHash: string,
  scope: string,
  count: number,
): number[] | null {
  if (value === undefined) return null;
  const parts = decodeCursor(value);
  if (parts.length !== count + 2 || parts[1] !== scope) throw invalidCursor();
  if (parts[0] !== readingMark(readingSnapshotHash)) throw staleReadingPage();
  return parts.slice(2).map(offset);
}

export function encodeReadingCursor(
  readingSnapshotHash: string,
  scope: string,
  offsets: readonly number[],
): string {
  return encodeCursor([readingMark(readingSnapshotHash), scope, ...offsets]);
}

/** A Case id as PostgreSQL spells a uuid. */
const CASE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
/** The native Case command's bound on an order reference, in UTF-16 code units. */
const ORDER_REFERENCE_LENGTH = 64;

interface DossierFilter {
  orderReferencePrefix: string;
  legalName?: string;
}

/** A fixed-length mark of the filter a dossier page was listed with. */
function filterMark({
  orderReferencePrefix,
  legalName,
}: DossierFilter): string {
  // Keep the original cursor mark for callers using only orderReference.
  // A distinct mark length separates named searches from reference-only searches.
  const text =
    legalName === undefined
      ? orderReferencePrefix
      : JSON.stringify([orderReferencePrefix, legalName]);
  const mark = createHash('sha256')
    .update(text, 'utf8')
    .digest('base64url')
    .slice(0, 22);
  return legalName === undefined ? mark : 'n' + mark;
}

/**
 * The cursor after the last dossier a page showed. The filter travels as a
 * fixed-length mark and the order reference as base64url UTF-8, where JSON
 * would spell a control character in six bytes: whatever the filter, and
 * with any order reference the native command allows (at most 192 UTF-8
 * bytes), the cursor stays within the 512 characters its readers accept.
 */
export function encodeDossierCursor(
  position: DossierFilter & {
    orderReference: string;
    caseId: string;
  },
): string {
  return encodeCursor([
    filterMark(position),
    Buffer.from(position.orderReference, 'utf8').toString('base64url'),
    position.caseId,
  ]);
}

/**
 * The last order reference and Case id a dossier page showed. Each part is
 * checked against what a stored Case can hold before it reaches a query.
 */
export function dossierCursor(
  value: unknown,
  filter: DossierFilter,
): { orderReference: string; caseId: string } | null {
  if (value === undefined) return null;
  const parts = decodeCursor(value);
  const [mark, reference, caseId] = parts;
  if (
    parts.length !== 3 ||
    mark !== filterMark(filter) ||
    typeof caseId !== 'string' ||
    !CASE_ID.test(caseId)
  )
    throw invalidCursor();
  return { orderReference: orderReferenceOf(reference), caseId };
}

/**
 * The order reference of a dossier cursor: only the one base64url spelling
 * of valid UTF-8 a page writes, of a reference a stored Case can hold.
 */
function orderReferenceOf(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/u.test(value))
    throw invalidCursor();
  const reference = Buffer.from(value, 'base64url').toString('utf8');
  if (
    Buffer.from(reference, 'utf8').toString('base64url') !== value ||
    reference.length > ORDER_REFERENCE_LENGTH ||
    reference.includes('\u0000')
  )
    throw invalidCursor();
  return reference;
}

function invalidOffset(): BadRequestException {
  return new BadRequestException('Invalid offset.');
}

/** A passage offset as a query spells it: decimal UTF-16 code units, 0 when absent. */
export function passageOffset(value: unknown): number {
  if (value === undefined) return 0;
  if (typeof value !== 'string' || !/^(?:0|[1-9][0-9]{0,8})$/u.test(value))
    throw invalidOffset();
  return Number(value);
}

const isHighSurrogate = (unit: number) => unit >= 0xd800 && unit <= 0xdbff;
const isLowSurrogate = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff;

/**
 * The part of a passage's text from `offset`: at most `passagePart` code
 * units, never splitting a character, and where the next part starts (null
 * after the last). An offset no part can start at is refused.
 */
export function passagePart(
  text: string,
  offset: number,
): { text: string; nextOffset: number | null } {
  if (
    offset > text.length ||
    (offset === text.length && offset > 0) ||
    (offset > 0 &&
      isLowSurrogate(text.charCodeAt(offset)) &&
      isHighSurrogate(text.charCodeAt(offset - 1)))
  )
    throw invalidOffset();
  let end = Math.min(text.length, offset + AGENT_READ_LIMITS.passagePart);
  if (end < text.length && isHighSurrogate(text.charCodeAt(end - 1))) end -= 1;
  return {
    text: text.slice(offset, end),
    nextOffset: end < text.length ? end : null,
  };
}

const bytes = (value: unknown) =>
  Buffer.byteLength(JSON.stringify(value), 'utf8') + 1;

export type PagedFinding<F extends FieldFinding = FieldFinding> = F & {
  candidatesTruncated: boolean;
  comparisonsTruncated: boolean;
};

/**
 * One page of findings from a position: whole fields while they fit, and a
 * field cut by count or by the byte budget ends the page; the next page
 * continues that field where this one stopped. Every page shows something.
 */
export function findingsPage<F extends FieldFinding>(
  fields: readonly F[],
  start: readonly number[] | null,
): { fields: PagedFinding<F>[]; next: number[] | null } {
  const [firstField = 0, firstCandidate = 0, firstComparison = 0] = start ?? [];
  if (firstField > fields.length) throw invalidCursor();
  let budget: number = AGENT_READ_LIMITS.findingPageBytes;
  const page: PagedFinding<F>[] = [];
  for (let index = firstField; index < fields.length; index += 1) {
    const finding = fields[index];
    if (!finding) break;
    const { candidates: allCandidates, comparisons: allComparisons } = finding;
    let candidate = index === firstField ? firstCandidate : 0;
    let comparison = index === firstField ? firstComparison : 0;
    if (candidate > allCandidates.length || comparison > allComparisons.length)
      throw invalidCursor();
    const header = bytes({ ...finding, candidates: [], comparisons: [] });
    if (page.length > 0 && header > budget)
      return { fields: page, next: [index, 0, 0] };
    budget -= header;
    const candidates: FieldFinding['candidates'] = [];
    while (
      candidate < allCandidates.length &&
      candidates.length < AGENT_READ_LIMITS.findingCandidates
    ) {
      const size = bytes(allCandidates[candidate]);
      if (size > budget && (page.length > 0 || candidates.length > 0)) break;
      budget -= size;
      candidates.push(allCandidates[candidate]);
      candidate += 1;
    }
    const comparisons: FieldFinding['comparisons'] = [];
    while (
      comparison < allComparisons.length &&
      comparisons.length < AGENT_READ_LIMITS.findingComparisons
    ) {
      const size = bytes(allComparisons[comparison]);
      if (
        size > budget &&
        (page.length > 0 || candidates.length > 0 || comparisons.length > 0)
      )
        break;
      budget -= size;
      comparisons.push(allComparisons[comparison]);
      comparison += 1;
    }
    const candidatesTruncated = candidate < allCandidates.length;
    const comparisonsTruncated = comparison < allComparisons.length;
    page.push({
      ...finding,
      candidates,
      candidatesTruncated,
      comparisons,
      comparisonsTruncated,
    });
    if (candidatesTruncated || comparisonsTruncated)
      return { fields: page, next: [index, candidate, comparison] };
  }
  return { fields: page, next: null };
}
