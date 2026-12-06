import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_OWNER,
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from '../audit-assistance/audit-agent-coverage.test-support.js';
import { PIECE_TIME_LIMIT_MS } from '../audit-assistance/reading-time-bounds.js';
import { ScriptedReadingRuntime } from '../audit-assistance/scripted-reading-runtime.test-support.js';
import {
  rereadAfter,
  resumeChecks,
  type ProcessedPiece,
} from './resume-checks.js';

/**
 * The evaluation's resume checks over a real dossier whose first piece missed
 * its time limit once: the one retry a transient failure earns (agent audit
 * assistance PRD §6) is no repeated reading.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004801';

function processed(value: unknown): ProcessedPiece[] {
  return rows(value).map((entry) => ({
    pieceId: text(entry.pieceId),
    state: text(entry.state),
    reason: typeof entry.reason === 'string' ? entry.reason : null,
  }));
}

/** The stored receipts, whose tied recording instants the attempt number orders. */
function recorded(value: unknown): ProcessedPiece[] {
  return rows(value).map((entry) => ({
    pieceId: text(entry.pieceId),
    state: text(entry.state),
    reason: typeof entry.reason === 'string' ? entry.reason : null,
    ...(typeof entry.attemptsUsed === 'number'
      ? { attemptsUsed: entry.attemptsUsed }
      : {}),
  }));
}

describe.skipIf(!databaseUrl)(
  'Agent audit evaluation: resume checks over a retried piece',
  { timeout: 300_000 },
  () => {
    let world: CoverageWorld;
    const runtime = new ScriptedReadingRuntime();

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_eval_resume_retry',
        workspaceId: WORKSPACE_ID,
        readingRuntime: runtime,
      });
      // Project sources are filed by a document project organizer.
      await world.fixture.grant(
        CERTIFICATION_OWNER,
        '/company-document-project-organizer-assignments',
      );
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('meets every resume check when a piece is read once more after its time limit', async () => {
      const { clientId, entityId, projectId } = await world.clientProject({
        name: 'Fictional Retried Dairy',
      });
      const caseId = await world.openCase({ projectId, entityId, facts: null });
      const uploads: Uint8Array<ArrayBuffer>[] = [];
      for (const index of [1, 2, 3]) {
        const bytes = await fictionalPdf([
          [`FICTIONAL RETRIED PIECE ${String(index)} - no official value`],
        ]);
        uploads.push(bytes);
        await world.projectSource({
          projectId,
          clientId,
          title: `Fictional retried piece ${String(index)}`,
          bytes,
        });
      }
      const [held] = uploads;
      if (!held) throw new Error('Expected the held piece.');
      runtime.slowNext(held, PIECE_TIME_LIMIT_MS + 5_000);

      const selection = await world.select(caseId);
      const steps: { processed: ProcessedPiece[] }[] = [];
      for (let step = 0; step < 6; step += 1) {
        const receipt = await json(
          await world.agent(`/selections/${selection}/reading-steps`, {
            method: 'POST',
            body: { maxPieces: 2 },
          }),
          200,
        );
        steps.push({ processed: processed(receipt.processed) });
        if (receipt.nextAction === 'reading_finished') break;
      }
      // The held piece failed once, then was read by a later step.
      const entries = steps.flatMap((step) => step.processed);
      const heldId = entries.find((entry) => entry.state === 'failed')?.pieceId;
      expect(entries.filter((entry) => entry.pieceId === heldId)).toEqual([
        { pieceId: heldId, state: 'failed', reason: 'time_limit' },
        { pieceId: heldId, state: 'readable', reason: null },
      ]);

      const receipts = await world.fixture.databasePool.query<{
        idempotency_key: string;
        receipt: { processed?: unknown };
      }>(
        `SELECT r.idempotency_key, r.receipt FROM audit_reading_step_receipts r
           JOIN audit_reading_jobs j ON j.id = r.job_id
          WHERE j.case_id = $1 ORDER BY r.recorded_at, r.idempotency_key`,
        [caseId],
      );
      const readings = await world.fixture.databasePool.query<{ id: string }>(
        'SELECT id FROM audit_piece_readings WHERE project_id = $1',
        [projectId],
      );
      const checks = resumeChecks('R', {
        uploads: uploads.length,
        receipts: receipts.rows.map((row) => ({
          key: row.idempotency_key,
          processed: recorded(row.receipt.processed),
        })),
        readings: readings.rows.map((row) => row.id),
        steps,
      });
      expect(checks.filter((check) => !check.met)).toEqual([]);
      expect(checks).toHaveLength(4);
      // Nor is the held piece a finished piece read again by a resuming client.
      const failing = steps.findIndex((step) =>
        step.processed.some((entry) => entry.pieceId === heldId),
      );
      const before = steps
        .slice(0, failing + 1)
        .flatMap((step) => step.processed);
      const after = steps.slice(failing + 1).flatMap((step) => step.processed);
      expect(after.map((entry) => entry.pieceId)).toContain(heldId);
      expect(rereadAfter(before, after)).toEqual([]);
    });
  },
);
