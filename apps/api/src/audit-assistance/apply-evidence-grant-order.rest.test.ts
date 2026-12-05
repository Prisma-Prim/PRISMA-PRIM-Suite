import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_OWNER,
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * Apply rechecks, in its own transaction, that the person still sees every
 * piece an accepted value cites (agent audit assistance PRD §9). The
 * withdrawal of the grant that shows the piece is ordered against that
 * recheck: a withdrawal that comes first refuses the apply with nothing
 * written; one that comes while the apply is open waits for its commit, so
 * the Activity Log never records an apply after the withdrawal of a grant its
 * evidence relied on. A draft submission validates its citations against the
 * pieces its actor sees and is ordered the same way. The withdrawal is made
 * by another member, an administrator: requests of the applying member would
 * queue behind its own share locks at actor resolution and hide the effect.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000003811';
const APPLIER = 'certification-applier';
const ADMINISTRATOR = CERTIFICATION_OWNER;
const PASSAGE = 'Total headcount: 131 employees';
const SOURCE_GRANT = '/company-received-audit-source-access-assignments';
const WITHDRAWN = 'company_received_audit_source_access_assignment.revoked';
const POLL_DEADLINE_MS = 20_000;

interface Answer {
  status: number;
  body: Record<string, unknown>;
}

async function answer(response: Promise<Response>): Promise<Answer> {
  const settled = await response;
  const body: unknown = await settled.json();
  return {
    status: settled.status,
    body:
      body && typeof body === 'object' && !Array.isArray(body)
        ? Object.fromEntries(Object.entries(body))
        : {},
  };
}

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: draft and apply evidence ordered against a grant withdrawal',
  { timeout: 180_000 },
  () => {
    let world: CoverageWorld;

    /** A Case whose received questionnaire is read, with its piece. */
    async function readCase() {
      const caseId = await world.fixture.caseWithApplication();
      await world.attachPdf({
        caseId,
        role: 'questionnaire',
        title: 'Fictional questionnaire',
        bytes: await fictionalPdf([
          ['FICTIONAL QUESTIONNAIRE - no official value', PASSAGE],
        ]),
      });
      const selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      const piece = text(
        rows((await world.pieces(selectionId)).pieces).find(
          (entry) => entry.documentTitle === 'Fictional questionnaire',
        )?.pieceId,
      );
      return { caseId, selectionId, piece };
    }

    /** A draft citing the received questionnaire, accepted by the applier. */
    async function reviewedDraft() {
      const { caseId, selectionId, piece } = await readCase();
      const { draftId, fields } = await world.drafted(
        await world.submit({
          selectionId,
          family: 'certification-application',
          fields: [
            {
              key: 'totalHeadcount',
              status: 'proposed',
              value: '131',
              citations: [
                { pieceId: piece, locator: 'page:1', quote: PASSAGE },
              ],
            },
          ],
        }),
      );
      expect(fields.totalHeadcount).toEqual({
        outcome: 'accepted',
        codes: [],
      });
      await json(
        await world.human(`/drafts/${draftId}/reviews`, {
          subject: APPLIER,
          method: 'POST',
          body: {
            expectedRevision: 1,
            fieldKey: 'totalHeadcount',
            decision: 'accept',
            scope: 'case_exception',
          },
        }),
        201,
      );
      return { caseId, draftId };
    }

    function apply(draftId: string) {
      return answer(
        world.human(`/drafts/${draftId}/apply`, {
          subject: APPLIER,
          method: 'POST',
          body: { expectedRevision: 2 },
        }),
      );
    }

    /** The administrator withdraws the applier's received audit source access. */
    function withdraw() {
      return answer(
        world.fixture.call(
          ADMINISTRATOR,
          `${SOURCE_GRANT}/${world.fixture.membership(APPLIER)}/${world.fixture.companyId}`,
          { method: 'DELETE', company: null },
        ),
      );
    }

    /** The applier's live received audit source assignment. */
    async function sourceAssignment(): Promise<string> {
      const result = await world.fixture.databasePool.query<{ id: string }>(
        `SELECT id FROM company_role_assignments
          WHERE workspace_membership_id = $1
            AND bundle = 'company_received_audit_source_access'
            AND revoked_at IS NULL`,
        [world.fixture.membership(APPLIER)],
      );
      return text(result.rows[0]?.id);
    }

    /** What an apply writes, counted for the Case. */
    async function written(caseId: string) {
      const result = await world.fixture.databasePool.query<{
        revision: number;
        applications: number;
        events: number;
        applied: number;
        receipts: number;
      }>(
        `SELECT
           (SELECT revision FROM certification_cases WHERE id = $1) AS revision,
           (SELECT count(*)::int FROM certification_step_versions
              WHERE case_id = $1 AND step = 'application') AS applications,
           (SELECT count(*)::int FROM certification_events
              WHERE case_id = $1) AS events,
           (SELECT count(*)::int FROM audit_form_drafts
              WHERE case_id = $1 AND status = 'applied') AS applied,
           (SELECT count(*)::int FROM audit_assistance_events e
              JOIN audit_form_drafts d ON d.id = e.target_id
              WHERE d.case_id = $1 AND e.action = 'draft.applied') AS receipts`,
        [caseId],
      );
      return result.rows[0];
    }

    /**
     * The committed Activity of the apply and of the withdrawal, as another
     * connection sees it now.
     */
    async function committedActivity(input: {
      caseId: string;
      draftId: string;
      caseRevision: number;
      assignmentId: string;
    }): Promise<string[]> {
      const result = await world.fixture.databasePool.query<{
        event: string;
      }>(
        `SELECT action::text AS event FROM certification_events
          WHERE case_id = $1 AND revision > $2
         UNION ALL
         SELECT action FROM audit_assistance_events
          WHERE target_id = $3 AND action = 'draft.applied'
         UNION ALL
         SELECT action::text FROM activity_log_events
          WHERE target_company_role_assignment_id = $4 AND action::text = $5
         ORDER BY 1`,
        [
          input.caseId,
          input.caseRevision,
          input.draftId,
          input.assignmentId,
          WITHDRAWN,
        ],
      );
      return result.rows.map((row) => row.event);
    }

    /**
     * Holds every write to one table from another connection until released;
     * reads and row locks of the table still pass.
     */
    async function holdWrites(
      table: 'audit_form_drafts' | 'activity_log_events',
    ) {
      const client = await world.fixture.databasePool.connect();
      const held = async () => {
        await client.query('BEGIN');
        // A holder that itself waited would hold nothing: fail instead.
        await client.query("SET LOCAL lock_timeout = '10s'");
        await client.query(`LOCK TABLE ${table} IN SHARE MODE`);
        const backend = await client.query<{ pid: number }>(
          'SELECT pg_backend_pid() AS pid',
        );
        const holder = backend.rows[0]?.pid;
        if (typeof holder !== 'number') throw new Error('No holder backend.');
        return holder;
      };
      const pid = await held().catch(async (error: unknown) => {
        await client.query('ROLLBACK');
        client.release();
        throw error;
      });
      let released = false;
      return {
        pid,
        async release() {
          if (released) return;
          released = true;
          try {
            await client.query('COMMIT');
          } finally {
            client.release();
          }
        },
      };
    }

    /**
     * The backend waiting on `pid` and its statement, once one waits; null
     * when `stop` turns true first.
     */
    async function waiterOn(pid: number, stop: () => boolean = () => false) {
      const deadline = Date.now() + POLL_DEADLINE_MS;
      while (!stop()) {
        const result = await world.fixture.databasePool.query<{
          pid: number;
          query: string;
        }>(
          `SELECT pid, query FROM pg_stat_activity
            WHERE datname = current_database()
              AND pid <> pg_backend_pid()
              AND $1::integer = ANY(pg_blocking_pids(pid))`,
          [pid],
        );
        const row = result.rows[0];
        if (row) return { pid: row.pid, statement: row.query };
        if (Date.now() > deadline)
          throw new Error(`No backend waited on ${pid}.`);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return null;
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_apply_grant_order',
        workspaceId: WORKSPACE_ID,
        additionalSubjects: [APPLIER],
      });
      for (const path of [
        '/company-context-assignments',
        '/company-director-client-assignments',
        '/company-project-assignments',
        '/company-certification-reader-assignments',
        '/company-certification-programme-manager-assignments',
        '/company-document-registrar-assignments',
        '/company-document-content-reader-assignments',
      ])
        await world.fixture.grant(APPLIER, path);
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('makes a withdrawal wait for an open apply that relied on the grant, so the apply is recorded first', async () => {
      await world.fixture.grant(APPLIER, SOURCE_GRANT);
      const { caseId, draftId } = await reviewedDraft();
      const before = await written(caseId);
      if (!before) throw new Error('No Case state.');
      const observed = {
        caseId,
        draftId,
        caseRevision: before.revision,
        assignmentId: await sourceAssignment(),
      };
      const timeline: unknown[] = [];

      // The apply is held at its draft update, right after its evidence check.
      const draftWrites = await holdWrites('audit_form_drafts');
      let activityWrites: Awaited<ReturnType<typeof holdWrites>> | undefined;
      try {
        const applied = apply(draftId);
        const applying = await waiterOn(draftWrites.pid);
        if (!applying) throw new Error('The apply never reached its update.');
        expect(applying.statement).toMatch(/^update "audit_form_drafts"/u);
        timeline.push('apply held after its evidence check');

        let withdrawalSettled = false;
        const withdrawal = withdraw().then((result) => {
          withdrawalSettled = true;
          return result;
        });
        const withdrawing = await waiterOn(
          applying.pid,
          () => withdrawalSettled,
        );
        if (withdrawing) {
          expect(withdrawing.statement).toMatch(
            /^update "company_role_assignments"/u,
          );
          timeline.push('withdrawal waits for the apply');
          // Once the apply commits, the withdrawal is held again at its
          // Activity event, so the committed order can be read in between.
          activityWrites = await holdWrites('activity_log_events');
        } else
          timeline.push(
            `withdrawal answered ${(await withdrawal).status} while the apply was held`,
          );
        timeline.push({ committed: await committedActivity(observed) });

        await draftWrites.release();
        timeline.push(`apply answered ${(await applied).status}`);
        if (activityWrites) {
          const held = await waiterOn(activityWrites.pid);
          if (!held) throw new Error('The withdrawal was not held.');
          expect(held.pid).toBe(withdrawing?.pid);
          timeline.push({ committed: await committedActivity(observed) });
          await activityWrites.release();
          timeline.push(`withdrawal answered ${(await withdrawal).status}`);
        }
        timeline.push({ committed: await committedActivity(observed) });
      } finally {
        await draftWrites.release();
        await activityWrites?.release();
      }

      expect(timeline).toEqual([
        'apply held after its evidence check',
        'withdrawal waits for the apply',
        { committed: [] },
        'apply answered 201',
        {
          committed: [
            'certification_case.application_recorded',
            'draft.applied',
          ],
        },
        'withdrawal answered 200',
        {
          committed: [
            'certification_case.application_recorded',
            WITHDRAWN,
            'draft.applied',
          ],
        },
      ]);
      expect(await written(caseId)).toEqual({
        ...before,
        revision: before.revision + 1,
        applications: before.applications + 1,
        events: before.events + 1,
        applied: before.applied + 1,
        receipts: before.receipts + 1,
      });
    });

    it('refuses an apply whose cited piece a withdrawal hid first, writing nothing', async () => {
      await world.fixture.grant(APPLIER, SOURCE_GRANT);
      const { caseId, draftId } = await reviewedDraft();
      expect((await withdraw()).status).toBe(200);
      const before = await written(caseId);

      const refused = await apply(draftId);
      expect(refused).toEqual({
        status: 409,
        body: expect.objectContaining({
          code: 'evidence_changed',
          failures: [
            { fieldKey: 'totalHeadcount', code: 'citation_not_found' },
          ],
        }),
      });
      expect(await written(caseId)).toEqual(before);
      const view = await world.draftView(caseId, draftId);
      expect(view.status).toBe('in_review');
    });

    /** The applier's own selection of a read Case, with the model to draft. */
    async function applierSelection() {
      const { caseId, piece } = await readCase();
      const selectionId = await world.select(caseId, { subject: APPLIER });
      const model = await world.formModel(
        selectionId,
        'certification-application',
        { subject: APPLIER },
      );
      return { caseId, piece, selectionId, model };
    }

    /** The applier's agent submits a draft citing the received questionnaire. */
    function submit(input: {
      selectionId: string;
      piece: string;
      model: Record<string, unknown>;
    }) {
      return answer(
        world.agent(`/selections/${input.selectionId}/drafts`, {
          subject: APPLIER,
          method: 'POST',
          body: {
            family: 'certification-application',
            modelVersion: input.model.modelVersion,
            caseRevision: input.model.caseRevision,
            readingSnapshotHash: input.model.readingSnapshotHash,
            fields: [
              {
                key: 'totalHeadcount',
                status: 'proposed',
                value: '131',
                citations: [
                  { pieceId: input.piece, locator: 'page:1', quote: PASSAGE },
                ],
              },
            ],
          },
        }),
      );
    }

    /**
     * The committed drafts of the Case and the withdrawal, as another
     * connection sees them now, by name: the timeline gives their order.
     */
    async function committedSubmission(input: {
      caseId: string;
      assignmentId: string;
    }): Promise<string[]> {
      const result = await world.fixture.databasePool.query<{
        event: string;
      }>(
        `SELECT 'draft.submitted' AS event FROM audit_form_drafts
          WHERE case_id = $1
         UNION ALL
         SELECT action::text FROM activity_log_events
          WHERE target_company_role_assignment_id = $2 AND action::text = $3
         ORDER BY 1`,
        [input.caseId, input.assignmentId, WITHDRAWN],
      );
      return result.rows.map((row) => row.event);
    }

    it('makes a withdrawal wait for an open draft submission that relied on the grant, so the draft is recorded first', async () => {
      await world.fixture.grant(APPLIER, SOURCE_GRANT);
      const { caseId, piece, selectionId, model } = await applierSelection();
      const observed = { caseId, assignmentId: await sourceAssignment() };
      const timeline: unknown[] = [];

      // The submission is held at its draft insert, after its evidence read.
      const draftWrites = await holdWrites('audit_form_drafts');
      let activityWrites: Awaited<ReturnType<typeof holdWrites>> | undefined;
      let submitted: Answer | undefined;
      try {
        const submission = submit({ selectionId, piece, model });
        const submitting = await waiterOn(draftWrites.pid);
        if (!submitting)
          throw new Error('The submission never reached its insert.');
        expect(submitting.statement).toMatch(
          /^insert into "audit_form_drafts"/u,
        );
        timeline.push('submission held after its evidence read');

        let withdrawalSettled = false;
        const withdrawal = withdraw().then((result) => {
          withdrawalSettled = true;
          return result;
        });
        const withdrawing = await waiterOn(
          submitting.pid,
          () => withdrawalSettled,
        );
        if (withdrawing) {
          expect(withdrawing.statement).toMatch(
            /^update "company_role_assignments"/u,
          );
          timeline.push('withdrawal waits for the submission');
          activityWrites = await holdWrites('activity_log_events');
        } else
          timeline.push(
            `withdrawal answered ${(await withdrawal).status} while the submission was held`,
          );
        timeline.push({ committed: await committedSubmission(observed) });

        await draftWrites.release();
        submitted = await submission;
        timeline.push(`submission answered ${submitted.status}`);
        if (activityWrites) {
          const held = await waiterOn(activityWrites.pid);
          if (!held) throw new Error('The withdrawal was not held.');
          expect(held.pid).toBe(withdrawing?.pid);
          timeline.push({ committed: await committedSubmission(observed) });
          await activityWrites.release();
          timeline.push(`withdrawal answered ${(await withdrawal).status}`);
        }
        timeline.push({ committed: await committedSubmission(observed) });
      } finally {
        await draftWrites.release();
        await activityWrites?.release();
      }

      expect(timeline).toEqual([
        'submission held after its evidence read',
        'withdrawal waits for the submission',
        { committed: [] },
        'submission answered 201',
        { committed: ['draft.submitted'] },
        'withdrawal answered 200',
        { committed: [WITHDRAWN, 'draft.submitted'] },
      ]);
      expect(rows(submitted?.body.fields)).toEqual([
        expect.objectContaining({
          key: 'totalHeadcount',
          outcome: 'accepted',
          codes: [],
        }),
      ]);
    });

    it('refuses a draft whose cited piece a withdrawal hid first, recording nothing', async () => {
      await world.fixture.grant(APPLIER, SOURCE_GRANT);
      const { caseId, piece, selectionId, model } = await applierSelection();
      const observed = { caseId, assignmentId: await sourceAssignment() };
      expect((await withdraw()).status).toBe(200);

      // The hidden piece leaves the dossier the agent read: its reading
      // snapshot no longer holds, and no draft is recorded.
      expect(await submit({ selectionId, piece, model })).toEqual({
        status: 409,
        body: expect.objectContaining({ code: 'stale_reading' }),
      });
      expect(await committedSubmission(observed)).toEqual([WITHDRAWN]);
    });
  },
);
