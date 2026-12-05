import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { ActorContext } from '../access/access.types.js';
import { DatabaseContext } from '../database/database-context.js';
import { auditImprovementRules } from '../database/schema/audit-assistance.js';
import type { ActiveRule } from './draft-validation.js';
import type { AuditFormFamily } from './form-models.js';
import { parseRuleParameters } from './rule-parameters.js';

export interface AgentGuidance {
  ruleId: string;
  version: number;
  fieldKey: string;
  preferPieceCategories: string[];
  instruction: string | null;
}

export interface FamilyRuleSet {
  rules: ActiveRule[];
  guidance: AgentGuidance[];
  /** SHA-256 over every approved, non-revoked rule of the Company for the family. */
  fingerprint: string;
}

/** Approved, non-revoked Improvement Rules of one Company and family; never another Company's. */
@Injectable()
export class AuditRuleSet {
  constructor(private readonly database: DatabaseContext) {}

  async forFamilyWithinTransaction(
    actor: ActorContext,
    input: { companyId: string; family: AuditFormFamily },
  ): Promise<FamilyRuleSet> {
    const rows = await this.database.connection
      .select()
      .from(auditImprovementRules)
      .where(
        and(
          eq(auditImprovementRules.workspaceId, actor.workspaceId),
          eq(auditImprovementRules.companyId, input.companyId),
          eq(auditImprovementRules.family, input.family),
          eq(auditImprovementRules.status, 'approved'),
          isNull(auditImprovementRules.revokedAt),
        ),
      )
      .orderBy(asc(auditImprovementRules.id))
      .limit(500);
    const rules: ActiveRule[] = rows.map((row) => ({
      id: row.id,
      version: row.version,
      fieldKey: row.fieldKey,
      kind: row.kind,
      severity: row.severity,
      parsed: parseRuleParameters(row.kind, row.parameters),
    }));
    const guidance: AgentGuidance[] = [];
    for (const row of rows) {
      if (row.kind !== 'agent_guidance') continue;
      const parsed = parseRuleParameters(row.kind, row.parameters);
      guidance.push({
        ruleId: row.id,
        version: row.version,
        fieldKey: row.fieldKey,
        preferPieceCategories:
          parsed?.kind === 'agent_guidance'
            ? parsed.parameters.preferPieceCategories
            : [],
        instruction: row.instruction,
      });
    }
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          format: 'AUDIT_RULE_SET/1',
          family: input.family,
          rules: rows.map((row) => [
            row.id,
            row.lineageId,
            row.version,
            row.kind,
            row.fieldKey,
            row.parameters,
            row.instruction,
            row.severity,
          ]),
        }),
      )
      .digest('hex');
    return { rules, guidance, fingerprint };
  }
}
