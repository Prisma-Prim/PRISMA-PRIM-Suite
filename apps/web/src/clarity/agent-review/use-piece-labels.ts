import { documentRoleLabel } from '../../certification/CertificationDocumentViews';
import { useCertificationCopy } from '../../certification/certification.copy';
import { CERTIFICATION_DOCUMENT_ROLES } from '../../certification/certification-response';
import {
  WORKSPACE_FAMILIES,
  familyScreen,
  isWorkspaceFamily,
  useDocumentFamilyCopies,
} from '../../documents/document-family-registry';
import { formatMessage } from '../../localization/messages';
import {
  useAgentReviewCopy,
  type AgentReviewMessageKey,
} from './agent-review.copy';

type Translate = (key: AgentReviewMessageKey) => string;

/**
 * Every piece category PRISMA names in words, in the order a choice lists
 * them: each Case attachment role, then each Project document family.
 */
export const NAMED_PIECE_CATEGORIES: readonly string[] = [
  ...CERTIFICATION_DOCUMENT_ROLES.map((role) => `case:${role}`),
  ...WORKSPACE_FAMILIES.map((family) => `document:${family}`),
];

const PAGE = /^page:([1-9][0-9]*)$/u;
const DOCX_PLACE =
  /^word\/(document|header([0-9]+)|footer([0-9]+)|footnotes|endnotes|comments)\.xml#(.+)$/u;
const PARAGRAPH = /^paragraph:([0-9]+)$/u;
const TABLE_ROW = /^table:([0-9]+)\/row:([0-9]+)$/u;
const TEXT_BOX = /^textbox:([0-9]+)\/paragraph:([0-9]+)$/u;

function docxPart(t: Translate, part: RegExpExecArray): string | null {
  const [, name, header, footer] = part;
  if (name === 'document') return null;
  if (header !== undefined)
    return formatMessage(t('locatorHeader'), { number: header });
  if (footer !== undefined)
    return formatMessage(t('locatorFooter'), { number: footer });
  if (name === 'footnotes') return t('locatorFootnotes');
  if (name === 'endnotes') return t('locatorEndnotes');
  return t('locatorComments');
}

function docxPlace(t: Translate, place: string): string | undefined {
  const paragraph = PARAGRAPH.exec(place);
  if (paragraph)
    return formatMessage(t('locatorParagraph'), { paragraph: paragraph[1] });
  const row = TABLE_ROW.exec(place);
  if (row)
    return formatMessage(t('locatorTableRow'), { table: row[1], row: row[2] });
  const box = TEXT_BOX.exec(place);
  if (box)
    return formatMessage(t('locatorTextBox'), {
      box: box[1],
      paragraph: box[2],
    });
  return undefined;
}

/**
 * The place of a passage in words: a PDF page, or a DOCX paragraph, table row
 * or text box with its part. A locator PRISMA does not know stays as received.
 */
export function locatorLabel(t: Translate, locator: string): string {
  const page = PAGE.exec(locator);
  if (page) return formatMessage(t('locatorPage'), { page: page[1] });
  const docx = DOCX_PLACE.exec(locator);
  const place = docx?.[4] === undefined ? undefined : docxPlace(t, docx[4]);
  if (!docx || place === undefined) return locator;
  const part = docxPart(t, docx);
  return part === null ? place : `${part} · ${place}`;
}

/**
 * Names a piece's category and a passage's place in the reviewer's language.
 * A Case attachment carries its certification role, a Project document its
 * family; anything else stays as received rather than guessed.
 */
export function usePieceLabels(): Readonly<{
  category: (value: string) => string;
  locator: (value: string) => string;
}> {
  const t = useAgentReviewCopy();
  const certificationCopy = useCertificationCopy();
  const familyCopies = useDocumentFamilyCopies();
  return {
    category(value) {
      const separator = value.indexOf(':');
      if (separator < 0) return value;
      const kind = value.slice(0, separator);
      const name = value.slice(separator + 1);
      const role =
        kind === 'case'
          ? CERTIFICATION_DOCUMENT_ROLES.find((item) => item === name)
          : undefined;
      if (role)
        return formatMessage(t('categoryCaseAttachment'), {
          role: certificationCopy(documentRoleLabel(role)),
        });
      if (kind === 'document' && isWorkspaceFamily(name))
        return formatMessage(t('categoryProjectDocument'), {
          family: familyScreen(name).label(familyCopies),
        });
      return value;
    },
    locator: (value) => locatorLabel(t, value),
  };
}
