import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq } from 'drizzle-orm';
import type { ActorContext } from '../access/access.types.js';
import { CompanyContextAuthorization } from '../access/company-context-authorization.js';
import { SERVER_CLOCK, type ServerClock } from '../clock/server-clock.js';
import {
  advisoryTransactionLock,
  commandFingerprint,
  idempotencyConflict,
} from '../command/idempotent-command.js';
import { DatabaseContext } from '../database/database-context.js';
import {
  auditCaseAudioVersions as versions,
  auditCaseAudioInspections as inspections,
} from '../database/schema/audit-case-audio.js';
import { DocumentFamilyAccess } from '../documents/document-family-access.js';
import { DocumentMalwareScanner } from '../documents/document-malware-scanner.js';
import { AuditAgentScope, hidden } from './audit-agent-scope.js';
import {
  checkedFrames,
  observe,
  playbackWave,
  receiveAudio,
  requestedWindow,
} from './case-audio-pcm.js';
import { qualifyAudioLocator } from './qualification/audio-locator.js';
import { pathId, idempotencyKey } from './review-http.js';

type Recording = typeof versions.$inferSelect;
type Inspection = typeof inspections.$inferSelect;
type Scope = Pick<
  Recording,
  'workspaceId' | 'companyId' | 'caseId' | 'actorMembershipId'
>;
const projection = {
  caseId: versions.caseId,
  documentId: versions.documentId,
  versionId: versions.versionId,
  revision: versions.revision,
  sha256: versions.sha256,
  durationMs: versions.durationMs,
};

function inCase(table: typeof versions | typeof inspections, scope: Scope) {
  return and(
    eq(table.workspaceId, scope.workspaceId),
    eq(table.companyId, scope.companyId),
    eq(table.caseId, scope.caseId),
  );
}

function sameRecording(
  source: Recording,
  ref: Pick<Recording, 'documentId' | 'versionId' | 'sha256'>,
) {
  if (
    source.documentId !== ref.documentId ||
    source.versionId !== ref.versionId ||
    source.sha256 !== ref.sha256
  )
    throw new NotFoundException();
}

function verifiedObservation(source: Recording, row: Inspection, pcm: Buffer) {
  sameRecording(source, row);
  const measured = observe(pcm, row);
  if (measured.pcmSha256 !== row.pcmSha256) throw new NotFoundException();
  return {
    scope: 'pcm_bytes_only' as const,
    caseId: row.caseId,
    clipId: row.clipId,
    documentId: row.documentId,
    versionId: row.versionId,
    sha256: row.sha256,
    clipStartMs: row.clipStartMs,
    clipDurationMs: row.clipDurationMs,
    startMs: row.startMs,
    endMs: row.endMs,
    ...measured,
  };
}

@Injectable()
export class CaseAudio {
  constructor(
    private readonly database: DatabaseContext,
    private readonly scope: AuditAgentScope,
    private readonly authorization: CompanyContextAuthorization,
    private readonly family: DocumentFamilyAccess,
    private readonly scanner: DocumentMalwareScanner,
    private readonly config: ConfigService,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  private enabled() {
    if (this.config.get<unknown>('AUDIT_CASE_AUDIO_ENABLED') !== 'true')
      throw new NotFoundException();
  }

  /** No external scanner or implicit default fallback for the private pilot. */
  private requireLocalScanner() {
    const host = this.config.get<unknown>('DOCUMENT_MALWARE_SCANNER_HOST');
    if (
      this.config.get<unknown>('DOCUMENT_MALWARE_SCANNER_ENGINE') !==
        'clamav' ||
      (host !== '127.0.0.1' && host !== '::1')
    )
      throw new ServiceUnavailableException();
  }

  /** Native Case, Project, content and received-source rights stay locked until commit. */
  private async authorize(
    actor: ActorContext,
    caseId: string,
    write: boolean,
  ): Promise<Scope> {
    this.enabled();
    return hidden(async () => {
      const { companyId, caseRow, project } =
        await this.scope.caseWithinTransaction(actor, pathId(caseId), {
          lock: true,
          dossierWrite: write,
        });
      if (
        caseRow.clientAccountId !== project.clientAccountId ||
        caseRow.status !== 'open'
      )
        throw new NotFoundException();
      await this.family.requireFamilyAccess(
        actor,
        'received-audit-source',
        write ? 'upload' : 'content-read',
        { lock: true },
      );
      if (write) {
        const manager = await this.authorization.requirePermissions(actor, {
          permissions: ['certification.programme.manage'],
          lock: true,
        });
        if (manager.companyId !== companyId) throw new NotFoundException();
      }
      const workspaceId = actor.workspaceId;
      // Serializes version replacement with reads, scans' final commits and receipt reuse.
      await advisoryTransactionLock(this.database.connection, [
        'audit-case-audio',
        workspaceId,
        companyId,
        caseRow.id,
      ]);
      return {
        workspaceId,
        companyId,
        caseId: caseRow.id,
        actorMembershipId: actor.workspaceMembershipId,
      };
    });
  }

  private async current(scope: Scope) {
    const [current] = await this.database.connection
      .select(projection)
      .from(versions)
      .where(inCase(versions, scope))
      .orderBy(desc(versions.revision))
      .limit(1);
    return current ?? null;
  }

  private async recording(scope: Scope) {
    const [row] = await this.database.connection
      .select()
      .from(versions)
      .where(inCase(versions, scope))
      .orderBy(desc(versions.revision))
      .limit(1);
    if (!row) throw new NotFoundException();
    return row;
  }

  inventory(actor: ActorContext, caseId: string) {
    return this.database.transaction(async () => {
      const scope = await this.authorize(actor, caseId, false);
      const current = await this.current(scope);
      if (!current) return { current: null };
      const rows = await this.database.connection
        .select()
        .from(inspections)
        .where(
          and(
            inCase(inspections, scope),
            eq(inspections.actorMembershipId, scope.actorMembershipId),
            eq(inspections.versionId, current.versionId),
          ),
        )
        .orderBy(desc(inspections.recordedAt), desc(inspections.clipId))
        .limit(26);
      if (!rows.length) return { current, inspections: [], truncated: false };
      const source = await this.recording(scope);
      const pcm = checkedFrames(source);
      return {
        current,
        inspections: rows
          .slice(0, 25)
          .map((row) => verifiedObservation(source, row, pcm)),
        truncated: rows.length > 25,
      };
    });
  }

  async upload(
    actor: ActorContext,
    caseId: string,
    key: string | undefined,
    request: IncomingMessage,
  ) {
    this.enabled();
    const id = idempotencyKey(key);
    const previous = request.headers['x-audio-previous-version'];
    const previousVersionId = previous === 'none' ? null : pathId(previous);
    // Do not buffer private content without authority; do not hold locks over I/O.
    await this.database.transaction(() => this.authorize(actor, caseId, true));
    this.requireLocalScanner();
    const wav = await receiveAudio(request);
    const fingerprint = commandFingerprint({
      previousVersionId,
      sha256: wav.sha256,
    });
    this.requireLocalScanner();
    const scan = await this.scanner.scan(wav.content);
    return this.database.transaction(async () => {
      const scope = await this.authorize(actor, caseId, true);
      const [old] = await this.database.connection
        .select({ ...projection, fingerprint: versions.fingerprint })
        .from(versions)
        .where(
          and(
            inCase(versions, scope),
            eq(versions.actorMembershipId, scope.actorMembershipId),
            eq(versions.idempotencyKey, id),
          ),
        );
      if (old) {
        const { fingerprint: stored, ...answer } = old;
        if (stored !== fingerprint) throw idempotencyConflict();
        return answer;
      }
      const current = await this.current(scope);
      if (
        (current?.versionId ?? null) !== previousVersionId ||
        current?.sha256 === wav.sha256 ||
        (current?.revision ?? 0) >= 3
      )
        throw new ConflictException();
      const [saved] = await this.database.connection
        .insert(versions)
        .values({
          ...scope,
          ...wav,
          documentId: current?.documentId ?? randomUUID(),
          versionId: randomUUID(),
          revision: (current?.revision ?? 0) + 1,
          idempotencyKey: id,
          fingerprint,
          recordedAt: this.clock.now(),
          scanEngine: scan.engine,
          scannedAt: scan.scannedAt,
        })
        .returning(projection);
      return saved;
    });
  }

  /** A byte inspection is not evidence that a person listened or that a statement is true. */
  inspect(
    actor: ActorContext,
    caseId: string,
    key: string | undefined,
    body: unknown,
  ) {
    this.enabled();
    const id = idempotencyKey(key);
    const request = requestedWindow(body);
    const fingerprint = commandFingerprint(request);
    return this.database.transaction(async () => {
      const scope = await this.authorize(actor, caseId, false);
      const source = await this.recording(scope);
      sameRecording(source, request);
      const pcm = checkedFrames(source);
      const [prior] = await this.database.connection
        .select()
        .from(inspections)
        .where(
          and(
            inCase(inspections, scope),
            eq(inspections.actorMembershipId, scope.actorMembershipId),
            eq(inspections.idempotencyKey, id),
          ),
        );
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw idempotencyConflict();
        return verifiedObservation(source, prior, pcm);
      }
      const observed = observe(pcm, request);
      const receipt = {
        ...scope,
        ...request,
        pcmSha256: observed.pcmSha256,
        clipId: randomUUID(),
        idempotencyKey: id,
        fingerprint,
        recordedAt: this.clock.now(),
      };
      await this.database.connection.insert(inspections).values(receipt);
      return verifiedObservation(source, receipt, pcm);
    });
  }

  play(actor: ActorContext, caseId: string, proposal: unknown) {
    this.enabled();
    if (!proposal || typeof proposal !== 'object' || !('clipId' in proposal))
      throw new NotFoundException();
    const clipId = pathId(proposal.clipId);
    return this.database.transaction(async () => {
      const scope = await this.authorize(actor, caseId, false);
      const [receipt] = await this.database.connection
        .select()
        .from(inspections)
        .where(
          and(
            inCase(inspections, scope),
            eq(inspections.actorMembershipId, scope.actorMembershipId),
            eq(inspections.clipId, clipId),
          ),
        );
      if (!receipt) throw new NotFoundException();
      const source = await this.recording(scope);
      const pcm = checkedFrames(source);
      const inspected = verifiedObservation(source, receipt, pcm);
      const result = qualifyAudioLocator({
        enabled: true,
        source,
        inspection: {
          source: inspected,
          clipId,
          clipStartMs: inspected.clipStartMs,
          clipDurationMs: inspected.clipDurationMs,
          inspected: [{ startMs: inspected.startMs, endMs: inspected.endMs }],
        },
        proposal,
      });
      if (result.kind === 'not_inspected')
        throw new UnprocessableEntityException({
          code: 'not_inspected',
          message: 'The interval was not fully inspected.',
        });
      if (result.kind !== 'located') throw new NotFoundException();
      return {
        original: { ...result.locator.original },
        bytes: playbackWave(pcm, result.locator.original),
      };
    });
  }
}
