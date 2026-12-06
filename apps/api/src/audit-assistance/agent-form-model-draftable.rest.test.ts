import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CERTIFICATION_AUDITOR } from '../certification/certification.test-support.js';
import {
  CERTIFICATION_OWNER,
  code,
  fictionalPdf,
  json,
  openCoverageWorld,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * The form model tells the agent, before it drafts, whether the family is
 * draftable for this member at the Case step, and why not (agent audit
 * assistance PRD §7): exactly when a draft submission would be refused
 * `not_draftable`, without the agent having to submit to find out.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000003901';
const OWNER = CERTIFICATION_OWNER;
const AUDITOR = CERTIFICATION_AUDITOR;
const FIELD = {
  'certification-application': 'declaredLegalName',
  'stage-1-plan': 'scope',
  'stage-2-plan': 'scope',
  'stage-1-report': 'reportDate',
  'stage-2-report': 'reportDate',
  'certificate-data': 'agreedOn',
} as const;

type Family = keyof typeof FIELD;

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: draftable families in the form model',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let planAttachment = '';
    const selections = new Map<string, string>();

    function selection(subject: string) {
      const found = selections.get(subject);
      if (!found) throw new Error(`No selection for ${subject}.`);
      return found;
    }

    /** What the form model announces for one member and family. */
    async function announced(subject: string, family: Family) {
      const model = await world.formModel(selection(subject), family, {
        subject,
      });
      return {
        draftable: model.draftable,
        notDraftableReason: model.notDraftableReason,
      };
    }

    /** What a draft submission of the same member and family meets. */
    async function submitted(subject: string, family: Family) {
      const response = await world.submit({
        selectionId: selection(subject),
        subject,
        family,
        fields: [{ key: FIELD[family], status: 'to_complete' }],
      });
      return response.status === 201 ? 'drafted' : code(response, 409);
    }

    async function expectConsistent(
      subject: string,
      family: Family,
      reason: 'no_family_authority' | 'not_at_case_step' | null,
    ) {
      expect(await announced(subject, family), `${subject} ${family}`).toEqual({
        draftable: reason === null,
        notDraftableReason: reason,
      });
      expect(await submitted(subject, family), `${subject} ${family}`).toBe(
        reason === null ? 'drafted' : 'not_draftable',
      );
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_form_draftable',
        workspaceId: WORKSPACE_ID,
      });
      for (const path of [
        '/company-document-registrar-assignments',
        '/company-document-content-reader-assignments',
        '/company-received-audit-source-access-assignments',
      ])
        await world.fixture.grant(AUDITOR, path);
      caseId = await world.fixture.approvedTeamCase();
      planAttachment = await world.attachPdf({
        caseId,
        role: 'plan',
        title: 'Fictional Stage audit plan',
        bytes: await fictionalPdf([
          ['FICTIONAL STAGE AUDIT PLAN - no official value'],
        ]),
      });
      selections.set(OWNER, await world.select(caseId));
      selections.set(AUDITOR, await world.select(caseId, { subject: AUDITOR }));
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('names the missing family authority', async () => {
      // The programme manager does not record audit reports.
      await expectConsistent(OWNER, 'stage-1-report', 'no_family_authority');
      await expectConsistent(OWNER, 'stage-2-report', 'no_family_authority');
    });

    it('shows active report guidance only with the family authority', async () => {
      const family = 'stage-1-report';
      const ruleId = randomUUID();
      const instruction = 'Use the date on the fictional Stage 1 report.';
      await world.fixture.databasePool.query(
        `INSERT INTO audit_improvement_rules
           (id, workspace_id, company_id, lineage_id, version, kind, family,
            field_key, parameters, instruction, instruction_origin, status,
            source_review_ids, proposed_by, proposed_at)
         VALUES ($1, $2, $3, gen_random_uuid(), 1, 'agent_guidance', $4,
                 $5, '{"preferPieceCategories":["case:report"]}'::jsonb,
                 $6, 'member', 'active', ARRAY[gen_random_uuid()], $7, now())`,
        [
          ruleId,
          WORKSPACE_ID,
          world.fixture.companyId,
          family,
          FIELD[family],
          instruction,
          world.fixture.membership(AUDITOR),
        ],
      );

      const auditorModel = await world.formModel(selection(AUDITOR), family, {
        subject: AUDITOR,
      });
      expect(auditorModel.guidance).toEqual([
        {
          ruleId,
          version: 1,
          fieldKey: FIELD[family],
          preferPieceCategories: ['case:report'],
          instruction,
        },
      ]);
      expect(auditorModel.ruleSetFingerprint).toMatch(/^[a-f0-9]{64}$/);

      const ownerModel = await world.formModel(selection(OWNER), family);
      expect(ownerModel.draftable).toBe(false);
      expect(ownerModel.notDraftableReason).toBe('no_family_authority');
      expect(ownerModel.guidance).toEqual([]);
      expect(ownerModel.ruleSetFingerprint).toBeNull();
      expect(ownerModel.fields).toEqual(auditorModel.fields);
      expect(ownerModel.nativeValues).toEqual(auditorModel.nativeValues);

      const refusal = await json(
        await world.submit({
          selectionId: selection(OWNER),
          family,
          fields: [{ key: FIELD[family], status: 'to_complete' }],
        }),
        409,
      );
      expect(refusal.code).toBe('not_draftable');
      expect(refusal).not.toHaveProperty('guidance');
      expect(refusal).not.toHaveProperty('ruleSetFingerprint');
    });

    it('names a Case step that does not take the form yet', async () => {
      await expectConsistent(OWNER, 'stage-2-plan', 'not_at_case_step');
      await expectConsistent(OWNER, 'certificate-data', 'not_at_case_step');
      await expectConsistent(AUDITOR, 'stage-1-report', 'not_at_case_step');
    });

    it('announces a draftable family, and follows the Case step', async () => {
      await expectConsistent(OWNER, 'certification-application', null);
      await world.native(OWNER, caseId, '/stages/stage-1/plan', {
        startDate: '2026-10-01',
        endDate: '2026-10-02',
        onSiteDays: '1',
        remoteDays: '0',
        objectives: 'Evaluate the documented system (fictional).',
        scope: 'Production of pasteurised milk and yoghurt',
        planAttachmentId: planAttachment,
        sentToClientOn: '2026-09-24',
        deviationNote: null,
      });
      await expectConsistent(AUDITOR, 'stage-1-report', null);
    });
  },
);
