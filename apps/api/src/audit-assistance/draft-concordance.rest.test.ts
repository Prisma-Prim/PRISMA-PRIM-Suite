import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
  type DraftFieldProposal,
} from './audit-agent-coverage.test-support.js';

/**
 * Cross-form concordance (agent audit assistance PRD §8) compares a new
 * draft with the latest draft of each other family only, and never with a
 * value a person rejected: a superseded or rejected proposal raises no
 * `cross_form_mismatch`. A person's correction counts, even of a field the
 * agent left to complete.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000002801';
// The fixture's native application already records this scope.
const SCOPE = 'Production of pasteurised milk and yoghurt';
const OTHER_SCOPE = 'Production of aged cheese';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: cross-form concordance',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let selectionId = '';
    let piece = '';
    let hour = 0;

    function cited(quote: string) {
      return [{ pieceId: piece, locator: 'page:1', quote }];
    }

    /** A draft proposing `scope` for `key`, or leaving it to complete. */
    function draft(family: string, key: string, scope: string | null) {
      return drafted(
        family,
        key,
        scope === null
          ? { key, status: 'to_complete' }
          : {
              key,
              status: 'proposed',
              value: scope,
              citations: cited(`Scope: ${scope}`),
            },
      );
    }

    /** A draft made an hour after the previous one (the server clock is fixed). */
    async function drafted(
      family: string,
      key: string,
      field: DraftFieldProposal,
    ) {
      const { draftId, fields } = await world.drafted(
        await world.submit({ selectionId, family, fields: [field] }),
      );
      hour += 1;
      // The draft guard refuses any change but the review state, so the test
      // lifts it for this one fixture write, in one transaction.
      const client = await world.fixture.databasePool.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          'ALTER TABLE audit_form_drafts DISABLE TRIGGER audit_form_drafts_guard',
        );
        await client.query(
          `UPDATE audit_form_drafts SET created_at = created_at + make_interval(hours => $2) WHERE id = $1`,
          [draftId, hour],
        );
        await client.query(
          'ALTER TABLE audit_form_drafts ENABLE TRIGGER audit_form_drafts_guard',
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      return { draftId, codes: fields[key]?.codes };
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_concordance',
        workspaceId: WORKSPACE_ID,
      });
      caseId = await world.fixture.approvedTeamCase();
      await world.attachPdf({
        caseId,
        role: 'plan',
        title: 'Fictional scope note',
        bytes: await fictionalPdf([
          [
            'FICTIONAL SCOPE NOTE - no official value',
            `Scope: ${SCOPE}`,
            `Scope: ${OTHER_SCOPE}`,
          ],
        ]),
      });
      selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      piece = text(
        rows((await world.pieces(selectionId)).pieces).find(
          (entry) => entry.documentTitle === 'Fictional scope note',
        )?.pieceId,
      );
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('still flags a plan that differs from the latest application draft', async () => {
      await draft('certification-application', 'requestedScope', SCOPE);
      expect(
        (await draft('stage-1-plan', 'scope', OTHER_SCOPE)).codes,
      ).toContain('cross_form_mismatch');
    });

    it('ignores an application draft that a later one superseded', async () => {
      await draft('certification-application', 'requestedScope', OTHER_SCOPE);
      await draft('certification-application', 'requestedScope', SCOPE);
      expect((await draft('stage-1-plan', 'scope', SCOPE)).codes).not.toContain(
        'cross_form_mismatch',
      );
    });

    it('ignores a value a person rejected', async () => {
      const rejected = await draft(
        'certification-application',
        'requestedScope',
        OTHER_SCOPE,
      );
      await json(
        await world.human(`/drafts/${rejected.draftId}/reviews`, {
          method: 'POST',
          body: {
            expectedRevision: 1,
            fieldKey: 'requestedScope',
            decision: 'reject',
            reasonCode: 'wrong_source',
            scope: 'case_exception',
          },
        }),
        201,
      );
      expect((await draft('stage-1-plan', 'scope', SCOPE)).codes).not.toContain(
        'cross_form_mismatch',
      );
    });

    it('compares the value a person gave a field the agent left to complete', async () => {
      const empty = await draft(
        'certification-application',
        'requestedScope',
        null,
      );
      await json(
        await world.human(`/drafts/${empty.draftId}/reviews`, {
          method: 'POST',
          body: {
            expectedRevision: 1,
            fieldKey: 'requestedScope',
            decision: 'correct',
            replacementValue: OTHER_SCOPE,
            reasonCode: 'omission',
            scope: 'case_exception',
          },
        }),
        201,
      );
      // The plan matches the native application, not the person's value.
      expect((await draft('stage-1-plan', 'scope', SCOPE)).codes).toContain(
        'cross_form_mismatch',
      );
    });
  },
);
