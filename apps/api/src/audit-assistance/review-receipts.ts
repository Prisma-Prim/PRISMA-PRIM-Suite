import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { ActorContext } from '../access/access.types.js';
import { SERVER_CLOCK, type ServerClock } from '../clock/server-clock.js';
import { DatabaseContext } from '../database/database-context.js';
import { auditAssistanceEvents } from '../database/schema/audit-assistance.js';
import {
  internalUsers,
  workspaceMemberships,
} from '../database/schema/core.js';
import { idempotencyConflict } from './audit-agent.service.js';
import type { Person } from './review-contract.js';

type EventAction = (typeof auditAssistanceEvents.$inferInsert)['action'];

/** One keyed human-channel command of one actor in one Company. */
export interface ReceiptCommand {
  companyId: string;
  key: string;
  fingerprint: string;
  action: EventAction;
}

/**
 * Exact replay of human-channel commands through their append-only
 * `audit_assistance_events` receipts: the key is serialized per actor, an
 * exact retry answers the recorded receipt and another command under the same
 * key is refused.
 */
@Injectable()
export class AuditAssistanceReceipts {
  constructor(
    private readonly database: DatabaseContext,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  /** Locks the key until the transaction ends; the stored receipt of an exact retry, or null. */
  async replayWithinTransaction<T>(
    actor: ActorContext,
    command: ReceiptCommand,
    parse: (value: unknown) => T | null,
  ): Promise<T | null> {
    const lockKey = JSON.stringify([
      'audit-assistance-event',
      actor.workspaceId,
      actor.workspaceMembershipId,
      command.key,
    ]);
    await this.database.connection.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`,
    );
    const [existing] = await this.database.connection
      .select()
      .from(auditAssistanceEvents)
      .where(
        and(
          eq(auditAssistanceEvents.workspaceId, actor.workspaceId),
          eq(
            auditAssistanceEvents.actorMembershipId,
            actor.workspaceMembershipId,
          ),
          eq(auditAssistanceEvents.idempotencyKey, command.key),
        ),
      );
    if (!existing) return null;
    if (
      existing.companyId !== command.companyId ||
      existing.action !== command.action ||
      existing.fingerprint !== command.fingerprint
    )
      throw idempotencyConflict();
    const receipt = parse(existing.receipt);
    // A stored receipt outside its own shape is corruption, never a replay.
    if (receipt === null) throw new InternalServerErrorException();
    return receipt;
  }

  async recordWithinTransaction(
    actor: ActorContext,
    command: ReceiptCommand & { targetId: string; receipt: object },
  ): Promise<void> {
    await this.database.connection.insert(auditAssistanceEvents).values({
      id: randomUUID(),
      workspaceId: actor.workspaceId,
      companyId: command.companyId,
      actorMembershipId: actor.workspaceMembershipId,
      idempotencyKey: command.key,
      fingerprint: command.fingerprint,
      action: command.action,
      targetId: command.targetId,
      receipt: command.receipt,
      recordedAt: this.clock.now(),
    });
  }

  /** Display names of Workspace members; an unknown member keeps its id as name. */
  async peopleWithinTransaction(
    actor: ActorContext,
    membershipIds: readonly string[],
  ): Promise<(membershipId: string) => Person> {
    const ids = [...new Set(membershipIds)];
    const rows = ids.length
      ? await this.database.connection
          .select({
            membershipId: workspaceMemberships.id,
            displayName: internalUsers.displayName,
          })
          .from(workspaceMemberships)
          .innerJoin(
            internalUsers,
            eq(internalUsers.id, workspaceMemberships.internalUserId),
          )
          .where(
            and(
              eq(workspaceMemberships.workspaceId, actor.workspaceId),
              inArray(workspaceMemberships.id, ids),
            ),
          )
      : [];
    const names = new Map(
      rows.map((row) => [row.membershipId, row.displayName]),
    );
    return (membershipId) => ({
      membershipId,
      displayName: names.get(membershipId) ?? membershipId,
    });
  }
}
