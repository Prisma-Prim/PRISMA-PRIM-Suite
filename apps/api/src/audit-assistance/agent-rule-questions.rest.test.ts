import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CERTIFICATION_AUDITOR } from '../certification/certification.test-support.js';
import {
  CERTIFICATION_OWNER,
  code,
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';
import { REVIEW_EXPORT_LABELS } from './review-export.labels.js';

/**
 * Agents can list pending improvement questions, but only a member using
 * the ordinary Clarity channel can record a decision. Fictional data only.
 */
const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004111';
const OWNER = CERTIFICATION_OWNER;
const AUDITOR = CERTIFICATION_AUDITOR;
const READER = 'certification-reader';
const REPORT_LINE = 'Stage 1 report issued on 2026-10-03.';
const AUDITOR_ASSIGNMENT = '/company-certification-auditor-assignments';

function idsOf(value: unknown): string[] {
  if (!Array.isArray(value)) throw new Error('Expected a public array.');
  return value.map(text);
}

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: human-only rule decisions',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let draftId = '';
    let reviewId = '';
    let orderReference = '';

    function questions(query = '', subject = AUDITOR) {
      return world.agent(`/rule-questions${query}`, { subject });
    }

    function decide(
      body: Record<string, unknown>,
      key: string,
      subject = AUDITOR,
    ) {
      return world.human('/improvement/rules/decisions', {
        subject,
        method: 'POST',
        body,
        key,
      });
    }

    async function humanRules() {
      return json(
        await world.human('/improvement/rules', { subject: AUDITOR }),
        200,
      );
    }

    async function proposeGuidance(instruction: string) {
      return text(
        (
          await json(
            await world.human('/improvement/rules', {
              subject: AUDITOR,
              method: 'POST',
              key: `propose-${randomUUID()}`,
              body: {
                kind: 'agent_guidance',
                family: 'stage-1-report',
                fieldKey: 'reportDate',
                parameters: { preferPieceCategories: ['case:report'] },
                instruction,
                sourceReviewIds: [reviewId],
              },
            }),
            201,
          )
        ).ruleId,
      );
    }

    /** What the answers have written in the Company. */
    async function written() {
      const result = await world.fixture.databasePool.query<{
        events: number;
        decisions: number;
        statuses: string;
      }>(
        `SELECT
           (SELECT count(*)::int FROM audit_assistance_events WHERE action = 'rule.decided') AS events,
           (SELECT count(*)::int FROM audit_improvement_rule_decisions) AS decisions,
           (SELECT string_agg(status, ',' ORDER BY id) FROM audit_improvement_rules) AS statuses`,
      );
      return result.rows[0];
    }

    async function traces(operation: string) {
      const result = await world.fixture.databasePool.query<{
        outcome: string;
      }>(
        `SELECT outcome FROM audit_agent_interactions
          WHERE operation = $1 ORDER BY recorded_at, id`,
        [operation],
      );
      return result.rows.map((row) => row.outcome);
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_rule_questions',
        workspaceId: WORKSPACE_ID,
      });
      for (const path of [
        '/company-document-registrar-assignments',
        '/company-document-content-reader-assignments',
        '/company-received-audit-source-access-assignments',
        // Another family's authority, kept when the report authority goes.
        '/company-certification-programme-manager-assignments',
      ])
        await world.fixture.grant(AUDITOR, path);
      const caseId = await world.fixture.approvedTeamCase();
      const planAttachment = await world.attachPdf({
        caseId,
        role: 'plan',
        title: 'Fictional Stage audit plan',
        bytes: await fictionalPdf([
          ['FICTIONAL STAGE AUDIT PLAN - no official value'],
        ]),
      });
      const reportAttachment = await world.attachPdf({
        caseId,
        role: 'report',
        title: 'Fictional audit report',
        bytes: await fictionalPdf([
          ['FICTIONAL AUDIT REPORT - no official value', REPORT_LINE],
        ]),
      });
      const ownerSelection = await world.select(caseId);
      await world.readAll(ownerSelection);
      const reportPiece = text(
        rows((await world.pieces(ownerSelection)).pieces).find(
          (entry) => entry.documentTitle === 'Fictional audit report',
        )?.pieceId,
      );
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
      await world.native(AUDITOR, caseId, '/stages/stage-1/report', {
        reportDate: '2026-10-02',
        documentReviewCompleted: true,
        conclusion: 'ready',
        conclusionNote: 'Ready for Stage 2 (fictional).',
        reportAttachmentId: reportAttachment,
        participantListAttachmentId: null,
        certificationBodyApproval: null,
      });
      const selectionId = await world.select(caseId, { subject: AUDITOR });
      draftId = (
        await world.drafted(
          await world.submit({
            selectionId,
            subject: AUDITOR,
            family: 'stage-1-report',
            fields: [
              {
                key: 'reportDate',
                status: 'proposed',
                value: '2026-10-03',
                citations: [
                  {
                    pieceId: reportPiece,
                    locator: 'page:1',
                    quote: REPORT_LINE,
                  },
                ],
              },
            ],
          }),
        )
      ).draftId;
      // The correction suggests the Case's regression case; a member's
      // guidance for the same field joins the same question.
      reviewId = text(
        (
          await json(
            await world.human(`/drafts/${draftId}/reviews`, {
              subject: AUDITOR,
              method: 'POST',
              key: `review-${randomUUID()}`,
              body: {
                expectedRevision: 1,
                fieldKey: 'reportDate',
                decision: 'correct',
                replacementValue: '2026-10-04',
                reasonCode: 'wrong_source',
                scope: 'case_exception',
              },
            }),
            201,
          )
        ).reviewId,
      );
      await proposeGuidance(
        'Fictional guidance: take the report date from the report.',
      );
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('lists the questions of the human channel, each with a self-contained text in the requested language', async () => {
      const human = rows((await humanRules()).questions);
      expect(human).toHaveLength(1);
      const [question] = human;
      [orderReference = ''] = idsOf(question?.orderReferences);
      const listed = await json(await questions(), 200);
      expect(listed.language).toBe('en');
      expect(listed.truncated).toBe(false);
      const [agentQuestion] = rows(listed.questions);
      expect(rows(listed.questions)).toHaveLength(1);
      expect(agentQuestion).toMatchObject(question ?? {});
      const labels = REVIEW_EXPORT_LABELS.en;
      const english = text(agentQuestion?.text);
      expect(english).toContain(labels.family['stage-1-report']);
      expect(english).toContain(labels.field.reportDate);
      expect(english).toContain(orderReference);
      expect(english).toContain('Wrong source');
      expect(english).toContain(
        'Fictional guidance: take the report date from the report.',
      );
      expect(english).toMatch(/In Clarity, choose Confirm.*Not now.*Never/u);
      // No value a person corrected travels through the agent conversation.
      expect(english).not.toContain('2026-10-04');
      expect(agentQuestion?.answers).toEqual([
        { answer: 'confirm', label: 'Confirm' },
        { answer: 'not_now', label: 'Not now' },
        { answer: 'never', label: 'Never' },
      ]);

      const french = await json(await questions('?language=fr'), 200);
      const [frenchQuestion] = rows(french.questions);
      expect(text(frenchQuestion?.text)).toContain(
        REVIEW_EXPORT_LABELS.fr.family['stage-1-report'],
      );
      expect(text(frenchQuestion?.text)).toContain('Dans Clarity');
      expect(frenchQuestion?.answers).toEqual([
        { answer: 'confirm', label: 'Confirmer' },
        { answer: 'not_now', label: 'Pas maintenant' },
        { answer: 'never', label: 'Jamais' },
      ]);
      for (const language of ['ro', 'ru']) {
        const other = rows(
          (await json(await questions(`?language=${language}`), 200)).questions,
        );
        expect(text(other[0]?.text)).toContain(orderReference);
        expect(text(other[0]?.text)).toContain('Clarity');
      }

      // One rule names its question; another names none.
      const ruleIds = idsOf(question?.ruleIds);
      const [first, second] = ruleIds;
      const named = await json(await questions(`?ruleId=${text(second)}`), 200);
      expect(rows(named.questions).map((entry) => entry.ruleIds)).toEqual([
        [first, second],
      ]);
      expect(
        rows(
          (await json(await questions(`?ruleId=${randomUUID()}`), 200))
            .questions,
        ),
      ).toEqual([]);

      // The human channel's authority filter: another family's member sees
      // none, a member without any family is refused.
      expect(
        rows((await json(await questions('', OWNER), 200)).questions),
      ).toEqual([]);
      expect((await questions('', READER)).status).toBe(403);
      expect(await code(await questions('?language=de'), 400)).toBe(
        'invalid_query',
      );
      expect(await traces('list_rule_questions')).toContain('ok');
    });

    it('exposes no rule mutation on the agent channel and rejects an asserted agent channel on the human endpoint', async () => {
      const [question] = rows((await humanRules()).questions);
      const ruleIds = idsOf(question?.ruleIds);
      const before = await written();
      for (const channel of ['relayed', 'elicited'])
        expect(
          (
            await world.agent('/rule-questions/answers', {
              subject: AUDITOR,
              method: 'POST',
              body: { ruleIds, answer: 'confirm', channel },
              key: `legacy-${channel}`,
            })
          ).status,
        ).toBe(404);

      expect(
        await code(
          await decide(
            { ruleIds, decision: 'confirm', channel: 'human_channel' },
            'caller-channel',
          ),
          400,
        ),
      ).toBe('invalid_decision');
      const hidden = await decide(
        { ruleIds, decision: 'confirm' },
        'hidden',
        OWNER,
      );
      const missing = await decide(
        { ruleIds: [randomUUID()], decision: 'confirm' },
        'missing',
        OWNER,
      );
      expect(hidden.status).toBe(404);
      expect(missing.status).toBe(404);
      expect(await hidden.text()).toEqual(await missing.text());
      expect(await written()).toEqual(before);
    });

    it('records the member’s Clarity confirmation once with verified web provenance', async () => {
      const [question] = rows((await humanRules()).questions);
      const ruleIds = idsOf(question?.ruleIds);
      const key = `human-${randomUUID()}`;
      const body = { ruleIds, decision: 'confirm' };
      const before = await written();

      const beforeRules = rows((await humanRules()).rules);
      const oldRevisions = Object.fromEntries(
        beforeRules
          .filter((rule) => ruleIds.includes(text(rule.ruleId)))
          .map((rule) => [text(rule.ruleId), text(rule.decisionRevision)]),
      );
      const [changedId] = ruleIds;
      // The persisted evidence can grow while a member reads the question.
      // Only this synthetic fixture's rule is revised.
      await world.fixture.databasePool.query(
        'UPDATE audit_improvement_rules SET source_review_ids = array_append(source_review_ids, $2::uuid) WHERE id = $1',
        [changedId, randomUUID()],
      );
      expect(
        await code(
          await decide(
            { ...body, expectedRevisions: oldRevisions },
            'stale-revisions',
          ),
          409,
        ),
      ).toBe('rule_state_changed');
      expect(await written()).toEqual(before);
      const expectedRevisions = Object.fromEntries(
        rows((await humanRules()).rules)
          .filter((rule) => ruleIds.includes(text(rule.ruleId)))
          .map((rule) => [text(rule.ruleId), text(rule.decisionRevision)]),
      );
      const approved = { ...body, expectedRevisions };
      const receipt = await json(await decide(approved, key), 201);
      expect(receipt).toEqual({
        decision: 'confirm',
        channel: 'human_channel',
        rules: ruleIds.map((ruleId) => ({ ruleId, status: 'active' })),
      });
      const rules = rows((await humanRules()).rules).filter((rule) =>
        ruleIds.includes(text(rule.ruleId)),
      );
      expect(rules).toHaveLength(2);
      for (const rule of rules) {
        expect(rule.status).toBe('active');
        expect(rows(rule.history).at(-1)).toMatchObject({
          decision: 'confirm',
          channel: 'human_channel',
          by: { membershipId: world.fixture.membership(AUDITOR) },
        });
      }
      const events = await world.fixture.databasePool.query<{
        action: string;
        receipt: unknown;
      }>(
        'SELECT action, receipt FROM audit_assistance_events WHERE idempotency_key = $1',
        [key],
      );
      expect(events.rows).toEqual([{ action: 'rule.decided', receipt }]);
      const after = await written();
      expect(after?.events).toBe((before?.events ?? 0) + 1);
      expect(after?.decisions).toBe((before?.decisions ?? 0) + 2);

      // The same key answers the stored receipt and writes nothing; another
      // answer under it is refused.
      expect(await json(await decide(approved, key), 201)).toEqual(receipt);
      expect(await written()).toEqual(after);
      expect(
        await code(
          await decide({ ...approved, decision: 'dismiss' }, key),
          409,
        ),
      ).toBe('idempotency_conflict');
      expect(
        await code(await decide(approved, `again-${randomUUID()}`), 409),
      ).toBe('rule_state_changed');
      expect(await written()).toEqual(after);
      expect(await traces('answer_rule_question')).toEqual([]);
    });

    it('records a human postponement and dismissal, and replays only under live family authority', async () => {
      const ruleId = await proposeGuidance(
        'Fictional guidance: read the report date on the report.',
      );
      const later = await json(
        await decide(
          { ruleIds: [ruleId], decision: 'postpone' },
          `later-${randomUUID()}`,
        ),
        201,
      );
      expect(later).toEqual({
        decision: 'postpone',
        channel: 'human_channel',
        rules: [{ ruleId, status: 'suggested' }],
      });
      const [postponed] = rows(
        (await json(await questions(`?ruleId=${ruleId}`), 200)).questions,
      );
      expect(postponed?.postponedAt).toEqual(expect.any(String));
      const key = `never-${randomUUID()}`;
      const body = { ruleIds: [ruleId], decision: 'dismiss' };
      const dismissed = await json(await decide(body, key), 201);
      expect(dismissed).toEqual({
        decision: 'dismiss',
        channel: 'human_channel',
        rules: [{ ruleId, status: 'dismissed' }],
      });

      const revoked = await world.fixture.call(
        OWNER,
        `${AUDITOR_ASSIGNMENT}/${world.fixture.membership(AUDITOR)}/${world.fixture.companyId}`,
        { method: 'DELETE', company: null },
      );
      expect(revoked.status).toBe(200);
      const before = await written();
      expect((await decide(body, key)).status).toBe(404);
      expect(await written()).toEqual(before);
      await world.fixture.grant(AUDITOR, AUDITOR_ASSIGNMENT);
      expect(await json(await decide(body, key), 201)).toEqual(dismissed);
      expect(await written()).toEqual(before);
    });
  },
);
