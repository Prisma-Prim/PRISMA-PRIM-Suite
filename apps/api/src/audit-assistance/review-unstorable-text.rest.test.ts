import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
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
 * PostgreSQL stores neither NUL nor a lone UTF-16 surrogate. A review's
 * replacement value or note holding one is refused as invalid input (400
 * `invalid_review`) at the boundary, and nothing is stored; a paired
 * surrogate, such as an emoji, stays valid. Fictional data only.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000003901';
const LINE = 'Legal name: Lactis Demo SRL';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: unstorable review text',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let draftId = '';
    let piece = '';
    /** A rejection the rule proposals name as their source. */
    let sourceReviewId = '';

    async function revision() {
      return Number((await world.draftView(caseId, draftId)).revision);
    }

    async function correct(input: { replacementValue: string; note?: string }) {
      return world.human(`/drafts/${draftId}/reviews`, {
        method: 'POST',
        body: {
          expectedRevision: await revision(),
          fieldKey: 'declaredLegalName',
          decision: 'correct',
          reasonCode: 'wrong_format',
          scope: 'case_exception',
          ...input,
        },
      });
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_review_unstorable',
        workspaceId: WORKSPACE_ID,
      });
      caseId = await world.fixture.caseWithApplication();
      await world.attachPdf({
        caseId,
        role: 'questionnaire',
        title: 'Fictional questionnaire',
        bytes: await fictionalPdf([
          ['FICTIONAL QUESTIONNAIRE - no official value', LINE],
        ]),
      });
      const selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      piece = text(
        rows((await world.pieces(selectionId)).pieces).find(
          (entry) => entry.documentTitle === 'Fictional questionnaire',
        )?.pieceId,
      );
      draftId = (
        await world.drafted(
          await world.submit({
            selectionId,
            family: 'certification-application',
            fields: [
              {
                key: 'declaredLegalName',
                status: 'proposed',
                value: 'Lactis Demo SRL',
                citations: [{ pieceId: piece, locator: 'page:1', quote: LINE }],
              },
            ],
          }),
        )
      ).draftId;
      sourceReviewId = text(
        (
          await json(
            await world.human(`/drafts/${draftId}/reviews`, {
              method: 'POST',
              body: {
                expectedRevision: 1,
                fieldKey: 'declaredLegalName',
                decision: 'reject',
                reasonCode: 'wrong_source',
                scope: 'case_exception',
              },
            }),
            201,
          )
        ).reviewId,
      );
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it.each([
      ['a NUL in the value', { replacementValue: 'Lactis\u0000 Demo SRL' }],
      ['a lone surrogate in the value', { replacementValue: 'Lactis \ud800' }],
      [
        'a NUL in the note',
        { replacementValue: 'Lactis Demo SA', note: 'Seen\u0000 on site' },
      ],
      [
        'a lone surrogate in the note',
        { replacementValue: 'Lactis Demo SA', note: 'Seen \udc00 on site' },
      ],
    ])('refuses %s with 400 and stores nothing', async (_case, input) => {
      const before = await world.draftView(caseId, draftId);
      const response = await correct(input);
      const body = record(await response.json());
      expect({ status: response.status, code: body.code }).toEqual({
        status: 400,
        code: 'invalid_review',
      });
      expect(await world.draftView(caseId, draftId)).toEqual(before);
    });

    it.each([
      ['a NUL', 'Prefer the signed form\u0000.'],
      ['a lone surrogate', 'Prefer the signed form \ud83d.'],
    ])(
      'refuses %s in a proposed rule instruction with 400 and stores nothing',
      async (_case, instruction) => {
        const count = async () =>
          (
            await world.fixture.databasePool.query<{ total: number }>(
              'SELECT count(*)::int AS total FROM audit_improvement_rules',
            )
          ).rows[0]?.total;
        const before = await count();
        const response = await world.human('/improvement/rules', {
          method: 'POST',
          body: {
            kind: 'agent_guidance',
            family: 'certification-application',
            fieldKey: 'declaredLegalName',
            parameters: { preferPieceCategories: ['case:questionnaire'] },
            instruction,
            sourceReviewIds: [sourceReviewId],
          },
        });
        const body = record(await response.json());
        expect({ status: response.status, code: body.code }).toEqual({
          status: 400,
          code: 'invalid_rule',
        });
        expect(await count()).toBe(before);
      },
    );

    it.each([
      ['a NUL', 'Scanned copy\u0000 of the signed form'],
      ['a lone surrogate', 'Scanned copy \udfff of the signed form'],
    ])(
      'refuses %s in a provenance note with 400 and stores nothing',
      async (_case, note) => {
        const response = await world.human(
          `/cases/${caseId}/pieces/${piece}/provenance`,
          {
            method: 'POST',
            body: { kind: 'declared_technical_copy', note },
          },
        );
        const body = record(await response.json());
        expect({ status: response.status, code: body.code }).toEqual({
          status: 400,
          code: 'invalid_provenance',
        });
        const listed = rows(
          (await json(await world.human(`/cases/${caseId}/pieces`), 200))
            .pieces,
        ).find((entry) => entry.pieceId === piece);
        expect(listed?.declarations).toEqual([]);
      },
    );

    it('keeps a paired surrogate as written', async () => {
      const receipt = await json(
        await correct({
          replacementValue: 'Lactis Demo SRL',
          note: 'Checked on site \u{1F44D}',
        }),
        201,
      );
      const review = rows(
        viewField(await world.draftView(caseId, draftId), 'declaredLegalName')
          .reviews,
      ).at(-1);
      expect(review?.reviewId).toBe(receipt.reviewId);
      expect(review?.note).toBe('Checked on site \u{1F44D}');
    });
  },
);
