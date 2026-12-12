import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * An agent-channel change and the interaction trace that records it commit
 * together (PRD §12): a selection is never stored without its trace. A
 * test-only trigger makes recording the selection trace fail.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004401';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: a change commits with its trace',
  { timeout: 240_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let orderReference = '';

    async function stored(key: string) {
      const selections = await world.fixture.databasePool.query<{
        id: string;
      }>('SELECT id FROM audit_agent_selections WHERE idempotency_key = $1', [
        key,
      ]);
      const traces = await world.fixture.databasePool.query<{
        outcome: string;
      }>(
        `SELECT outcome FROM audit_agent_interactions
          WHERE operation = 'select_dossier'
            AND target_ids->>'selectionId' = ANY($1::text[])`,
        [selections.rows.map((row) => row.id)],
      );
      return {
        selections: selections.rows.length,
        traces: traces.rows.map((row) => row.outcome),
      };
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_trace_atomicity',
        workspaceId: WORKSPACE_ID,
      });
      caseId = await world.fixture.caseWithApplication();
      const listed = rows(
        (await json(await world.agent('/dossiers'), 200)).items,
      );
      orderReference = text(
        listed.find((entry) => entry.caseId === caseId)?.orderReference,
      );
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('stores a selection with exactly one trace of it', async () => {
      const key = randomUUID();
      await json(
        await world.agent('/selections', {
          method: 'POST',
          key,
          body: { caseId, orderReference },
        }),
        201,
      );
      expect(await stored(key)).toEqual({ selections: 1, traces: ['ok'] });
    });

    it('never stores a selection whose trace could not be recorded', async () => {
      const pool = world.fixture.databasePool;
      await pool.query(`
        CREATE FUNCTION refuse_selection_trace() RETURNS trigger
          LANGUAGE plpgsql AS $$
          BEGIN
            RAISE EXCEPTION 'test: the selection trace is not recorded';
          END $$`);
      await pool.query(`
        CREATE TRIGGER refuse_selection_trace
          BEFORE INSERT ON audit_agent_interactions
          FOR EACH ROW WHEN (NEW.operation = 'select_dossier')
          EXECUTE FUNCTION refuse_selection_trace()`);
      const key = randomUUID();
      try {
        await world.agent('/selections', {
          method: 'POST',
          key,
          body: { caseId, orderReference },
        });
      } finally {
        await pool.query(
          'DROP TRIGGER refuse_selection_trace ON audit_agent_interactions',
        );
        await pool.query('DROP FUNCTION refuse_selection_trace()');
      }
      const { selections, traces } = await stored(key);
      // Both or neither: here the trace failed, so the selection is not stored.
      expect({ selections, traces }).toEqual({ selections: 0, traces: [] });
    });
  },
);
