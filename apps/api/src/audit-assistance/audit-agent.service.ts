import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import {
  requireBoundedIdempotencyKey,
  requireUuid,
} from '../access/access-command-validation.js';
import type { ActorContext } from '../access/access.types.js';
import { CertificationService } from '../certification/certification.service.js';
import type { CertificationCaseSummary } from '../certification/certification.types.js';
import { SERVER_CLOCK, type ServerClock } from '../clock/server-clock.js';
import { commandFingerprint } from '../command/idempotent-command.js';
import { DatabaseContext } from '../database/database-context.js';
import {
  auditAgentSelections,
  type AuditFormFamily,
} from '../database/schema/audit-assistance.js';
import { clientLegalEntities } from '../database/schema/client-legal-entity.js';
import { certificationCases } from '../database/schema/certification.js';
import { FIELDS } from '../dossier-analysis-engine/index.js';
import { DossierSourceAccess } from '../dossier-analysis/source-access.js';
import type { DeclaredAgentLabels } from './audit-agent-identity.js';
import {
  AuditAgentScope,
  hidden,
  selectionExpired,
  type CaseScope,
} from './audit-agent-scope.js';
import {
  AuditDossierPieces,
  FULL_LISTING,
  STATE_LISTING,
  pieceReason,
  type DossierPiece,
  type StoredPassage,
  type DossierView,
} from './dossier-pieces.js';
import { foldedLegalName, namedSearchAction } from './dossier-name-search.js';
import { dossierFindings, pieceFacts } from './findings.js';
import { currentFormModel, formFamily } from './form-models.js';
import {
  AGENT_READ_LIMITS,
  dossierCursor,
  encodeDossierCursor,
  encodeReadingCursor,
  findingsPage,
  invalidCursor,
  passageOffset,
  passagePart,
  readingCursor,
} from './audit-agent-pages.js';
import { AuditAgentInteractions, InteractionTrace } from './interactions.js';

const SELECTION_LIFETIME_MS = 24 * 60 * 60 * 1000;
/** Cases read per query while a dossier page fills with visible ones. */
const DOSSIER_SCAN_BATCH = 100;

export function idempotencyConflict(): ConflictException {
  return new ConflictException({
    code: 'idempotency_conflict',
    message: 'Idempotency-Key was already used for another request.',
  });
}

function exactObject(
  value: unknown,
  keys: readonly string[],
): Map<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new BadRequestException('Invalid request.');
  const map = new Map(Object.entries(value));
  if (map.size !== keys.length || !keys.every((key) => map.has(key)))
    throw new BadRequestException('Invalid request.');
  return map;
}

function isHidden(error: unknown) {
  return (
    error instanceof NotFoundException || error instanceof ForbiddenException
  );
}

/** Read and selection operations of the agent channel. */
@Injectable()
export class AuditAgentService {
  constructor(
    private readonly database: DatabaseContext,
    private readonly scope: AuditAgentScope,
    private readonly dossierPieces: AuditDossierPieces,
    private readonly certification: CertificationService,
    private readonly sources: DossierSourceAccess,
    private readonly interactions: AuditAgentInteractions,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  /** Read snapshot that may still append its trace; never read only (grant rechecks). */
  private read<T>(work: () => Promise<T>) {
    return this.database.transaction(work, {
      isolationLevel: 'repeatable read',
    });
  }

  /**
   * One page of the dossiers the member may prepare, by order reference: SQL
   * pages the Company's Cases, the Project and the Case are each authorized,
   * and a page's cursor is the last dossier it shows.
   */
  listDossiers(
    actor: ActorContext,
    labels: DeclaredAgentLabels,
    query: unknown,
  ) {
    const trace = new InteractionTrace(actor, 'list_dossiers', labels);
    return this.interactions.traced(trace, async () => {
      const parameters = queryObject(query, [
        'orderReference',
        'legalName',
        'cursor',
      ]);
      const prefix = parameters.get('orderReference') ?? '';
      if (typeof prefix !== 'string' || prefix.length > 200)
        throw new BadRequestException('Invalid order reference.');
      const name = parameters.get('legalName');
      if (
        name !== undefined &&
        (typeof name !== 'string' ||
          name.length > 200 ||
          !name.trim() ||
          name.includes('\0'))
      )
        throw new BadRequestException('Invalid legal name.');
      const legalName = name === undefined ? undefined : foldedLegalName(name);
      const filter = { orderReferencePrefix: prefix, legalName };
      const cursor = parameters.get('cursor');
      let after = dossierCursor(cursor, filter);
      const projects = new Map<string, { title: string } | null>();
      const items: {
        caseId: string;
        orderReference: string;
        clientName: string;
        projectId: string;
        projectName: string;
        step: CertificationCaseSummary['nextStep'];
      }[] = [];
      while (items.length <= AGENT_READ_LIMITS.dossiers) {
        const position = after;
        const rows = await this.database.transaction(async () => {
          const companyId = await this.scope.requireReader(actor, false);
          return this.database.connection
            .select({
              id: certificationCases.id,
              projectId: certificationCases.projectId,
              orderReference: certificationCases.orderReference,
              legalName: clientLegalEntities.legalName,
            })
            .from(certificationCases)
            .innerJoin(
              clientLegalEntities,
              and(
                eq(
                  clientLegalEntities.workspaceId,
                  certificationCases.workspaceId,
                ),
                eq(
                  clientLegalEntities.clientAccountId,
                  certificationCases.clientAccountId,
                ),
                eq(
                  clientLegalEntities.id,
                  certificationCases.clientLegalEntityId,
                ),
              ),
            )
            .where(
              and(
                eq(certificationCases.workspaceId, actor.workspaceId),
                eq(certificationCases.companyId, companyId),
                prefix
                  ? sql`starts_with(${certificationCases.orderReference}, ${prefix})`
                  : undefined,
                position
                  ? sql`(${certificationCases.orderReference}, ${certificationCases.id}) > (${position.orderReference}, ${position.caseId}::uuid)`
                  : undefined,
              ),
            )
            .orderBy(
              asc(certificationCases.orderReference),
              asc(certificationCases.id),
            )
            .limit(DOSSIER_SCAN_BATCH);
        });
        for (const row of rows) {
          after = { orderReference: row.orderReference, caseId: row.id };
          // Filter this batch before loading Project and Case details, using the
          // same Unicode comparison as the authorized reread and MCP adapter.
          if (
            legalName !== undefined &&
            foldedLegalName(row.legalName) !== legalName
          )
            continue;
          let project = projects.get(row.projectId);
          if (project === undefined) {
            // Dossier Analysis read authority on the Project, once per page.
            project = await this.database
              .transaction(() =>
                this.sources.project(actor, row.projectId, false),
              )
              .catch((error: unknown) => {
                if (isHidden(error)) return null;
                throw error;
              });
            projects.set(row.projectId, project);
          }
          if (project === null) continue;
          let entry: CertificationCaseSummary;
          try {
            // The certification read model's own authority on the Case.
            entry = await this.certification.detail({ actor, caseId: row.id });
          } catch (error) {
            if (isHidden(error)) continue;
            throw error;
          }
          // The name can be corrected between the scan and the authorized Case read.
          if (
            legalName !== undefined &&
            foldedLegalName(entry.clientLegalEntity.legalName) !== legalName
          )
            continue;
          items.push({
            caseId: entry.id,
            orderReference: entry.orderReference,
            clientName: entry.clientLegalEntity.legalName,
            projectId: row.projectId,
            projectName: project.title,
            step: entry.nextStep,
          });
          if (items.length > AGENT_READ_LIMITS.dossiers) break;
        }
        if (rows.length < DOSSIER_SCAN_BATCH) break;
      }
      const page = items.slice(0, AGENT_READ_LIMITS.dossiers);
      const last = page.at(-1);
      const truncated = items.length > page.length && last !== undefined;
      return {
        items: page,
        ...(legalName === undefined
          ? {}
          : {
              nextAction: namedSearchAction(
                page.length,
                cursor !== undefined || truncated,
              ),
            }),
        truncated,
        nextCursor: truncated
          ? encodeDossierCursor({
              ...filter,
              orderReference: last.orderReference,
              caseId: last.caseId,
            })
          : null,
      };
    });
  }

  select(
    actor: ActorContext,
    labels: DeclaredAgentLabels,
    body: unknown,
    keyValue: string | undefined,
  ) {
    const trace = new InteractionTrace(actor, 'select_dossier', labels);
    return this.interactions.traced(trace, async () => {
      const key = requireBoundedIdempotencyKey(keyValue, 200);
      const input = exactObject(body, ['caseId', 'orderReference']);
      const caseId = requireUuid(input.get('caseId'));
      const orderReference = input.get('orderReference');
      if (
        typeof orderReference !== 'string' ||
        orderReference.length < 1 ||
        orderReference.length > 200
      )
        throw new BadRequestException('Invalid order reference.');
      const fingerprint = commandFingerprint({
        operation: 'select_dossier',
        caseId,
        orderReference,
      });
      // The selected Case itself, by id (a Project's Case list is bounded),
      // read before the write: its own transaction must not wait on the lock
      // the selection takes.
      const current = await hidden(() =>
        this.certification.detail({ actor, caseId }),
      );
      const selection = await this.database.transaction(async () => {
        const companyId = await hidden(() =>
          this.scope.requireReader(actor, true),
        );
        const lockKey = JSON.stringify([
          'audit-agent-selection',
          actor.workspaceId,
          actor.workspaceMembershipId,
          key,
        ]);
        await this.database.connection.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`,
        );
        const [existing] = await this.database.connection
          .select()
          .from(auditAgentSelections)
          .where(
            and(
              eq(auditAgentSelections.workspaceId, actor.workspaceId),
              eq(
                auditAgentSelections.actorMembershipId,
                actor.workspaceMembershipId,
              ),
              eq(auditAgentSelections.idempotencyKey, key),
            ),
          );
        if (existing) {
          if (
            existing.fingerprint !== fingerprint ||
            existing.companyId !== companyId
          )
            throw idempotencyConflict();
          // A stored receipt is never an expired selection handed back as live.
          if (this.scope.expired(existing)) throw selectionExpired();
          await this.scope.caseWithinTransaction(actor, existing.caseId, {
            lock: true,
            dossierWrite: false,
          });
          trace.outcome = 'replayed';
          trace.caseId = existing.caseId;
          trace.targets = { selectionId: existing.id };
          await this.interactions.recordWithinTransaction(trace, { companyId });
          return existing;
        }
        const scope = await this.scope.caseWithinTransaction(actor, caseId, {
          lock: true,
          dossierWrite: false,
        });
        // A wrong order reference is refused exactly like a hidden Case.
        if (
          scope.caseRow.orderReference !== orderReference ||
          scope.caseRow.projectId !== current.projectId
        )
          throw new NotFoundException();
        const now = this.clock.now();
        const [row] = await this.database.connection
          .insert(auditAgentSelections)
          .values({
            id: randomUUID(),
            workspaceId: actor.workspaceId,
            companyId,
            projectId: scope.caseRow.projectId,
            caseId: scope.caseRow.id,
            actorMembershipId: actor.workspaceMembershipId,
            declaredClient: labels.client,
            declaredModel: labels.model,
            idempotencyKey: key,
            fingerprint,
            createdAt: now,
            expiresAt: new Date(now.getTime() + SELECTION_LIFETIME_MS),
          })
          .returning();
        if (!row) throw new Error('The selection was not recorded.');
        // The trace commits with the selection it records, or neither does.
        trace.caseId = row.caseId;
        trace.targets = { selectionId: row.id };
        await this.interactions.recordWithinTransaction(trace, { companyId });
        return row;
      });
      return {
        selectionId: selection.id,
        caseId: selection.caseId,
        orderReference: current.orderReference,
        clientName: current.clientLegalEntity.legalName,
        projectId: selection.projectId,
        step: current.nextStep,
        expiresAt: selection.expiresAt.toISOString(),
      };
    });
  }

  /** The live selection's dossier in one read snapshot. */
  private dossier<T>(
    trace: InteractionTrace,
    selectionIdValue: unknown,
    work: (view: DossierView, scope: CaseScope) => T | Promise<T>,
    detail = FULL_LISTING,
  ): Promise<T> {
    const selectionId = requireUuid(selectionIdValue);
    return this.read(async () => {
      const scope = await this.scope.selectionWithinTransaction(
        trace.actor,
        selectionId,
        { lock: false, dossierWrite: false },
      );
      trace.caseId = scope.caseRow.id;
      trace.targets = { ...trace.targets, selectionId };
      const view = await hidden(() =>
        this.dossierPieces.listWithinTransaction(
          trace.actor,
          scope,
          false,
          detail,
        ),
      );
      const result = await work(view, scope);
      await this.interactions.recordWithinTransaction(trace, {
        companyId: scope.companyId,
      });
      return result;
    });
  }

  pieces(
    actor: ActorContext,
    labels: DeclaredAgentLabels,
    selectionId: unknown,
    query: unknown,
  ) {
    const trace = new InteractionTrace(actor, 'get_pieces', labels);
    return this.interactions.traced(trace, async () => {
      const parameters = queryObject(query, ['cursor']);
      const page = async (view: DossierView, scope: CaseScope) => {
        // Offsets index this order, not just the set of reading identities.
        const listing = createHash('sha256')
          .update(view.readingSnapshotHash)
          .update(JSON.stringify(view.pieces.map((piece) => piece.pieceId)))
          .digest('hex');
        const [from = 0] =
          readingCursor(parameters.get('cursor'), listing, 'pieces', 1) ?? [];
        if (from > view.pieces.length) throw invalidCursor();
        const listed = view.pieces.slice(from, from + AGENT_READ_LIMITS.pieces);
        const locators = await this.dossierPieces.pageLocatorsWithinTransaction(
          actor,
          scope,
          listed,
        );
        const next = from + listed.length;
        const blocking = view.pieces.filter(
          (piece) => piece.state !== 'readable',
        );
        return {
          dossierState: view.dossierState,
          counts: view.counts,
          originalsEstablished: view.originalsEstablished,
          provenanceCounts: view.provenanceCounts,
          pieces: listed.map((piece) => ({
            pieceId: piece.pieceId,
            documentTitle: piece.documentTitle,
            category: piece.category,
            versionNumber: piece.versionNumber,
            kind: piece.source.kind === 'none' ? null : piece.source.kind,
            state: piece.state,
            unitsTotal: piece.reading?.unitsTotal ?? 0,
            unitsReadable: piece.reading?.unitsReadable ?? 0,
            ...issueSummary(piece.reading?.issues ?? []),
            ...locatorSummary(
              piece.reading ? (locators.get(piece.reading.id) ?? []) : [],
            ),
            reason: pieceReason(piece),
            attemptsUsed: piece.attemptsUsed,
            attemptsLeft: piece.attemptsLeft,
            ...pieceFacts(piece),
          })),
          blockers: blocking
            .slice(0, AGENT_READ_LIMITS.blockers)
            .map((piece) => ({
              pieceId: piece.pieceId,
              state: piece.state,
              reason: pieceReason(piece),
              attemptsUsed: piece.attemptsUsed,
              attemptsLeft: piece.attemptsLeft,
            })),
          blockersTruncated: blocking.length > AGENT_READ_LIMITS.blockers,
          truncated: next < view.pieces.length,
          nextCursor:
            next < view.pieces.length
              ? encodeReadingCursor(listing, 'pieces', [next])
              : null,
        };
      };
      return this.dossier(trace, selectionId, page, STATE_LISTING);
    });
  }

  findings(
    actor: ActorContext,
    labels: DeclaredAgentLabels,
    selectionId: unknown,
    query: unknown,
  ) {
    const trace = new InteractionTrace(actor, 'get_findings', labels);
    return this.interactions.traced(trace, () => {
      const parameters = queryObject(query, ['field', 'family', 'cursor']);
      const fieldValue = parameters.get('field');
      const field =
        fieldValue === undefined
          ? null
          : (FIELDS.find((entry) => entry === fieldValue) ?? undefined);
      if (field === undefined) throw new BadRequestException('Invalid field.');
      const familyValue = parameters.get('family');
      const family = familyValue === undefined ? null : formFamily(familyValue);
      if (familyValue !== undefined && family === null)
        throw new BadRequestException('Invalid family.');
      // A cursor continues the same request only.
      const shape = `findings:${field ?? '*'}:${family ?? '*'}`;
      return this.dossier(trace, selectionId, (view) => {
        const findings = dossierFindings(view, field);
        const fields = withFormKeys(findings.fields, family);
        // A cursor's offsets index this exact list. A provenance declaration
        // reorders it (received pieces first) on the same reading, so the
        // cursor is bound to the list as well as to the reading.
        const listing = createHash('sha256')
          .update(view.readingSnapshotHash)
          .update(JSON.stringify(fields))
          .digest('hex');
        const page = findingsPage(
          fields,
          readingCursor(parameters.get('cursor'), listing, shape, 3),
        );
        return {
          readingSnapshotHash: view.readingSnapshotHash,
          dossierState: view.dossierState,
          absenceEstablished: findings.absenceEstablished,
          untrusted: true,
          fields: page.fields,
          truncated: page.next !== null,
          nextCursor:
            page.next === null
              ? null
              : encodeReadingCursor(listing, shape, page.next),
        };
      });
    });
  }

  passage(
    actor: ActorContext,
    labels: DeclaredAgentLabels,
    selectionId: unknown,
    query: unknown,
  ) {
    const trace = new InteractionTrace(actor, 'read_passage', labels);
    return this.interactions.traced(trace, () => {
      const parameters = queryObject(query, ['pieceId', 'locator', 'offset']);
      const pieceId = requireUuid(parameters.get('pieceId'));
      const locator = parameters.get('locator');
      if (
        typeof locator !== 'string' ||
        locator.length < 1 ||
        locator.length > 200
      )
        throw new BadRequestException('Invalid locator.');
      const offset = passageOffset(parameters.get('offset'));
      trace.targets = { pieceId };
      return this.dossier(trace, selectionId, (view) => {
        const piece = view.pieces.find((entry) => entry.pieceId === pieceId);
        const passage = piece?.reading?.passages.find(
          (entry) => entry.locator === locator,
        );
        if (!piece || !passage) throw new NotFoundException();
        // A stored passage may hold 2 MiB: it is read in bounded parts, each
        // with the length and SHA-256 of the whole passage.
        const part = passagePart(passage.text, offset);
        // Instructions inside a piece are data: returned verbatim, labelled untrusted.
        return {
          pieceId,
          locator,
          text: part.text,
          offset,
          length: passage.text.length,
          nextOffset: part.nextOffset,
          sha256: passage.sha256,
          untrusted: true,
        };
      });
    });
  }

  /** Every readable passage of one piece, page by page, without its text. */
  piecePassages(
    actor: ActorContext,
    labels: DeclaredAgentLabels,
    selectionId: unknown,
    pieceIdValue: unknown,
    query: unknown,
  ) {
    const trace = new InteractionTrace(actor, 'list_passages', labels);
    return this.interactions.traced(trace, () => {
      const parameters = queryObject(query, ['cursor']);
      const pieceId = requireUuid(pieceIdValue);
      trace.targets = { pieceId };
      const shape = `passages:${pieceId}`;
      return this.dossier(trace, selectionId, (view) => {
        const piece = view.pieces.find((entry) => entry.pieceId === pieceId);
        if (!piece) throw new NotFoundException();
        const passages = piece.reading?.passages ?? [];
        const [from = 0] =
          readingCursor(
            parameters.get('cursor'),
            view.readingSnapshotHash,
            shape,
            1,
          ) ?? [];
        if (from > passages.length) throw invalidCursor();
        const listed = passages.slice(from, from + AGENT_READ_LIMITS.passages);
        const next = from + listed.length;
        return {
          pieceId,
          passages: listed.map((passage) => ({
            locator: passage.locator,
            page: passage.page,
            length: passage.text.length,
            preview: headOf(passage.text, AGENT_READ_LIMITS.passagePreview),
            sha256: passage.sha256,
          })),
          passageCount: passages.length,
          untrusted: true,
          truncated: next < passages.length,
          nextCursor:
            next < passages.length
              ? encodeReadingCursor(view.readingSnapshotHash, shape, [next])
              : null,
        };
      });
    });
  }

  /**
   * The passages where a phrase occurs, page by page. The trace keeps no
   * query: it may quote dossier text.
   */
  search(
    actor: ActorContext,
    labels: DeclaredAgentLabels,
    selectionId: unknown,
    query: unknown,
  ) {
    const trace = new InteractionTrace(actor, 'search_text', labels);
    return this.interactions.traced(trace, () => {
      const parameters = queryObject(query, ['q', 'pieceId', 'cursor']);
      const phrase = searchPhrase(parameters.get('q'));
      const pieceValue = parameters.get('pieceId');
      const pieceId = pieceValue === undefined ? null : requireUuid(pieceValue);
      if (pieceId !== null) trace.targets = { pieceId };
      // A cursor continues this exact search, without carrying its words.
      const shape = `search:${createHash('sha256')
        .update(JSON.stringify([phrase.source, pieceId]))
        .digest('base64url')
        .slice(0, 22)}`;
      return this.dossier(trace, selectionId, (view) => {
        const pieces =
          pieceId === null
            ? view.pieces
            : view.pieces.filter((entry) => entry.pieceId === pieceId);
        if (pieceId !== null && pieces.length === 0)
          throw new NotFoundException();
        const [from = 0] =
          readingCursor(
            parameters.get('cursor'),
            view.readingSnapshotHash,
            shape,
            1,
          ) ?? [];
        const hits: ReturnType<typeof searchHit>[] = [];
        let seen = 0;
        let more = false;
        for (const found of phraseMatches(pieces, phrase)) {
          if (seen >= from) {
            if (hits.length === AGENT_READ_LIMITS.searchHits) {
              more = true;
              break;
            }
            hits.push(searchHit(found));
          }
          seen += 1;
        }
        if (from > seen) throw invalidCursor();
        return {
          hits,
          untrusted: true,
          truncated: more,
          nextCursor: more
            ? encodeReadingCursor(view.readingSnapshotHash, shape, [
                from + hits.length,
              ])
            : null,
        };
      });
    });
  }
}

/** A prefix of at most `length` UTF-16 code units that never splits a character. */
function headOf(value: string, length: number): string {
  const head = value.slice(0, length);
  const last = head.charCodeAt(head.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? head.slice(0, -1) : head;
}

/** A suffix of at most `length` UTF-16 code units that never splits a character. */
function tailOf(value: string, length: number): string {
  const tail = value.slice(Math.max(0, value.length - length));
  const first = tail.charCodeAt(0);
  return first >= 0xdc00 && first <= 0xdfff ? tail.slice(1) : tail;
}

/**
 * A search phrase: its words in order, case-insensitive, any run of
 * whitespace between them matching a run of up to 20 whitespace characters
 * (a line break inside a phrase included).
 */
function searchPhrase(value: unknown): RegExp {
  if (
    typeof value !== 'string' ||
    value.length > AGENT_READ_LIMITS.searchQuery ||
    value.trim() === ''
  )
    throw new BadRequestException('Invalid search query.');
  const words = value
    .trim()
    .split(/\s+/u)
    .map((word) => word.replace(/[\\^$.*+?()[\]{}|/]/gu, '\\$&'));
  return new RegExp(words.join('\\s{1,20}'), 'giu');
}

/** Every match of a phrase in the readable passages, in reading order. */
function* phraseMatches(pieces: readonly DossierPiece[], phrase: RegExp) {
  for (const piece of pieces)
    for (const passage of piece.reading?.passages ?? [])
      for (const match of passage.text.matchAll(phrase))
        yield { pieceId: piece.pieceId, passage, match };
}

function searchHit(input: {
  pieceId: string;
  passage: StoredPassage;
  match: RegExpExecArray;
}) {
  const { passage, match } = input;
  const start = match.index;
  const end = start + match[0].length;
  const context = AGENT_READ_LIMITS.searchContext;
  return {
    pieceId: input.pieceId,
    locator: passage.locator,
    page: passage.page,
    before: tailOf(passage.text.slice(0, start), context),
    match: match[0],
    after: headOf(passage.text.slice(end), context),
    sha256: passage.sha256,
  };
}

/**
 * Findings with the keys of the form fields each one informs; with a family,
 * only the fields that family's current form draws on.
 */
function withFormKeys<F extends { field: string }>(
  fields: readonly F[],
  family: AuditFormFamily | null,
): (F & { formKeys: string[] | null })[] {
  if (family === null)
    return fields.map((finding) => ({ ...finding, formKeys: null }));
  const formFields = currentFormModel(family).fields;
  return fields.flatMap((finding) => {
    const formKeys = formFields
      .filter((entry) => entry.engineField === finding.field)
      .map((entry) => entry.key);
    return formKeys.length === 0 ? [] : [{ ...finding, formKeys }];
  });
}

/**
 * The first issues of a piece, every issue counted by code (most frequent
 * first), and whether anything was left out of either list.
 */
function issueSummary(
  issues: readonly { code: string; locator: string | null }[],
) {
  const counts = new Map<string, number>();
  for (const issue of issues)
    counts.set(issue.code, (counts.get(issue.code) ?? 0) + 1);
  const issueCounts = [...counts]
    .sort(([a, first], [b, second]) => second - first || a.localeCompare(b))
    .map(([code, count]) => ({ code, count }));
  return {
    issues: issues.slice(0, AGENT_READ_LIMITS.pieceIssues),
    issueCounts: issueCounts.slice(0, AGENT_READ_LIMITS.pieceIssueCodes),
    issuesTruncated:
      issues.length > AGENT_READ_LIMITS.pieceIssues ||
      issueCounts.length > AGENT_READ_LIMITS.pieceIssueCodes,
  };
}

/** The first passage locators of a piece, and how many it has. */
function locatorSummary(locators: readonly string[]) {
  return {
    locators: locators.slice(0, AGENT_READ_LIMITS.pieceLocators),
    locatorCount: locators.length,
    locatorsTruncated: locators.length > AGENT_READ_LIMITS.pieceLocators,
  };
}

/** Closed query parameters, each at most once. */
export function queryObject(
  value: unknown,
  allowed: readonly string[],
): Map<string, unknown> {
  if (value === undefined || value === null) return new Map();
  if (typeof value !== 'object' || Array.isArray(value))
    throw new BadRequestException('Invalid query.');
  const map = new Map(Object.entries(value));
  for (const [key, entry] of map)
    if (!allowed.includes(key) || typeof entry !== 'string')
      throw new BadRequestException('Invalid query.');
  return map;
}
