import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fictionalPdf,
  json,
  openCoverageWorld,
  record,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * A regression case states the value a person gave one field of one Case
 * (agent audit assistance PRD §10). The latest correction wins: a newer
 * correction of the same Case field supersedes the older unconfirmed
 * suggestion, at most one regression case per Case field is active, and
 * confirming one replaces the active one, recording which rule replaced it.
 * Fictional data only.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004401';
const FAMILY = 'certification-application';
const FIELD = 'declaredLegalName';
const LINES = {
  trading: 'Legal name: Lactis Trading SRL',
  demo: 'Legal name: Lactis Demo SRL',
  sa: 'Former name: Lactis Demo SA',
  nord: 'Trade name: Lactis Nord SRL',
};

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: one regression case per Case field',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let selectionId = '';
    let piece = '';
    let draftId = '';
    let revision = 1;

    async function draft(value: string, quote: string) {
      return world.drafted(
        await world.submit({
          selectionId,
          family: FAMILY,
          fields: [
            {
              key: FIELD,
              status: 'proposed',
              value,
              citations: [{ pieceId: piece, locator: 'page:1', quote }],
            },
          ],
        }),
      );
    }

    async function correct(value: string) {
      const receipt = await json(
        await world.human(`/drafts/${draftId}/reviews`, {
          method: 'POST',
          body: {
            expectedRevision: revision,
            fieldKey: FIELD,
            decision: 'correct',
            replacementValue: value,
            reasonCode: 'unsupported_value',
            scope: 'case_exception',
          },
        }),
        201,
      );
      revision = Number(receipt.revision);
    }

    async function improvement() {
      const body = await json(await world.human('/improvement/rules'), 200);
      return { questions: rows(body.questions), rules: rows(body.rules) };
    }

    /** This Case's regression cases of the field, by status. */
    async function regressions(status: string) {
      return (await improvement()).rules.filter(
        (rule) =>
          rule.kind === 'regression_case' &&
          rule.fieldKey === FIELD &&
          record(rule.parameters).caseId === caseId &&
          rule.status === status,
      );
    }

    /** Whether a new draft of the value is flagged as differing from a regression case. */
    async function flagged(value: string, quote: string) {
      const codes = (await draft(value, quote)).fields[FIELD]?.codes;
      return Array.isArray(codes) && codes.includes('regression');
    }

    function expected(rule: Record<string, unknown> | undefined) {
      return record(rule?.parameters).expectedValue;
    }

    async function decide(decision: string, ruleIds: readonly unknown[]) {
      return json(
        await world.human('/improvement/rules/decisions', {
          method: 'POST',
          body: { decision, ruleIds },
        }),
        201,
      );
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_regression_field',
        workspaceId: WORKSPACE_ID,
      });
      caseId = await world.fixture.caseWithApplication();
      await world.attachPdf({
        caseId,
        role: 'evidence',
        title: 'Fictional register extract',
        bytes: await fictionalPdf([
          ['FICTIONAL REGISTER EXTRACT', ...Object.values(LINES)],
        ]),
      });
      selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      piece = text(rows((await world.pieces(selectionId)).pieces)[0]?.pieceId);
      draftId = (await draft('Lactis Trading SRL', LINES.trading)).draftId;
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('supersedes the older unconfirmed suggestion when the same Case field is corrected again', async () => {
      await correct('Lactis Demo SRL');
      await correct('Lactis Demo SA');
      const suggested = await regressions('suggested');
      expect(suggested.map(expected)).toEqual(['Lactis Demo SA']);
      const [superseded] = await regressions('dismissed');
      expect(expected(superseded)).toBe('Lactis Demo SRL');
      expect(rows(superseded?.history)).toMatchObject([
        { decision: 'dismiss', replacedBy: suggested[0]?.ruleId },
      ]);
      const question = (await improvement()).questions.find(
        (entry) => entry.fieldKey === FIELD,
      );
      expect(question?.ruleIds).toEqual(suggested.map((rule) => rule.ruleId));
    });

    it('keeps one active regression case per Case field, so a draft of the latest value passes', async () => {
      const question = (await improvement()).questions.find(
        (entry) => entry.fieldKey === FIELD,
      );
      await decide(
        'confirm',
        Array.isArray(question?.ruleIds) ? question.ruleIds : [],
      );
      expect({
        latest: await flagged('Lactis Demo SA', LINES.sa),
        earlier: await flagged('Lactis Demo SRL', LINES.demo),
      }).toEqual({ latest: false, earlier: true });
      expect((await regressions('active')).map(expected)).toEqual([
        'Lactis Demo SA',
      ]);
    });

    it('replaces the active regression case when another of the same Case field is confirmed, and records why', async () => {
      const [active] = await regressions('active');
      await correct('Lactis Nord SRL');
      const [suggestion] = await regressions('suggested');
      expect(expected(suggestion)).toBe('Lactis Nord SRL');
      // The active case stays until a person confirms the new one.
      expect((await regressions('active')).map(expected)).toEqual([
        'Lactis Demo SA',
      ]);
      const receipt = await decide('confirm', [suggestion?.ruleId]);
      expect(receipt).toEqual({
        decision: 'confirm',
        channel: 'human_channel',
        rules: [{ ruleId: suggestion?.ruleId, status: 'active' }],
      });
      expect((await regressions('active')).map(expected)).toEqual([
        'Lactis Nord SRL',
      ]);
      const [replaced] = (await regressions('disabled')).filter(
        (rule) => rule.ruleId === active?.ruleId,
      );
      expect(rows(replaced?.history).at(-1)).toMatchObject({
        decision: 'disable',
        replacedBy: suggestion?.ruleId,
      });
      expect(await flagged('Lactis Nord SRL', LINES.nord)).toBe(false);
    });
  },
);
