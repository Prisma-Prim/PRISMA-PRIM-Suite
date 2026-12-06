import { DRAFT_FIELD_KEY_PATTERN } from './draft-field-key.js';
import { calendarDate } from '../certification/certification.validation.js';
import type { FieldName } from '../dossier-analysis-engine/index.js';
import {
  formFamily,
  languageList,
  type AuditFormFamily,
  type ConcordanceKey,
  type FormField,
  type FormModelVersion,
} from './form-models.js';
import type { PieceProvenance } from './dossier-pieces.js';
import type { RuleParameters } from './rule-parameters.js';

/** Pure validation of agent form drafts (agent audit assistance PRD §8). */

export interface DraftCitation {
  pieceId: string;
  locator: string;
  quote: string;
}

interface DraftFieldCommon {
  key: string;
  citations: DraftCitation[];
  rationale: string | null;
}
export type DraftFieldInput =
  | (DraftFieldCommon & { status: 'proposed'; value: string })
  | (DraftFieldCommon & { status: 'to_complete' });

export interface DraftSubmission {
  family: AuditFormFamily;
  modelVersion: string;
  caseRevision: number;
  readingSnapshotHash: string;
  fields: DraftFieldInput[];
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const FIELD_KEY = new RegExp(DRAFT_FIELD_KEY_PATTERN, 'u');
const MAX_FIELDS = 64;
const MAX_CITATIONS = 10;
const MAX_VALUE = 4000;
const MAX_QUOTE = 4000;
const MAX_RATIONALE = 2000;

function record(value: unknown): Map<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return new Map(Object.entries(value));
}

function onlyKeys(map: Map<string, unknown>, allowed: readonly string[]) {
  return [...map.keys()].every((key) => allowed.includes(key));
}

// PostgreSQL stores neither NUL nor a lone UTF-16 surrogate, in text or jsonb.
// eslint-disable-next-line no-control-regex -- NUL is the character refused
const UNSTORABLE = /[\u0000\p{Cs}]/u;

/** A string within the bounds that PostgreSQL can store as sent. */
function boundedString(
  value: unknown,
  minimum: number,
  maximum: number,
): value is string {
  return (
    typeof value === 'string' &&
    value.length >= minimum &&
    value.length <= maximum &&
    !UNSTORABLE.test(value)
  );
}

function refused(reason = 'Invalid draft field.'): {
  ok: false;
  reason: string;
} {
  return { ok: false, reason };
}

/**
 * One citation at `path` (`fields[i].citations[j]`). A blank locator or quote
 * points at nothing, yet every passage holds a space: it is refused, by path.
 */
function parseCitation(value: unknown, path: string): Parsed<DraftCitation> {
  const map = record(value);
  if (!map || !onlyKeys(map, ['pieceId', 'locator', 'quote'])) return refused();
  const pieceId = map.get('pieceId');
  const locator = map.get('locator');
  const quote = map.get('quote');
  if (
    typeof pieceId !== 'string' ||
    !UUID.test(pieceId) ||
    !boundedString(locator, 1, 200) ||
    !boundedString(quote, 1, MAX_QUOTE)
  )
    return refused();
  if (!locator.trim())
    return refused(`Blank citation locator at ${path}.locator.`);
  if (!quote.trim()) return refused(`Blank citation quote at ${path}.quote.`);
  return { ok: true, value: { pieceId, locator, quote } };
}

function parseField(value: unknown, path: string): Parsed<DraftFieldInput> {
  const map = record(value);
  if (
    !map ||
    !onlyKeys(map, ['key', 'status', 'value', 'citations', 'rationale'])
  )
    return refused();
  const key = map.get('key');
  const status = map.get('status');
  const rawCitations = map.get('citations') ?? [];
  const rawRationale = map.get('rationale') ?? null;
  if (typeof key !== 'string' || !FIELD_KEY.test(key)) return refused();
  if (!Array.isArray(rawCitations) || rawCitations.length > MAX_CITATIONS)
    return refused();
  const citations: DraftCitation[] = [];
  for (const [index, entry] of rawCitations.entries()) {
    const citation = parseCitation(entry, `${path}.citations[${index}]`);
    if (!citation.ok) return citation;
    citations.push(citation.value);
  }
  if (
    rawRationale !== null &&
    (!boundedString(rawRationale, 1, MAX_RATIONALE) || !rawRationale.trim())
  )
    return refused();
  const rationale = rawRationale;
  if (status === 'proposed') {
    const proposed = map.get('value');
    if (!boundedString(proposed, 1, MAX_VALUE) || !proposed.trim())
      return refused();
    return {
      ok: true,
      value: { key, status, value: proposed, citations, rationale },
    };
  }
  if (status === 'to_complete') {
    const absent = map.get('value');
    if (absent !== undefined && absent !== null) return refused();
    return { ok: true, value: { key, status, citations, rationale } };
  }
  return refused();
}

/**
 * The piece ids of a field's stored citations, or null when the stored list
 * is not the shape the parser wrote: a reader then treats it as unproven.
 */
export function citedPieceIds(stored: unknown): string[] | null {
  if (!Array.isArray(stored)) return null;
  const ids: string[] = [];
  for (const entry of stored) {
    const pieceId = record(entry)?.get('pieceId');
    if (typeof pieceId !== 'string' || !UUID.test(pieceId)) return null;
    ids.push(pieceId);
  }
  return ids;
}

/** Whole-draft shape: unknown members, wrong JSON types and oversize input are refused. */
export function parseDraftSubmission(body: unknown): Parsed<DraftSubmission> {
  const map = record(body);
  if (
    !map ||
    !onlyKeys(map, [
      'family',
      'modelVersion',
      'caseRevision',
      'readingSnapshotHash',
      'fields',
    ])
  )
    return { ok: false, reason: 'Unknown or missing draft members.' };
  const family = formFamily(map.get('family'));
  const modelVersion = map.get('modelVersion');
  const caseRevision = map.get('caseRevision');
  const readingSnapshotHash = map.get('readingSnapshotHash');
  const rawFields = map.get('fields');
  if (family === null) return { ok: false, reason: 'Unknown form family.' };
  if (!boundedString(modelVersion, 1, 100))
    return { ok: false, reason: 'Invalid model version.' };
  if (
    typeof caseRevision !== 'number' ||
    !Number.isSafeInteger(caseRevision) ||
    caseRevision < 1 ||
    caseRevision > 2147483646
  )
    return { ok: false, reason: 'Invalid Case revision.' };
  if (
    typeof readingSnapshotHash !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(readingSnapshotHash)
  )
    return { ok: false, reason: 'Invalid reading snapshot.' };
  if (
    !Array.isArray(rawFields) ||
    rawFields.length < 1 ||
    rawFields.length > MAX_FIELDS
  )
    return { ok: false, reason: 'Invalid draft fields.' };
  const fields: DraftFieldInput[] = [];
  for (const [index, entry] of rawFields.entries()) {
    const parsed = parseField(entry, `fields[${index}]`);
    if (!parsed.ok) return parsed;
    fields.push(parsed.value);
  }
  return {
    ok: true,
    value: { family, modelVersion, caseRevision, readingSnapshotHash, fields },
  };
}

/** Keys must exist in the model, appear once, and fit the field's limit. */
export function checkDraftKeys(
  model: FormModelVersion,
  fields: readonly DraftFieldInput[],
): Parsed<null> {
  const seen = new Set<string>();
  for (const entry of fields) {
    const field = model.fields.find((candidate) => candidate.key === entry.key);
    if (!field) return { ok: false, reason: `Unknown field ${entry.key}.` };
    if (seen.has(entry.key))
      return { ok: false, reason: `Duplicate field ${entry.key}.` };
    seen.add(entry.key);
    if (entry.status === 'proposed' && entry.value.length > field.maxLength)
      return { ok: false, reason: `Oversize field ${entry.key}.` };
  }
  return { ok: true, value: null };
}

/** Case-insensitive, accent-folded, whitespace-collapsed text for containment. */
export function fold(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/gu, ' ')
    .trim();
}

/** Exact text up to Unicode composition and whitespace runs. */
function canonical(value: string): string {
  return value.normalize('NFC').replace(/\s+/gu, ' ').trim();
}

/** The Romanian cedilla letters, as the comma-below letters they stand for. */
const COMMA_BELOW: ReadonlyMap<string, string> = new Map([
  ['\u015e', '\u0218'],
  ['\u015f', '\u0219'],
  ['\u0162', '\u021a'],
  ['\u0163', '\u021b'],
]);

/** Exact spelling up to composition, whitespace runs and ş/ș, ţ/ț. */
function spelling(value: string): string {
  return canonical(value).replace(
    /[\u015e\u015f\u0162\u0163]/gu,
    (letter) => COMMA_BELOW.get(letter) ?? letter,
  );
}

const SOURCE_GRAPHEMES = new Intl.Segmenter(undefined, {
  granularity: 'grapheme',
});

function foldedSource(source: string) {
  let folded = '';
  // Every folded code unit retains the entire source grapheme.
  const starts: number[] = [];
  const ends: number[] = [];
  for (const { segment, index } of SOURCE_GRAPHEMES.segment(source)) {
    const end = index + segment.length;
    const pieces = segment
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase();
    for (const character of pieces) {
      const space = /\s/u.test(character);
      if (space && (folded === '' || folded.endsWith(' '))) continue;
      const emitted = space ? ' ' : character;
      folded += emitted;
      for (let unit = 0; unit < emitted.length; unit++) {
        starts.push(index);
        ends.push(end);
      }
    }
  }
  return { folded, starts, ends };
}

/**
 * Whether a quote writes the value as spelled, not only once folded: the
 * folded match finds each candidate span of the quote, which must then equal
 * the value up to composition, whitespace runs and ş/ș, ţ/ț.
 */
export function spelledIn(quote: string, value: string): boolean {
  const source = quote.normalize('NFC');
  const { folded, starts, ends } = foldedSource(source);
  const needle = fold(value);
  if (!needle) return false;
  const expected = spelling(value);
  for (
    let at = folded.indexOf(needle);
    at !== -1;
    at = folded.indexOf(needle, at + 1)
  ) {
    const start = starts[at];
    const stop = ends[at + needle.length - 1];
    if (
      start !== undefined &&
      stop !== undefined &&
      spelling(source.slice(start, stop)) === expected
    )
      return true;
  }
  return false;
}

// eslint-disable-next-line no-control-regex -- the rule is the control set itself
const SINGLE_LINE_CONTROL = /[\u0000-\u001f\u007f]/u;
// eslint-disable-next-line no-control-regex -- the rule is the control set itself
const MULTILINE_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;

/** The canonical value of a well-typed proposal, or null when it is invalid. */
export function normalizeValue(field: FormField, raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  switch (field.type) {
    case 'text':
      return SINGLE_LINE_CONTROL.test(value) ? null : value;
    case 'multiline':
      return MULTILINE_CONTROL.test(value) ? null : value;
    case 'date':
      return calendarDate(value) ? value : null;
    case 'integer': {
      if (!/^\d{1,9}$/u.test(value)) return null;
      const number = Number(value);
      return number >= field.minimum && number <= field.maximum
        ? String(number)
        : null;
    }
    case 'decimal': {
      // A decimal point or, as the dossier languages write it, a comma.
      const match = /^(\d{1,9})(?:[.,](\d+))?$/u.exec(value);
      if (!match) return null;
      const [, whole = '0', fraction = ''] = match;
      // Trailing zeros carry no precision: 38.50 is 38.5.
      const significant = fraction.replace(/0+$/u, '');
      if (significant.length > field.maxDecimals) return null;
      const number = Number(fraction ? `${whole}.${fraction}` : whole);
      if (
        number < field.minimum ||
        number > field.maximum ||
        (!field.zeroAllowed && number <= 0)
      )
        return null;
      return significant
        ? `${String(Number(whole))}.${significant}`
        : String(Number(whole));
    }
    case 'enum':
      return field.enumValues.includes(value) ? value : null;
    case 'language_list': {
      const languages = languageList(value);
      if (
        languages.length < 1 ||
        languages.length > 5 ||
        languages.some(
          (entry) => entry.length > 40 || SINGLE_LINE_CONTROL.test(entry),
        ) ||
        new Set(languages.map(fold)).size !== languages.length
      )
        return null;
      return languages.join(', ');
    }
  }
}

/**
 * Month names of the dossier languages, folded as `fold` folds a quote:
 * Romanian, Russian in the genitive a date uses, French and English.
 */
const MONTH_NAMES: ReadonlyMap<string, number> = new Map(
  [
    ...[
      'ianuarie',
      'februarie',
      'martie',
      'aprilie',
      'mai',
      'iunie',
      'iulie',
      'august',
      'septembrie',
      'octombrie',
      'noiembrie',
      'decembrie',
    ].map((name, index) => [name, index + 1] as const),
    ...[
      'января',
      'февраля',
      'марта',
      'апреля',
      'мая',
      'июня',
      'июля',
      'августа',
      'сентября',
      'октября',
      'ноября',
      'декабря',
    ].map((name, index) => [name, index + 1] as const),
    ...[
      'janvier',
      'février',
      'mars',
      'avril',
      'mai',
      'juin',
      'juillet',
      'août',
      'septembre',
      'octobre',
      'novembre',
      'décembre',
    ].map((name, index) => [name, index + 1] as const),
    ...[
      'january',
      'february',
      'march',
      'april',
      'may',
      'june',
      'july',
      'august',
      'september',
      'october',
      'november',
      'december',
    ].map((name, index) => [name, index + 1] as const),
  ].map(([name, month]): [string, number] => [fold(name), month]),
);

/** A day, its month name and a four-digit year, in a folded quote. */
const NAMED_DATE = new RegExp(
  // The day may carry an ordinal (1er, 2nd) or closing quotes («10» марта).
  `(?<![\\p{L}\\p{N}.,/-])(\\d{1,2})(?:er|st|nd|rd|th)?[»"”']?\\s(${[
    ...MONTH_NAMES.keys(),
  ]
    .sort((left, right) => right.length - left.length)
    .join('|')})(?!\\p{L}),?\\s(\\d{4})(?!\\d)`,
  'gu',
);

/** The ISO date of a day, month and year read from a quote, when it exists. */
function isoDate(year: string, month: number, day: number): string | null {
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return calendarDate(iso) ? iso : null;
}

/**
 * Every calendar date written in a quote, as ISO dates. Every dossier
 * language puts the day first, so a dotted, slashed or dashed numeric date
 * is always read day, month, year; a two-digit year is never read.
 */
export function quotedDates(quote: string): string[] {
  return dateTokens(quote).map(({ value }) => value);
}

interface ValueToken<Value> {
  value: Value;
  start: number;
  end: number;
}

function dateTokens(text: string): ValueToken<string>[] {
  const dates: ValueToken<string>[] = [];
  const add = (value: string | null, start: number, end: number) => {
    if (value !== null) dates.push({ value, start, end });
  };
  for (const match of text.matchAll(
    /(?<![\d.\-/])(\d{4})-(\d{2})-(\d{2})(?![\d\-/])/gu,
  )) {
    const [, year = '', month = '', day = ''] = match;
    add(
      isoDate(year, Number(month), Number(day)),
      match.index,
      match.index + match[0].length,
    );
  }
  for (const match of text.matchAll(
    /(?<![\d.\-/])(\d{1,2})([./-])(\d{1,2})\2(\d{4})(?!\d)(?![.\-/]\d)/gu,
  )) {
    const [, day = '', , month = '', year = ''] = match;
    add(
      isoDate(year, Number(month), Number(day)),
      match.index,
      match.index + match[0].length,
    );
  }
  const named = [...fold(text).matchAll(NAMED_DATE)];
  if (named.length === 0) return dates;
  const { starts, ends } = foldedSource(text);
  for (const match of named) {
    const [, day = '', name = '', year = ''] = match;
    const month = MONTH_NAMES.get(name);
    const start = starts[match.index];
    const end = ends[match.index + match[0].length - 1];
    if (month !== undefined && start !== undefined && end !== undefined)
      add(isoDate(year, month, Number(day)), start, end);
  }
  return dates;
}

/** One space that groups thousands: space, no-break, narrow no-break or thin. */
const GROUP_SPACE = /[ \u00a0\u202f\u2009]/u;

/**
 * The readings of one written number without spaces: plain digits, one
 * decimal separator, or thousands grouped by `.` or `,` with an optional
 * decimal part after the other separator. `1.250` and `1,250` are read both
 * ways (1250 grouped, 1.25 decimal), as the dossier languages disagree on
 * them; anything else, such as a dotted date, is no number.
 */
function compactReadings(token: string): number[] {
  if (/^\d+$/u.test(token)) return [Number(token)];
  const single = /^(\d+)[.,](\d+)$/u.exec(token);
  if (single) {
    const [, whole = '', fraction = ''] = single;
    const decimal = Number(`${whole}.${fraction}`);
    return /^[1-9]\d{0,2}$/u.test(whole) && fraction.length === 3
      ? [Number(`${whole}${fraction}`), decimal]
      : [decimal];
  }
  const grouped =
    /^([1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d+))?$/u.exec(token) ??
    /^([1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d+))?$/u.exec(token);
  if (!grouped) return [];
  const [, whole = '', fraction] = grouped;
  const digits = whole.replace(/[.,]/gu, '');
  return [Number(fraction === undefined ? digits : `${digits}.${fraction}`)];
}

/**
 * Every whole number a quote writes, with `,` or `.` as decimal separator and
 * thousands grouped by spaces (`1 250`), dots or commas. A grouped number is
 * one number: `1 250` reads 1250, never 1 or 250. A minus (`-` or U+2212)
 * right before a number, and not after a letter or digit as in `10-12` or a
 * date, makes it negative: `-38.5` never grounds 38.5.
 */
export function quotedNumbers(quote: string): number[] {
  return numberTokens(quote).map(({ value }) => value);
}

function numberTokens(text: string): ValueToken<number>[] {
  const numbers: ValueToken<number>[] = [];
  const runs = text.matchAll(
    /(?:(?<![\p{L}\p{N}.,])([+\u2212-]))?(?<![\d.,])(\d+(?:[.,]\d+)*(?:[ \u00a0\u202f\u2009]\d+(?:[.,]\d+)*)*)/gu,
  );
  for (const match of runs) {
    const [, writtenSign, run = ''] = match;
    const parts = run.split(GROUP_SPACE);
    let start = match.index;
    let index = 0;
    while (index < parts.length) {
      // The sign belongs to the run's first number only.
      const sign = index === 0 ? (writtenSign ?? '') : '';
      const multiplier = sign === '-' || sign === '\u2212' ? -1 : 1;
      const first = parts[index] ?? '';
      // The longest run of space-separated groups after this part.
      let last = index;
      if (/^[1-9]\d{0,2}$/u.test(first))
        for (let next = index + 1; next < parts.length; next++) {
          const part = parts[next] ?? '';
          if (/^\d{3}(?:[.,]\d+)?$/u.test(part)) last = next;
          if (!/^\d{3}$/u.test(part)) break;
        }
      const groups = parts.slice(index, last + 1);
      const end = start + sign.length + groups.join(' ').length;
      const readings =
        last > index
          ? [Number(groups.join('').replace(',', '.'))]
          : compactReadings(first);
      for (const reading of readings)
        numbers.push({ value: multiplier * reading, start, end });
      start = end + 1;
      index = last + 1;
    }
  }
  return numbers;
}

/** Whether the canonical value is written in at least one quote. */
export function grounded(
  field: FormField,
  value: string,
  quotes: readonly string[],
): boolean {
  switch (field.type) {
    case 'text':
    case 'multiline':
    case 'enum': {
      const needle = fold(value);
      return quotes.some((quote) => fold(quote).includes(needle));
    }
    case 'date':
      return quotes.some((quote) => quotedDates(quote).includes(value));
    case 'integer':
    case 'decimal': {
      const number = Number(value);
      return quotes.some((quote) => quotedNumbers(quote).includes(number));
    }
    case 'language_list':
      return languageList(value).every((language) => {
        const needle = fold(language);
        return quotes.some((quote) => fold(quote).includes(needle));
      });
  }
}

interface CitedPassage {
  quote: string;
  passage: string;
}

function wholeQuoteStart(
  { quote, passage }: CitedPassage,
  range?: { start: number; end: number },
): number {
  if (quote.length === 0) return -1;
  const start = range?.start ?? 0;
  const search = passage.slice(start, range?.end);
  const first = search.indexOf(quote);
  if (first === -1) return -1;
  const graphemes = SOURCE_GRAPHEMES.segment(passage);
  for (
    let offset = first;
    offset !== -1;
    offset = search.indexOf(quote, offset + 1)
  ) {
    const at = start + offset;
    const end = at + quote.length;
    if (
      graphemes.containing(at)?.index === at &&
      (end === passage.length || graphemes.containing(end)?.index === end)
    )
      return at;
  }
  return -1;
}

function citedTokenStart<Value>(
  citation: CitedPassage,
  tokens: readonly ValueToken<Value>[],
  value: Value,
): number {
  let first = -1;
  for (const token of tokens) {
    if (token.value !== value) continue;
    // Only search where an occurrence could cover both ends of the token.
    const start = Math.max(0, token.end - citation.quote.length);
    if (start > token.start || (first !== -1 && start >= first)) continue;
    const at = wholeQuoteStart(citation, {
      start,
      end: token.start + citation.quote.length,
    });
    if (at !== -1 && (first === -1 || at < first)) first = at;
  }
  return first;
}

/** The first exact quote, covering a whole matching number or date for those fields. */
export function groundingQuoteStart(
  field: FormField,
  value: string,
  citation: CitedPassage,
): number {
  if (field.type === 'date')
    return citedTokenStart(citation, dateTokens(citation.passage), value);
  if (field.type === 'integer' || field.type === 'decimal')
    return citedTokenStart(
      citation,
      numberTokens(citation.passage),
      Number(value),
    );
  return citation.passage.indexOf(citation.quote);
}

function groundedInCitations(
  field: FormField,
  value: string,
  citations: readonly CitedPassage[],
): boolean {
  if (
    field.type === 'date' ||
    field.type === 'integer' ||
    field.type === 'decimal'
  )
    return citations.some(
      (citation) => groundingQuoteStart(field, value, citation) !== -1,
    );
  // Keep a clipped text match for the spelling flag below.
  const eligible =
    field.type === 'text' || field.type === 'multiline'
      ? citations
      : citations.filter((citation) => wholeQuoteStart(citation) !== -1);
  return grounded(
    field,
    value,
    eligible.map(({ quote }) => quote),
  );
}

/** A readable or partial piece of the selection, with its exact passages by locator. */
export interface CitablePiece {
  pieceId: string;
  category: string;
  /** The latest human declaration of the piece (PRD §6.1). */
  provenance: PieceProvenance;
  passages: ReadonlyMap<string, string>;
}

export interface EngineFieldEvidence {
  candidates: number;
  /** The engine recorded a `conflict` comparison for the field. */
  conflict: boolean;
  /** The engine recorded a `conflict` or `clarify` comparison for the field. */
  contradiction: boolean;
  /**
   * False when the engine's output bounds stopped it before it finished the
   * field: a contradiction may then exist that it never recorded.
   */
  analysisComplete: boolean;
}

/** A value with a concordance key: a recorded native value or another current draft's value. */
export interface ConcordanceValue {
  concordanceKey: ConcordanceKey;
  family: AuditFormFamily;
  fieldKey: string;
  value: string;
}

/** An approved, non-revoked rule of the Company for this family. */
export interface ActiveRule {
  id: string;
  version: number;
  fieldKey: string;
  kind: RuleParameters['kind'];
  severity: 'block' | 'flag' | null;
  /** Null when the stored parameters are not of the closed shape. */
  parsed: RuleParameters | null;
}

export interface ValidatedField {
  key: string;
  status: 'proposed' | 'to_complete';
  value: string | null;
  citations: DraftCitation[];
  rationale: string | null;
  outcome: 'accepted' | 'flagged' | 'rejected';
  codes: string[];
}

export interface DraftValidationInput {
  model: FormModelVersion;
  fields: readonly DraftFieldInput[];
  caseId: string;
  pieces: ReadonlyMap<string, CitablePiece>;
  engine: (field: FieldName) => EngineFieldEvidence;
  concordance: readonly ConcordanceValue[];
  /** The recorded native value of a registry field of this Case, or null. */
  nativeValue: (input: {
    family: AuditFormFamily;
    fieldKey: string;
  }) => string | null;
  rules: readonly ActiveRule[];
}

/** The codes a field stores: the database check and the web decoder allow 40. */
export const MAX_FIELD_CODES = 40;

/**
 * At most `MAX_FIELD_CODES` codes, rejections first: beyond the limit the
 * last code is `more_codes:<n>`, counting the codes left out.
 */
export function boundedCodes(codes: readonly string[]): string[] {
  if (codes.length <= MAX_FIELD_CODES) return [...codes];
  const kept = codes.slice(0, MAX_FIELD_CODES - 1);
  return [...kept, `more_codes:${codes.length - kept.length}`];
}

const NO_EVIDENCE: EngineFieldEvidence = {
  candidates: 0,
  conflict: false,
  contradiction: false,
  analysisComplete: true,
};

/** Per-field outcomes and the native payload preview of accepted and flagged proposals. */
export function validateDraft(input: DraftValidationInput): {
  fields: ValidatedField[];
  nativePayloadPreview: Record<string, string>;
} {
  const fields: ValidatedField[] = [];
  const nativePayloadPreview: Record<string, string> = {};
  for (const entry of input.fields) {
    const field = input.model.fields.find(
      (candidate) => candidate.key === entry.key,
    );
    if (!field) throw new Error('Draft keys are checked before validation.');
    const result = validateField(input, field, entry);
    fields.push(result);
    if (result.status === 'proposed' && result.outcome !== 'rejected') {
      if (result.value === null)
        throw new Error('A proposed field keeps its value.');
      nativePayloadPreview[result.key] = result.value;
    }
  }
  return { fields, nativePayloadPreview };
}

function validateField(
  input: DraftValidationInput,
  field: FormField,
  entry: DraftFieldInput,
): ValidatedField {
  const rejected: string[] = [];
  const flagged: string[] = [];
  const evidence = field.engineField
    ? input.engine(field.engineField)
    : NO_EVIDENCE;
  const rules = input.rules.filter((rule) => rule.fieldKey === field.key);
  const triggered = (rule: ActiveRule) => {
    if (rule.severity === 'flag')
      flagged.push(`rule_flag:${rule.id}/v${rule.version}`);
    else rejected.push(`rule_violation:${rule.id}/v${rule.version}`);
  };
  let value: string | null = null;

  if (entry.status === 'proposed') {
    const normalized =
      field.evidence === 'human' ? null : normalizeValue(field, entry.value);
    value = normalized ?? entry.value;
    if (field.evidence === 'human') rejected.push('human_judgement_field');
    else {
      if (normalized === null) rejected.push('invalid_value');
      if (entry.citations.length === 0) rejected.push('missing_citation');
      const valid: (CitedPassage & { piece: CitablePiece })[] = [];
      let notFound = false;
      let mismatch = false;
      for (const citation of entry.citations) {
        const piece = input.pieces.get(citation.pieceId);
        const passage = piece?.passages.get(citation.locator);
        if (piece === undefined || passage === undefined) notFound = true;
        else if (!passage.includes(citation.quote)) mismatch = true;
        else valid.push({ quote: citation.quote, passage, piece });
      }
      if (notFound) rejected.push('citation_not_found');
      if (mismatch) rejected.push('quote_mismatch');
      // PRISMA's own output never proves a fact it was derived from.
      const cited = entry.citations.flatMap(
        (citation) => input.pieces.get(citation.pieceId) ?? [],
      );
      if (cited.some((piece) => piece.provenance === 'declared_generated'))
        rejected.push('generated_source');
      if (cited.some((piece) => piece.provenance === 'declared_technical_copy'))
        flagged.push('technical_copy_evidence');
      if (normalized !== null && valid.length > 0) {
        if (!groundedInCitations(field, normalized, valid))
          rejected.push('value_not_in_citation');
        // Folding finds the text; a reviewer checks a spelling it changed.
        else if (
          (field.type === 'text' || field.type === 'multiline') &&
          !valid.some(
            (citation) =>
              spelledIn(citation.quote, normalized) &&
              wholeQuoteStart(citation) !== -1,
          )
        )
          flagged.push('value_spelling_differs');
      }

      for (const rule of rules) {
        if (rule.kind !== 'automatic_check') continue;
        const parsed = rule.parsed;
        // An unreadable stored rule fails closed at its own severity.
        if (parsed === null || parsed.kind !== 'automatic_check') {
          triggered(rule);
          continue;
        }
        const check = parsed.parameters;
        switch (check.check) {
          case 'cite_piece_category':
            if (
              valid.some(
                ({ piece }) => !check.categories.includes(piece.category),
              )
            )
              triggered(rule);
            break;
          case 'leave_empty_on_conflict':
            if (evidence.conflict) triggered(rule);
            break;
          case 'match_native_field': {
            const other = input.nativeValue({
              family: check.family,
              fieldKey: check.fieldKey,
            });
            if (other !== null && canonical(other) !== canonical(value))
              triggered(rule);
            break;
          }
          default: {
            const unknown: never = check;
            throw new Error(`Unhandled automatic check ${String(unknown)}`);
          }
        }
      }

      if (evidence.contradiction) flagged.push('contradiction');
      // No recorded contradiction proves none when the engine stopped early.
      if (!evidence.analysisComplete) flagged.push('comparison_incomplete');
      const comparable = value;
      if (
        field.concordanceKey !== null &&
        input.concordance.some(
          (other) =>
            other.concordanceKey === field.concordanceKey &&
            !(
              other.family === input.model.family &&
              other.fieldKey === field.key
            ) &&
            canonical(other.value) !== canonical(comparable),
        )
      )
        flagged.push('cross_form_mismatch');
    }
  } else if (field.evidence === 'cited' && evidence.candidates > 0)
    flagged.push('possible_omission');

  for (const rule of rules) {
    const parsed = rule.parsed;
    if (
      rule.kind !== 'regression_case' ||
      parsed === null ||
      parsed.kind !== 'regression_case' ||
      parsed.parameters.caseId !== input.caseId
    )
      continue;
    const expected = parsed.parameters;
    const differs =
      'expectedValue' in expected
        ? entry.status !== 'proposed' ||
          value === null ||
          canonical(value) !== canonical(expected.expectedValue)
        : entry.status === 'proposed';
    if (differs && !flagged.includes('regression')) flagged.push('regression');
  }

  // The outcome reads every code; only the stored list is bounded.
  const codes = boundedCodes([...rejected, ...flagged]);
  return {
    key: entry.key,
    status: entry.status,
    value: entry.status === 'proposed' ? value : null,
    citations: entry.citations,
    rationale: entry.rationale,
    outcome: rejected.length
      ? 'rejected'
      : flagged.length
        ? 'flagged'
        : 'accepted',
    codes,
  };
}
