import { randomUUID } from 'node:crypto';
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
import { certificationCases } from '../database/schema/certification.js';
import { FIELDS } from '../dossier-analysis-engine/index.js';
import { DossierSourceAccess } from '../dossier-analysis/source-access.js';
import type { DeclaredAgentLabels } from './audit-agent-identity.js';
import {
  AuditAgentScope,
  hidden,
  selectionExpired,
} from './audit-agent-scope.js';
import {
  AuditDossierPieces,
  pieceReason,
  type DossierView,
} from './dossier-pieces.js';
import { dossierFindings, pieceFacts } from './findings.js';
import { currentFormModel, formFamily } from './form-models.js';
import {
  AGENT_READ_LIMITS,
  dossierCursor,
  encodeCursor,
  encodeReadingCursor,
  findingsPage,
  invalidCursor,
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
      const parameters = queryObject(query, ['orderReference', 'cursor']);
      const prefix = parameters.get('orderReference') ?? '';
      if (typeof prefix !== 'string' || prefix.length > 200)
        throw new BadRequestException('Invalid order reference.');
      let after = dossierCursor(parameters.get('cursor'), prefix);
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
            })
            .from(certificationCases)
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
        truncated,
        nextCursor: truncated
          ? encodeCursor([prefix, last.orderReference, last.caseId])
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
    work: (view: DossierView) => T,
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
        this.dossierPieces.listWithinTransaction(trace.actor, scope, false),
      );
      const result = work(view);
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
      return this.dossier(trace, selectionId, (view) => {
        const [from = 0] =
          readingCursor(
            parameters.get('cursor'),
            view.readingSnapshotHash,
            'pieces',
            1,
          ) ?? [];
        if (from > view.pieces.length) throw invalidCursor();
        const listed = view.pieces.slice(from, from + AGENT_READ_LIMITS.pieces);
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
            ...locatorSummary(piece.reading?.passages ?? []),
            reason: pieceReason(piece),
            ...pieceFacts(piece),
          })),
          blockers: blocking
            .slice(0, AGENT_READ_LIMITS.blockers)
            .map((piece) => ({
              pieceId: piece.pieceId,
              state: piece.state,
              reason: pieceReason(piece),
            })),
          blockersTruncated: blocking.length > AGENT_READ_LIMITS.blockers,
          truncated: next < view.pieces.length,
          nextCursor:
            next < view.pieces.length
              ? encodeReadingCursor(view.readingSnapshotHash, 'pieces', [next])
              : null,
        };
      });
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
        const page = findingsPage(
          withFormKeys(findings.fields, family),
          readingCursor(
            parameters.get('cursor'),
            view.readingSnapshotHash,
            shape,
            3,
          ),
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
              : encodeReadingCursor(view.readingSnapshotHash, shape, page.next),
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
      const parameters = queryObject(query, ['pieceId', 'locator']);
      const pieceId = requireUuid(parameters.get('pieceId'));
      const locator = parameters.get('locator');
      if (
        typeof locator !== 'string' ||
        locator.length < 1 ||
        locator.length > 200
      )
        throw new BadRequestException('Invalid locator.');
      trace.targets = { pieceId };
      return this.dossier(trace, selectionId, (view) => {
        const piece = view.pieces.find((entry) => entry.pieceId === pieceId);
        const passage = piece?.reading?.passages.find(
          (entry) => entry.locator === locator,
        );
        if (!piece || !passage) throw new NotFoundException();
        // Instructions inside a piece are data: returned verbatim, labelled untrusted.
        return {
          pieceId,
          locator,
          text: passage.text,
          sha256: passage.sha256,
          untrusted: true,
        };
      });
    });
  }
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
function locatorSummary(passages: readonly { locator: string }[]) {
  return {
    locators: passages
      .slice(0, AGENT_READ_LIMITS.pieceLocators)
      .map((passage) => passage.locator),
    locatorCount: passages.length,
    locatorsTruncated: passages.length > AGENT_READ_LIMITS.pieceLocators,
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
