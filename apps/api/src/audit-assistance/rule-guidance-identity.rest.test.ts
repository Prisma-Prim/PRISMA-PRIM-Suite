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
 * A guidance is identified by what it tells the agent: a recurring correction
 * whose value one piece category writes suggests its own source guidance,
 * and never adds its support to a member's guidance that prefers the same
 * category for another reason (agent audit assistance PRD §10). Fictional
 * data only.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004801';
const FAMILY = 'certification-application';
const SPELLING = 'Preserve accents exactly.';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: guidance identity includes its instruction',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let selectionId = '';
    let evidence = '';
    let spellingSource = '';
    let recurringSource = '';

    async function draftOfTrading() {
      return (
        await world.drafted(
          await world.submit({
            selectionId,
            family: FAMILY,
            fields: [
              {
                key: 'declaredLegalName',
                status: 'proposed',
                value: 'Lactis Trading SRL',
                citations: [
                  {
                    pieceId: evidence,
                    locator: 'page:1',
                    quote: 'Legal name: Lactis Trading SRL',
                  },
                ],
              },
            ],
          }),
        )
      ).draftId;
    }

    async function correct(draftId: string, reasonCode: string, scope: string) {
      return text(
        (
          await json(
            await world.human(`/drafts/${draftId}/reviews`, {
              method: 'POST',
              body: {
                expectedRevision: 1,
                fieldKey: 'declaredLegalName',
                decision: 'correct',
                replacementValue: 'Lactis Demo SRL',
                reasonCode,
                scope,
              },
            }),
            201,
          )
        ).reviewId,
      );
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_guidance_identity',
        workspaceId: WORKSPACE_ID,
      });
      const caseId = await world.fixture.caseWithApplication();
      await world.attachPdf({
        caseId,
        role: 'questionnaire',
        title: 'Fictional application form',
        bytes: await fictionalPdf([
          [
            'FICTIONAL APPLICATION - no official value',
            'Legal name: Lactis Demo SRL',
          ],
        ]),
      });
      await world.attachPdf({
        caseId,
        role: 'evidence',
        title: 'Fictional invoice',
        bytes: await fictionalPdf([
          ['FICTIONAL INVOICE', 'Legal name: Lactis Trading SRL'],
        ]),
      });
      selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      evidence = text(
        rows((await world.pieces(selectionId)).pieces).find(
          (entry) => entry.category === 'case:evidence',
        )?.pieceId,
      );
      spellingSource = await correct(
        await draftOfTrading(),
        'wrong_format',
        'case_exception',
      );
      await json(
        await world.human('/improvement/rules', {
          method: 'POST',
          body: {
            kind: 'agent_guidance',
            family: FAMILY,
            fieldKey: 'declaredLegalName',
            parameters: { preferPieceCategories: ['case:questionnaire'] },
            instruction: SPELLING,
            sourceReviewIds: [spellingSource],
          },
        }),
        201,
      );
      recurringSource = await correct(
        await draftOfTrading(),
        'wrong_source',
        'recurring',
      );
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('suggests its own source guidance and leaves the member’s guidance as proposed', async () => {
      const guidance = rows(
        (await json(await world.human('/improvement/rules'), 200)).rules,
      ).filter((rule) => rule.kind === 'agent_guidance');
      expect(
        guidance.find((rule) => rule.instruction === SPELLING),
      ).toMatchObject({ sourceReviewIds: [spellingSource] });
      expect(
        guidance.find((rule) => rule.instruction !== SPELLING),
      ).toMatchObject({
        parameters: { preferPieceCategories: ['case:questionnaire'] },
        instruction:
          'Take Legal name from Case attachment: Application questionnaire; a recurring correction showed other sources were wrong.',
        sourceReviewIds: [recurringSource],
        status: 'suggested',
      });
    });
  },
);
