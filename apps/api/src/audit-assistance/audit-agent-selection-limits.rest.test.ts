import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  json,
  openCoverageWorld,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * A Dossier Selection is attributed, expiring and named by every later agent
 * call. Its replay must never hand back a selection that has expired, and a
 * Case is selectable whatever the number of Cases of its Project.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004101';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: selection limits',
  { timeout: 240_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let orderReference = '';

    async function orderReferenceOf(id: string) {
      const result = await world.fixture.databasePool.query<{
        reference: string;
      }>(
        'SELECT order_reference AS reference FROM certification_cases WHERE id = $1',
        [id],
      );
      return text(result.rows[0]?.reference);
    }

    /** Moves a selection a day and an hour into the past; no route can age one. */
    async function expire(selectionId: string) {
      const pool = world.fixture.databasePool;
      await pool.query(
        'ALTER TABLE audit_agent_selections DISABLE TRIGGER audit_agent_selections_immutable',
      );
      try {
        await pool.query(
          `UPDATE audit_agent_selections
              SET created_at = created_at - interval '25 hours',
                  expires_at = expires_at - interval '25 hours'
            WHERE id = $1`,
          [selectionId],
        );
      } finally {
        await pool.query(
          'ALTER TABLE audit_agent_selections ENABLE TRIGGER audit_agent_selections_immutable',
        );
      }
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_selection_limits',
        workspaceId: WORKSPACE_ID,
      });
      caseId = await world.fixture.caseWithApplication();
      orderReference = await orderReferenceOf(caseId);
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('answers selection_expired, never the stored selection, when an expired selection is replayed', async () => {
      const key = randomUUID();
      const select = () =>
        world.agent('/selections', {
          method: 'POST',
          key,
          body: { caseId, orderReference },
        });
      const selected = await json(await select(), 201);
      const selectionId = text(selected.selectionId);
      expect(await json(await select(), 201)).toEqual(selected);

      await expire(selectionId);
      const replay = await json(await select(), 409);
      expect(replay).toMatchObject({ code: 'selection_expired' });
      expect(text(replay.next)).toContain('new idempotencyKey');
      expect(replay).not.toHaveProperty('selectionId');
    });

    it('names an expired selection as expired on every later call, with the next step', async () => {
      const selectionId = text(
        (
          await json(
            await world.agent('/selections', {
              method: 'POST',
              body: { caseId, orderReference },
            }),
            201,
          )
        ).selectionId,
      );
      await expire(selectionId);
      for (const path of [
        `/selections/${selectionId}/pieces`,
        `/selections/${selectionId}/findings`,
        `/selections/${selectionId}/form-models/certification-application`,
        `/selections/${selectionId}/drafts`,
      ]) {
        const refused = await json(await world.agent(path), 409);
        expect(refused, path).toMatchObject({ code: 'selection_expired' });
        expect(text(refused.next)).toContain('select_audit_dossier');
      }
      // Another member's selection stays hidden exactly like a missing one.
      expect(
        (await world.agent(`/selections/${randomUUID()}/pieces`)).status,
      ).toBe(404);
    });

    it('selects a Case of a Project that has more than one hundred Cases', async () => {
      const { projectId, entityId } = await world.clientProject({
        name: 'Fictional Many Cases',
      });
      for (let index = 0; index < 101; index += 1)
        await world.openCase({ projectId, entityId, facts: null });
      // The Case a newest-first list of one hundred leaves out (the server
      // clock is fixed, so the identifier breaks the tie).
      const last = await world.fixture.databasePool.query<{ id: string }>(
        `SELECT id FROM certification_cases WHERE project_id = $1
          ORDER BY opened_at ASC, id ASC LIMIT 1`,
        [projectId],
      );
      const oldest = text(last.rows[0]?.id);
      const reference = await orderReferenceOf(oldest);
      const key = randomUUID();
      const selected = await json(
        await world.agent('/selections', {
          method: 'POST',
          key,
          body: { caseId: oldest, orderReference: reference },
        }),
        201,
      );
      expect(selected).toMatchObject({
        caseId: oldest,
        orderReference: reference,
        projectId,
        step: 'application',
      });
      const pieces = await world.agent(
        `/selections/${text(selected.selectionId)}/pieces`,
      );
      expect(pieces.status).toBe(200);
    });

    it('traces an expired selection and a refused cursor by their own codes', async () => {
      const selectionId = text(
        (
          await json(
            await world.agent('/selections', {
              method: 'POST',
              body: { caseId, orderReference },
            }),
            201,
          )
        ).selectionId,
      );
      for (const path of [
        '/dossiers?cursor=made-up',
        `/selections/${selectionId}/pieces?cursor=made-up`,
      ])
        expect(await json(await world.agent(path), 400), path).toMatchObject({
          code: 'invalid_cursor',
        });
      await expire(selectionId);
      expect(
        await json(await world.agent(`/selections/${selectionId}/pieces`), 409),
      ).toMatchObject({ code: 'selection_expired' });

      const traced = await world.fixture.databasePool.query<{
        operation: string;
        outcome: string;
      }>('SELECT operation, outcome FROM audit_agent_interactions');
      const outcomes = traced.rows.map(
        (row) => `${row.operation}:${row.outcome}`,
      );
      expect(outcomes).toEqual(
        expect.arrayContaining([
          'list_dossiers:invalid_cursor',
          'get_pieces:invalid_cursor',
          'get_pieces:selection_expired',
        ]),
      );
      // A refusal the agent channel names is never traced as a generic one.
      expect(
        outcomes.filter((outcome) => outcome.endsWith(':conflict')),
      ).toEqual([]);
    });
  },
);
