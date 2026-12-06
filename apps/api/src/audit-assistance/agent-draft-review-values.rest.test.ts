import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  viewField,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * The agent's draft list (`get_draft_reviews`) shows what each field proposed
 * and what the person decided (agent audit assistance PRD §8): the proposed
 * value by the human channel's rule (a proposed field that validation did not
 * reject), and with the latest review the replacement value of a correction.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000003801';
const PASSAGE = 'Numar total de angajati: 1 250 persoane.';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: proposed and decided values in the agent draft list',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let selectionId = '';
    let piece = '';
    let reviewed = '';
    let rejected = '';

    function headcountDraft(value: string) {
      return world.submit({
        selectionId,
        family: 'certification-application',
        fields: [
          {
            key: 'totalHeadcount',
            status: 'proposed',
            value,
            citations: [{ pieceId: piece, locator: 'page:1', quote: PASSAGE }],
          },
          { key: 'effectiveFte', status: 'to_complete' },
        ],
      });
    }

    async function review(draftId: string, body: Record<string, unknown>) {
      await json(
        await world.human(`/drafts/${draftId}/reviews`, {
          method: 'POST',
          body: { scope: 'case_exception', ...body },
        }),
        201,
      );
    }

    /** The agent channel's fields of one listed draft, keyed by field. */
    async function agentFields(draftId: string) {
      const drafts = rows(
        (
          await json(
            await world.agent(`/selections/${selectionId}/drafts`),
            200,
          )
        ).drafts,
      );
      const draft = drafts.find((entry) => entry.draftId === draftId);
      if (!draft) throw new Error(`Draft ${draftId} is not listed.`);
      return new Map(
        rows(draft.fields).map((field) => [text(field.key), field]),
      );
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_draft_review_values',
        workspaceId: WORKSPACE_ID,
      });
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
      // A grounded value a person accepts, and a field to complete that the
      // person corrects with a decimal comma.
      reviewed = (await world.drafted(await headcountDraft('1250'))).draftId;
      await review(reviewed, {
        expectedRevision: 1,
        fieldKey: 'totalHeadcount',
        decision: 'accept',
      });
      await review(reviewed, {
        expectedRevision: 2,
        fieldKey: 'effectiveFte',
        decision: 'correct',
        replacementValue: '38,5',
        reasonCode: 'omission',
      });
      // A value validation rejects, which a person then rejects too.
      rejected = (await world.drafted(await headcountDraft('250'))).draftId;
      await review(rejected, {
        expectedRevision: 1,
        fieldKey: 'totalHeadcount',
        decision: 'reject',
        reasonCode: 'unsupported_value',
      });
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('shows the proposed value of an accepted proposal and a correction’s replacement', async () => {
      const fields = await agentFields(reviewed);
      expect(fields.get('totalHeadcount')).toEqual({
        key: 'totalHeadcount',
        status: 'proposed',
        proposedValue: '1250',
        outcome: 'accepted',
        codes: [],
        review: {
          decision: 'accept',
          replacementValue: null,
          reasonCode: null,
          scope: 'case_exception',
        },
      });
      expect(fields.get('effectiveFte')).toMatchObject({
        key: 'effectiveFte',
        status: 'to_complete',
        proposedValue: null,
        review: {
          decision: 'correct',
          replacementValue: '38.5',
          reasonCode: 'omission',
          scope: 'case_exception',
        },
      });
    });

    it('withholds a value validation rejected, and has no replacement for a rejection', async () => {
      const fields = await agentFields(rejected);
      expect(fields.get('totalHeadcount')).toEqual({
        key: 'totalHeadcount',
        status: 'proposed',
        proposedValue: null,
        outcome: 'rejected',
        codes: ['value_not_in_citation'],
        review: {
          decision: 'reject',
          replacementValue: null,
          reasonCode: 'unsupported_value',
          scope: 'case_exception',
        },
      });
      expect(fields.get('effectiveFte')).toMatchObject({
        proposedValue: null,
        review: null,
      });
    });

    it('agrees with the human channel on every proposed and replacement value', async () => {
      for (const draftId of [reviewed, rejected]) {
        const agent = await agentFields(draftId);
        const human = await world.draftView(caseId, draftId);
        for (const key of ['totalHeadcount', 'effectiveFte']) {
          const field = viewField(human, key);
          const [latest] = rows(field.reviews).slice(-1);
          expect(agent.get(key), `${draftId} ${key}`).toMatchObject({
            proposedValue: field.proposedValue,
            review: latest
              ? { replacementValue: latest.replacementValue ?? null }
              : null,
          });
        }
      }
    });
  },
);
