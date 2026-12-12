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
} from './audit-agent-coverage.test-support.js';

/**
 * The certification agreement family end to end through the real API on
 * PostgreSQL (agent audit assistance PRD §§6.1, 7–9): the agent proposes the
 * signature date the signed agreement states, cited; which attached document
 * is the signed agreement stays a person's choice. A human reviews and applies
 * through the human channel and the native agreement command, which records a
 * new agreement version. The agent never signs: it proposes a recorded date.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004901';
const OWNER = CERTIFICATION_OWNER;
const AUDITOR = CERTIFICATION_AUDITOR;
const FAMILY = 'certification-agreement';
const SIGNED = 'Signed by both parties on 2026-09-12.';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: the certification agreement family',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let undurationedCase = '';
    let ownerSelection = '';
    let agreementPiece = '';

    async function announced(selectionId: string, subject = OWNER) {
      const model = await world.formModel(selectionId, FAMILY, { subject });
      return {
        draftable: model.draftable,
        notDraftableReason: model.notDraftableReason,
      };
    }
    async function nativeValues() {
      return record(
        (await world.formModel(ownerSelection, FAMILY)).nativeValues,
      );
    }
    async function agreementVersions() {
      const result = await world.fixture.databasePool.query<{
        version: number;
        reason: string | null;
      }>(
        `SELECT version, reason FROM certification_step_versions
          WHERE case_id = $1 AND step = 'agreement' ORDER BY version`,
        [caseId],
      );
      return result.rows;
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_agreement_family',
        workspaceId: WORKSPACE_ID,
      });
      // The auditor reads the dossier, without the agreement's authority.
      for (const path of [
        '/company-document-registrar-assignments',
        '/company-document-content-reader-assignments',
        '/company-received-audit-source-access-assignments',
      ])
        await world.fixture.grant(AUDITOR, path);
      // Duration confirmed and a first agreement recorded (signed 2026-09-15).
      caseId = await world.fixture.agreedCase();
      undurationedCase = await world.fixture.acceptedCase();
      await world.attachPdf({
        caseId,
        role: 'agreement',
        title: 'Fictional signed certification agreement',
        bytes: await fictionalPdf([
          ['FICTIONAL CERTIFICATION AGREEMENT - no official value', SIGNED],
        ]),
      });
      ownerSelection = await world.select(caseId);
      await world.readAll(ownerSelection);
      agreementPiece = text(
        rows((await world.pieces(ownerSelection)).pieces).find(
          (entry) =>
            entry.documentTitle === 'Fictional signed certification agreement',
        )?.pieceId,
      );
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('is draftable only for the programme manager once the audit duration is confirmed', async () => {
      expect(await announced(await world.select(undurationedCase))).toEqual({
        draftable: false,
        notDraftableReason: 'not_at_case_step',
      });
      expect(
        await announced(
          await world.select(caseId, { subject: AUDITOR }),
          AUDITOR,
        ),
      ).toEqual({
        draftable: false,
        notDraftableReason: 'no_family_authority',
      });
      const model = await world.formModel(ownerSelection, FAMILY);
      expect(model).toMatchObject({
        family: FAMILY,
        modelVersion: 'prisma-iso22000-2018-agreement/v1',
        draftable: true,
        nativeStep: { state: 'recorded', validationAct: 'no_validation_act' },
      });
      expect(
        rows(model.fields).map((field) => [field.key, field.evidence]),
      ).toEqual([
        ['signedOn', 'cited'],
        ['agreementAttachmentId', 'human'],
      ]);
      expect(await nativeValues()).toMatchObject({ signedOn: '2026-09-15' });
    });

    it('applies a reviewed signature date cited from the signed agreement, keeping the attached agreement', async () => {
      const recorded = await nativeValues();
      const submitted = await world.drafted(
        await world.submit({
          selectionId: ownerSelection,
          family: FAMILY,
          fields: [
            {
              key: 'signedOn',
              status: 'proposed',
              value: '2026-09-12',
              citations: [
                { pieceId: agreementPiece, locator: 'page:1', quote: SIGNED },
              ],
            },
            {
              key: 'agreementAttachmentId',
              status: 'proposed',
              value: text(recorded.agreementAttachmentId),
            },
          ],
        }),
      );
      expect(submitted.fields).toEqual({
        signedOn: { outcome: 'accepted', codes: [] },
        agreementAttachmentId: {
          outcome: 'rejected',
          codes: ['human_judgement_field'],
        },
      });
      expect(submitted.preview).toEqual({ signedOn: '2026-09-12' });
      expect(
        viewField(await world.draftView(caseId, submitted.draftId), 'signedOn'),
      ).toMatchObject({
        proposedValue: '2026-09-12',
        currentValue: '2026-09-15',
        outcome: 'accepted',
      });

      // A human-only field is never reviewable as the agent's value.
      expect(
        await code(
          await world.human(`/drafts/${submitted.draftId}/reviews`, {
            method: 'POST',
            body: {
              expectedRevision: 1,
              fieldKey: 'agreementAttachmentId',
              decision: 'accept',
              scope: 'case_exception',
            },
          }),
          400,
        ),
      ).toBe('field_not_reviewable');
      await json(
        await world.human(`/drafts/${submitted.draftId}/reviews`, {
          method: 'POST',
          body: {
            expectedRevision: 1,
            fieldKey: 'signedOn',
            decision: 'accept',
            scope: 'case_exception',
          },
        }),
        201,
      );
      const revision = await world.caseRevision(caseId);
      expect(
        await json(
          await world.human(`/drafts/${submitted.draftId}/apply`, {
            method: 'POST',
            body: { expectedRevision: 2 },
          }),
          201,
        ),
      ).toEqual({
        draftId: submitted.draftId,
        appliedCaseRevision: revision + 1,
      });

      // A new agreement version, stating why, with the same signed document.
      expect(await nativeValues()).toEqual({
        signedOn: '2026-09-12',
        agreementAttachmentId: recorded.agreementAttachmentId,
      });
      const versions = await agreementVersions();
      expect(versions.map((version) => version.version)).toEqual([1, 2]);
      expect(versions[0]?.reason).toBeNull();
      expect(versions[1]?.reason).toEqual(expect.any(String));
      expect(await world.draftView(caseId, submitted.draftId)).toMatchObject({
        status: 'applied',
        applied: { caseRevision: revision + 1 },
        nativeStep: { state: 'recorded', validationAct: 'no_validation_act' },
      });
    });
  },
);
