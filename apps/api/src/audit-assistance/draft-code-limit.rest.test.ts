import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * A field stores at most 40 validation codes (database check, web decoder).
 * With more matching blocking rules than that, the draft is still stored and
 * the field still rejected: the codes are bounded, the last one stating how
 * many were left out, and every reader gets at most 40 codes per field.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000003101';
const RULE_AUTHOR = 'audit-code-limit-author';
const PASSAGE = 'Total headcount: 130 employees';
const MARKER = 'FICTIONAL-RATIONALE-MARKER-7731';
const RULES = 41;

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: bounded validation codes',
  { timeout: 300_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let selectionId = '';
    let piece = '';

    function headcount(rationale: string | null = null) {
      return world.submit({
        selectionId,
        family: 'certification-application',
        fields: [
          {
            key: 'totalHeadcount',
            status: 'proposed',
            value: '130',
            citations: [{ pieceId: piece, locator: 'page:1', quote: PASSAGE }],
            ...(rationale === null ? {} : { rationale }),
          },
        ],
      });
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_code_limit',
        workspaceId: WORKSPACE_ID,
        additionalSubjects: [RULE_AUTHOR],
      });
      for (const path of [
        '/company-context-assignments',
        '/company-director-client-assignments',
        '/company-project-assignments',
        '/company-certification-reader-assignments',
        '/company-certification-programme-manager-assignments',
      ])
        await world.fixture.grant(RULE_AUTHOR, path);
      caseId = await world.fixture.approvedTeamCase();
      await world.attachPdf({
        caseId,
        role: 'plan',
        title: 'Fictional questionnaire',
        bytes: await fictionalPdf([
          ['FICTIONAL QUESTIONNAIRE - no official value', PASSAGE],
        ]),
      });
      selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      piece = text(
        rows((await world.pieces(selectionId)).pieces).find(
          (entry) => entry.documentTitle === 'Fictional questionnaire',
        )?.pieceId,
      );
      // One reviewed correction is the source of every rule.
      const { draftId } = await world.drafted(await headcount());
      const source = text(
        (
          await json(
            await world.human(`/drafts/${draftId}/reviews`, {
              method: 'POST',
              body: {
                expectedRevision: 1,
                fieldKey: 'totalHeadcount',
                decision: 'correct',
                replacementValue: '131',
                reasonCode: 'wrong_source',
                scope: 'recurring',
              },
            }),
            201,
          )
        ).reviewId,
      );
      for (let index = 0; index < RULES; index++) {
        const ruleId = text(
          (
            await json(
              await world.human('/improvement/rules', {
                subject: RULE_AUTHOR,
                method: 'POST',
                body: {
                  kind: 'automatic_check',
                  family: 'certification-application',
                  fieldKey: 'totalHeadcount',
                  parameters: {
                    check: 'cite_piece_category',
                    categories: ['case:iso22000_annex'],
                  },
                  severity: 'block',
                  sourceReviewIds: [source],
                },
              }),
              201,
            )
          ).ruleId,
        );
        await json(
          await world.human('/improvement/rules/decisions', {
            method: 'POST',
            body: { decision: 'confirm', ruleIds: [ruleId] },
          }),
          201,
        );
      }
    }, 300_000);

    afterAll(async () => {
      await world?.close();
    });

    it('stores the rejected field with at most 40 codes, read back the same way', async () => {
      const { draftId, fields } = await world.drafted(await headcount(MARKER));
      const field = fields.totalHeadcount;
      expect(field?.outcome).toBe('rejected');
      const codes = Array.isArray(field?.codes) ? field.codes.map(text) : [];
      expect(codes).toHaveLength(40);
      expect(
        codes.slice(0, 39).every((code) => code.startsWith('rule_violation:')),
      ).toBe(true);
      expect(codes[39]).toBe(`more_codes:${RULES - 39}`);

      const view = await world.draftView(caseId, draftId);
      for (const field of rows(view.fields)) {
        expect(
          Array.isArray(field.codes) ? field.codes.length : 0,
        ).toBeLessThanOrEqual(40);
        expect(
          Array.isArray(field.rules) ? field.rules.length : 0,
        ).toBeLessThanOrEqual(40);
      }
      expect(rows(view.fields)[0]).toMatchObject({
        key: 'totalHeadcount',
        outcome: 'rejected',
      });
    });
  },
);
