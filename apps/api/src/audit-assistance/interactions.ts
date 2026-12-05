import { randomUUID } from 'node:crypto';
import { HttpException, Inject, Injectable } from '@nestjs/common';
import type { ActorContext } from '../access/access.types.js';
import { SERVER_CLOCK, type ServerClock } from '../clock/server-clock.js';
import { DatabaseContext } from '../database/database-context.js';
import {
  auditAgentInteractions,
  type AuditAgentOperation,
} from '../database/schema/audit-assistance.js';
import {
  AUDIT_AGENT_CAPABILITY,
  type DeclaredAgentLabels,
} from './audit-agent-identity.js';

/** Identifiers only: never a passage, value, query, token or file content. */
export type TraceTargets = Partial<
  Record<
    'selectionId' | 'jobId' | 'draftId' | 'pieceId' | 'family' | 'ruleId',
    string
  >
>;

/** One agent-channel operation in progress; it is traced exactly once. */
export class InteractionTrace {
  caseId: string | null = null;
  targets: TraceTargets = {};
  /** `ok`, or `replayed` for an exact retry answered from its receipt. */
  outcome: 'ok' | 'replayed' = 'ok';
  recorded = false;

  constructor(
    readonly actor: ActorContext,
    readonly operation: AuditAgentOperation,
    readonly labels: DeclaredAgentLabels,
  ) {}
}

/**
 * Refusals the agent channel names in its answer: the trace keeps the same
 * code, never the generic one of their HTTP status.
 */
const NAMED_REFUSALS = [
  'stale_case',
  'stale_model',
  'stale_reading',
  'busy',
  'idempotency_conflict',
  'not_draftable',
  'selection_expired',
  'invalid_cursor',
  'question_changed',
] as const;

/** The refusal outcome code of an error; the message is never stored. */
export function refusalOutcome(error: unknown): string {
  if (!(error instanceof HttpException)) return 'failed';
  const response = error.getResponse();
  if (response && typeof response === 'object' && 'code' in response) {
    const code = NAMED_REFUSALS.find((entry) => entry === response.code);
    if (code) return code;
  }
  switch (error.getStatus()) {
    case 400:
      return 'invalid_input';
    case 403:
      return 'forbidden';
    case 404:
      return 'not_found';
    case 409:
      return 'conflict';
    case 413:
      return 'too_large';
    case 503:
      return 'unavailable';
    default:
      return 'failed';
  }
}

/** Append-only attributed trace of every agent-channel operation (PRD §12). */
@Injectable()
export class AuditAgentInteractions {
  constructor(
    private readonly database: DatabaseContext,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  /** Records the outcome in the caller's transaction. */
  async recordWithinTransaction(
    trace: InteractionTrace,
    input: { companyId: string; outcome?: string },
  ): Promise<void> {
    if (trace.recorded) return;
    await this.database.connection.insert(auditAgentInteractions).values({
      id: randomUUID(),
      workspaceId: trace.actor.workspaceId,
      companyId: input.companyId,
      actorMembershipId: trace.actor.workspaceMembershipId,
      operation: trace.operation,
      capabilityVersion: AUDIT_AGENT_CAPABILITY.version,
      caseId: trace.caseId,
      declaredClient: trace.labels.client,
      declaredModel: trace.labels.model,
      outcome: input.outcome ?? trace.outcome,
      targetIds: trace.targets,
      recordedAt: this.clock.now(),
    });
    trace.recorded = true;
  }

  /**
   * Runs one operation and traces it once: in the operation's own transaction
   * when it records its success there, otherwise in a separate transaction.
   * A refusal is traced with its outcome code only, when an active Company
   * context exists to attribute it to.
   */
  async traced<T>(
    trace: InteractionTrace,
    work: (trace: InteractionTrace) => Promise<T>,
  ): Promise<T> {
    let result: T;
    try {
      result = await work(trace);
    } catch (error) {
      // A trace written inside the failed transaction was rolled back with it.
      trace.recorded = false;
      await this.recordSeparately(trace, refusalOutcome(error));
      throw error;
    }
    await this.recordSeparately(trace, trace.outcome);
    return result;
  }

  private async recordSeparately(trace: InteractionTrace, outcome: string) {
    const companyId = trace.actor.activeCompany?.id;
    if (trace.recorded || !companyId) return;
    try {
      await this.database.transaction(() =>
        this.recordWithinTransaction(trace, { companyId, outcome }),
      );
    } catch {
      // The trace never masks the operation's own answer.
    }
  }
}
