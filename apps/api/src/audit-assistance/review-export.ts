import { BadRequestException } from '@nestjs/common';
import type { RegisterPdfIdentity } from '../certification/certification-register-pdf.js';
import { pdfGraphemes } from '../commercial-pdf/bundled-pdf-fonts.js';
import type {
  RegisterBlock,
  RegisterDocument,
  RegisterField,
} from '../certification/certification-register.js';
import {
  REGISTER_LABELS,
  REGISTER_LANGUAGES,
  type RegisterLanguage,
} from '../certification/certification-register.labels.js';
import { CERTIFICATION_DOCUMENT_ROLES } from '../database/schema/certification.js';
import type { CitationView, DraftView } from './review-contract.js';
import {
  REVIEW_EXPORT_LABELS,
  type ReviewExportLabels,
} from './review-export.labels.js';

/** The review export names itself in its PDF metadata, never the dossier register. */
export const AGENT_REVIEW_EXPORT_PDF: RegisterPdfIdentity = {
  creator: 'PRISMA-PRIM Suite agent review export',
  renderer: 'AGENT_REVIEW_EXPORT_PDF',
  prepareDocument: printableDocument,
};

/**
 * The only query the review export accepts: an optional closed language,
 * as the dossier register reads it.
 */
export function reviewExportLanguage(query: unknown): RegisterLanguage {
  if (!query || typeof query !== 'object' || Array.isArray(query))
    return invalidQuery();
  const entries = Object.entries(query);
  if (entries.length === 0) return 'en';
  const [entry] = entries;
  if (entries.length !== 1 || !entry || entry[0] !== 'language')
    return invalidQuery();
  const language = REGISTER_LANGUAGES.find((value) => value === entry[1]);
  return language ?? invalidQuery();
}

function invalidQuery(): never {
  throw new BadRequestException({
    code: 'invalid_export',
    message: 'The review export accepts only language=en, fr, ro or ru.',
  });
}

/**
 * Lays out one agent draft for a reviewer (agent audit assistance PRD §7): a
 * non-official review export, marked on every page, with each field's
 * proposal, validation result and cited passages. It carries no certification
 * body layout, signature or certificate number, and the same draft view
 * always yields the same document.
 */
export function reviewExport(
  draft: DraftView,
  context: Readonly<{ orderReference: string; language: RegisterLanguage }>,
): RegisterDocument {
  const labels = REVIEW_EXPORT_LABELS[context.language];
  const register = REGISTER_LABELS[context.language];
  const declared =
    draft.declaredClient === null && draft.declaredModel === null
      ? labels.notDeclared
      : `${draft.declaredClient ?? labels.notDeclared} / ${draft.declaredModel ?? labels.notDeclared}`;
  const blocks: RegisterBlock[] = [
    { kind: 'paragraph', text: labels.scope },
    { kind: 'section', text: labels.proposalSection },
    {
      kind: 'entry',
      title: null,
      fields: [
        { label: labels.form, value: labels.family[draft.family] },
        { label: labels.modelVersion, value: draft.modelVersion },
        {
          label: register.fields.orderReference,
          value: context.orderReference,
        },
        { label: labels.draftId, value: draft.draftId },
        { label: labels.submittedAt, value: utc(draft.createdAt) },
        { label: labels.draftStatus, value: labels.status[draft.status] },
        { label: labels.boundRevision, value: String(draft.caseRevision) },
        { label: labels.declaredAgent, value: declared },
        {
          label: labels.nativeStepTitle,
          value: `${labels.nativeStep[draft.nativeStep.state]}\n${labels.validationAct[draft.nativeStep.validationAct]}`,
        },
      ],
    },
    { kind: 'section', text: labels.fieldsSection },
  ];
  for (const field of draft.fields) {
    const proposed =
      field.status === 'to_complete'
        ? labels.toComplete
        : (field.proposedValue ?? labels.valueWithheld);
    const fields: RegisterField[] = [
      { label: labels.proposedValue, value: proposed },
      {
        label: labels.currentValue,
        value: field.currentValue ?? labels.noValue,
      },
      { label: labels.validation, value: labels.outcome[field.outcome] },
      {
        label: labels.codesTitle,
        value: field.codes.length
          ? field.codes.map((code) => codeText(labels, code)).join('\n')
          : labels.none,
      },
    ];
    if (field.citations.length === 0)
      fields.push({ label: labels.evidence, value: labels.noCitations });
    for (const [index, citation] of field.citations.entries())
      fields.push({
        label: labels.citation.replace('{number}', String(index + 1)),
        value: citationText(labels, citation),
      });
    blocks.push({
      kind: 'entry',
      title: labels.field[field.labelKey] ?? field.key,
      fields,
    });
  }
  return printableDocument({
    language: context.language,
    title: `${labels.title}: ${labels.family[draft.family]}`,
    notice: labels.notice,
    page: register.page,
    subject: `${labels.draftId}: ${draft.draftId}; ${labels.boundRevision}: ${draft.caseRevision}`,
    date: new Date(draft.createdAt),
    blocks,
  });
}

/** Shown where the bundled font has no way to draw what a piece or agent wrote. */
const PLACEHOLDER = '□';
const DRAWN_SCRIPT =
  /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]/u;

/**
 * Text the shared renderer accepts, so one character never refuses the whole
 * export: format and control characters (soft hyphen, zero-width space, byte
 * order mark) are dropped, and a character of another script, a lone
 * surrogate, an uncovered glyph or an unsupported cluster becomes a visible
 * placeholder. Line breaks and tabs stay.
 */
export function printableText(
  text: string,
  hasGlyph?: (point: number) => boolean,
): string {
  const kept = [...text.normalize('NFC')]
    .map((character) => {
      if (character === '\n' || character === '\t') return character;
      if (/[\p{Cc}\p{Cf}]/u.test(character)) return '';
      const point = character.codePointAt(0);
      if (
        point === undefined ||
        /\p{Cs}/u.test(character) ||
        !DRAWN_SCRIPT.test(character) ||
        (hasGlyph !== undefined && !hasGlyph(point))
      )
        return PLACEHOLDER;
      return character;
    })
    .join('');
  return [...pdfGraphemes.segment(kept)]
    .map(({ segment }) =>
      [...segment].length > 2 || /^\p{M}/u.test(segment)
        ? PLACEHOLDER
        : segment,
    )
    .join('');
}

function printableDocument(
  document: RegisterDocument,
  hasGlyph?: (point: number) => boolean,
): RegisterDocument {
  const print = (text: string) => printableText(text, hasGlyph);
  return {
    ...document,
    title: print(document.title),
    notice: print(document.notice),
    subject: print(document.subject),
    blocks: document.blocks.map((block): RegisterBlock => {
      switch (block.kind) {
        case 'section':
        case 'paragraph':
          return { ...block, text: print(block.text) };
        case 'entry':
          return {
            ...block,
            title: block.title === null ? null : print(block.title),
            fields: block.fields.map((field) => ({
              label: print(field.label),
              value: print(field.value),
            })),
          };
        case 'table':
          return block;
      }
    }),
  };
}

const MORE_CODES = /^more_codes:([1-9][0-9]*)$/u;

/** A validation code in words; `more_codes:<n>` states how many codes were left out. */
function codeText(labels: ReviewExportLabels, code: string): string {
  const more = MORE_CODES.exec(code);
  if (more?.[1] !== undefined)
    return fill(labels.code.more_codes ?? labels.unknownCode, {
      count: more[1],
      code,
    });
  const stem = code.split(':')[0] ?? code;
  return labels.code[stem] ?? labels.unknownCode.replace('{code}', code);
}

function citationText(
  labels: ReviewExportLabels,
  citation: CitationView,
): string {
  return [
    citation.documentTitle,
    `${pieceCategoryText(labels, citation.category)} · ${locatorText(labels, citation.locator)}`,
    `“${citation.quote}”`,
    [
      labels.provenance[citation.provenance],
      labels.origin[citation.origin],
      labels.approval[citation.approval],
    ].join(' · '),
  ].join('\n');
}

/**
 * A Case attachment with its role, or a Project document with its family when
 * the review screen names it; anything else as stored.
 */
export function pieceCategoryText(
  labels: ReviewExportLabels,
  category: string,
): string {
  const separator = category.indexOf(':');
  const kind = category.slice(0, separator);
  const name = category.slice(separator + 1);
  const role =
    separator > 0 && kind === 'case'
      ? CERTIFICATION_DOCUMENT_ROLES.find((value) => value === name)
      : undefined;
  if (role) return labels.caseAttachment.replace('{role}', labels.role[role]);
  if (separator > 0 && kind === 'document') {
    const family = Object.entries(labels.documentFamily).find(
      ([known]) => known === name,
    );
    return family
      ? labels.projectDocumentFamily.replace('{family}', family[1])
      : labels.projectDocument;
  }
  return category;
}

const PAGE = /^page:([1-9][0-9]*)$/u;
const DOCX_PLACE =
  /^word\/(document|header([0-9]+)|footer([0-9]+)|footnotes|endnotes|comments)\.xml#(.+)$/u;
const PARAGRAPH = /^paragraph:([0-9]+)$/u;
const TABLE_ROW = /^table:([0-9]+)\/row:([0-9]+)$/u;
const TEXT_BOX = /^textbox:([0-9]+)\/paragraph:([0-9]+)$/u;

function fill(template: string, values: Readonly<Record<string, string>>) {
  return template.replace(
    /\{([a-z]+)\}/gu,
    (whole, name: string) => values[name] ?? whole,
  );
}

/** The paragraph, table row or text box of a DOCX part, if PRISMA knows it. */
function docxPlace(labels: ReviewExportLabels, place: string): string | null {
  const paragraph = PARAGRAPH.exec(place);
  if (paragraph?.[1] !== undefined)
    return fill(labels.locator.Paragraph, { paragraph: paragraph[1] });
  const row = TABLE_ROW.exec(place);
  if (row?.[1] !== undefined && row[2] !== undefined)
    return fill(labels.locator.TableRow, { table: row[1], row: row[2] });
  const box = TEXT_BOX.exec(place);
  if (box?.[1] !== undefined && box[2] !== undefined)
    return fill(labels.locator.TextBox, { box: box[1], paragraph: box[2] });
  return null;
}

/** A DOCX part other than the body, in words; null for the body. */
function docxPart(
  labels: ReviewExportLabels,
  [, part, header, footer]: RegExpExecArray,
): string | null {
  if (part === 'document') return null;
  if (header !== undefined)
    return fill(labels.locator.Header, { number: header });
  if (footer !== undefined)
    return fill(labels.locator.Footer, { number: footer });
  if (part === 'footnotes') return labels.locator.Footnotes;
  if (part === 'endnotes') return labels.locator.Endnotes;
  return labels.locator.Comments;
}

/** A PDF page or a DOCX paragraph, table row or text box in words; anything else as stored. */
function locatorText(labels: ReviewExportLabels, locator: string): string {
  const page = PAGE.exec(locator);
  if (page?.[1] !== undefined)
    return fill(labels.locator.Page, { page: page[1] });
  const docx = DOCX_PLACE.exec(locator);
  const place = docx?.[4] === undefined ? null : docxPlace(labels, docx[4]);
  if (!docx || place === null) return locator;
  const part = docxPart(labels, docx);
  return part === null ? place : `${part} · ${place}`;
}

/** An ISO instant as a language-independent UTC timestamp, as the register prints it. */
function utc(instant: string): string {
  const iso = new Date(instant).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}
