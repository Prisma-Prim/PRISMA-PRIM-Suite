import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CERTIFICATION_AUDITOR } from '../certification/certification.test-support.js';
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
 * The Stage families end to end through the real API on PostgreSQL: the agent
 * drafts Stage plans and reports only at the Case step where the native form
 * is recordable, a human reviews and applies through the human channel, and
 * the native step is `recorded` after an apply and `validated` only by the
 * native validation act (agent audit assistance PRD §§6.1, 7–9). Concordance
 * between documents (`cross_form_mismatch`, `possible_omission`) is proven on
 * the same Case.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000002101';
const OWNER = CERTIFICATION_OWNER;
const AUDITOR = CERTIFICATION_AUDITOR;
/** The recorded application scope (`applicationFacts`) and native plan scope. */
const SCOPE = 'Production of pasteurised milk and yoghurt';
const NARROW_SCOPE = 'Production of yoghurt only';
const STAGE_1_ACT = {
  actedBy: 'Fictional Certification Director',
  actedByFunction: 'Certification director',
  actedOn: '2026-10-05',
  formAttachmentId: null,
};
const STAGE_2_ACT = { ...STAGE_1_ACT, actedOn: '2026-10-25' };

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: Stage families and concordance',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let ownerSelection = '';
    let auditorSelection = '';
    let planAttachment = '';
    let reportAttachment = '';
    let planPiece = '';
    let reportPiece = '';
    let activityPiece = '';
    let scopeDraft = '';

    const cite = (pieceId: string, quote: string) => [
      { pieceId, locator: 'page:1', quote },
    ];
    const asOwner = (family: string, fields: DraftFieldProposal[]) =>
      world.submit({ selectionId: ownerSelection, family, fields });
    const asAuditor = (family: string, fields: DraftFieldProposal[]) =>
      world.submit({
        selectionId: auditorSelection,
        family,
        fields,
        subject: AUDITOR,
      });
    async function refused(response: Response) {
      return code(response, 409);
    }
    async function draftCount() {
      const result = await world.fixture.databasePool.query<{ total: number }>(
        'SELECT count(*)::int AS total FROM audit_form_drafts WHERE case_id = $1',
        [caseId],
      );
      return result.rows[0]?.total ?? 0;
    }
    async function nativeStep(
      family: string,
      subject: string,
    ): Promise<unknown> {
      const selectionId =
        subject === AUDITOR ? auditorSelection : ownerSelection;
      return (await world.formModel(selectionId, family, { subject }))
        .nativeStep;
    }
    async function nativeValues(family: string, subject: string) {
      const selectionId =
        subject === AUDITOR ? auditorSelection : ownerSelection;
      return record(
        (await world.formModel(selectionId, family, { subject })).nativeValues,
      );
    }
    function review(
      draftId: string,
      body: Record<string, unknown>,
      subject: string,
    ) {
      return world.human(`/drafts/${draftId}/reviews`, {
        subject,
        method: 'POST',
        body,
      });
    }
    function apply(draftId: string, expectedRevision: number, subject: string) {
      return world.human(`/drafts/${draftId}/apply`, {
        subject,
        method: 'POST',
        body: { expectedRevision },
      });
    }
    const accept = (fieldKey: string, expectedRevision = 1) => ({
      expectedRevision,
      fieldKey,
      decision: 'accept',
      scope: 'case_exception',
    });

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_stage_cov',
        workspaceId: WORKSPACE_ID,
      });
      // The team leader reads the dossier and records the reports.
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
          [
            'FICTIONAL STAGE AUDIT PLAN - no official value',
            'Stage 1 runs from 2026-10-01 to 2026-10-02.',
            'Stage 2 runs from 2026-10-20 to 2026-10-21.',
            `Scope: ${NARROW_SCOPE}`,
          ],
        ]),
      });
      reportAttachment = await world.attachPdf({
        caseId,
        role: 'report',
        title: 'Fictional audit report',
        bytes: await fictionalPdf([
          [
            'FICTIONAL AUDIT REPORT - no official value',
            'Stage 1 report issued on 2026-10-03.',
            'Stage 2 report issued on 2026-10-22.',
            'Conclusion of the team: the client is ready.',
            'Approved for the body by Fictional Certification Director.',
          ],
        ]),
      });
      await world.attachPdf({
        caseId,
        role: 'evidence',
        title: 'Fictional activity description',
        bytes: await fictionalPdf([
          ['FICTIONAL ACTIVITY DESCRIPTION', `Certified activity: ${SCOPE}`],
        ]),
      });
      ownerSelection = await world.select(caseId);
      await world.readAll(ownerSelection);
      const listed = rows((await world.pieces(ownerSelection)).pieces);
      const piece = (title: string) =>
        text(listed.find((entry) => entry.documentTitle === title)?.pieceId);
      planPiece = piece('Fictional Stage audit plan');
      reportPiece = piece('Fictional audit report');
      activityPiece = piece('Fictional activity description');
      auditorSelection = await world.select(caseId, { subject: AUDITOR });
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('refuses every Stage draft before the Case step that records it', async () => {
      // The team is approved; no Stage is planned yet.
      expect(
        await refused(
          await asOwner('stage-2-plan', [
            { key: 'scope', status: 'to_complete' },
          ]),
        ),
      ).toBe('not_draftable');
      expect(
        await refused(
          await asAuditor('stage-1-report', [
            { key: 'reportDate', status: 'to_complete' },
          ]),
        ),
      ).toBe('not_draftable');
      expect(
        await refused(
          await asAuditor('stage-2-report', [
            { key: 'reportDate', status: 'to_complete' },
          ]),
        ),
      ).toBe('not_draftable');
      expect(await draftCount()).toBe(0);
      expect(await nativeStep('stage-1-plan', OWNER)).toEqual({
        state: 'not_recorded',
        validationAct: 'no_validation_act',
      });
    });

    it('drafts a Stage 1 report only for the team leader once Stage 1 is planned', async () => {
      await world.native(OWNER, caseId, '/stages/stage-1/plan', {
        startDate: '2026-10-01',
        endDate: '2026-10-02',
        onSiteDays: '1',
        remoteDays: '0',
        objectives: 'Evaluate the documented system (fictional).',
        scope: SCOPE,
        planAttachmentId: planAttachment,
        sentToClientOn: '2026-09-24',
        deviationNote: null,
      });
      expect(await nativeStep('stage-1-plan', OWNER)).toEqual({
        state: 'recorded',
        validationAct: 'no_validation_act',
      });
      // Stage 2 waits for a Stage 1 report concluding the client is ready.
      expect(
        await refused(
          await asOwner('stage-2-plan', [
            { key: 'scope', status: 'to_complete' },
          ]),
        ),
      ).toBe('not_draftable');
      // The programme manager does not hold the report's native authority.
      expect(
        await refused(
          await asOwner('stage-1-report', [
            { key: 'reportDate', status: 'to_complete' },
          ]),
        ),
      ).toBe('not_draftable');
      expect(await draftCount()).toBe(0);

      await world.native(AUDITOR, caseId, '/stages/stage-1/report', {
        reportDate: '2026-10-02',
        documentReviewCompleted: true,
        conclusion: 'ready',
        conclusionNote: 'Ready for Stage 2 (fictional).',
        reportAttachmentId: reportAttachment,
        participantListAttachmentId: null,
        certificationBodyApproval: STAGE_1_ACT,
      });
      expect(await nativeStep('stage-1-report', AUDITOR)).toEqual({
        state: 'validated',
        validationAct: 'stage_report_certification_body_approval',
      });
      expect(
        (await nativeValues('stage-1-report', AUDITOR))
          .certificationBodyApproval,
      ).toBe(
        'Fictional Certification Director (Certification director), 2026-10-05',
      );
    });

    it('applies a reviewed Stage 1 report draft as recorded, never carrying the earlier approval', async () => {
      const submitted = await world.drafted(
        await asAuditor('stage-1-report', [
          {
            key: 'reportDate',
            status: 'proposed',
            value: '2026-10-03',
            citations: cite(
              reportPiece,
              'Stage 1 report issued on 2026-10-03.',
            ),
          },
          {
            key: 'conclusion',
            status: 'proposed',
            value: 'ready',
            citations: cite(
              reportPiece,
              'Conclusion of the team: the client is ready.',
            ),
          },
          {
            key: 'conclusionNote',
            status: 'proposed',
            value: 'the client is ready',
            citations: cite(
              reportPiece,
              'Conclusion of the team: the client is ready.',
            ),
          },
          {
            key: 'certificationBodyApproval',
            status: 'proposed',
            value: 'Fictional Certification Director',
            citations: cite(
              reportPiece,
              'Approved for the body by Fictional Certification Director.',
            ),
          },
          {
            key: 'reportAttachmentId',
            status: 'proposed',
            value: reportAttachment,
          },
        ]),
      );
      const human = { outcome: 'rejected', codes: ['human_judgement_field'] };
      expect(submitted.fields).toEqual({
        reportDate: { outcome: 'accepted', codes: [] },
        conclusion: human,
        conclusionNote: human,
        certificationBodyApproval: human,
        reportAttachmentId: human,
      });
      expect(submitted.preview).toEqual({ reportDate: '2026-10-03' });

      const before = await world.draftView(caseId, submitted.draftId, {
        subject: AUDITOR,
      });
      expect(before).toMatchObject({
        family: 'stage-1-report',
        status: 'in_review',
        nativeStep: { state: 'validated' },
      });
      expect(viewField(before, 'reportDate')).toMatchObject({
        proposedValue: '2026-10-03',
        currentValue: '2026-10-02',
        outcome: 'accepted',
      });
      // A rejected human-only proposal never reaches review as a value.
      for (const key of [
        'conclusion',
        'conclusionNote',
        'certificationBodyApproval',
        'reportAttachmentId',
      ])
        expect(viewField(before, key)).toMatchObject({
          evidence: 'human',
          proposedValue: null,
          outcome: 'rejected',
          codes: ['human_judgement_field'],
        });
      expect(
        await code(
          await review(submitted.draftId, accept('conclusion'), AUDITOR),
          400,
        ),
      ).toBe('field_not_reviewable');

      await json(
        await review(submitted.draftId, accept('reportDate'), AUDITOR),
        201,
      );
      const revision = await world.caseRevision(caseId);
      expect(
        await json(await apply(submitted.draftId, 2, AUDITOR), 201),
      ).toEqual({
        draftId: submitted.draftId,
        appliedCaseRevision: revision + 1,
      });

      const after = await world.draftView(caseId, submitted.draftId, {
        subject: AUDITOR,
      });
      expect(after).toMatchObject({
        status: 'applied',
        applied: { caseRevision: revision + 1 },
        nativeStep: {
          state: 'recorded',
          validationAct: 'stage_report_certification_body_approval',
        },
      });
      const values = await nativeValues('stage-1-report', AUDITOR);
      expect(values).toMatchObject({
        reportDate: '2026-10-03',
        // Human-only fields keep their native values.
        conclusion: 'ready',
        conclusionNote: 'Ready for Stage 2 (fictional).',
        reportAttachmentId: reportAttachment,
        // The approval of the earlier version is not carried over.
        certificationBodyApproval: null,
      });

      // Only the native act validates the new version.
      await world.native(AUDITOR, caseId, '/stages/stage-1/report', {
        reason:
          'Certification body approval of the corrected report (fictional).',
        reportDate: '2026-10-03',
        documentReviewCompleted: true,
        conclusion: 'ready',
        conclusionNote: 'Ready for Stage 2 (fictional).',
        reportAttachmentId: reportAttachment,
        participantListAttachmentId: null,
        certificationBodyApproval: STAGE_1_ACT,
      });
      expect(await nativeStep('stage-1-report', AUDITOR)).toEqual({
        state: 'validated',
        validationAct: 'stage_report_certification_body_approval',
      });
    });

    it('flags a cited field left to complete while readable candidates exist', async () => {
      // Stage 2 is now draftable: the Stage 1 report concludes "ready".
      const control = await world.drafted(
        await asOwner('stage-2-plan', [
          {
            key: 'scope',
            status: 'proposed',
            value: SCOPE,
            citations: cite(activityPiece, `Certified activity: ${SCOPE}`),
          },
          {
            key: 'startDate',
            status: 'proposed',
            value: '2026-10-20',
            citations: cite(
              planPiece,
              'Stage 2 runs from 2026-10-20 to 2026-10-21.',
            ),
          },
          {
            key: 'endDate',
            status: 'proposed',
            value: '2026-10-21',
            citations: cite(
              planPiece,
              'Stage 2 runs from 2026-10-20 to 2026-10-21.',
            ),
          },
          { key: 'remoteDays', status: 'to_complete' },
        ]),
      );
      expect(control.fields).toEqual({
        scope: { outcome: 'accepted', codes: [] },
        startDate: { outcome: 'accepted', codes: [] },
        endDate: { outcome: 'accepted', codes: [] },
        remoteDays: { outcome: 'accepted', codes: [] },
      });
      scopeDraft = control.draftId;

      const omitted = await world.drafted(
        await asOwner('stage-2-plan', [
          { key: 'scope', status: 'to_complete' },
          { key: 'startDate', status: 'to_complete' },
          { key: 'remoteDays', status: 'to_complete' },
        ]),
      );
      // The plan piece states a scope; no piece states a labelled audit date.
      expect(omitted.fields).toEqual({
        scope: { outcome: 'flagged', codes: ['possible_omission'] },
        startDate: { outcome: 'accepted', codes: [] },
        remoteDays: { outcome: 'accepted', codes: [] },
      });
      const view = await world.draftView(caseId, omitted.draftId);
      expect(viewField(view, 'scope')).toMatchObject({
        status: 'to_complete',
        proposedValue: null,
        outcome: 'flagged',
        codes: ['possible_omission'],
      });
    });

    it('flags a plan scope that differs from the recorded application or from another current draft', async () => {
      const narrow: DraftFieldProposal = {
        key: 'scope',
        status: 'proposed',
        value: NARROW_SCOPE,
        citations: cite(planPiece, `Scope: ${NARROW_SCOPE}`),
      };
      const native = await world.drafted(
        await asOwner('stage-2-plan', [narrow]),
      );
      expect(native.fields.scope).toEqual({
        outcome: 'flagged',
        codes: ['cross_form_mismatch'],
      });

      // Natives all state the full scope; only another family's current
      // draft states the narrow one.
      const otherFamily = await world.drafted(
        await asOwner('stage-1-plan', [narrow]),
      );
      expect(otherFamily.fields.scope).toEqual({
        outcome: 'flagged',
        codes: ['cross_form_mismatch'],
      });
      const againstDraft = await world.drafted(
        await asOwner('stage-2-plan', [
          {
            key: 'scope',
            status: 'proposed',
            value: SCOPE,
            citations: cite(activityPiece, `Certified activity: ${SCOPE}`),
          },
        ]),
      );
      expect(againstDraft.fields.scope).toEqual({
        outcome: 'flagged',
        codes: ['cross_form_mismatch'],
      });

      for (const draftId of [
        native.draftId,
        otherFamily.draftId,
        againstDraft.draftId,
      ])
        expect(
          viewField(await world.draftView(caseId, draftId), 'scope'),
        ).toMatchObject({
          outcome: 'flagged',
          codes: ['cross_form_mismatch'],
        });
      expect(
        viewField(await world.draftView(caseId, scopeDraft), 'scope'),
      ).toMatchObject({ outcome: 'accepted', codes: [] });
    });

    it('applies a Stage 2 plan draft as recorded, never validated, and only over a recorded plan', async () => {
      expect(
        await refused(
          await asAuditor('stage-2-report', [
            { key: 'reportDate', status: 'to_complete' },
          ]),
        ),
      ).toBe('not_draftable');
      // Without a recorded plan the human-only fields are empty: the first
      // record is made in the native form, and apply refuses before it.
      await json(await review(scopeDraft, accept('startDate'), OWNER), 201);
      const unplanned = await world.caseRevision(caseId);
      const key = randomUUID();
      const refusedApply = await json(
        await world.human(`/drafts/${scopeDraft}/apply`, {
          subject: OWNER,
          method: 'POST',
          body: { expectedRevision: 2 },
          key,
        }),
        409,
      );
      expect(refusedApply).toMatchObject({
        code: 'first_record_needed',
        message:
          'The first record of this form must be made in the native form, because it needs fields only a person fills in; nothing was written.',
      });
      expect(refusedApply).not.toHaveProperty('failures');
      expect(
        await json(
          await world.human(`/drafts/${scopeDraft}/apply`, {
            subject: OWNER,
            method: 'POST',
            body: { expectedRevision: 2 },
            key,
          }),
          409,
        ),
      ).toEqual(refusedApply);
      expect(await world.caseRevision(caseId)).toBe(unplanned);
      expect(await world.draftView(caseId, scopeDraft)).toMatchObject({
        status: 'in_review',
        applied: null,
      });
      expect(await nativeStep('stage-2-plan', OWNER)).toEqual({
        state: 'not_recorded',
        validationAct: 'no_validation_act',
      });

      await world.native(OWNER, caseId, '/stages/stage-2/plan', {
        startDate: '2026-10-19',
        endDate: '2026-10-21',
        onSiteDays: '1.5',
        remoteDays: '0',
        objectives: 'Evaluate the implementation (fictional).',
        scope: SCOPE,
        planAttachmentId: planAttachment,
        sentToClientOn: '2026-10-12',
        deviationNote: null,
      });
      const submitted = await world.drafted(
        await asOwner('stage-2-plan', [
          {
            key: 'startDate',
            status: 'proposed',
            value: '2026-10-20',
            citations: cite(
              planPiece,
              'Stage 2 runs from 2026-10-20 to 2026-10-21.',
            ),
          },
          {
            key: 'objectives',
            status: 'proposed',
            value: 'Evaluate the implementation',
          },
          {
            key: 'deviationNote',
            status: 'proposed',
            value: 'No deviation',
          },
          {
            key: 'planAttachmentId',
            status: 'proposed',
            value: planAttachment,
          },
          {
            key: 'sentToClientOn',
            status: 'proposed',
            value: '2026-10-12',
          },
        ]),
      );
      const human = { outcome: 'rejected', codes: ['human_judgement_field'] };
      expect(submitted.fields).toEqual({
        startDate: { outcome: 'accepted', codes: [] },
        objectives: human,
        deviationNote: human,
        planAttachmentId: human,
        sentToClientOn: human,
      });
      await json(
        await review(submitted.draftId, accept('startDate'), OWNER),
        201,
      );
      await json(await apply(submitted.draftId, 2, OWNER), 201);

      const after = await world.draftView(caseId, submitted.draftId);
      expect(after).toMatchObject({
        status: 'applied',
        nativeStep: { state: 'recorded', validationAct: 'no_validation_act' },
      });
      expect(viewField(after, 'startDate').currentValue).toBe('2026-10-20');
      expect(await nativeValues('stage-2-plan', OWNER)).toMatchObject({
        startDate: '2026-10-20',
        objectives: 'Evaluate the implementation (fictional).',
        sentToClientOn: '2026-10-12',
        deviationNote: null,
      });
      // A Stage plan has no validation act: recorded is the most it reaches.
      for (const family of ['stage-1-plan', 'stage-2-plan'])
        expect(await nativeStep(family, OWNER)).toEqual({
          state: 'recorded',
          validationAct: 'no_validation_act',
        });
    });

    it('applies a reviewed Stage 2 report draft as recorded; only the native approval validates it', async () => {
      await world.native(AUDITOR, caseId, '/stages/stage-2/report', {
        reportDate: '2026-10-21',
        summary: 'Stage 2 completed as planned (fictional).',
        reportAttachmentId: reportAttachment,
        participantListAttachmentId: null,
        annexAttachmentId: null,
        certificationBodyApproval: STAGE_2_ACT,
      });
      expect(await nativeStep('stage-2-report', AUDITOR)).toEqual({
        state: 'validated',
        validationAct: 'stage_report_certification_body_approval',
      });
      const submitted = await world.drafted(
        await asAuditor('stage-2-report', [
          {
            key: 'reportDate',
            status: 'proposed',
            value: '2026-10-22',
            citations: cite(
              reportPiece,
              'Stage 2 report issued on 2026-10-22.',
            ),
          },
          {
            key: 'summary',
            status: 'proposed',
            value: 'the client is ready',
            citations: cite(
              reportPiece,
              'Conclusion of the team: the client is ready.',
            ),
          },
          {
            key: 'annexAttachmentId',
            status: 'proposed',
            value: reportAttachment,
          },
          {
            key: 'participantListAttachmentId',
            status: 'proposed',
            value: reportAttachment,
          },
          {
            key: 'certificationBodyApproval',
            status: 'proposed',
            value: 'Fictional Certification Director',
            citations: cite(
              reportPiece,
              'Approved for the body by Fictional Certification Director.',
            ),
          },
        ]),
      );
      const human = { outcome: 'rejected', codes: ['human_judgement_field'] };
      expect(submitted.fields).toEqual({
        reportDate: { outcome: 'accepted', codes: [] },
        summary: human,
        participantListAttachmentId: human,
        annexAttachmentId: human,
        certificationBodyApproval: human,
      });
      await json(
        await review(submitted.draftId, accept('reportDate'), AUDITOR),
        201,
      );
      await json(await apply(submitted.draftId, 2, AUDITOR), 201);
      expect(
        await world.draftView(caseId, submitted.draftId, { subject: AUDITOR }),
      ).toMatchObject({
        status: 'applied',
        nativeStep: {
          state: 'recorded',
          validationAct: 'stage_report_certification_body_approval',
        },
      });
      expect(await nativeValues('stage-2-report', AUDITOR)).toMatchObject({
        reportDate: '2026-10-22',
        summary: 'Stage 2 completed as planned (fictional).',
        annexAttachmentId: null,
        certificationBodyApproval: null,
      });

      await world.native(AUDITOR, caseId, '/stages/stage-2/report', {
        reason:
          'Certification body approval of the corrected report (fictional).',
        reportDate: '2026-10-22',
        summary: 'Stage 2 completed as planned (fictional).',
        reportAttachmentId: reportAttachment,
        participantListAttachmentId: null,
        annexAttachmentId: null,
        certificationBodyApproval: STAGE_2_ACT,
      });
      expect(await nativeStep('stage-2-report', AUDITOR)).toEqual({
        state: 'validated',
        validationAct: 'stage_report_certification_body_approval',
      });
    });
  },
);
