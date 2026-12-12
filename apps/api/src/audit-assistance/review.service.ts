import { randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { ActorContext } from '../access/access.types.js';
import { CompanyContextAuthorization } from '../access/company-context-authorization.js';
import { SERVER_CLOCK, type ServerClock } from '../clock/server-clock.js';
import { commandFingerprint } from '../command/idempotent-command.js';
import { DatabaseContext } from '../database/database-context.js';
import { certificationStepVersions } from '../database/schema/certification.js';
import type { RegisterLanguage } from '../certification/certification-register.labels.js';
import { DossierSourceAccess } from '../dossier-analysis/source-access.js';
import {
  auditDraftFieldReviews,
  auditFormDraftFields,
  auditFormDrafts,
  auditImprovementRules,
} from '../database/schema/audit-assistance.js';
import {
  AuditAgentScope,
  hidden,
  type CaseScope,
} from './audit-agent-scope.js';
import { renderRegisterPdf } from '../certification/certification-register-pdf.js';
import {
  appliedValues,
  fieldDecision,
  nativeFormValue,
  type FieldDecision,
} from './apply-payload.js';
import {
  AuditDossierPieces,
  STATE_LISTING,
  type DossierPiece,
} from './dossier-pieces.js';
import { groundingQuoteStart, normalizeValue } from './draft-validation.js';
import {
  AUDIT_FORM_FAMILIES,
  FAMILY_NATIVE_PERMISSION,
  knownFormModel,
  nativeFieldValues,
  type AuditFormFamily,
  type FormField,
  type FormModelVersion,
} from './form-models.js';
import { nativeRecord, nativeStep } from './native-records.js';
import {
  parseReviewCommand,
  reviewReceipt,
  type CaseDrafts,
  type CitationView,
  type DraftFieldView,
  type DraftPrefill,
  type DraftPrefillField,
  type DraftView,
  type FieldRuleView,
  type NativeStepView,
  type PassageWindow,
  type Person,
  type ReviewReceipt,
  type ReviewView,
} from './review-contract.js';
import {
  AGENT_REVIEW_EXPORT_PDF,
  reviewExport,
  reviewExportLanguage,
} from './review-export.js';
import { conflict, idempotencyKey, pathId, refused } from './review-http.js';
import { AuditRuleSuggestions } from './rule-suggestions.js';
import {
  AuditPieceProvenance,
  pieceStanding,
  type StandingPiece,
} from './review-provenance.service.js';
import { AuditAssistanceReceipts } from './review-receipts.js';
import {
  REVIEW_WORD_MIME,
  renderReviewWord,
  reviewWordFields,
  wordExportLanguage,
  wordPdfCandidates,
  wordReviewAvailable,
  wordReviewEnabled,
} from './review-word-export.js';
import {
  MAXIMUM_ORIGINAL_BYTES,
  renderReviewPack,
  reviewPackAvailable,
  reviewPackRequest,
} from './review-pack.js';
import { AuditRuleSet } from './rule-set.js';

const DRAFT_LIST_LIMIT = 50;
// Each native content read is bounded independently. A preview must not read
// every PDF in a large dossier; beyond this cap fields stay pending.
const WORD_PDF_PROOF_LIMIT = 4;
type ReviewExport = {
  bytes: Uint8Array;
  fileName: string;
  contentType: 'application/pdf' | 'application/zip' | typeof REVIEW_WORD_MIME;
};
const RULE_CODE = /^rule_(violation|flag):([0-9a-f-]{36})\/v(\d{1,9})$/u;
/** The most characters of a passage shown on each side of a quote. */
const PASSAGE_MARGIN = 2000;
const SPACE = /\s/u;

/** Whether a cut at `index` would split a UTF-16 surrogate pair. */
function splitsPair(text: string, index: number): boolean {
  const before = text.charCodeAt(index - 1);
  const after = text.charCodeAt(index);
  return (
    before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff
  );
}

/**
 * The window of a passage shown with a citation: the grounding occurrence
 * of the quote or its first exact match, with at most PASSAGE_MARGIN characters
 * on each side. Cuts preserve whole words where possible and always preserve
 * surrogate pairs. A missing quote opens the passage's beginning. The hash
 * covers the whole passage.
 */
export function passageWindow(
  passage: Readonly<{ text: string; sha256: string }>,
  quote: string,
  proposal?: { field: FormField; value: string },
): PassageWindow {
  const { text } = passage;
  const first = text.indexOf(quote);
  const grounding =
    proposal && first >= 0 && text.indexOf(quote, first + 1) >= 0
      ? groundingQuoteStart(proposal.field, proposal.value, {
          quote,
          passage: text,
        })
      : -1;
  const at = grounding >= 0 ? grounding : first;
  const from = at < 0 ? 0 : at;
  const to = at < 0 ? Math.min(text.length, PASSAGE_MARGIN) : at + quote.length;
  let start = Math.max(0, from - PASSAGE_MARGIN);
  let end = Math.min(text.length, to + PASSAGE_MARGIN);
  if (start > 0 && !SPACE.test(text.charAt(start - 1))) {
    let space = start;
    while (space < from && !SPACE.test(text.charAt(space))) space += 1;
    if (space < from) start = space + 1;
    else if (splitsPair(text, start)) start += 1;
  }
  if (end < text.length && !SPACE.test(text.charAt(end))) {
    let space = end - 1;
    while (space >= to && !SPACE.test(text.charAt(space))) space -= 1;
    if (space >= to) end = space;
    else if (splitsPair(text, end)) end += 1;
  }
  return {
    text: text.slice(start, end),
    sha256: passage.sha256,
    start,
    end,
    truncated: start > 0 || end < text.length,
  };
}

export type DraftRow = typeof auditFormDrafts.$inferSelect;
export type DraftFieldRow = typeof auditFormDraftFields.$inferSelect;
export type ReviewRow = typeof auditDraftFieldReviews.$inferSelect;

interface DraftLookup {
  companyId: string;
  draftId: string;
  lock: boolean;
  lockDraft: boolean;
}

/** One draft of the actor's Company under the live authority its family needs. */
export interface AuthorizedDraft {
  companyId: string;
  draft: DraftRow;
  model: FormModelVersion;
  scope: CaseScope;
}

interface StoredCitation {
  pieceId: string;
  locator: string;
  quote: string;
}

/** Stored draft citations; an entry outside the stored shape is never shown. */
function storedCitations(value: unknown): StoredCitation[] {
  if (!Array.isArray(value)) return [];
  const citations: StoredCitation[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const map = new Map(Object.entries(entry));
    const pieceId = map.get('pieceId');
    const locator = map.get('locator');
    const quote = map.get('quote');
    if (
      typeof pieceId === 'string' &&
      typeof locator === 'string' &&
      typeof quote === 'string'
    )
      citations.push({ pieceId, locator, quote });
  }
  return citations;
}

/** The rule versions named by a field's validation codes. */
function ruleCodes(codes: readonly string[]) {
  const named: {
    ruleId: string;
    version: number;
    effect: 'violation' | 'flag';
  }[] = [];
  for (const code of codes) {
    const match = RULE_CODE.exec(code);
    if (!match) continue;
    const [, effect, ruleId, version] = match;
    if (ruleId === undefined || version === undefined) continue;
    named.push({
      ruleId,
      version: Number(version),
      effect: effect === 'flag' ? 'flag' : 'violation',
    });
  }
  return named;
}

function inModelOrder<T extends { fieldKey: string }>(
  model: FormModelVersion | null,
  rows: readonly T[],
): T[] {
  const order = (key: string) =>
    model?.fields.findIndex((field) => field.key === key) ?? -1;
  return [...rows].sort(
    (a, b) =>
      order(a.fieldKey) - order(b.fieldKey) ||
      a.fieldKey.localeCompare(b.fieldKey),
  );
}

/** The latest review of each field of one draft (reviews ordered by draft revision). */
export function latestReviews(
  reviews: readonly ReviewRow[],
): Map<string, ReviewRow> {
  const latest = new Map<string, ReviewRow>();
  for (const review of reviews) {
    const known = latest.get(review.fieldKey);
    if (!known || known.draftRevision < review.draftRevision)
      latest.set(review.fieldKey, review);
  }
  return latest;
}

/**
 * Human review of agent drafts (agent audit assistance PRD §9): the Case's
 * drafts under live authority, and field decisions recorded against the
 * draft revision the reviewer saw.
 */
@Injectable()
export class AuditDraftReviews {
  constructor(
    private readonly database: DatabaseContext,
    private readonly scope: AuditAgentScope,
    private readonly authorization: CompanyContextAuthorization,
    private readonly provenance: AuditPieceProvenance,
    private readonly receipts: AuditAssistanceReceipts,
    private readonly suggestions: AuditRuleSuggestions,
    private readonly dossierPieces: AuditDossierPieces,
    private readonly sources: DossierSourceAccess,
    private readonly ruleSet: AuditRuleSet,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  /** The families whose native authority the actor holds with `certification.read`. */
  async authorizedFamiliesWithinTransaction(
    actor: ActorContext,
    lock: boolean,
  ): Promise<AuditFormFamily[]> {
    const permissions = [...new Set(Object.values(FAMILY_NATIVE_PERMISSION))];
    const held = new Set<string>();
    for (const permission of permissions)
      if (
        await this.authorization.hasPermissions(actor, {
          permissions: [permission],
          prerequisites: [{ permissions: ['certification.read'] }],
          lock,
        })
      )
        held.add(permission);
    return AUDIT_FORM_FAMILIES.filter((family) =>
      held.has(FAMILY_NATIVE_PERMISSION[family]),
    );
  }

  /** The active Company of a certification reader; hidden otherwise. */
  companyWithinTransaction(actor: ActorContext, lock: boolean) {
    return hidden(() => this.scope.requireReader(actor, lock));
  }

  async draftWithinTransaction(
    actor: ActorContext,
    input: DraftLookup,
  ): Promise<AuthorizedDraft> {
    const { draft, scope } = await this.draftScopeWithinTransaction(
      actor,
      input,
    );
    const model = knownFormModel(draft.family, draft.modelVersion);
    // A draft is stored only under a registered model.
    if (model === null) throw new InternalServerErrorException();
    return { companyId: input.companyId, draft, model, scope };
  }

  /**
   * The draft, its live Case scope and the family's native authority, read in
   * the caller's transaction. `lockDraft` serializes commands on the draft.
   */
  private async draftScopeWithinTransaction(
    actor: ActorContext,
    input: DraftLookup,
  ) {
    const query = this.database.connection
      .select()
      .from(auditFormDrafts)
      .where(
        and(
          eq(auditFormDrafts.workspaceId, actor.workspaceId),
          eq(auditFormDrafts.companyId, input.companyId),
          eq(auditFormDrafts.id, input.draftId),
        ),
      );
    const [draft] = await (input.lockDraft ? query.for('update') : query);
    if (!draft) throw new NotFoundException();
    const holds = await this.authorization.hasPermissions(actor, {
      permissions: [FAMILY_NATIVE_PERMISSION[draft.family]],
      prerequisites: [{ permissions: ['certification.read'] }],
      lock: input.lock,
    });
    if (!holds) throw new NotFoundException();
    const scope = await this.scope.caseWithinTransaction(actor, draft.caseId, {
      lock: input.lock,
      dossierWrite: false,
    });
    if (scope.companyId !== input.companyId) throw new NotFoundException();
    return { draft, scope };
  }

  async fieldsWithinTransaction(
    actor: ActorContext,
    input: { companyId: string; draftIds: readonly string[] },
  ): Promise<{ fields: DraftFieldRow[]; reviews: ReviewRow[] }> {
    if (!input.draftIds.length) return { fields: [], reviews: [] };
    const fields = await this.database.connection
      .select()
      .from(auditFormDraftFields)
      .where(
        and(
          eq(auditFormDraftFields.workspaceId, actor.workspaceId),
          eq(auditFormDraftFields.companyId, input.companyId),
          inArray(auditFormDraftFields.draftId, [...input.draftIds]),
        ),
      );
    const reviews = await this.database.connection
      .select()
      .from(auditDraftFieldReviews)
      .where(
        and(
          eq(auditDraftFieldReviews.workspaceId, actor.workspaceId),
          eq(auditDraftFieldReviews.companyId, input.companyId),
          inArray(auditDraftFieldReviews.draftId, [...input.draftIds]),
        ),
      )
      .orderBy(asc(auditDraftFieldReviews.draftRevision));
    return { fields, reviews };
  }

  caseDrafts(actor: ActorContext, caseIdValue: unknown): Promise<CaseDrafts> {
    const caseId = pathId(caseIdValue);
    return this.database.transaction(
      async () => {
        const scope = await this.scope.caseWithinTransaction(actor, caseId, {
          lock: false,
          dossierWrite: false,
        });
        const families = await this.authorizedFamiliesWithinTransaction(
          actor,
          false,
        );
        const drafts = families.length
          ? await this.database.connection
              .select()
              .from(auditFormDrafts)
              .where(
                and(
                  eq(auditFormDrafts.workspaceId, actor.workspaceId),
                  eq(auditFormDrafts.companyId, scope.companyId),
                  eq(auditFormDrafts.caseId, caseId),
                  inArray(auditFormDrafts.family, families),
                ),
              )
              .orderBy(
                desc(auditFormDrafts.createdAt),
                desc(auditFormDrafts.id),
              )
              .limit(DRAFT_LIST_LIMIT)
          : [];
        return {
          caseId,
          currentCaseRevision: scope.caseRow.revision,
          drafts: await this.viewsWithinTransaction(actor, scope, drafts),
        };
      },
      { isolationLevel: 'repeatable read' },
    );
  }

  /** The views of drafts of one Case, read in the caller's transaction. */
  private async viewsWithinTransaction(
    actor: ActorContext,
    scope: CaseScope,
    drafts: readonly DraftRow[],
    prepared?: {
      fields: DraftFieldRow[];
      reviews: ReviewRow[];
      pieces: readonly DossierPiece[];
    },
  ): Promise<DraftView[]> {
    const caseId = scope.caseRow.id;
    const { fields, reviews } =
      prepared ??
      (await this.fieldsWithinTransaction(actor, {
        companyId: scope.companyId,
        draftIds: drafts.map((draft) => draft.id),
      }));
    const steps = await this.database.connection
      .select()
      .from(certificationStepVersions)
      .where(
        and(
          eq(certificationStepVersions.workspaceId, actor.workspaceId),
          eq(certificationStepVersions.companyId, scope.companyId),
          eq(certificationStepVersions.caseId, caseId),
        ),
      )
      .orderBy(asc(certificationStepVersions.caseRevision));
    // The pack already has the actor's current pieces. Its PDF uses the
    // citation metadata alone, so no unrelated page text needs loading.
    const visible = prepared
      ? new Map(
          prepared.pieces.map((piece) => [
            piece.pieceId,
            { piece, standing: pieceStanding(piece) },
          ]),
        )
      : drafts.length
        ? await this.provenance.visibleWithinTransaction(actor, scope, false)
        : new Map<string, StandingPiece>();
    const rules = await this.namedRulesWithinTransaction(
      actor,
      scope.companyId,
      fields.flatMap((field) => ruleCodes(field.codes)),
    );
    const person = await this.receipts.peopleWithinTransaction(actor, [
      ...reviews.map((review) => review.actorMembershipId),
      ...drafts.flatMap((draft) => draft.appliedBy ?? []),
    ]);
    return drafts.map((draft) =>
      draftView({
        draft,
        currentCaseRevision: scope.caseRow.revision,
        fields: fields.filter((field) => field.draftId === draft.id),
        reviews: reviews.filter((review) => review.draftId === draft.id),
        nativeValues: nativeFieldValues(nativeRecord(steps, draft.family)),
        nativeStep: nativeStep(steps, draft.family),
        visible,
        rules,
        person,
      }),
    );
  }

  /**
   * One draft laid out as the non-official review export (PRD §7): the same
   * view the Case's drafts list, under the same live authority and Company
   * scope; a hidden or missing draft is the same 404.
   */
  async exportDraft(
    actor: ActorContext,
    draftIdValue: unknown,
    query: unknown,
  ): Promise<ReviewExport> {
    const draftId = pathId(draftIdValue);
    const pack = reviewPackRequest(query);
    if (pack) {
      if (!wordReviewEnabled()) throw new NotFoundException();
      return this.exportReviewedDraft(actor, draftId, {
        format: 'zip',
        ...pack,
      });
    }
    const wordLanguage = wordExportLanguage(query);
    if (wordLanguage !== null) {
      if (!wordReviewEnabled()) throw new NotFoundException();
      return this.exportReviewedDraft(actor, draftId, {
        format: 'docx',
        language: wordLanguage,
      });
    }
    const language = reviewExportLanguage(query);
    const { view, orderReference } = await this.database.transaction(
      async () => {
        const companyId = await this.companyWithinTransaction(actor, false);
        const { draft, scope } = await this.draftWithinTransaction(actor, {
          companyId,
          draftId,
          lock: false,
          lockDraft: false,
        });
        const [view] = await this.viewsWithinTransaction(actor, scope, [draft]);
        if (!view) throw new InternalServerErrorException();
        return { view, orderReference: scope.caseRow.orderReference };
      },
      { isolationLevel: 'repeatable read' },
    );
    return {
      bytes: await renderRegisterPdf(
        reviewExport(view, { orderReference, language }),
        AGENT_REVIEW_EXPORT_PDF,
      ),
      fileName: `agent-proposal-${draftId.slice(0, 8)}.pdf`,
      contentType: 'application/pdf',
    };
  }

  private async exportReviewedDraft(
    actor: ActorContext,
    draftId: string,
    request:
      | { format: 'docx'; language: RegisterLanguage }
      | { format: 'zip'; language: RegisterLanguage; expectedRevision: number },
  ): Promise<ReviewExport> {
    const { language } = request;
    const snapshot = await this.database.transaction(
      async () => {
        const companyId = await this.companyWithinTransaction(actor, false);
        const { draft, scope } = await this.draftScopeWithinTransaction(actor, {
          companyId,
          draftId,
          lock: false,
          lockDraft: false,
        });
        const model = knownFormModel(draft.family, draft.modelVersion);
        if (!model && request.format === 'docx')
          throw new InternalServerErrorException();
        if (!model || !wordReviewAvailable(draft.status, model))
          throw new NotFoundException();
        if (
          request.format === 'zip' &&
          (!reviewPackAvailable(draft.status, model) ||
            draft.revision !== request.expectedRevision)
        )
          throw new NotFoundException();
        const { fields, reviews } = await this.fieldsWithinTransaction(actor, {
          companyId,
          draftIds: [draftId],
        });
        const dossier = await this.dossierPieces.listWithinTransaction(
          actor,
          scope,
          false,
          STATE_LISTING,
        );
        const rules = await this.ruleSet.forFamilyWithinTransaction(actor, {
          companyId,
          family: draft.family,
        });
        const basisMatches =
          draft.caseRevision === scope.caseRow.revision &&
          draft.readingSnapshotHash === dossier.readingSnapshotHash &&
          draft.ruleSetFingerprint === rules.fingerprint;
        if (request.format === 'zip' && !basisMatches)
          throw new NotFoundException();
        const latest = latestReviews(reviews);
        const candidates = basisMatches
          ? wordPdfCandidates({
              model,
              fields,
              latest,
              pieces: new Map(
                dossier.pieces.map((piece) => [piece.pieceId, piece]),
              ),
              maxPieces: WORD_PDF_PROOF_LIMIT,
            })
          : null;
        if (request.format === 'zip' && candidates?.overLimit)
          throw new PayloadTooLargeException();
        const scoped = candidates?.pieceIds.size
          ? await this.dossierPieces.withReadingsWithinTransaction(
              actor,
              scope,
              dossier,
              candidates.pieceIds,
              { passages: true },
            )
          : dossier;
        const originals = new Map<string, Uint8Array>();
        let originalBytes = 0;
        const proved = new Map<string, boolean>();
        const output = await reviewWordFields({
          model,
          fields,
          latest,
          basisMatches,
          pieces: new Map(scoped.pieces.map((piece) => [piece.pieceId, piece])),
          verifyPreservedPdf: async (piece) => {
            const known = proved.get(piece.pieceId);
            if (known !== undefined) return known;
            if (proved.size >= WORD_PDF_PROOF_LIMIT) return false;
            const bytes = await this.currentReviewPdf(actor, scope, piece);
            if (
              request.format === 'zip' &&
              bytes &&
              piece.source.kind === 'pdf'
            ) {
              originalBytes += bytes.byteLength;
              if (originalBytes > MAXIMUM_ORIGINAL_BYTES)
                throw new PayloadTooLargeException();
              originals.set(piece.source.representationId, bytes);
            }
            proved.set(piece.pieceId, bytes !== null);
            return bytes !== null;
          },
        });
        const word = {
          fields: output,
          model,
          language,
          orderReference: scope.caseRow.orderReference,
          draftId,
          draftRevision: draft.revision,
          caseRevision: draft.caseRevision,
        };
        if (request.format === 'docx') return { word, pack: null };
        // Standalone Word can leave failed proofs pending. A ZIP must be whole.
        if (
          output.some(
            (field) =>
              field.kind === 'pending' &&
              candidates?.requiredKeys.has(field.key),
          )
        )
          throw new NotFoundException();
        const [view] = await this.viewsWithinTransaction(
          actor,
          scope,
          [draft],
          {
            fields,
            reviews,
            pieces: scoped.pieces,
          },
        );
        if (!view) throw new InternalServerErrorException();
        return {
          word,
          pack: { caseId: scope.caseRow.id, draft: view, originals },
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    const word = renderReviewWord(snapshot.word);
    if (snapshot.pack) {
      const pdf = await renderRegisterPdf(
        reviewExport(snapshot.pack.draft, snapshot.word),
        AGENT_REVIEW_EXPORT_PDF,
      );
      return {
        bytes: renderReviewPack({
          ...snapshot.pack,
          language,
          fields: snapshot.word.fields,
          word,
          pdf,
        }),
        fileName: `agent-proposal-${draftId.slice(0, 8)}.zip`,
        contentType: 'application/zip',
      };
    }
    return {
      bytes: word,
      fileName: `agent-proposal-${draftId.slice(0, 8)}.docx`,
      contentType: REVIEW_WORD_MIME,
    };
  }

  /** Reuse the native content check and never substitute a newer representation. */
  private async currentReviewPdf(
    actor: ActorContext,
    scope: CaseScope,
    piece: DossierPiece,
  ): Promise<Uint8Array | null> {
    const { source } = piece;
    if (
      source.kind !== 'pdf' ||
      (source.caseId !== null && source.caseId !== scope.caseRow.id)
    )
      return null;
    try {
      const live = await this.sources.direct(actor, {
        projectId: scope.project.id,
        documentId: piece.documentId,
        versionId: piece.versionId,
        representationId: source.representationId,
        caseId: source.caseId,
        attachmentId: source.attachmentId,
        write: false,
      });
      return live.pdf?.sha256 === source.sha256 ? live.pdf.bytes : null;
    } catch (error) {
      if (
        error instanceof NotFoundException ||
        error instanceof ForbiddenException ||
        error instanceof ServiceUnavailableException
      )
        return null;
      throw error;
    }
  }

  /**
   * The reviewed values of one draft for its native form (PRD §9), under the
   * same live authority and Company scope as the draft; a hidden or missing
   * draft is the same 404. It records nothing: the person still submits the
   * native command, and the first record of a form is made only there.
   */
  prefill(actor: ActorContext, draftIdValue: unknown): Promise<DraftPrefill> {
    const draftId = pathId(draftIdValue);
    return this.database.transaction(
      async () => {
        const companyId = await this.companyWithinTransaction(actor, false);
        const { draft, model, scope } = await this.draftWithinTransaction(
          actor,
          { companyId, draftId, lock: false, lockDraft: false },
        );
        const [view] = await this.viewsWithinTransaction(actor, scope, [draft]);
        if (!view) throw new InternalServerErrorException();
        return draftPrefill(model, draft.caseId, view);
      },
      { isolationLevel: 'repeatable read' },
    );
  }

  private async namedRulesWithinTransaction(
    actor: ActorContext,
    companyId: string,
    named: readonly { ruleId: string }[],
  ): Promise<Map<string, typeof auditImprovementRules.$inferSelect>> {
    const ids = [...new Set(named.map((entry) => entry.ruleId))];
    if (!ids.length) return new Map();
    const rows = await this.database.connection
      .select()
      .from(auditImprovementRules)
      .where(
        and(
          eq(auditImprovementRules.workspaceId, actor.workspaceId),
          eq(auditImprovementRules.companyId, companyId),
          inArray(auditImprovementRules.id, ids),
        ),
      );
    return new Map(rows.map((row) => [row.id, row]));
  }

  review(
    actor: ActorContext,
    draftIdValue: unknown,
    body: unknown,
    keyValue: string | undefined,
  ): Promise<ReviewReceipt> {
    const draftId = pathId(draftIdValue);
    const key = idempotencyKey(keyValue);
    const command = parseReviewCommand(body);
    if (command === null)
      throw refused('invalid_review', 'The review is not well formed.');
    const fingerprint = commandFingerprint({
      operation: 'draft.reviewed',
      draftId,
      command,
    });
    return this.database.transaction(async () => {
      const companyId = await this.companyWithinTransaction(actor, true);
      const receipt = {
        companyId,
        key,
        fingerprint,
        action: 'draft.reviewed',
      } as const;
      const replayed = await this.receipts.replayWithinTransaction(
        actor,
        receipt,
        reviewReceipt,
      );
      if (replayed) {
        // The stored receipt only for a member who may still review this
        // draft: its family's native authority and the Case read, rechecked
        // under share locks; otherwise the refusal a fresh request gets. The
        // draft's state and revision are not rechecked, so a retry replays.
        await this.draftWithinTransaction(actor, {
          companyId,
          draftId,
          lock: true,
          lockDraft: false,
        });
        return replayed;
      }
      const { draft, model, scope } = await this.draftWithinTransaction(actor, {
        companyId,
        draftId,
        lock: true,
        lockDraft: true,
      });
      if (draft.status !== 'in_review')
        throw conflict('draft_closed', 'The draft is no longer in review.');
      if (draft.revision !== command.expectedRevision)
        throw conflict('stale_draft', 'The draft changed; reload it.');
      const field = model.fields.find(
        (entry) => entry.key === command.fieldKey,
      );
      const [row] = await this.database.connection
        .select()
        .from(auditFormDraftFields)
        .where(
          and(
            eq(auditFormDraftFields.workspaceId, actor.workspaceId),
            eq(auditFormDraftFields.companyId, companyId),
            eq(auditFormDraftFields.draftId, draftId),
            eq(auditFormDraftFields.fieldKey, command.fieldKey),
          ),
        );
      if (!field || field.evidence === 'human' || !row)
        throw refused(
          'field_not_reviewable',
          'This field is not an agent proposal.',
        );
      const decided = decidedValues(command, field, row);
      const reviewId = randomUUID();
      await this.database.connection.insert(auditDraftFieldReviews).values({
        id: reviewId,
        workspaceId: actor.workspaceId,
        companyId,
        draftId,
        fieldKey: command.fieldKey,
        draftRevision: draft.revision,
        decision: command.decision,
        replacementValue: decided.replacementValue,
        reasonCode: decided.reasonCode,
        scope: command.scope,
        note: command.note,
        actorMembershipId: actor.workspaceMembershipId,
        recordedAt: this.clock.now(),
      });
      const updated = await this.database.connection
        .update(auditFormDrafts)
        .set({ revision: draft.revision + 1 })
        .where(
          and(
            eq(auditFormDrafts.workspaceId, actor.workspaceId),
            eq(auditFormDrafts.companyId, companyId),
            eq(auditFormDrafts.id, draftId),
            eq(auditFormDrafts.revision, draft.revision),
          ),
        )
        .returning({ revision: auditFormDrafts.revision });
      if (updated.length !== 1) throw new InternalServerErrorException();
      // Suggestions are derived in the decision's transaction, never replayed.
      await this.suggestions.deriveWithinTransaction(actor, {
        scope,
        family: draft.family,
        field,
        review: {
          id: reviewId,
          caseId: draft.caseId,
          decision: command.decision,
          replacementValue: decided.replacementValue,
          reasonCode: decided.reasonCode,
          scope: command.scope,
        },
      });
      const result: ReviewReceipt = {
        draftId,
        revision: draft.revision + 1,
        reviewId,
      };
      await this.receipts.recordWithinTransaction(actor, {
        ...receipt,
        targetId: draftId,
        receipt: result,
      });
      return result;
    });
  }
}

/** The stored reason and replacement of a well-formed decision on one field. */
function decidedValues(
  command: NonNullable<ReturnType<typeof parseReviewCommand>>,
  field: FormField,
  row: DraftFieldRow,
): {
  replacementValue: string | null;
  reasonCode: ReviewRow['reasonCode'];
} {
  switch (command.decision) {
    case 'accept':
      if (
        row.status !== 'proposed' ||
        row.value === null ||
        row.outcome === 'rejected'
      )
        throw refused(
          'not_acceptable',
          'Only a proposed value that passed validation can be accepted.',
        );
      return { replacementValue: null, reasonCode: null };
    case 'reject':
      if (command.reasonCode === null)
        throw refused('reason_required', 'A rejection states its reason.');
      return { replacementValue: null, reasonCode: command.reasonCode };
    case 'correct': {
      if (command.reasonCode === null)
        throw refused('reason_required', 'A correction states its reason.');
      if (command.replacementValue === null || !command.replacementValue.trim())
        throw refused('replacement_required', 'A correction states the value.');
      const value = normalizeValue(field, command.replacementValue);
      if (
        value === null ||
        value.length > field.maxLength ||
        value.length > 4000
      )
        throw refused('invalid_value', 'The form refuses this value.');
      return { replacementValue: value, reasonCode: command.reasonCode };
    }
  }
}

function draftView(input: {
  draft: DraftRow;
  currentCaseRevision: number;
  fields: readonly DraftFieldRow[];
  reviews: readonly ReviewRow[];
  nativeValues: Record<string, string | null>;
  nativeStep: NativeStepView;
  visible: ReadonlyMap<string, Pick<StandingPiece, 'piece' | 'standing'>>;
  rules: ReadonlyMap<string, typeof auditImprovementRules.$inferSelect>;
  person: (membershipId: string) => Person;
}): DraftView {
  const { draft } = input;
  const model = knownFormModel(draft.family, draft.modelVersion);
  const applied =
    draft.status === 'applied' &&
    draft.appliedCaseRevision !== null &&
    draft.appliedAt !== null &&
    draft.appliedBy !== null
      ? {
          caseRevision: draft.appliedCaseRevision,
          at: draft.appliedAt.toISOString(),
          by: input.person(draft.appliedBy),
        }
      : null;
  return {
    draftId: draft.id,
    family: draft.family,
    modelVersion: draft.modelVersion,
    status: draft.status,
    revision: draft.revision,
    createdAt: draft.createdAt.toISOString(),
    declaredClient: draft.declaredClient,
    declaredModel: draft.declaredModel,
    ruleSetFingerprint: draft.ruleSetFingerprint,
    caseRevision: draft.caseRevision,
    currentCaseRevision: input.currentCaseRevision,
    applied,
    nativeStep: input.nativeStep,
    ...(wordReviewAvailable(draft.status, model)
      ? { wordReviewExportAvailable: true }
      : {}),
    ...(reviewPackAvailable(draft.status, model) &&
    draft.caseRevision === input.currentCaseRevision
      ? { reviewPackAvailable: true }
      : {}),
    fields: inModelOrder(model, input.fields).map((row) =>
      fieldView({
        row,
        field:
          model?.fields.find((entry) => entry.key === row.fieldKey) ?? null,
        currentValue: input.nativeValues[row.fieldKey] ?? null,
        reviews: input.reviews.filter(
          (review) => review.fieldKey === row.fieldKey,
        ),
        visible: input.visible,
        rules: input.rules,
        person: input.person,
      }),
    ),
  };
}

/**
 * The prefill of a draft: the values apply would write, chosen as apply
 * chooses them (the latest accept of a standing proposal, or correction, of
 * each cited field), each in the native command's representation.
 */
function draftPrefill(
  model: FormModelVersion,
  caseId: string,
  view: DraftView,
): DraftPrefill {
  const latest = new Map<string, ReviewView>();
  const decisions = new Map<string, FieldDecision>();
  const byKey = new Map(view.fields.map((field) => [field.key, field]));
  for (const field of view.fields) {
    const review = field.reviews.reduce<ReviewView | null>(
      (known, entry) =>
        known === null || known.draftRevision < entry.draftRevision
          ? entry
          : known,
      null,
    );
    if (review === null) continue;
    latest.set(field.key, review);
    decisions.set(field.key, fieldDecision(review, field.proposedValue));
  }
  const fields: DraftPrefillField[] = [];
  for (const { field, value } of appliedValues(model, decisions)) {
    const shown = byKey.get(field.key);
    const review = latest.get(field.key);
    if (!shown || !review) continue;
    fields.push({
      key: field.key,
      target: field.target,
      value,
      nativeValue: nativeFormValue(field, value),
      decision: review.decision === 'correct' ? 'correct' : 'accept',
      proposedValue: shown.proposedValue,
      reviewId: review.reviewId,
      reviewedBy: review.actor,
      reviewedAt: review.recordedAt,
      citations: shown.citations,
    });
  }
  return {
    format: 'AGENT_DRAFT_PREFILL/1',
    draftId: view.draftId,
    caseId,
    family: view.family,
    status: view.status,
    draftRevision: view.revision,
    caseRevision: view.caseRevision,
    currentCaseRevision: view.currentCaseRevision,
    nativeRecorded: view.nativeStep.state !== 'not_recorded',
    fields,
  };
}

function fieldView(input: {
  row: DraftFieldRow;
  field: FormField | null;
  currentValue: string | null;
  reviews: readonly ReviewRow[];
  visible: ReadonlyMap<string, Pick<StandingPiece, 'piece' | 'standing'>>;
  rules: ReadonlyMap<string, typeof auditImprovementRules.$inferSelect>;
  person: (membershipId: string) => Person;
}): DraftFieldView {
  const { row, field } = input;
  const proposal =
    field && row.value !== null ? { field, value: row.value } : undefined;
  const rules: FieldRuleView[] = [];
  for (const named of ruleCodes(row.codes)) {
    const rule = input.rules.get(named.ruleId);
    if (rule && rule.version === named.version)
      rules.push({
        ruleId: rule.id,
        lineageId: rule.lineageId,
        version: rule.version,
        kind: rule.kind,
        effect: named.effect,
      });
  }
  const citations: CitationView[] = [];
  for (const citation of storedCitations(row.citations)) {
    const visible = input.visible.get(citation.pieceId);
    if (!visible) continue;
    const { piece, standing } = visible;
    const passage =
      piece.reading?.passages.find(
        (entry) => entry.locator === citation.locator,
      ) ?? null;
    citations.push({
      pieceId: piece.pieceId,
      documentTitle: piece.documentTitle,
      category: piece.category,
      ...standing,
      locator: citation.locator,
      quote: citation.quote,
      passage: passage
        ? passageWindow(passage, citation.quote, proposal)
        : null,
      original:
        piece.source.kind === 'pdf'
          ? {
              documentId: piece.documentId,
              versionId: piece.versionId,
              representationId: piece.source.representationId,
              fileName: piece.source.fileName,
            }
          : null,
    });
  }
  const reviews: ReviewView[] = input.reviews.map((review) => ({
    reviewId: review.id,
    draftRevision: review.draftRevision,
    decision: review.decision,
    replacementValue: review.replacementValue,
    reasonCode: review.reasonCode,
    scope: review.scope,
    note: review.note,
    actor: input.person(review.actorMembershipId),
    recordedAt: review.recordedAt.toISOString(),
  }));
  return {
    key: row.fieldKey,
    labelKey: row.fieldKey,
    evidence: input.field?.evidence ?? 'human',
    status: row.status,
    proposedValue:
      row.status === 'proposed' && row.outcome !== 'rejected'
        ? row.value
        : null,
    currentValue: input.currentValue,
    outcome: row.outcome,
    codes: row.codes,
    rules,
    rationale: row.rationale,
    citations,
    reviews,
  };
}
