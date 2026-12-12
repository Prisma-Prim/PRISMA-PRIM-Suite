import { randomUUID } from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_OWNER,
  openCertificationFixture,
  record,
  text,
} from '../certification/certification.test-support.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000002601';
const AGENT_AUDIENCE = 'prisma-audit-agent-fictional';
const APPLICATION_V2 = 'prisma-iso22000-2018-application/v2';
const FAMILY = 'certification-application';
/** A second member who may propose rule versions alongside the owner. */
const COLLEAGUE = 'audit-rule-colleague';

function rows(value: unknown) {
  if (!Array.isArray(value)) throw new Error('Expected a public array.');
  return value.map(record);
}

/** A fictional native-text PDF of one page. */
async function fictionalPdf(lines: readonly string[]) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const instant = new Date('2026-01-15T00:00:00Z');
  pdf.setCreationDate(instant);
  pdf.setModificationDate(instant);
  const page = pdf.addPage([595, 842]);
  lines.forEach((line, index) =>
    page.drawText(line, { x: 40, y: 780 - index * 30, size: 12, font }),
  );
  return new Uint8Array(await pdf.save({ useObjectStreams: false }));
}

interface PreparedCase {
  caseId: string;
  selectionId: string;
  orderReference: string;
  draftId: string;
  revision: number;
}

/**
 * Improvement Rule suggestions (agent audit assistance PRD §10): PRISMA
 * derives them from human corrections, one human confirms them, and any
 * member with the rule right disables or re-enables them. Fictional data.
 */
describe.skipIf(!databaseUrl)(
  'Improvement Rule suggestions from human corrections',
  { timeout: 120_000 },
  () => {
    let fixture: Awaited<ReturnType<typeof openCertificationFixture>>;
    let origin = '';
    let clientId = '';
    let first: PreparedCase;
    let second: PreparedCase;
    let recurringReview = '';
    let otherCompany = '';

    function identity(subject: string) {
      return {
        'x-test-external-provider': 'deterministic-test',
        'x-test-external-subject': subject,
        'x-test-display-name': `Synthetic ${subject}`,
        'x-test-email': `${subject}@example.test`,
      };
    }

    function agent(
      path: string,
      options: { method?: 'GET' | 'POST'; body?: unknown } = {},
    ) {
      return fetch(`${origin}/api/audit-agent${path}`, {
        method: options.method ?? 'GET',
        headers: {
          ...identity(CERTIFICATION_OWNER),
          'x-company-context-id': fixture.companyId,
          'x-agent-client': 'fictional-client/1.0',
          'x-agent-model': 'fictional-model',
          'content-type': 'application/json',
          'idempotency-key': randomUUID(),
        },
        ...(options.body === undefined
          ? {}
          : { body: JSON.stringify(options.body) }),
      });
    }

    function human(
      path: string,
      options: {
        method?: 'GET' | 'POST';
        body?: unknown;
        key?: string;
        company?: string;
        subject?: string;
      } = {},
    ) {
      return fixture.call(
        options.subject ?? CERTIFICATION_OWNER,
        `/audit-assistance${path}`,
        {
          method: options.method ?? 'GET',
          body: options.body,
          key: options.key,
          company: options.company,
        },
      );
    }

    async function json(response: Response, status: number) {
      const body: unknown = await response.json();
      expect(response.status, JSON.stringify(body)).toBe(status);
      return record(body);
    }

    async function attachPdf(input: {
      caseId: string;
      role: string;
      expectedRevision: number;
      title: string;
      lines: readonly string[];
    }) {
      const document = await fixture.created(
        await fixture.call(CERTIFICATION_OWNER, '/documents', {
          method: 'POST',
          body: {
            type: 'received-audit-source',
            clientId,
            title: input.title,
            purpose: 'Fictional source for the rule suggestion test',
          },
        }),
      );
      const documentId = text(document.id);
      const versionId = text(record(document.version).id);
      const uploaded = await fetch(
        `${origin}/api/documents/${documentId}/versions/${versionId}/content?expectedRevision=1&fileName=fictional.pdf`,
        {
          method: 'POST',
          headers: {
            ...identity(CERTIFICATION_OWNER),
            'x-company-context-id': fixture.companyId,
            'content-type': 'application/pdf',
            'idempotency-key': randomUUID(),
          },
          body: await fictionalPdf(input.lines),
        },
      );
      const representationId = text(
        (await fixture.created(uploaded)).representationId,
      );
      expect(
        (
          await fixture.call(
            CERTIFICATION_OWNER,
            `/documents/${documentId}/versions/${versionId}/official-designation`,
            { method: 'POST', body: { expectedRevision: 2 } },
          )
        ).status,
      ).toBe(200);
      await fixture.created(
        await fixture.call(
          CERTIFICATION_OWNER,
          `/certification-cases/${input.caseId}/documents`,
          {
            method: 'POST',
            body: {
              expectedRevision: input.expectedRevision,
              role: input.role,
              documentId,
              versionId,
              representationId,
            },
          },
        ),
      );
    }

    /**
     * A Case whose questionnaire states the true values and whose evidence
     * piece states other ones, with an agent draft citing the evidence.
     */
    async function prepareCase(input: {
      legalName: string;
      wrongLegalName: string;
      scope: string;
      wrongScope: string;
    }): Promise<PreparedCase> {
      const caseId = await fixture.caseWithApplication();
      await attachPdf({
        caseId,
        role: 'questionnaire',
        expectedRevision: 2,
        title: 'Fictional application form',
        lines: [
          'FICTIONAL APPLICATION - no official value',
          `Legal name: ${input.legalName}`,
          `Scope: ${input.scope}`,
          'Total headcount: 130 employees',
        ],
      });
      await attachPdf({
        caseId,
        role: 'evidence',
        expectedRevision: 3,
        title: 'Fictional invoice',
        lines: [
          'FICTIONAL INVOICE',
          `Legal name: ${input.wrongLegalName}`,
          `Scope: ${input.wrongScope}`,
        ],
      });
      const listed = rows((await json(await agent('/dossiers'), 200)).items);
      const orderReference = text(
        listed.find((entry) => entry.caseId === caseId)?.orderReference,
      );
      const selectionId = text(
        (
          await json(
            await agent('/selections', {
              method: 'POST',
              body: { caseId, orderReference },
            }),
            201,
          )
        ).selectionId,
      );
      await json(
        await agent(`/selections/${selectionId}/reading-steps`, {
          method: 'POST',
          body: { maxPieces: 5 },
        }),
        200,
      );
      const pieces = rows(
        (await json(await agent(`/selections/${selectionId}/pieces`), 200))
          .pieces,
      );
      const evidence = text(
        pieces.find((piece) => piece.category === 'case:evidence')?.pieceId,
      );
      const readingSnapshotHash = text(
        (await json(await agent(`/selections/${selectionId}/findings`), 200))
          .readingSnapshotHash,
      );
      const cite = (quote: string) => ({
        pieceId: evidence,
        locator: 'page:1',
        quote,
      });
      const draftId = text(
        (
          await json(
            await agent(`/selections/${selectionId}/drafts`, {
              method: 'POST',
              body: {
                family: FAMILY,
                modelVersion: APPLICATION_V2,
                caseRevision: 4,
                readingSnapshotHash,
                fields: [
                  {
                    key: 'declaredLegalName',
                    status: 'proposed',
                    value: input.wrongLegalName,
                    citations: [cite(`Legal name: ${input.wrongLegalName}`)],
                  },
                  {
                    key: 'requestedScope',
                    status: 'proposed',
                    value: input.wrongScope,
                    citations: [cite(`Scope: ${input.wrongScope}`)],
                  },
                ],
              },
            }),
            201,
          )
        ).draftId,
      );
      return { caseId, selectionId, orderReference, draftId, revision: 1 };
    }

    async function correct(
      prepared: PreparedCase,
      input: {
        fieldKey: string;
        value: string;
        reasonCode: string;
        scope: 'recurring' | 'case_exception';
        key?: string;
      },
    ) {
      const receipt = await json(
        await human(`/drafts/${prepared.draftId}/reviews`, {
          method: 'POST',
          key: input.key,
          body: {
            expectedRevision: prepared.revision,
            fieldKey: input.fieldKey,
            decision: 'correct',
            replacementValue: input.value,
            reasonCode: input.reasonCode,
            scope: input.scope,
          },
        }),
        201,
      );
      prepared.revision = Number(receipt.revision);
      return receipt;
    }

    async function formModel() {
      return json(
        await agent(`/selections/${first.selectionId}/form-models/${FAMILY}`),
        200,
      );
    }

    async function improvement() {
      const body = await json(await human('/improvement/rules'), 200);
      return { questions: rows(body.questions), rules: rows(body.rules) };
    }

    async function fieldRules(fieldKey: string) {
      return (await improvement()).rules.filter(
        (rule) => rule.fieldKey === fieldKey,
      );
    }

    function decide(
      decision: string,
      ruleIds: readonly string[],
      key?: string,
    ) {
      return human('/improvement/rules/decisions', {
        method: 'POST',
        key,
        body: { decision, ruleIds },
      });
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      process.env.AUDIT_AGENT_ENABLED = 'true';
      process.env.AUDIT_AGENT_TOKEN_AUDIENCE = AGENT_AUDIENCE;
      fixture = await openCertificationFixture({
        databaseUrl,
        namePrefix: 'audit_rule_suggestions',
        workspaceId: WORKSPACE_ID,
        additionalSubjects: [COLLEAGUE],
      });
      const probe = await fixture.call(
        CERTIFICATION_OWNER,
        '/access/current-actor',
        { company: null },
      );
      origin = new URL(probe.url).origin;
      for (const path of [
        '/company-context-assignments',
        '/company-director-client-assignments',
        '/company-project-assignments',
        '/company-certification-reader-assignments',
        '/company-certification-programme-manager-assignments',
      ])
        await fixture.grant(COLLEAGUE, path);
      const project = await fixture.databasePool.query<{ client: string }>(
        'SELECT client_account_id AS client FROM projects WHERE id = $1',
        [fixture.projectId],
      );
      clientId = text(project.rows[0]?.client);
      first = await prepareCase({
        legalName: 'Lactis Demo SRL',
        wrongLegalName: 'Lactis Trading SRL',
        scope: 'Production of yoghurt',
        wrongScope: 'Distribution of yoghurt',
      });
      second = await prepareCase({
        legalName: 'Ovis Demo SRL',
        wrongLegalName: 'Ovis Trading SRL',
        scope: 'Production of sheep cheese',
        wrongScope: 'Distribution of sheep cheese',
      });
    }, 300_000);

    afterAll(async () => {
      delete process.env.AUDIT_AGENT_TOKEN_AUDIENCE;
      await fixture?.close();
    });

    it('suggests a check, guidance and a regression case from a correction marked recurring', async () => {
      const key = randomUUID();
      recurringReview = text(
        (
          await correct(first, {
            fieldKey: 'declaredLegalName',
            value: 'Lactis Demo SRL',
            reasonCode: 'wrong_source',
            scope: 'recurring',
            key,
          })
        ).reviewId,
      );
      const rules = await fieldRules('declaredLegalName');
      expect(rules.map((rule) => [rule.kind, rule.status])).toEqual(
        expect.arrayContaining([
          ['automatic_check', 'suggested'],
          ['agent_guidance', 'suggested'],
          ['regression_case', 'suggested'],
        ]),
      );
      expect(rules).toHaveLength(3);
      expect(
        rules.find((rule) => rule.kind === 'automatic_check'),
      ).toMatchObject({
        parameters: {
          check: 'cite_piece_category',
          categories: ['case:questionnaire'],
        },
        severity: 'block',
        sourceReviewIds: [recurringReview],
        proposed: {
          by: { membershipId: fixture.membership(CERTIFICATION_OWNER) },
        },
        origin: [
          {
            reviewId: recurringReview,
            caseId: first.caseId,
            orderReference: first.orderReference,
            reasonCode: 'wrong_source',
          },
        ],
        history: [],
      });
      expect(
        rules.find((rule) => rule.kind === 'agent_guidance'),
      ).toMatchObject({
        parameters: { preferPieceCategories: ['case:questionnaire'] },
        instruction:
          'Take Legal name from Case attachment: Application questionnaire; a recurring correction showed other sources were wrong.',
      });
      expect(
        rules.find((rule) => rule.kind === 'regression_case'),
      ).toMatchObject({
        parameters: { caseId: first.caseId, expectedValue: 'Lactis Demo SRL' },
      });
      const { questions } = await improvement();
      expect(questions).toEqual([
        {
          family: FAMILY,
          fieldKey: 'declaredLegalName',
          ruleIds: rules
            .slice()
            .sort(
              (a, b) =>
                [
                  'automatic_check',
                  'agent_guidance',
                  'regression_case',
                ].indexOf(text(a.kind)) -
                [
                  'automatic_check',
                  'agent_guidance',
                  'regression_case',
                ].indexOf(text(b.kind)),
            )
            .map((rule) => rule.ruleId),
          corrections: 1,
          orderReferences: [first.orderReference],
          reasonCodes: ['wrong_source'],
          sourceCategory: 'case:questionnaire',
          postponedAt: null,
        },
      ]);
      // A suggestion never applies before a human confirms it.
      expect(JSON.stringify(await formModel())).not.toContain(
        'a recurring correction showed other sources were wrong',
      );
    });

    it('derives nothing twice when the review decision is replayed', async () => {
      const before = await fieldRules('declaredLegalName');
      const replayed = await json(
        await human(`/drafts/${first.draftId}/reviews`, {
          method: 'POST',
          key: (
            await fixture.databasePool.query<{ key: string }>(
              `SELECT idempotency_key AS key FROM audit_assistance_events
                WHERE target_id = $1 AND action = 'draft.reviewed'
                ORDER BY recorded_at DESC LIMIT 1`,
              [first.draftId],
            )
          ).rows[0]?.key,
          body: {
            expectedRevision: 1,
            fieldKey: 'declaredLegalName',
            decision: 'correct',
            replacementValue: 'Lactis Demo SRL',
            reasonCode: 'wrong_source',
            scope: 'recurring',
          },
        }),
        201,
      );
      expect(replayed.reviewId).toBe(recurringReview);
      expect(await fieldRules('declaredLegalName')).toEqual(before);
    });

    it('lets the reviewer who made the correction confirm, and the rules then apply', async () => {
      const [question] = (await improvement()).questions;
      const named: unknown = question?.ruleIds;
      if (!Array.isArray(named)) throw new Error('No question to confirm.');
      const ids = named.map(text);
      const confirmed = await json(await decide('confirm', ids), 201);
      expect(confirmed).toEqual({
        decision: 'confirm',
        channel: 'human_channel',
        rules: ids.map((ruleId) => ({ ruleId, status: 'active' })),
      });
      const after = await improvement();
      expect(after.questions).toEqual([]);
      for (const rule of after.rules.filter((entry) =>
        ids.includes(text(entry.ruleId)),
      ))
        expect(rule).toMatchObject({
          status: 'active',
          history: [
            {
              decision: 'confirm',
              channel: 'human_channel',
              by: { membershipId: fixture.membership(CERTIFICATION_OWNER) },
            },
          ],
        });
      expect(JSON.stringify(await formModel())).toContain(
        'a recurring correction showed other sources were wrong',
      );
      const groups = rows(
        (await json(await human('/improvement/observations'), 200)).groups,
      );
      expect(
        groups.find((group) => group.fieldKey === 'declaredLegalName'),
      ).toMatchObject({ recurring: true, sourceRule: 'derived' });
    });

    it('adds a later correction to the identical rule instead of a duplicate', async () => {
      const review = text(
        (
          await correct(second, {
            fieldKey: 'declaredLegalName',
            value: 'Ovis Demo SRL',
            reasonCode: 'wrong_source',
            scope: 'recurring',
          })
        ).reviewId,
      );
      const rules = await fieldRules('declaredLegalName');
      const checks = rules.filter((rule) => rule.kind === 'automatic_check');
      expect(checks).toHaveLength(1);
      expect(checks[0]).toMatchObject({ status: 'active' });
      expect(checks[0]?.sourceReviewIds).toEqual(
        expect.arrayContaining([recurringReview, review]),
      );
      expect(
        rules.filter((rule) => rule.kind === 'agent_guidance'),
      ).toHaveLength(1);
      // Only the new Case's regression case is a new suggestion.
      expect(
        rules
          .filter((rule) => rule.status === 'suggested')
          .map((rule) => [rule.kind, record(rule.parameters).caseId]),
      ).toEqual([['regression_case', second.caseId]]);
    });

    it('keeps an exception to its own Case, then learns once it recurs on another Case', async () => {
      await correct(first, {
        fieldKey: 'requestedScope',
        value: 'Production of yoghurt',
        reasonCode: 'unsupported_value',
        scope: 'case_exception',
      });
      expect(
        (await fieldRules('requestedScope')).map((rule) => [
          rule.kind,
          rule.status,
        ]),
      ).toEqual([['regression_case', 'suggested']]);
      await correct(second, {
        fieldKey: 'requestedScope',
        value: 'Production of sheep cheese',
        reasonCode: 'unsupported_value',
        scope: 'case_exception',
      });
      const rules = await fieldRules('requestedScope');
      expect(rules.map((rule) => rule.kind).sort()).toEqual([
        'agent_guidance',
        'automatic_check',
        'regression_case',
        'regression_case',
      ]);
      expect(
        rules.find((rule) => rule.kind === 'automatic_check')?.sourceReviewIds,
      ).toHaveLength(2);
      const question = (await improvement()).questions.find(
        (entry) => entry.fieldKey === 'requestedScope',
      );
      expect(question).toMatchObject({
        corrections: 2,
        orderReferences: [first.orderReference, second.orderReference].sort(),
        reasonCodes: ['unsupported_value'],
        sourceCategory: 'case:questionnaire',
      });
      const group = rows(
        (await json(await human('/improvement/observations'), 200)).groups,
      ).find((entry) => entry.fieldKey === 'requestedScope');
      expect(group).toMatchObject({
        caseCount: 2,
        recurring: true,
        markedRecurring: false,
        sourceRule: 'derived',
      });
    });

    it('states a recurring correction no source rule could be derived from', async () => {
      const prepared = await prepareCase({
        legalName: 'Caprina Demo SRL',
        wrongLegalName: 'Caprina Trading SRL',
        scope: 'Production of goat cheese',
        wrongScope: 'Distribution of goat cheese',
      });
      // A value no piece writes: no category, only the regression case.
      await correct(prepared, {
        fieldKey: 'declaredLegalName',
        value: 'Caprina Holding SRL',
        reasonCode: 'wrong_format',
        scope: 'recurring',
      });
      const created = (await fieldRules('declaredLegalName')).filter(
        (rule) => record(rule.parameters).caseId === prepared.caseId,
      );
      expect(created.map((rule) => rule.kind)).toEqual(['regression_case']);
      const group = rows(
        (await json(await human('/improvement/observations'), 200)).groups,
      ).find(
        (entry) =>
          entry.fieldKey === 'declaredLegalName' &&
          entry.reasonCode === 'wrong_format',
      );
      expect(group).toMatchObject({
        recurring: true,
        sourceRule: 'not_derived',
      });
    });

    it('postpones a question to the end of the list and dismisses it for good', async () => {
      const before = (await improvement()).questions;
      const [firstQuestion] = before;
      if (!firstQuestion || before.length < 2)
        throw new Error('Expected two questions.');
      const ids = rows([firstQuestion]).flatMap((entry) =>
        Array.isArray(entry.ruleIds) ? entry.ruleIds.map(text) : [],
      );
      await json(await decide('postpone', ids), 201);
      const after = (await improvement()).questions;
      expect(after.at(-1)).toMatchObject({
        fieldKey: firstQuestion.fieldKey,
        postponedAt: expect.any(String),
      });
      await json(await decide('dismiss', ids), 201);
      const dismissed = (await improvement()).rules.filter((rule) =>
        ids.includes(text(rule.ruleId)),
      );
      expect(dismissed.every((rule) => rule.status === 'dismissed')).toBe(true);
      expect(
        (await improvement()).questions.some((question) =>
          (Array.isArray(question.ruleIds) ? question.ruleIds : []).some((id) =>
            ids.includes(text(id)),
          ),
        ),
      ).toBe(false);
    });

    it('disables and re-enables a rule in one step each', async () => {
      const check = (await fieldRules('declaredLegalName')).find(
        (rule) => rule.kind === 'automatic_check',
      );
      const ruleId = text(check?.ruleId);
      expect(await json(await decide('disable', [ruleId]), 201)).toEqual({
        decision: 'disable',
        channel: 'human_channel',
        rules: [{ ruleId, status: 'disabled' }],
      });
      expect(
        record(await json(await decide('disable', [ruleId]), 409)).code,
      ).toBe('rule_state_changed');
      expect(await json(await decide('enable', [ruleId]), 201)).toEqual({
        decision: 'enable',
        channel: 'human_channel',
        rules: [{ ruleId, status: 'active' }],
      });
      const history = record(
        (await fieldRules('declaredLegalName')).find(
          (rule) => rule.ruleId === ruleId,
        ),
      ).history;
      expect(rows(history).map((entry) => entry.decision)).toEqual([
        'confirm',
        'disable',
        'enable',
      ]);
    });

    /** A new version of the legal name check's lineage. */
    function versionProposal(lineageId: string) {
      return {
        kind: 'automatic_check',
        family: FAMILY,
        fieldKey: 'declaredLegalName',
        parameters: {
          check: 'cite_piece_category',
          categories: ['case:questionnaire', 'case:agreement'],
        },
        severity: 'block',
        sourceReviewIds: [recurringReview],
        lineageId,
      };
    }

    /** Sessions of this test database waiting for a lock. */
    async function waitingSessions(): Promise<number> {
      const result = await fixture.databasePool.query<{ total: number }>(
        `SELECT count(DISTINCT l.pid)::int AS total
           FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
          WHERE NOT l.granted AND a.datname = current_database()`,
      );
      return result.rows[0]?.total ?? 0;
    }

    async function firstCheckVersion() {
      const check = (await fieldRules('declaredLegalName')).find(
        (rule) => rule.kind === 'automatic_check' && rule.version === 1,
      );
      return { ruleId: text(check?.ruleId), lineageId: text(check?.lineageId) };
    }

    it('numbers concurrent new versions of one lineage one after another', async () => {
      const v1 = await firstCheckVersion();
      // Hold the lineage's first version from outside, so both members'
      // proposals reach the version read before either can commit.
      const holder = await fixture.databasePool.connect();
      let open = false;
      try {
        await holder.query('BEGIN');
        open = true;
        await holder.query(
          'SELECT id FROM audit_improvement_rules WHERE id = $1 FOR UPDATE',
          [v1.ruleId],
        );
        const proposing = Promise.all(
          [CERTIFICATION_OWNER, COLLEAGUE].map((subject) =>
            human('/improvement/rules', {
              method: 'POST',
              body: versionProposal(v1.lineageId),
              subject,
            }),
          ),
        );
        let waiting = 0;
        for (let attempt = 0; attempt < 100 && waiting < 2; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          waiting = await waitingSessions();
        }
        expect(waiting).toBe(2);
        await holder.query('COMMIT');
        open = false;
        const versions: number[] = [];
        for (const response of await proposing)
          versions.push(Number((await json(response, 201)).version));
        expect(versions.sort()).toEqual([2, 3]);
      } finally {
        if (open) await holder.query('ROLLBACK');
        holder.release();
      }
    });

    it('never lets an older version override a newer active one', async () => {
      const v1 = await firstCheckVersion();
      const newest = await json(
        await human('/improvement/rules', {
          method: 'POST',
          body: versionProposal(v1.lineageId),
        }),
        201,
      );
      expect(newest.version).toBe(4);
      await json(await decide('confirm', [text(newest.ruleId)]), 201);
      const lineage = (await fieldRules('declaredLegalName')).filter(
        (rule) => rule.lineageId === v1.lineageId,
      );
      expect(lineage.find((rule) => rule.ruleId === v1.ruleId)?.status).toBe(
        'disabled',
      );
      const older = text(lineage.find((rule) => rule.version === 2)?.ruleId);
      expect(
        record(await json(await decide('confirm', [older]), 409)).code,
      ).toBe('newer_version_active');
      expect(
        record(await json(await decide('enable', [v1.ruleId]), 409)).code,
      ).toBe('newer_version_active');
    });

    it('asks about many suggestions of one field in questions that each answer at once', async () => {
      for (let index = 1; index <= 21; index++)
        await json(
          await human('/improvement/rules', {
            method: 'POST',
            body: {
              kind: 'agent_guidance',
              family: FAMILY,
              fieldKey: 'declaredLegalName',
              parameters: { preferPieceCategories: ['case:questionnaire'] },
              instruction: `Fictional guidance number ${index}.`,
              sourceReviewIds: [recurringReview],
            },
          }),
          201,
        );
      const suggested = (await fieldRules('declaredLegalName'))
        .filter((rule) => rule.status === 'suggested')
        .map((rule) => text(rule.ruleId));
      expect(suggested.length).toBeGreaterThan(20);
      const questions = (await improvement()).questions.filter(
        (question) => question.fieldKey === 'declaredLegalName',
      );
      const ruleIdsOf = (question: Record<string, unknown>) =>
        Array.isArray(question.ruleIds) ? question.ruleIds.map(text) : [];
      expect(questions.flatMap(ruleIdsOf).sort()).toEqual(suggested.sort());
      for (const question of questions)
        expect(
          (await json(await decide('dismiss', ruleIdsOf(question)), 201))
            .decision,
        ).toBe('dismiss');
    });

    it('keeps suggestions and rules within their Company', async () => {
      otherCompany = text(
        (
          await fixture.created(
            await fixture.call(CERTIFICATION_OWNER, '/companies', {
              method: 'POST',
              company: null,
              body: { displayName: 'Synthetic Other Body' },
            }),
          )
        ).id,
      );
      for (const path of [
        '/company-certification-reader-assignments',
        '/company-certification-programme-manager-assignments',
      ])
        await fixture.created(
          await fixture.call(CERTIFICATION_OWNER, path, {
            method: 'POST',
            company: null,
            body: {
              companyId: otherCompany,
              workspaceMembershipId: fixture.membership(CERTIFICATION_OWNER),
            },
          }),
        );
      expect(
        await json(
          await human('/improvement/rules', { company: otherCompany }),
          200,
        ),
      ).toEqual({ questions: [], rules: [], total: 0, truncated: false });
      const [rule] = (await improvement()).rules;
      expect(
        (
          await human('/improvement/rules/decisions', {
            method: 'POST',
            company: otherCompany,
            body: { decision: 'disable', ruleIds: [text(rule?.ruleId)] },
          })
        ).status,
      ).toBe(404);
    });

    it('refuses an agent token on the rule routes before any read or write', async () => {
      const payload = Buffer.from(
        JSON.stringify({ aud: [AGENT_AUDIENCE], sub: 'fictional' }),
      ).toString('base64url');
      for (const [method, path, body] of [
        ['GET', '/improvement/rules', undefined],
        [
          'POST',
          '/improvement/rules/decisions',
          { decision: 'confirm', ruleIds: [randomUUID()] },
        ],
      ] as const) {
        const response = await fetch(`${origin}/api/audit-assistance${path}`, {
          method,
          headers: {
            ...identity(CERTIFICATION_OWNER),
            'x-company-context-id': fixture.companyId,
            authorization: `Bearer e30.${payload}.signature`,
            'content-type': 'application/json',
            'idempotency-key': randomUUID(),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        await response.body?.cancel();
        expect(response.status).toBe(403);
      }
    });
  },
);
