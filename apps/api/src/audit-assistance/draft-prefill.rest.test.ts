import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_AUDITOR,
  applicationFacts,
} from '../certification/certification.test-support.js';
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
} from './audit-agent-coverage.test-support.js';

/**
 * The first record of a native form is made by a person in the native form
 * (agent audit assistance PRD §9). The human channel prefills it from the
 * reviewed values, accepted or corrected, in the native command's own
 * representation and per native property, with the evidence to keep in view.
 * Reading it records nothing; the person still submits the native command.
 * Fictional data only.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004501';
const OWNER = CERTIFICATION_OWNER;
const LINES = {
  legalName: 'Legal name: Ovis Demo SRL',
  headcount: 'Total headcount: 42 employees',
  scope: 'Scope: Production of sheep cheese',
  consultant: 'Consultant: Consult Demo SRL',
};

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: prefill of a first native record',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let draftId = '';
    let piece = '';
    let revision = 1;

    function decide(body: Record<string, unknown>) {
      return world.human(`/drafts/${draftId}/reviews`, {
        method: 'POST',
        body: { expectedRevision: revision, ...body },
      });
    }

    async function decided(body: Record<string, unknown>) {
      const receipt = await json(await decide(body), 201);
      revision = Number(receipt.revision);
      return text(receipt.reviewId);
    }

    function prefill(subject = OWNER, id = draftId) {
      return world.human(`/drafts/${id}/prefill`, { subject });
    }

    async function events(): Promise<number> {
      const result = await world.fixture.databasePool.query<{ total: number }>(
        'SELECT count(*)::int AS total FROM audit_assistance_events',
      );
      return result.rows[0]?.total ?? -1;
    }

    const reviewIds: Record<string, string> = {};

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_draft_prefill',
        workspaceId: WORKSPACE_ID,
      });
      const { clientId, projectId, entityId } = await world.clientProject({
        name: 'Ovis Demo',
      });
      // No application is recorded: its first record is still to be made.
      caseId = await world.openCase({ projectId, entityId, facts: null });
      await world.attachPdf({
        caseId,
        clientId,
        role: 'questionnaire',
        title: 'Fictional application form',
        bytes: await fictionalPdf([
          [
            'FICTIONAL APPLICATION - no official value',
            ...Object.values(LINES),
          ],
        ]),
      });
      const selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      piece = text(rows((await world.pieces(selectionId)).pieces)[0]?.pieceId);
      const cite = (quote: string) => [
        { pieceId: piece, locator: 'page:1', quote },
      ];
      draftId = (
        await world.drafted(
          await world.submit({
            selectionId,
            family: 'certification-application',
            fields: [
              {
                key: 'declaredLegalName',
                status: 'proposed',
                value: 'Ovis Demo SRL',
                citations: cite(LINES.legalName),
              },
              {
                key: 'requestedScope',
                status: 'proposed',
                value: 'Production of sheep cheese',
                citations: cite(LINES.scope),
              },
              {
                key: 'totalHeadcount',
                status: 'proposed',
                value: '42',
                citations: cite(LINES.headcount),
              },
              {
                key: 'consultantName',
                status: 'proposed',
                value: 'Consult Demo SRL',
                citations: cite(LINES.consultant),
              },
              { key: 'effectiveFte', status: 'to_complete' },
            ],
          }),
        )
      ).draftId;
      reviewIds.declaredLegalName = await decided({
        fieldKey: 'declaredLegalName',
        decision: 'accept',
        scope: 'case_exception',
      });
      reviewIds.requestedScope = await decided({
        fieldKey: 'requestedScope',
        decision: 'reject',
        reasonCode: 'wrong_source',
        scope: 'case_exception',
      });
      reviewIds.totalHeadcount = await decided({
        fieldKey: 'totalHeadcount',
        decision: 'correct',
        replacementValue: '43',
        reasonCode: 'unsupported_value',
        scope: 'case_exception',
      });
      reviewIds.consultantName = await decided({
        fieldKey: 'consultantName',
        decision: 'accept',
        scope: 'case_exception',
      });
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('refuses to apply a first record, and prefills the native form from the reviewed values instead', async () => {
      expect(
        await code(
          await world.human(`/drafts/${draftId}/apply`, {
            method: 'POST',
            body: { expectedRevision: revision },
          }),
          409,
        ),
      ).toBe('first_record_needed');
      const before = await events();
      const caseRevision = await world.caseRevision(caseId);
      const body = await json(await prefill(), 200);
      const owner = {
        membershipId: world.fixture.membership(OWNER),
        displayName: `Synthetic ${OWNER}`,
      };
      const quoted = (quote: string) => [
        expect.objectContaining({
          pieceId: piece,
          documentTitle: 'Fictional application form',
          category: 'case:questionnaire',
          locator: 'page:1',
          quote,
          passage: expect.objectContaining({ truncated: false }),
        }),
      ];
      expect(body).toEqual({
        format: 'AGENT_DRAFT_PREFILL/1',
        draftId,
        caseId,
        family: 'certification-application',
        status: 'in_review',
        draftRevision: revision,
        caseRevision,
        currentCaseRevision: caseRevision,
        nativeRecorded: false,
        fields: [
          {
            key: 'declaredLegalName',
            target: {
              record: 'ApplicationFacts',
              property: 'declaredLegalName',
            },
            value: 'Ovis Demo SRL',
            nativeValue: 'Ovis Demo SRL',
            decision: 'accept',
            proposedValue: 'Ovis Demo SRL',
            reviewId: reviewIds.declaredLegalName,
            reviewedBy: owner,
            reviewedAt: expect.any(String),
            citations: quoted(LINES.legalName),
          },
          {
            key: 'totalHeadcount',
            target: { record: 'ApplicationFacts', property: 'totalHeadcount' },
            value: '43',
            nativeValue: 43,
            decision: 'correct',
            proposedValue: '42',
            reviewId: reviewIds.totalHeadcount,
            reviewedBy: owner,
            reviewedAt: expect.any(String),
            citations: quoted(LINES.headcount),
          },
          {
            key: 'consultantName',
            target: { record: 'ApplicationFacts', property: 'consultant' },
            value: 'Consult Demo SRL',
            nativeValue: { used: true, name: 'Consult Demo SRL' },
            decision: 'accept',
            proposedValue: 'Consult Demo SRL',
            reviewId: reviewIds.consultantName,
            reviewedBy: owner,
            reviewedAt: expect.any(String),
            citations: quoted(LINES.consultant),
          },
        ],
      });
      expect(await events()).toBe(before);
    });

    it('answers a member without the family authority as a missing draft', async () => {
      const hidden = await prefill(CERTIFICATION_AUDITOR);
      const missing = await prefill(OWNER, randomUUID());
      expect({ hidden: hidden.status, missing: missing.status }).toEqual({
        hidden: 404,
        missing: 404,
      });
      expect(await hidden.json()).toEqual(await missing.json());
    });

    it('leaves the first record to the native command, which takes the prefilled values', async () => {
      const values = rows((await json(await prefill(), 200)).fields);
      const native = (property: string) =>
        values.find((field) => record(field.target).property === property)
          ?.nativeValue;
      await world.native(OWNER, caseId, '/application', {
        facts: applicationFacts({
          declaredLegalName: native('declaredLegalName'),
          totalHeadcount: native('totalHeadcount'),
          consultant: native('consultant'),
        }),
      });
      const draft = await world.draftView(caseId, draftId);
      expect(viewField(draft, 'declaredLegalName').currentValue).toBe(
        'Ovis Demo SRL',
      );
      expect(viewField(draft, 'totalHeadcount').currentValue).toBe('43');
      expect(viewField(draft, 'consultantName').currentValue).toBe(
        'Consult Demo SRL',
      );
      expect(await json(await prefill(), 200)).toMatchObject({
        nativeRecorded: true,
      });
    });
  },
);
