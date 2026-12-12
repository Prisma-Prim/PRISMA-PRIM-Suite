import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applicationFacts } from '../certification/certification.test-support.js';
import {
  CERTIFICATION_OWNER,
  code,
  fictionalPdf,
  json,
  openCoverageWorld,
  record,
  rows,
  text,
  viewField,
  type CoverageWorld,
  type DraftFieldProposal,
} from './audit-agent-coverage.test-support.js';

/**
 * A `regression_case` Improvement Rule through the real API on PostgreSQL
 * (agent audit assistance PRD §10): a member proposes it from a human
 * correction, a member confirms it, and from then on an agent draft of
 * the same Case that departs from the expected value is flagged `regression`.
 * Another Case is never flagged, a disabled rule stops applying, and a rule of
 * another Company never applies, even one stored directly in the database.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000002501';
const OWNER = CERTIFICATION_OWNER;
const RULE_AUTHOR = 'audit-regression-rule-author';
const FAMILY = 'certification-application';
const FIELD = 'totalHeadcount';
const DECLARED = 'Total headcount: 130 employees';
const SEASONAL = 'Seasonal staff included: 131 people';
const RULE_AUTHOR_GRANTS = [
  '/company-context-assignments',
  '/company-director-client-assignments',
  '/company-project-assignments',
  '/company-certification-reader-assignments',
  '/company-certification-programme-manager-assignments',
] as const;
const OWNER_GRANTS = [
  '/company-project-assignments',
  '/company-director-client-assignments',
  '/company-certification-reader-assignments',
  '/company-certification-programme-manager-assignments',
  '/company-document-registrar-assignments',
  '/company-received-audit-source-access-assignments',
  '/company-document-content-reader-assignments',
  '/company-document-content-uploader-assignments',
  '/company-document-approver-assignments',
] as const;

interface DossierCase {
  caseId: string;
  selectionId: string;
  questionnaire: string;
  company?: string;
}

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: regression_case Improvement Rule',
  { timeout: 180_000 },
  () => {
    let world: CoverageWorld;
    let caseX: DossierCase;
    let caseY: DossierCase;
    let caseZ: DossierCase;
    let otherCompany = '';
    let sourceReview = '';
    let ruleId = '';
    let baseline = '';

    const questionnairePdf = () =>
      fictionalPdf([
        [
          'FICTIONAL APPLICATION - no official value',
          'Legal name: Lactis Demo SRL',
          DECLARED,
          SEASONAL,
        ],
      ]);

    /** Selects and reads a Case's dossier; returns its questionnaire piece. */
    async function readDossier(
      caseId: string,
      company?: string,
    ): Promise<DossierCase> {
      const options = { company };
      const selectionId = await world.select(caseId, options);
      await world.readAll(selectionId, options);
      const pieces = rows((await world.pieces(selectionId, options)).pieces);
      const questionnaire = text(
        pieces.find((piece) => piece.category === 'case:questionnaire')
          ?.pieceId,
      );
      return { caseId, selectionId, questionnaire, company };
    }

    function headcount(
      dossier: DossierCase,
      proposal: '130' | '131' | 'to_complete',
    ): DraftFieldProposal {
      if (proposal === 'to_complete')
        return { key: FIELD, status: 'to_complete' };
      return {
        key: FIELD,
        status: 'proposed',
        value: proposal,
        citations: [
          {
            pieceId: dossier.questionnaire,
            locator: 'page:1',
            quote: proposal === '130' ? DECLARED : SEASONAL,
          },
        ],
      };
    }

    /** Submits a one-field draft; returns its id and the field's outcome. */
    async function draft(
      dossier: DossierCase,
      proposal: '130' | '131' | 'to_complete',
    ) {
      const submitted = await world.drafted(
        await world.submit({
          selectionId: dossier.selectionId,
          family: FAMILY,
          fields: [headcount(dossier, proposal)],
          company: dossier.company,
        }),
      );
      return { draftId: submitted.draftId, field: submitted.fields[FIELD] };
    }

    async function fingerprint(dossier: DossierCase) {
      return text(
        (
          await world.formModel(dossier.selectionId, FAMILY, {
            company: dossier.company,
          })
        ).ruleSetFingerprint,
      );
    }

    /** The owner corrects the headcount to 131; returns the review id. */
    async function correct(dossier: DossierCase, draftId: string) {
      return text(
        (
          await json(
            await world.human(`/drafts/${draftId}/reviews`, {
              method: 'POST',
              company: dossier.company,
              body: {
                expectedRevision: 1,
                fieldKey: FIELD,
                decision: 'correct',
                replacementValue: '131',
                reasonCode: 'omission',
                scope: 'case_exception',
                note: 'Fictional: the form counts seasonal staff.',
              },
            }),
            201,
          )
        ).reviewId,
      );
    }

    function propose(input: {
      caseId: string;
      sources: string[];
      company?: string;
    }) {
      return world.human('/improvement/rules', {
        subject: RULE_AUTHOR,
        method: 'POST',
        company: input.company,
        body: {
          kind: 'regression_case',
          family: FAMILY,
          fieldKey: FIELD,
          parameters: { caseId: input.caseId, expectedValue: '131' },
          sourceReviewIds: input.sources,
        },
      });
    }

    function decide(
      id: string,
      decision: 'confirm' | 'disable',
      company?: string,
    ) {
      return world.human('/improvement/rules/decisions', {
        method: 'POST',
        company,
        body: { decision, ruleIds: [id] },
      });
    }

    /** The regression case PRISMA suggested from a correction of this Case. */
    async function suggested(dossier: DossierCase) {
      const rules = rows(
        (
          await json(
            await world.human('/improvement/rules', {
              company: dossier.company,
            }),
            200,
          )
        ).rules,
      ).filter(
        (rule) =>
          rule.kind === 'regression_case' &&
          record(rule.parameters).caseId === dossier.caseId,
      );
      expect(rules).toHaveLength(1);
      return rules[0];
    }

    async function grantIn(company: string, subject: string, path: string) {
      await world.fixture.created(
        await world.fixture.call(OWNER, path, {
          method: 'POST',
          company: null,
          body: {
            companyId: company,
            workspaceMembershipId: world.fixture.membership(subject),
          },
        }),
      );
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_regression_cov',
        workspaceId: WORKSPACE_ID,
        additionalSubjects: [RULE_AUTHOR],
      });
      for (const path of RULE_AUTHOR_GRANTS)
        await world.fixture.grant(RULE_AUTHOR, path);
      const cases: DossierCase[] = [];
      for (const title of ['Case X', 'Case Y']) {
        const caseId = await world.fixture.caseWithApplication();
        await world.attachPdf({
          caseId,
          role: 'questionnaire',
          title: `Fictional application form, ${title}`,
          bytes: await questionnairePdf(),
        });
        cases.push(await readDossier(caseId));
      }
      const [x, y] = cases;
      if (!x || !y) throw new Error('Expected two Cases.');
      caseX = x;
      caseY = y;
    });

    afterAll(async () => {
      await world?.close();
    });

    it('accepts any cited value before a rule exists, and the correction becomes the source', async () => {
      baseline = await fingerprint(caseX);
      const { draftId, field } = await draft(caseX, '130');
      expect(field).toEqual({ outcome: 'accepted', codes: [] });
      sourceReview = await correct(caseX, draftId);
      expect(await fingerprint(caseX)).toBe(baseline);
    });

    it('refuses a regression case that no source correction of its Case supports', async () => {
      for (const parameters of [
        // Another Case than the correction's.
        { caseId: caseY.caseId, expectedValue: '131' },
        // Another value than the correction's.
        { caseId: caseX.caseId, expectedValue: '999' },
        // A field left to complete, from a correction rather than a rejection.
        { caseId: caseX.caseId, expectedState: 'to_complete' },
      ])
        expect(
          await code(
            await world.human('/improvement/rules', {
              subject: RULE_AUTHOR,
              method: 'POST',
              body: {
                kind: 'regression_case',
                family: FAMILY,
                fieldKey: FIELD,
                parameters,
                sourceReviewIds: [sourceReview],
              },
            }),
            400,
          ),
          JSON.stringify(parameters),
        ).toBe('invalid_sources');
    });

    it('applies nothing while the rule PRISMA derived is only suggested', async () => {
      const proposed = await suggested(caseX);
      expect(proposed).toMatchObject({
        version: 1,
        status: 'suggested',
        parameters: { caseId: caseX.caseId, expectedValue: '131' },
        sourceReviewIds: [sourceReview],
      });
      ruleId = text(proposed?.ruleId);
      expect((await draft(caseX, '130')).field).toEqual({
        outcome: 'accepted',
        codes: [],
      });
      expect(await fingerprint(caseX)).toBe(baseline);
    });

    it('flags a departing draft of the same Case once a member confirms it, never another Case', async () => {
      expect(await json(await decide(ruleId, 'confirm'), 201)).toEqual({
        decision: 'confirm',
        channel: 'human_channel',
        rules: [{ ruleId, status: 'active' }],
      });
      const approved = await fingerprint(caseX);
      expect(approved).not.toBe(baseline);
      expect(await fingerprint(caseY)).toBe(approved);

      const departing = await draft(caseX, '130');
      expect(departing.field).toEqual({
        outcome: 'flagged',
        codes: ['regression'],
      });
      expect(
        viewField(
          await world.draftView(caseX.caseId, departing.draftId),
          FIELD,
        ),
      ).toMatchObject({
        proposedValue: '130',
        outcome: 'flagged',
        codes: ['regression'],
      });
      expect((await draft(caseX, '131')).field).toEqual({
        outcome: 'accepted',
        codes: [],
      });
      expect((await draft(caseX, 'to_complete')).field).toEqual({
        outcome: 'flagged',
        codes: ['regression'],
      });
      expect((await draft(caseY, '130')).field).toEqual({
        outcome: 'accepted',
        codes: [],
      });
    });

    it('stops flagging once the rule is disabled', async () => {
      expect(await json(await decide(ruleId, 'disable'), 201)).toEqual({
        decision: 'disable',
        channel: 'human_channel',
        rules: [{ ruleId, status: 'disabled' }],
      });
      expect((await draft(caseX, '130')).field).toEqual({
        outcome: 'accepted',
        codes: [],
      });
      expect(await fingerprint(caseX)).toBe(baseline);
    });

    it('never applies a rule of another Company, even one stored directly', async () => {
      otherCompany = text(
        (
          await world.fixture.created(
            await world.fixture.call(OWNER, '/companies', {
              method: 'POST',
              company: null,
              body: { displayName: 'Synthetic Other Certification Body' },
            }),
          )
        ).id,
      );
      for (const path of OWNER_GRANTS) await grantIn(otherCompany, OWNER, path);
      for (const path of RULE_AUTHOR_GRANTS)
        await grantIn(otherCompany, RULE_AUTHOR, path);
      const other = await world.clientProject({
        name: 'Fictional Other Dairy',
        company: otherCompany,
      });
      const zId = await world.openCase({
        projectId: other.projectId,
        entityId: other.entityId,
        facts: applicationFacts(),
        company: otherCompany,
      });
      await world.attachPdf({
        caseId: zId,
        role: 'questionnaire',
        title: 'Fictional application form, Case Z',
        bytes: await questionnairePdf(),
        clientId: other.clientId,
        company: otherCompany,
      });
      caseZ = await readDossier(zId, otherCompany);
      const zBaseline = await fingerprint(caseZ);
      const zSource = await correct(caseZ, (await draft(caseZ, '130')).draftId);

      // A rule of the other Company cannot name this Company's Case.
      expect(
        await code(
          await propose({
            caseId: caseX.caseId,
            sources: [zSource],
            company: otherCompany,
          }),
          400,
        ),
      ).toBe('invalid_rule');
      const zRule = text((await suggested(caseZ))?.ruleId);
      expect(
        await json(await decide(zRule, 'confirm', otherCompany), 201),
      ).toEqual({
        decision: 'confirm',
        channel: 'human_channel',
        rules: [{ ruleId: zRule, status: 'active' }],
      });

      // A stored, active rule of the other Company naming Case X.
      const forged = randomUUID();
      await world.fixture.databasePool.query(
        `INSERT INTO audit_improvement_rules
           (id, workspace_id, company_id, lineage_id, version, kind, family,
            field_key, parameters, status, source_review_ids, proposed_by,
            proposed_at)
         VALUES ($1, $2, $3, $4, 1, 'regression_case', $5, $6, $7::jsonb,
                 'active', ARRAY[$8::uuid], $9, now())`,
        [
          forged,
          WORKSPACE_ID,
          otherCompany,
          randomUUID(),
          FAMILY,
          FIELD,
          JSON.stringify({ caseId: caseX.caseId, expectedValue: '999' }),
          zSource,
          world.fixture.membership(RULE_AUTHOR),
        ],
      );

      expect((await draft(caseX, '130')).field).toEqual({
        outcome: 'accepted',
        codes: [],
      });
      expect(await fingerprint(caseX)).toBe(baseline);
      const ownRules = rows(
        (await json(await world.human('/improvement/rules'), 200)).rules,
      ).map((rule) => rule.ruleId);
      expect(ownRules).toEqual([ruleId]);
      const otherRules = rows(
        (
          await json(
            await world.human('/improvement/rules', { company: otherCompany }),
            200,
          )
        ).rules,
      ).map((rule) => rule.ruleId);
      expect(otherRules.sort()).toEqual([zRule, forged].sort());

      // The other Company's own rule applies to its own Case only.
      expect(await fingerprint(caseZ)).not.toBe(zBaseline);
      expect((await draft(caseZ, '130')).field).toEqual({
        outcome: 'flagged',
        codes: ['regression'],
      });
      expect((await draft(caseZ, '131')).field).toEqual({
        outcome: 'accepted',
        codes: [],
      });
    });

    it('enforces and fingerprints every active rule, however many there are', async () => {
      // 500 active guidance rules with the lowest identifiers, stored directly.
      await world.fixture.databasePool.query(
        `INSERT INTO audit_improvement_rules
           (id, workspace_id, company_id, lineage_id, version, kind, family,
            field_key, parameters, instruction, instruction_origin, status,
            source_review_ids, proposed_by, proposed_at)
         SELECT ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
                $1, $2, gen_random_uuid(), 1, 'agent_guidance', $3,
                'declaredLegalName', '{"preferPieceCategories":[]}'::jsonb,
                'Fictional guidance ' || n, 'member', 'active',
                ARRAY[$4::uuid], $5, now()
           FROM generate_series(1, 500) AS n`,
        [
          WORKSPACE_ID,
          world.fixture.companyId,
          FAMILY,
          sourceReview,
          world.fixture.membership(RULE_AUTHOR),
        ],
      );
      const crowded = await fingerprint(caseY);
      // One more block rule, with the highest identifier: only a signed
      // agreement may back the headcount.
      const blocker = 'ffffffff-ffff-4fff-bfff-ffffffffffff';
      await world.fixture.databasePool.query(
        `INSERT INTO audit_improvement_rules
           (id, workspace_id, company_id, lineage_id, version, kind, family,
            field_key, parameters, severity, status, source_review_ids,
            proposed_by, proposed_at)
         VALUES ($1, $2, $3, gen_random_uuid(), 1, 'automatic_check', $4, $5,
                 '{"check":"cite_piece_category","categories":["case:agreement"]}'::jsonb,
                 'block', 'active', ARRAY[$6::uuid], $7, now())`,
        [
          blocker,
          WORKSPACE_ID,
          world.fixture.companyId,
          FAMILY,
          FIELD,
          sourceReview,
          world.fixture.membership(RULE_AUTHOR),
        ],
      );
      expect(await fingerprint(caseY)).not.toBe(crowded);
      expect((await draft(caseY, '130')).field).toEqual({
        outcome: 'rejected',
        codes: [`rule_violation:${blocker}/v1`],
      });
    });
  },
);
