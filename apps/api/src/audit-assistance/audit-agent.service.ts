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
import { auditAgentSelections } from '../database/schema/audit-assistance.js';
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
import { AuditAgentInteractions, InteractionTrace } from './interactions.js';

const SELECTION_LIFETIME_MS = 24 * 60 * 60 * 1000;
/**
 * A piece lists its first reading issues only; `issueCounts` counts them all
 * by code. A 200-page PDF can record three issues per page.
 */
export const PIECE_ISSUE_LIMIT = 50;
export const PIECE_ISSUE_CODE_LIMIT = 50;
/**
 * A finding lists at most this many candidates and comparisons per field; the
 * engine keeps up to 500 candidates and 5000 comparisons. A truncated flag
 * says the list was cut here; analysisComplete says the engine itself stopped.
 */
export const FINDING_CANDIDATE_LIMIT = 200;
export const FINDING_COMPARISON_LIMIT = 500;
const DOSSIER_LIST_LIMIT = 50;
const CANDIDATE_CASE_LIMIT = 200;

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

  listDossiers(actor: ActorContext, labels: DeclaredAgentLabels) {
    const trace = new InteractionTrace(actor, 'list_dossiers', labels);
    return this.interactions.traced(trace, async () => {
      const rows = await this.database.transaction(async () => {
        const companyId = await this.scope.requireReader(actor, false);
        return this.database.connection
          .select({
            id: certificationCases.id,
            projectId: certificationCases.projectId,
          })
          .from(certificationCases)
          .where(
            and(
              eq(certificationCases.workspaceId, actor.workspaceId),
              eq(certificationCases.companyId, companyId),
            ),
          )
          .orderBy(asc(certificationCases.orderReference))
          .limit(CANDIDATE_CASE_LIMIT);
      });
      const items: {
        caseId: string;
        orderReference: string;
        clientName: string;
        projectId: string;
        projectName: string;
        step: CertificationCaseSummary['nextStep'];
      }[] = [];
      for (const projectId of new Set(rows.map((row) => row.projectId))) {
        let project: { title: string };
        let cases: CertificationCaseSummary[];
        try {
          // Dossier Analysis read authority on the Project, then the
          // certification read model's own Case list for it.
          project = await this.database.transaction(() =>
            this.sources.project(actor, projectId, false),
          );
          cases = (await this.certification.list({ actor, projectId })).cases;
        } catch (error) {
          if (isHidden(error)) continue;
          throw error;
        }
        for (const entry of cases)
          items.push({
            caseId: entry.id,
            orderReference: entry.orderReference,
            clientName: entry.clientLegalEntity.legalName,
            projectId,
            projectName: project.title,
            step: entry.nextStep,
          });
      }
      items.sort(
        (a, b) =>
          a.orderReference.localeCompare(b.orderReference) ||
          a.caseId.localeCompare(b.caseId),
      );
      return { items: items.slice(0, DOSSIER_LIST_LIMIT) };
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
  ) {
    const trace = new InteractionTrace(actor, 'get_pieces', labels);
    return this.interactions.traced(trace, () =>
      this.dossier(trace, selectionId, (view) => ({
        dossierState: view.dossierState,
        counts: view.counts,
        originalsEstablished: view.originalsEstablished,
        provenanceCounts: view.provenanceCounts,
        pieces: view.pieces.map((piece) => ({
          pieceId: piece.pieceId,
          documentTitle: piece.documentTitle,
          category: piece.category,
          versionNumber: piece.versionNumber,
          kind: piece.source.kind === 'none' ? null : piece.source.kind,
          state: piece.state,
          unitsTotal: piece.reading?.unitsTotal ?? 0,
          unitsReadable: piece.reading?.unitsReadable ?? 0,
          ...issueSummary(piece.reading?.issues ?? []),
          reason: pieceReason(piece),
          ...pieceFacts(piece),
        })),
        blockers: view.pieces
          .filter((piece) => piece.state !== 'readable')
          .map((piece) => ({
            pieceId: piece.pieceId,
            state: piece.state,
            reason: pieceReason(piece),
          })),
      })),
    );
  }

  findings(
    actor: ActorContext,
    labels: DeclaredAgentLabels,
    selectionId: unknown,
    query: unknown,
  ) {
    const trace = new InteractionTrace(actor, 'get_findings', labels);
    return this.interactions.traced(trace, () => {
      const parameters = queryObject(query, ['field']);
      const fieldValue = parameters.get('field');
      const field =
        fieldValue === undefined
          ? null
          : (FIELDS.find((entry) => entry === fieldValue) ?? undefined);
      if (field === undefined) throw new BadRequestException('Invalid field.');
      return this.dossier(trace, selectionId, (view) => {
        const findings = dossierFindings(view, field);
        return {
          readingSnapshotHash: view.readingSnapshotHash,
          dossierState: view.dossierState,
          absenceEstablished: findings.absenceEstablished,
          untrusted: true,
          fields: findings.fields.map((finding) => ({
            ...finding,
            candidates: finding.candidates.slice(0, FINDING_CANDIDATE_LIMIT),
            candidatesTruncated:
              finding.candidates.length > FINDING_CANDIDATE_LIMIT,
            comparisons: finding.comparisons.slice(0, FINDING_COMPARISON_LIMIT),
            comparisonsTruncated:
              finding.comparisons.length > FINDING_COMPARISON_LIMIT,
          })),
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
    issues: issues.slice(0, PIECE_ISSUE_LIMIT),
    issueCounts: issueCounts.slice(0, PIECE_ISSUE_CODE_LIMIT),
    issuesTruncated:
      issues.length > PIECE_ISSUE_LIMIT ||
      issueCounts.length > PIECE_ISSUE_CODE_LIMIT,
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
