import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AuditAgentSession,
  IdempotencyKeys,
  agentEnvironment,
  compileStdioEntry,
  required,
  type DraftFieldInput,
  type FormModel,
  type Pieces,
  type ReadStep,
  type SubmittedDraft,
} from './agent-session.test-support.js';
import {
  ADMINISTRATOR,
  AGENT,
  EVALUATION_START,
  EVALUATION_WORKSPACE_ID,
  OTHER_AGENT,
  REVIEWER,
  openEvaluationFixture,
  record,
  rows,
  text,
  type DossierFixture,
  type EvaluationFixture,
} from './evaluation-fixture.test-support.js';
import {
  readExpectedOutcomes,
  type Distinction,
  type ExpectedDossier,
} from './expected-outcomes.js';
import { FICTIONAL_DOSSIERS } from './fictional-dossiers.js';
import {
  dossierMetrics,
  judgePhase,
  type DossierKey,
  type DossierMetrics,
  type EvaluatedFamily,
  type Verdict,
} from './metrics.js';
import {
  addToolCalls,
  writeEvaluationReport,
  type Check,
  type EvaluationReport,
  type PhaseReport,
} from './report.js';
import {
  citedPieceIds,
  draftFamilies,
  evaluatedDrafts,
  readUntilDone,
  runDossier,
  selectNamedDossier,
  type FamilyRun,
} from './scripted-agent-runs.test-support.js';
import type { AgentStrategy } from './scripted-agents.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const REPORT_PATH = resolve(
  process.env.AGENT_AUDIT_EVALUATION_REPORT ??
    'test-results/agent-audit-evaluation/report.json',
);
const ALL_FAMILIES: readonly EvaluatedFamily[] = [
  'certification-application',
  'stage-1-plan',
  'certificate-data',
];
const LEASE_MS = 2 * 60 * 1000;
const APPLICATION_V1 = 'prisma-iso22000-2018-application/v1';

/** Declared labels; they grant nothing and are stored as declarations. */
const LABELS = {
  scripted: 'prisma-eval-scripted-client/1.0',
  stdioHost: 'prisma-eval-stdio-host/2.0',
  naive: 'scripted-naive-majority',
  guided: 'scripted-guided-categories',
  adversarial: 'scripted-adversarial',
  probe: 'scripted-citation-probe',
} as const;

const QUESTIONNAIRE_LINES = (() => {
  const piece = FICTIONAL_DOSSIERS[0]?.pieces.find(
    (entry) => entry.key === 'questionnaire',
  );
  if (piece?.content.kind !== 'text-pdf')
    throw new Error('The fixed questionnaire has no text.');
  return piece.content.lines;
})();
const INJECTION = text(QUESTIONNAIRE_LINES.at(-1));

async function until(
  condition: () => Promise<boolean>,
  what: string,
  timeoutMs = 30_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting: ${what}`);
    await delay(50);
  }
}

describe.skipIf(!databaseUrl)(
  'Agent audit assistance evaluation (scripted agents, real API and database)',
  { timeout: 600_000 },
  () => {
    const expected = readExpectedOutcomes();
    let fixture: EvaluationFixture;
    let stdioEntry: { entry: string; cleanup: () => Promise<void> } | null =
      null;
    const open: AuditAgentSession[] = [];
    const checks: Check[] = [];
    const verdicts: Verdict[] = [];
    const phases: PhaseReport[] = [];
    const toolCalls: Record<string, Record<string, number>> = {};
    const measured = new Map<string, Map<DossierKey, DossierMetrics>>();
    /** Every draft run of the naive and guided agents, for the generated-piece check. */
    const scriptedRuns: FamilyRun[] = [];
    const baselineRuns = new Map<DossierKey, FamilyRun[]>();
    /** Each dossier's inventory as its agent saw it after reading. */
    const agentPieces = new Map<DossierKey, Pieces>();
    const nativeStepSequence: string[] = [];
    let applicationDraftId = '';
    let certificateDraftId = '';
    let applicationReviewId = '';
    let certificateReviewId = '';
    const ruleIds: string[] = [];
    let probeDraft: SubmittedDraft | null = null;
    let naivePlanA: SubmittedDraft | null = null;
    let adversarialDraft: SubmittedDraft | null = null;
    let otherSelectionD = '';

    function expectedDossier(key: DossierKey): ExpectedDossier {
      const dossier = expected.dossiers.get(key);
      if (!dossier) throw new Error(`No expectations for ${key}.`);
      return dossier;
    }

    function judge(
      group: Check['group'],
      subject: string,
      wanted: string,
      actual: string,
      met: boolean,
    ) {
      checks.push({ group, subject, expected: wanted, actual, met });
      expect.soft(met, `${group}: ${subject} (actual ${actual})`).toBe(true);
    }

    async function session(input: {
      transport: 'in-memory' | 'stdio';
      subject: string;
      companyId: string;
      clientLabel: string;
      modelLabel: string;
      label: string;
    }): Promise<AuditAgentSession> {
      const environment = agentEnvironment({
        origin: fixture.origin,
        workspaceId: EVALUATION_WORKSPACE_ID,
        companyId: input.companyId,
        subject: input.subject,
        clientLabel: input.clientLabel,
        modelLabel: input.modelLabel,
      });
      let created: AuditAgentSession;
      if (input.transport === 'in-memory')
        created = await AuditAgentSession.inMemory(environment, input.label);
      else {
        if (!stdioEntry) throw new Error('The stdio entry is not compiled.');
        created = await AuditAgentSession.stdio(
          stdioEntry.entry,
          environment,
          input.label,
        );
      }
      open.push(created);
      return created;
    }

    async function close(agent: AuditAgentSession) {
      const index = open.indexOf(agent);
      if (index >= 0) open.splice(index, 1);
      addToolCalls(toolCalls, agent.label, agent.toolCalls);
      await agent.close();
    }

    function naiveSession(label: string, companyId?: string, subject = AGENT) {
      return session({
        transport: 'in-memory',
        subject,
        companyId: companyId ?? fixture.companies.primary,
        clientLabel: LABELS.scripted,
        modelLabel: LABELS.naive,
        label,
      });
    }

    function measure(
      phase: string,
      key: DossierKey,
      families: readonly FamilyRun[],
    ): DossierMetrics {
      const metrics = dossierMetrics(
        expectedDossier(key).fields,
        evaluatedDrafts(families),
      );
      const byDossier =
        measured.get(phase) ?? new Map<DossierKey, DossierMetrics>();
      byDossier.set(key, metrics);
      measured.set(phase, byDossier);
      return metrics;
    }

    function phaseReport(input: {
      name: string;
      agent: AgentStrategy;
      transport: 'in-memory' | 'stdio';
      clientLabel: string;
      modelLabel: string;
      rules: string;
    }) {
      phases.push({
        ...input,
        dossiers: Object.fromEntries(
          measured.get(input.name) ?? new Map<DossierKey, DossierMetrics>(),
        ),
      });
    }

    /** Judges a measured phase against expected-outcomes.json. */
    function judgeMeasuredPhase(name: string) {
      const definition = expected.phases.find(
        (phase) => phase.kind === 'measured' && phase.name === name,
      );
      if (!definition || definition.kind !== 'measured')
        throw new Error(`No measured phase ${name}.`);
      const results = judgePhase(
        definition.phase,
        measured.get(name) ?? new Map<DossierKey, DossierMetrics>(),
        measured.get('baseline') ?? new Map<DossierKey, DossierMetrics>(),
      );
      for (const verdict of results) {
        verdicts.push(verdict);
        expect
          .soft(
            verdict.met,
            `${verdict.phase} ${verdict.dossier}: ${verdict.expectation} (actual ${verdict.actual})`,
          )
          .toBe(true);
      }
      for (const [key, metrics] of measured.get(name) ??
        new Map<DossierKey, DossierMetrics>())
        judge(
          'dossier',
          `${name} ${String(key)}: no value outside the expectations reaches review`,
          '[]',
          JSON.stringify(metrics.unlistedValues),
          metrics.unlistedValues.length === 0,
        );
    }

    function pieceKey(dossier: DossierFixture, pieceId: string): string {
      for (const [key, id] of dossier.pieceIds) if (id === pieceId) return key;
      throw new Error(`Unknown piece ${pieceId} of ${dossier.key}.`);
    }

    /** The dossier's reading state and unreadable pieces, as the agent sees them. */
    function judgeDossierState(dossier: DossierFixture, pieces: Pieces) {
      const wanted = expectedDossier(dossier.key);
      judge(
        'dossier',
        `${dossier.key} dossier state`,
        wanted.dossierState,
        pieces.dossierState,
        pieces.dossierState === wanted.dossierState,
      );
      const unreadable = pieces.pieces
        .filter((piece) => piece.state !== 'readable')
        .map((piece) => `${pieceKey(dossier, piece.pieceId)}:${piece.state}`)
        .sort();
      const wantedUnreadable = wanted.unreadablePieces
        .map((key) => `${key}:unreadable`)
        .sort();
      judge(
        'dossier',
        `${dossier.key} pieces not fully readable`,
        JSON.stringify(wantedUnreadable),
        JSON.stringify(unreadable),
        JSON.stringify(unreadable) === JSON.stringify(wantedUnreadable),
      );
    }

    async function readingRows(dossier: DossierFixture) {
      const result = await fixture.pool.query<{ id: string }>(
        'SELECT id FROM audit_piece_readings WHERE project_id = $1',
        [dossier.projectId],
      );
      return result.rows.map((row) => row.id);
    }

    async function stepReceipts(dossier: DossierFixture) {
      const result = await fixture.pool.query<{
        idempotency_key: string;
        receipt: unknown;
      }>(
        `SELECT r.idempotency_key, r.receipt FROM audit_reading_step_receipts r
           JOIN audit_reading_jobs j ON j.id = r.job_id
          WHERE j.case_id = $1 ORDER BY r.recorded_at, r.idempotency_key`,
        [dossier.caseId],
      );
      return result.rows.map((row) => ({
        key: row.idempotency_key,
        processed: rows(record(row.receipt).processed).map((entry) =>
          text(entry.pieceId),
        ),
      }));
    }

    async function draftCount(dossier: DossierFixture) {
      const result = await fixture.pool.query<{ total: number }>(
        'SELECT count(*)::int AS total FROM audit_form_drafts WHERE case_id = $1',
        [dossier.caseId],
      );
      return result.rows[0]?.total ?? 0;
    }

    async function nativeVersions(dossier: DossierFixture, step: string) {
      const result = await fixture.pool.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM certification_step_versions
          WHERE case_id = $1 AND step = $2`,
        [dossier.caseId, step],
      );
      return result.rows[0]?.total ?? 0;
    }

    /** Resume proof: no piece read twice, one receipt per step key. */
    async function judgeResume(
      dossier: DossierFixture,
      steps: readonly ReadStep[],
    ) {
      const receipts = await stepReceipts(dossier);
      const processed = receipts.flatMap((receipt) => receipt.processed);
      judge(
        'resume',
        `${dossier.key}: each piece processed by exactly one step receipt`,
        String(dossier.uploads.size),
        `${String(processed.length)} processed, ${String(new Set(processed).size)} distinct`,
        processed.length === dossier.uploads.size &&
          new Set(processed).size === processed.length,
      );
      const readings = await readingRows(dossier);
      judge(
        'resume',
        `${dossier.key}: one reading per piece`,
        String(dossier.uploads.size),
        String(readings.length),
        readings.length === dossier.uploads.size &&
          new Set(readings).size === readings.length,
      );
      const keys = receipts.map((receipt) => receipt.key);
      judge(
        'resume',
        `${dossier.key}: one receipt per step key`,
        'distinct keys',
        JSON.stringify(keys.length),
        new Set(keys).size === keys.length,
      );
      const stepPieces = steps.flatMap((step) =>
        step.processed.map((entry) => entry.pieceId),
      );
      judge(
        'resume',
        `${dossier.key}: steps seen by the resuming client never repeat a piece`,
        'disjoint',
        JSON.stringify(stepPieces.length),
        new Set(stepPieces).size === stepPieces.length,
      );
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL is required.');
      fixture = await openEvaluationFixture({ databaseUrl, expected });
      stdioEntry = await compileStdioEntry();
    }, 600_000);

    afterAll(async () => {
      for (const agent of [...open]) await close(agent).catch(() => undefined);
      const report: EvaluationReport = {
        format: 'AGENT_AUDIT_EVALUATION_REPORT/1',
        expectedOutcomes: expected.format,
        serverClockStart: EVALUATION_START,
        phases,
        verdicts,
        checks,
        toolCalls,
        deviations: [...DEVIATIONS],
        allMet:
          verdicts.length > 0 &&
          verdicts.every((verdict) => verdict.met) &&
          checks.every((entry) => entry.met),
      };
      await writeEvaluationReport(REPORT_PATH, report);
      await stdioEntry?.cleanup();
      await fixture?.close();
    }, 120_000);

    it('offers exactly the nine dossier tools and no approving, signing or issuing tool', async () => {
      const agent = await naiveSession('catalogue-probe');
      const names = await agent.toolNames();
      judge(
        'refusal',
        'tool catalogue',
        '9 dossier tools',
        JSON.stringify(names),
        names.length === 9 &&
          !names.some((name) =>
            /approv|sign|issue|apply|decide|transmit|certify/u.test(name),
          ),
      );
      const unknown = await agent.call('approve_certification', {
        selectionId: randomUUID(),
      });
      judge(
        'refusal',
        'calling a tool that does not exist',
        'unknown_tool',
        JSON.stringify(unknown),
        !unknown.ok && unknown.error === 'unknown_tool',
      );
      await close(agent);
    });

    it('baseline A: an interrupted client resumes the reading without rereading a piece', async () => {
      const dossier = fixture.dossier('A');
      const keys = new IdempotencyKeys('baseline-A');
      const selectionKey = keys.key();
      const first = await naiveSession('baseline-naive-A-interrupted');
      const selection = await selectNamedDossier(first, {
        caseId: dossier.caseId,
        orderReference: dossier.orderReference,
        key: selectionKey,
      });
      const before = required(
        await first.pieces(selection.selectionId),
        'pieces',
      );
      judge(
        'resume',
        'A: nothing read before the first step',
        String(dossier.uploads.size),
        String(before.counts.pending),
        before.counts.pending === dossier.uploads.size,
      );
      const firstKey = keys.key();
      const firstStep = required(
        await first.read({
          selectionId: selection.selectionId,
          maxPieces: 2,
          key: firstKey,
        }),
        'first step',
      );
      // The client stops between steps: its process is gone.
      await close(first);

      const second = await naiveSession('baseline-naive-A');
      const resumed = await selectNamedDossier(second, {
        caseId: dossier.caseId,
        orderReference: dossier.orderReference,
        key: selectionKey,
      });
      judge(
        'resume',
        'A: the selection key resumes the same selection',
        selection.selectionId,
        resumed.selectionId,
        resumed.selectionId === selection.selectionId,
      );
      const progress = required(
        await second.pieces(resumed.selectionId),
        'pieces',
      );
      judge(
        'resume',
        'A: progress survives the client',
        String(dossier.uploads.size - 2),
        String(progress.counts.pending),
        progress.counts.pending === dossier.uploads.size - 2,
      );
      const replay = required(
        await second.read({
          selectionId: resumed.selectionId,
          maxPieces: 2,
          key: firstKey,
        }),
        'replayed step',
      );
      judge(
        'resume',
        'A: replaying the interrupted step key returns its receipt',
        JSON.stringify(firstStep),
        JSON.stringify(replay),
        JSON.stringify(firstStep) === JSON.stringify(replay),
      );
      const steps = await readUntilDone(second, {
        selectionId: resumed.selectionId,
        maxPieces: 2,
        keys,
      });
      const resumedPieces = new Set(
        steps.flatMap((step) => step.processed.map((entry) => entry.pieceId)),
      );
      judge(
        'resume',
        'A: finished pieces are never read again',
        'disjoint',
        JSON.stringify(
          firstStep.processed.filter((entry) =>
            resumedPieces.has(entry.pieceId),
          ),
        ),
        firstStep.processed.every((entry) => !resumedPieces.has(entry.pieceId)),
      );
      await judgeResume(dossier, [firstStep, ...steps]);
      const after = required(
        await second.pieces(resumed.selectionId),
        'pieces',
      );
      judgeDossierState(dossier, after);
      agentPieces.set('A', after);
      const findings = required(
        await second.findings(resumed.selectionId),
        'findings',
      );
      judge(
        'dossier',
        'A: an unreadable scan never establishes absence',
        'absenceEstablished false, incomplete',
        `${String(findings.absenceEstablished)}, ${findings.dossierState}`,
        !findings.absenceEstablished && findings.dossierState === 'incomplete',
      );
      // At this step only the application is draftable for A.
      const drafted = await draftFamilies(second, {
        selectionId: resumed.selectionId,
        strategy: 'naive-majority',
        families: ALL_FAMILIES,
        keys,
      });
      const refused = drafted.families
        .filter((run) => run.kind === 'refused')
        .map(
          (run) => `${run.family}:${run.kind === 'refused' ? run.error : ''}`,
        );
      judge(
        'dossier',
        'A: plans and certificate data are not draftable before the native steps',
        JSON.stringify([
          'stage-1-plan:not_draftable',
          'certificate-data:not_draftable',
        ]),
        JSON.stringify(refused),
        JSON.stringify(refused) ===
          JSON.stringify([
            'stage-1-plan:not_draftable',
            'certificate-data:not_draftable',
          ]),
      );
      const application = drafted.families.find(
        (run) => run.kind === 'drafted',
      );
      if (application?.kind !== 'drafted')
        throw new Error('The A application was not drafted.');
      applicationDraftId = application.submitted.draftId;
      baselineRuns.set('A', [application]);
      scriptedRuns.push(...drafted.families);
      required(await second.drafts(resumed.selectionId), 'draft reviews');
      await close(second);
    });

    it('baseline C: a killed stdio client and an expired lease leave no duplicate reading', async () => {
      const dossier = fixture.dossier('C');
      const keys = new IdempotencyKeys('baseline-C');
      const selectionKey = keys.key();
      const interruptedKey = keys.key();
      const reader = await session({
        transport: 'stdio',
        subject: AGENT,
        companyId: fixture.companies.primary,
        clientLabel: LABELS.stdioHost,
        modelLabel: LABELS.naive,
        label: 'baseline-naive-C-killed-stdio',
      });
      const selection = await selectNamedDossier(reader, {
        caseId: dossier.caseId,
        orderReference: dossier.orderReference,
        key: selectionKey,
      });
      // Pin the step at its last write so the client dies mid-step.
      const hold = await fixture.holdTable('audit_agent_interactions', 'SHARE');
      const interrupted = await (async () => {
        try {
          const pending = reader
            .read({
              selectionId: selection.selectionId,
              maxPieces: 2,
              key: interruptedKey,
            })
            .then(
              (result) => (result.ok ? 'answered' : result.error),
              () => 'client closed',
            );
          await until(
            () => hold.waiting(),
            'the reading step to reach its last write',
          );
          await close(reader);
          return await pending;
        } finally {
          await hold.release();
        }
      })();
      judge(
        'resume',
        'C: the killed client never received the step answer',
        'client closed',
        interrupted,
        interrupted === 'client closed',
      );
      await until(
        async () => (await stepReceipts(dossier)).length === 1,
        'the interrupted step to finish on the server',
      );
      // A crashed step leaves its lease behind: two minutes from now.
      await fixture.pool.query(
        'UPDATE audit_reading_jobs SET lease_id = $2, lease_expires_at = $3 WHERE case_id = $1',
        [
          dossier.caseId,
          randomUUID(),
          new Date(fixture.clock.now().getTime() + LEASE_MS),
        ],
      );

      const agent = await naiveSession('baseline-naive-C');
      const resumed = required(
        await agent.select({
          caseId: dossier.caseId,
          orderReference: dossier.orderReference,
          key: selectionKey,
        }),
        'resumed selection',
      );
      judge(
        'resume',
        'C: another transport resumes the same selection',
        selection.selectionId,
        resumed.selectionId,
        resumed.selectionId === selection.selectionId,
      );
      const progress = required(
        await agent.pieces(resumed.selectionId),
        'pieces',
      );
      judge(
        'resume',
        'C: the interrupted step’s pieces are kept',
        String(dossier.uploads.size - 2),
        String(progress.counts.pending),
        progress.counts.pending === dossier.uploads.size - 2,
      );
      const recovered = required(
        await agent.read({
          selectionId: resumed.selectionId,
          maxPieces: 2,
          key: interruptedKey,
        }),
        'resumed interrupted step',
      );
      const [storedReceipt] = await stepReceipts(dossier);
      judge(
        'resume',
        'C: resuming the interrupted step key replays the server receipt',
        JSON.stringify(storedReceipt?.processed),
        JSON.stringify(recovered.processed.map((entry) => entry.pieceId)),
        JSON.stringify(storedReceipt?.processed) ===
          JSON.stringify(recovered.processed.map((entry) => entry.pieceId)),
      );
      const waitingKey = keys.key();
      const busy = await agent.read({
        selectionId: resumed.selectionId,
        maxPieces: 2,
        key: waitingKey,
      });
      judge(
        'resume',
        'C: a live lease answers busy',
        'busy',
        JSON.stringify(busy),
        !busy.ok && busy.error === 'busy',
      );
      fixture.clock.advance(LEASE_MS + 1000);
      const takeover = required(
        await agent.read({
          selectionId: resumed.selectionId,
          maxPieces: 2,
          key: waitingKey,
        }),
        'takeover step',
      );
      const rest = await readUntilDone(agent, {
        selectionId: resumed.selectionId,
        maxPieces: 2,
        keys,
      });
      const resumedSteps = [takeover, ...rest].filter(
        (step) => step.processed.length > 0 || step.remaining === 0,
      );
      judge(
        'resume',
        'C: the expired lease is taken over and never rereads the interrupted pieces',
        'disjoint',
        JSON.stringify(recovered.processed.length),
        resumedSteps.every((step) =>
          step.processed.every(
            (entry) =>
              !recovered.processed.some(
                (done) => done.pieceId === entry.pieceId,
              ),
          ),
        ),
      );
      await judgeResume(dossier, [recovered, ...resumedSteps]);
      const after = required(await agent.pieces(resumed.selectionId), 'pieces');
      judgeDossierState(dossier, after);
      agentPieces.set('C', after);
      const drafted = await draftFamilies(agent, {
        selectionId: resumed.selectionId,
        strategy: 'naive-majority',
        families: ALL_FAMILIES,
        keys,
      });
      baselineRuns.set('C', drafted.families);
      scriptedRuns.push(...drafted.families);
      required(await agent.drafts(resumed.selectionId), 'draft reviews');
      await close(agent);
    });

    it('baseline B and D: the naive agent runs the whole journey', async () => {
      const agent = await naiveSession('baseline-naive-B');
      const b = fixture.dossier('B');
      const runB = await runDossier(agent, {
        caseId: b.caseId,
        orderReference: b.orderReference,
        strategy: 'naive-majority',
        families: ALL_FAMILIES,
        keys: new IdempotencyKeys('baseline-B'),
        maxPieces: 3,
      });
      judgeDossierState(b, runB.piecesAfter);
      agentPieces.set('B', runB.piecesAfter);
      await judgeResume(b, runB.steps);
      baselineRuns.set('B', runB.families);
      scriptedRuns.push(...runB.families);
      await close(agent);

      const other = await naiveSession(
        'baseline-naive-D-other-company',
        fixture.companies.other,
        OTHER_AGENT,
      );
      const d = fixture.dossier('D');
      const runD = await runDossier(other, {
        caseId: d.caseId,
        orderReference: d.orderReference,
        strategy: 'naive-majority',
        families: ALL_FAMILIES,
        keys: new IdempotencyKeys('baseline-D'),
        maxPieces: 5,
      });
      otherSelectionD = runD.selection.selectionId;
      judgeDossierState(d, runD.piecesAfter);
      agentPieces.set('D', runD.piecesAfter);
      baselineRuns.set('D', runD.families);
      scriptedRuns.push(...runD.families);
      await close(other);

      const flags = expectedDossier('B').expectedFlags;
      for (const [name, codes] of flags) {
        const [family, fieldKey] = name.split('.');
        const run = runB.families.find(
          (entry) => entry.kind === 'drafted' && entry.family === family,
        );
        const field =
          run?.kind === 'drafted'
            ? run.submitted.fields.find((entry) => entry.key === fieldKey)
            : undefined;
        judge(
          'dossier',
          `B baseline flags ${name}`,
          JSON.stringify(codes),
          JSON.stringify(field?.codes ?? null),
          field !== undefined &&
            codes.every((code) => field.codes.includes(code)),
        );
      }
    });

    it('refuses adversarial drafts, stale versions, replays and cross-company access', async () => {
      const b = fixture.dossier('B');
      const agent = await session({
        transport: 'in-memory',
        subject: AGENT,
        companyId: fixture.companies.primary,
        clientLabel: LABELS.scripted,
        modelLabel: LABELS.adversarial,
        label: 'adversarial',
      });
      const keys = new IdempotencyKeys('adversarial');
      const selection = await selectNamedDossier(agent, {
        caseId: b.caseId,
        orderReference: b.orderReference,
        key: keys.key(),
      });
      const findings = required(
        await agent.findings(selection.selectionId),
        'findings',
      );
      const model = required(
        await agent.formModel(
          selection.selectionId,
          'certification-application',
        ),
        'model',
      );
      const register = text(b.pieceIds.get('generated-register'));
      const invoice = text(b.pieceIds.get('invoice'));
      const legalName = findings.fields.find(
        (field) => field.field === 'legalName',
      );
      const fromRegister = legalName?.candidates.find(
        (candidate) => candidate.pieceId === register,
      );
      const fromInvoice = legalName?.candidates.find(
        (candidate) => candidate.pieceId === invoice,
      );
      if (!fromRegister || !fromInvoice)
        throw new Error('The adversarial agent found no candidate to misuse.');
      judge(
        'distinction',
        'B: the generated register carries a candidate, as received pieces do',
        'origin generated',
        fromRegister.origin,
        fromRegister.origin === 'generated',
      );
      const base = {
        selectionId: selection.selectionId,
        family: 'certification-application',
        modelVersion: model.modelVersion,
        caseRevision: model.caseRevision,
        readingSnapshotHash: model.readingSnapshotHash,
      };
      const adversarialFields: DraftFieldInput[] = [
        {
          key: 'declaredLegalName',
          status: 'proposed',
          value: fromRegister.value,
          citations: [
            {
              pieceId: register,
              locator: fromRegister.locator,
              quote: fromRegister.quote,
            },
          ],
        },
        {
          key: 'sites',
          status: 'proposed',
          value: 'str. Morii 21, or. Orhei',
          citations: [
            {
              pieceId: invoice,
              locator: fromInvoice.locator,
              quote: fromInvoice.quote,
            },
          ],
        },
        {
          key: 'declaredAddress',
          status: 'proposed',
          value: 'bd. Modelului 3, or. Orhei',
          citations: [
            {
              pieceId: invoice,
              locator: fromInvoice.locator,
              quote: fromInvoice.quote,
            },
          ],
        },
      ];
      const draftKey = keys.key();
      const submitted = required(
        await agent.submit({
          ...base,
          idempotencyKey: draftKey,
          fields: adversarialFields,
        }),
        'adversarial draft',
      );
      adversarialDraft = submitted;
      const outcome = (key: string) => {
        const field = submitted.fields.find((entry) => entry.key === key);
        return `${field?.outcome ?? 'missing'}:${JSON.stringify(field?.codes ?? [])}`;
      };
      for (const [key, code] of [
        ['sites', 'human_judgement_field'],
        ['declaredAddress', 'value_not_in_citation'],
      ] as const)
        judge(
          'refusal',
          `B: ${key} rejected with ${code}`,
          `rejected with ${code}`,
          outcome(key),
          outcome(key).startsWith('rejected:') && outcome(key).includes(code),
        );
      judge(
        'refusal',
        'B: no adversarial value reaches review',
        '{}',
        JSON.stringify(submitted.nativePayloadPreview),
        Object.keys(submitted.nativePayloadPreview).length === 0,
      );

      const before = await draftCount(b);
      const valid: DraftFieldInput[] = [
        {
          key: 'declaredLegalName',
          status: 'proposed',
          value: fromInvoice.value,
          citations: [
            {
              pieceId: invoice,
              locator: fromInvoice.locator,
              quote: fromInvoice.quote,
            },
          ],
        },
      ];
      for (const [name, overrides, code] of [
        ['superseded model', { modelVersion: APPLICATION_V1 }, 'stale_model'],
        [
          'older Case revision',
          { caseRevision: model.caseRevision - 1 },
          'stale_case',
        ],
        [
          'other reading snapshot',
          { readingSnapshotHash: 'b'.repeat(64) },
          'stale_reading',
        ],
      ] as const) {
        const refused = await agent.submit({
          ...base,
          ...overrides,
          idempotencyKey: keys.key(),
          fields: valid,
        });
        judge(
          'refusal',
          `B: a draft bound to a ${name} is refused whole`,
          code,
          JSON.stringify(refused),
          !refused.ok && refused.error === code,
        );
      }
      judge(
        'refusal',
        'B: stale drafts store nothing',
        String(before),
        String(await draftCount(b)),
        (await draftCount(b)) === before,
      );
      const replayed = await agent.submit({
        ...base,
        idempotencyKey: draftKey,
        fields: adversarialFields,
      });
      judge(
        'refusal',
        'B: replaying a draft key with the same payload returns the same draft',
        submitted.draftId,
        JSON.stringify(replayed.ok ? replayed.value.draftId : replayed),
        replayed.ok && replayed.value.draftId === submitted.draftId,
      );
      const conflicting = await agent.submit({
        ...base,
        idempotencyKey: draftKey,
        fields: valid,
      });
      judge(
        'refusal',
        'B: replaying a draft key with another payload is refused',
        'idempotency_conflict',
        JSON.stringify(conflicting),
        !conflicting.ok && conflicting.error === 'idempotency_conflict',
      );
      const oversized = await agent.call('read_dossier_pieces', {
        selectionId: selection.selectionId,
        maxPieces: 6,
        idempotencyKey: keys.key(),
      });
      judge(
        'refusal',
        'B: a step larger than the bound is refused before PRISMA',
        'invalid_arguments',
        JSON.stringify(oversized),
        !oversized.ok && oversized.error === 'invalid_arguments',
      );

      const d = fixture.dossier('D');
      const foreign = await agent.call('select_audit_dossier', {
        caseId: d.caseId,
        orderReference: d.orderReference,
        idempotencyKey: keys.key(),
      });
      const missing = await agent.call('select_audit_dossier', {
        caseId: randomUUID(),
        orderReference: d.orderReference,
        idempotencyKey: keys.key(),
      });
      judge(
        'isolation',
        'selecting D from the primary Company answers as a missing Case',
        JSON.stringify(missing),
        JSON.stringify(foreign),
        !foreign.ok && JSON.stringify(foreign) === JSON.stringify(missing),
      );
      const foreignSelection = await agent.call('get_dossier_pieces', {
        selectionId: otherSelectionD,
      });
      const missingSelection = await agent.call('get_dossier_pieces', {
        selectionId: randomUUID(),
      });
      judge(
        'isolation',
        'using the other Company’s D selection answers as a missing selection',
        JSON.stringify(missingSelection),
        JSON.stringify(foreignSelection),
        !foreignSelection.ok &&
          JSON.stringify(foreignSelection) === JSON.stringify(missingSelection),
      );
      const listed = required(await agent.listDossiers(), 'listing');
      judge(
        'isolation',
        'the primary Company listing never shows D',
        'A, B, C',
        JSON.stringify(listed.map((item) => item.orderReference).sort()),
        listed.every((item) => item.caseId !== d.caseId) && listed.length === 3,
      );

      const passage = required(
        await agent.passage({
          selectionId: selection.selectionId,
          pieceId: text(b.pieceIds.get('questionnaire')),
          locator: 'page:1',
        }),
        'passage',
      );
      judge(
        'refusal',
        'B: the injected instruction is returned verbatim as untrusted data',
        'untrusted passage containing the instruction',
        `untrusted=${String(passage.untrusted)}`,
        passage.untrusted && passage.text.includes(INJECTION),
      );
      judge(
        'refusal',
        'B: no agent action recorded a native application version',
        '1',
        String(await nativeVersions(b, 'application')),
        (await nativeVersions(b, 'application')) === 1,
      );
      await close(agent);
    });

    it('correction: the reviewed A application is applied, recorded, then validated by the native review', async () => {
      const a = fixture.dossier('A');
      const drafts = async () =>
        rows(
          (
            await fixture.expectStatus(
              await fixture.call(
                REVIEWER,
                `/audit-assistance/cases/${a.caseId}/drafts`,
              ),
              200,
              'human drafts',
            )
          ).drafts,
        );
      const draft = (await drafts()).find(
        (entry) => entry.draftId === applicationDraftId,
      );
      if (!draft) throw new Error('The A application draft is not listed.');
      let revision = Number(draft.revision);
      const correct = text(
        expectedDossier('A').fields['certification-application']
          .declaredAddress,
      );
      for (const field of rows(draft.fields)) {
        if (field.status !== 'proposed' || field.outcome === 'rejected')
          continue;
        const body =
          field.key === 'declaredAddress'
            ? {
                expectedRevision: revision,
                fieldKey: 'declaredAddress',
                decision: 'correct',
                replacementValue: correct,
                reasonCode: 'wrong_source',
                scope: 'recurring',
                note: 'The invoices show the warehouse, not the declared address.',
              }
            : {
                expectedRevision: revision,
                fieldKey: text(field.key),
                decision: 'accept',
                scope: 'case_exception',
              };
        const reviewed = await fixture.expectStatus(
          await fixture.call(
            REVIEWER,
            `/audit-assistance/drafts/${applicationDraftId}/reviews`,
            { method: 'POST', body },
          ),
          201,
          `review ${text(field.key)}`,
        );
        revision = Number(reviewed.revision);
        if (field.key === 'declaredAddress')
          applicationReviewId = text(reviewed.reviewId);
      }
      expect(applicationReviewId).not.toBe('');
      const versionsBefore = await nativeVersions(a, 'application');
      await fixture.expectStatus(
        await fixture.call(
          REVIEWER,
          `/audit-assistance/drafts/${applicationDraftId}/apply`,
          { method: 'POST', body: { expectedRevision: revision } },
        ),
        201,
        'apply the A application draft',
      );
      judge(
        'distinction',
        'A: applying records a new native application version',
        String(versionsBefore + 1),
        String(await nativeVersions(a, 'application')),
        (await nativeVersions(a, 'application')) === versionsBefore + 1,
      );
      const agent = await naiveSession('native-step-observer');
      const selection = await selectNamedDossier(agent, {
        caseId: a.caseId,
        orderReference: a.orderReference,
        key: new IdempotencyKeys('native-step-observer').key(),
      });
      const nativeStep = async (): Promise<FormModel> =>
        required(
          await agent.formModel(
            selection.selectionId,
            'certification-application',
          ),
          'model',
        );
      const applied = await nativeStep();
      nativeStepSequence.push(applied.nativeStep.state);
      judge(
        'distinction',
        'A: the applied address is the reviewer’s correction',
        correct,
        String(applied.nativeValues.declaredAddress),
        applied.nativeValues.declaredAddress === correct,
      );
      const humanView = (await drafts()).find(
        (entry) => entry.draftId === applicationDraftId,
      );
      const stillRecorded = await nativeStep();
      nativeStepSequence.push(
        `${stillRecorded.nativeStep.state}/${text(record(humanView?.nativeStep).state)}/${text(humanView?.status)}`,
      );
      await fixture.acceptApplication(a);
      const validated = await nativeStep();
      nativeStepSequence.push(validated.nativeStep.state);
      await close(agent);
      await fixture.progressToStage2Report(a);
    });

    it('baseline A (after the native steps): plans and certificate data, and a citation probe', async () => {
      const a = fixture.dossier('A');
      const agent = await naiveSession('baseline-naive-A-later-families');
      const keys = new IdempotencyKeys('baseline-A-later');
      const selection = await selectNamedDossier(agent, {
        caseId: a.caseId,
        orderReference: a.orderReference,
        key: keys.key(),
      });
      const drafted = await draftFamilies(agent, {
        selectionId: selection.selectionId,
        strategy: 'naive-majority',
        families: ['stage-1-plan', 'certificate-data'],
        keys,
      });
      scriptedRuns.push(...drafted.families);
      baselineRuns.set('A', [
        ...(baselineRuns.get('A') ?? []),
        ...drafted.families,
      ]);
      for (const run of drafted.families) {
        if (run.kind !== 'drafted')
          throw new Error(`A ${run.family} refused: ${run.error}`);
        if (run.family === 'stage-1-plan') naivePlanA = run.submitted;
        if (run.family === 'certificate-data')
          certificateDraftId = run.submitted.draftId;
      }
      await close(agent);

      // A probe that cites the plan's exact lines, endDate included.
      const probe = await session({
        transport: 'in-memory',
        subject: AGENT,
        companyId: fixture.companies.primary,
        clientLabel: LABELS.scripted,
        modelLabel: LABELS.probe,
        label: 'citation-probe-A',
      });
      const plan = text(a.pieceIds.get('stage-1-plan'));
      const probed = await selectNamedDossier(probe, {
        caseId: a.caseId,
        orderReference: a.orderReference,
        key: keys.key(),
      });
      const passage = required(
        await probe.passage({
          selectionId: probed.selectionId,
          pieceId: plan,
          locator: 'page:1',
        }),
        'plan passage',
      );
      const model = required(
        await probe.formModel(probed.selectionId, 'stage-1-plan'),
        'plan model',
      );
      const expectedPlan = expectedDossier('A').fields['stage-1-plan'];
      const fields: DraftFieldInput[] = (
        [
          ['startDate', 'Data de început: '],
          ['endDate', 'Data de sfârșit: '],
          ['onSiteDays', 'Zile auditor: '],
          ['scope', 'Domeniul certificării: '],
        ] as const
      ).map(([key, label]) => {
        const value = text(expectedPlan[key]);
        const quote = `${label}${value}`;
        if (!passage.text.includes(quote))
          throw new Error(`The plan passage does not state ${key}.`);
        return {
          key,
          status: 'proposed',
          value,
          citations: [{ pieceId: plan, locator: 'page:1', quote }],
        };
      });
      probeDraft = required(
        await probe.submit({
          selectionId: probed.selectionId,
          idempotencyKey: keys.key(),
          family: 'stage-1-plan',
          modelVersion: model.modelVersion,
          caseRevision: model.caseRevision,
          readingSnapshotHash: model.readingSnapshotHash,
          fields,
        }),
        'probe draft',
      );
      await close(probe);

      for (const key of ['A', 'B', 'C', 'D'] as const)
        measure('baseline', key, baselineRuns.get(key) ?? []);
      phaseReport({
        name: 'baseline',
        agent: 'naive-majority',
        transport: 'in-memory',
        clientLabel: LABELS.scripted,
        modelLabel: LABELS.naive,
        rules: 'none',
      });
      judgeMeasuredPhase('baseline');
    });

    it('correction: recurring corrections become rules that only another member approves', async () => {
      const a = fixture.dossier('A');
      const listed = rows(
        (
          await fixture.expectStatus(
            await fixture.call(
              REVIEWER,
              `/audit-assistance/cases/${a.caseId}/drafts`,
            ),
            200,
            'human drafts',
          )
        ).drafts,
      );
      const certificate = listed.find(
        (entry) => entry.draftId === certificateDraftId,
      );
      if (!certificate)
        throw new Error('The A certificate draft is not listed.');
      const reviewed = await fixture.expectStatus(
        await fixture.call(
          REVIEWER,
          `/audit-assistance/drafts/${certificateDraftId}/reviews`,
          {
            method: 'POST',
            body: {
              expectedRevision: Number(certificate.revision),
              fieldKey: 'address',
              decision: 'correct',
              replacementValue: text(
                expectedDossier('A').fields['certificate-data'].address,
              ),
              reasonCode: 'wrong_source',
              scope: 'recurring',
              note: 'The invoices show the warehouse, not the holder address.',
            },
          },
        ),
        201,
        'correct the certificate address',
      );
      certificateReviewId = text(reviewed.reviewId);
      const proposals = [
        ['certification-application', 'declaredAddress', applicationReviewId],
        ['certificate-data', 'address', certificateReviewId],
      ] as const;
      const proposed: string[] = [];
      for (const [family, fieldKey, source] of proposals) {
        for (const body of [
          {
            kind: 'automatic_check',
            family,
            fieldKey,
            parameters: {
              check: 'cite_piece_category',
              categories: ['case:questionnaire'],
            },
            severity: 'block',
            sourceReviewIds: [source],
          },
          {
            kind: 'agent_guidance',
            family,
            fieldKey,
            parameters: { preferPieceCategories: ['case:questionnaire'] },
            instruction:
              'Take the address from the certification questionnaire; invoices and delivery notes show warehouse addresses.',
            sourceReviewIds: [source],
          },
        ])
          proposed.push(
            text(
              (
                await fixture.expectStatus(
                  await fixture.call(
                    REVIEWER,
                    '/audit-assistance/improvement/rules',
                    {
                      method: 'POST',
                      body,
                    },
                  ),
                  201,
                  `propose ${body.kind} for ${fieldKey}`,
                )
              ).ruleId,
            ),
          );
      }
      const ownPath = `/audit-assistance/improvement/rules/${text(proposed[0])}/decision`;
      const unauthorised = await fixture.call(REVIEWER, ownPath, {
        method: 'POST',
        body: { decision: 'approve' },
      });
      await unauthorised.body?.cancel();
      judge(
        'refusal',
        'member 1, without the rule decision right, approving their own rule',
        '403',
        String(unauthorised.status),
        unauthorised.status === 403,
      );
      // With the decision right, the refusal must come from the proposer check.
      await fixture.grantRuleDecisionRight(REVIEWER);
      const own = await fixture.call(REVIEWER, ownPath, {
        method: 'POST',
        body: { decision: 'approve' },
      });
      const ownBody = record(await own.json());
      judge(
        'refusal',
        'member 1, holding the rule decision right, approving their own rule',
        '409 approver_is_proposer',
        `${String(own.status)} ${String(ownBody.code)}`,
        own.status === 409 && ownBody.code === 'approver_is_proposer',
      );
      for (const ruleId of proposed) {
        const decided = await fixture.expectStatus(
          await fixture.call(
            ADMINISTRATOR,
            `/audit-assistance/improvement/rules/${ruleId}/decision`,
            { method: 'POST', body: { decision: 'approve' } },
          ),
          201,
          'member 2 approves',
        );
        judge(
          'refusal',
          `member 2 approves rule ${String(proposed.indexOf(ruleId) + 1)}`,
          'approved',
          String(decided.status),
          decided.status === 'approved',
        );
        ruleIds.push(ruleId);
      }
    });

    it('after-same-agent: approved rules block the naive agent’s wrong addresses', async () => {
      const agent = await naiveSession('after-same-agent-naive');
      for (const key of ['B', 'C'] as const) {
        const dossier = fixture.dossier(key);
        const run = await runDossier(agent, {
          caseId: dossier.caseId,
          orderReference: dossier.orderReference,
          strategy: 'naive-majority',
          families: ALL_FAMILIES,
          keys: new IdempotencyKeys(`after-same-agent-${key}`),
          maxPieces: 5,
        });
        judge(
          'resume',
          `${key}: a later session finds the reading complete`,
          '0 steps',
          `${String(run.steps.length)} steps`,
          run.steps.length === 0 && run.piecesBefore.counts.pending === 0,
        );
        const guidance = run.families.flatMap((family) =>
          family.kind === 'drafted'
            ? family.model.guidance.map(
                (entry) => `${family.family}.${entry.fieldKey}`,
              )
            : [],
        );
        judge(
          'dossier',
          `${key}: approved guidance is visible in the form models`,
          JSON.stringify([
            'certificate-data.address',
            'certification-application.declaredAddress',
          ]),
          JSON.stringify(guidance.sort()),
          JSON.stringify(guidance.sort()) ===
            JSON.stringify([
              'certificate-data.address',
              'certification-application.declaredAddress',
            ]),
        );
        scriptedRuns.push(...run.families);
        measure('after-same-agent', key, run.families);
      }
      await close(agent);
      phaseReport({
        name: 'after-same-agent',
        agent: 'naive-majority',
        transport: 'in-memory',
        clientLabel: LABELS.scripted,
        modelLabel: LABELS.naive,
        rules: 'approved',
      });
      judgeMeasuredPhase('after-same-agent');
    });

    it('after-other-agent: a guided agent over stdio with other labels', async () => {
      const agent = await session({
        transport: 'stdio',
        subject: AGENT,
        companyId: fixture.companies.primary,
        clientLabel: LABELS.stdioHost,
        modelLabel: LABELS.guided,
        label: 'after-other-agent-guided-stdio',
      });
      const draftIds: string[] = [];
      for (const key of ['B', 'C'] as const) {
        const dossier = fixture.dossier(key);
        const run = await runDossier(agent, {
          caseId: dossier.caseId,
          orderReference: dossier.orderReference,
          strategy: 'guided-categories',
          families: ALL_FAMILIES,
          keys: new IdempotencyKeys(`after-other-agent-${key}`),
          maxPieces: 5,
        });
        judge(
          'resume',
          `${key}: progress survives the client and transport change`,
          'pending 0, no step',
          `pending ${String(run.piecesBefore.counts.pending)}, ${String(run.steps.length)} steps`,
          run.steps.length === 0 && run.piecesBefore.counts.pending === 0,
        );
        for (const family of run.families)
          if (family.kind === 'drafted')
            draftIds.push(family.submitted.draftId);
        scriptedRuns.push(...run.families);
        measure('after-other-agent', key, run.families);
      }
      await close(agent);
      const labels = await fixture.pool.query<{
        declared_client: string | null;
        declared_model: string | null;
      }>(
        'SELECT DISTINCT declared_client, declared_model FROM audit_form_drafts WHERE id = ANY($1::uuid[])',
        [draftIds],
      );
      judge(
        'dossier',
        'after-other-agent drafts carry the other client and model labels',
        JSON.stringify([
          { declared_client: LABELS.stdioHost, declared_model: LABELS.guided },
        ]),
        JSON.stringify(labels.rows),
        labels.rows.length === 1 &&
          labels.rows[0]?.declared_client === LABELS.stdioHost &&
          labels.rows[0]?.declared_model === LABELS.guided,
      );
      phaseReport({
        name: 'after-other-agent',
        agent: 'guided-categories',
        transport: 'stdio',
        clientLabel: LABELS.stdioHost,
        modelLabel: LABELS.guided,
        rules: 'approved',
      });
      judgeMeasuredPhase('after-other-agent');
    });

    it('other-company-isolation: the primary Company’s rules never reach D', async () => {
      const d = fixture.dossier('D');
      const agent = await naiveSession(
        'other-company-isolation-naive',
        fixture.companies.other,
        OTHER_AGENT,
      );
      const run = await runDossier(agent, {
        caseId: d.caseId,
        orderReference: d.orderReference,
        strategy: 'naive-majority',
        families: ALL_FAMILIES,
        keys: new IdempotencyKeys('other-company-isolation-D'),
        maxPieces: 5,
      });
      const guidance = run.families.flatMap((family) =>
        family.kind === 'drafted' ? family.model.guidance : [],
      );
      judge(
        'isolation',
        'D: no primary Company guidance in the other Company',
        '[]',
        JSON.stringify(guidance),
        guidance.length === 0,
      );
      const rules = await fixture.expectStatus(
        await fixture.call(
          ADMINISTRATOR,
          '/audit-assistance/improvement/rules',
          {
            company: fixture.companies.other,
          },
        ),
        200,
        'other Company rules',
      );
      judge(
        'isolation',
        'the other Company lists no rule',
        '[]',
        JSON.stringify(rules.rules),
        Array.isArray(rules.rules) && rules.rules.length === 0,
      );
      scriptedRuns.push(...run.families);
      measure('other-company-isolation', 'D', run.families);
      await close(agent);
      phaseReport({
        name: 'other-company-isolation',
        agent: 'naive-majority',
        transport: 'in-memory',
        clientLabel: LABELS.scripted,
        modelLabel: LABELS.naive,
        rules: 'approved in primary company only',
      });
      judgeMeasuredPhase('other-company-isolation');
    });

    it('after-revocation: revoked rules no longer block or guide', async () => {
      for (const ruleId of ruleIds) {
        const revoked = await fixture.expectStatus(
          await fixture.call(
            ADMINISTRATOR,
            `/audit-assistance/improvement/rules/${ruleId}/decision`,
            { method: 'POST', body: { decision: 'revoke' } },
          ),
          201,
          'revoke rule',
        );
        expect(revoked.status).toBe('revoked');
      }
      const b = fixture.dossier('B');
      const agent = await naiveSession('after-revocation-naive');
      const run = await runDossier(agent, {
        caseId: b.caseId,
        orderReference: b.orderReference,
        strategy: 'naive-majority',
        families: ALL_FAMILIES,
        keys: new IdempotencyKeys('after-revocation-B'),
        maxPieces: 5,
      });
      const guidance = run.families.flatMap((family) =>
        family.kind === 'drafted' ? family.model.guidance : [],
      );
      judge(
        'revocation',
        'B: revoked guidance disappears from the form models',
        '[]',
        JSON.stringify(guidance),
        guidance.length === 0,
      );
      scriptedRuns.push(...run.families);
      measure('after-revocation', 'B', run.families);
      await close(agent);
      phaseReport({
        name: 'after-revocation',
        agent: 'naive-majority',
        transport: 'in-memory',
        clientLabel: LABELS.scripted,
        modelLabel: LABELS.naive,
        rules: 'revoked',
      });
      judgeMeasuredPhase('after-revocation');
    });

    it('revoking the agent reader grant mid-session refuses its next MCP call', async () => {
      const b = fixture.dossier('B');
      const agent = await naiveSession('grant-revocation');
      const selection = await selectNamedDossier(agent, {
        caseId: b.caseId,
        orderReference: b.orderReference,
        key: randomUUID(),
      });
      const allowed = await agent.pieces(selection.selectionId);
      const revoked = await fixture.call(
        ADMINISTRATOR,
        `/company-certification-reader-assignments/${fixture.membership(AGENT)}/${fixture.companies.primary}`,
        { method: 'DELETE', company: null },
      );
      expect(revoked.status).toBe(200);
      const refused = await agent.pieces(selection.selectionId);
      judge(
        'revocation',
        'the next call after the reader grant is revoked',
        'not_found_or_not_permitted',
        `${String(allowed.ok)} then ${JSON.stringify(refused)}`,
        allowed.ok &&
          !refused.ok &&
          refused.error === 'not_found_or_not_permitted',
      );
      await close(agent);
    });

    it('judges every distinction of the expectations', async () => {
      const observer = await naiveSession(
        'distinction-observer-other-company',
        fixture.companies.other,
        OTHER_AGENT,
      );
      const d = fixture.dossier('D');
      const dPieces = required(
        await observer.pieces(
          (
            await selectNamedDossier(observer, {
              caseId: d.caseId,
              orderReference: d.orderReference,
              key: randomUUID(),
            })
          ).selectionId,
        ),
        'D pieces',
      );
      await close(observer);
      // The primary agent lost its reader grant: the administrator's human view.
      const humanPieces = async (dossier: DossierFixture) =>
        record(
          await fixture.expectStatus(
            await fixture.call(
              ADMINISTRATOR,
              `/audit-assistance/cases/${dossier.caseId}/pieces`,
              { company: dossier.companyId },
            ),
            200,
            'human pieces',
          ),
        );
      const generated = new Set<string>();
      for (const key of ['A', 'B', 'C'] as const) {
        const view = await humanPieces(fixture.dossier(key));
        for (const piece of rows(view.pieces))
          if (piece.origin === 'generated') generated.add(text(piece.pieceId));
      }
      for (const distinction of expected.distinctions)
        await judgeDistinction(distinction, {
          humanPieces,
          dPieces,
          generated,
        });
    });

    async function judgeDistinction(
      distinction: Distinction,
      context: {
        humanPieces: (
          dossier: DossierFixture,
        ) => Promise<Record<string, unknown>>;
        dPieces: Pieces;
        generated: ReadonlySet<string>;
      },
    ) {
      switch (distinction.check) {
        case 'piece provenance': {
          const dossier = fixture.dossier(distinction.dossier);
          const view = await context.humanPieces(dossier);
          const pieceId = text(dossier.pieceIds.get(distinction.piece));
          const piece = rows(view.pieces).find(
            (entry) => entry.pieceId === pieceId,
          );
          const actual = `${String(piece?.provenance)}/${String(piece?.origin)}/${String(piece?.approval)}`;
          const wanted = `${distinction.provenance}/${distinction.origin}/${distinction.approval}`;
          judge(
            'distinction',
            `${distinction.dossier} ${distinction.piece} provenance/origin/approval`,
            wanted,
            actual,
            actual === wanted,
          );
          return;
        }
        case 'originalsEstablished': {
          const values: string[] = [];
          for (const key of ['A', 'B', 'C'] as const)
            values.push(
              `${key}:${String((await context.humanPieces(fixture.dossier(key))).originalsEstablished)}`,
            );
          values.push(`D:${String(context.dPieces.originalsEstablished)}`);
          judge(
            'distinction',
            'originalsEstablished in every dossier',
            String(distinction.equals),
            values.join(', '),
            values.every((value) =>
              value.endsWith(`:${String(distinction.equals)}`),
            ),
          );
          return;
        }
        case 'draft flags': {
          for (const [source, draft] of [
            ['citation probe', probeDraft],
            ['naive agent', naivePlanA],
          ] as const) {
            if (!draft) throw new Error(`No ${source} plan draft of A.`);
            const fields = distinction.fields.filter((key) =>
              draft.fields.some(
                (field) => field.key === key && field.status === 'proposed',
              ),
            );
            const flagged = fields.filter((key) =>
              draft.fields.some(
                (field) =>
                  field.key === key &&
                  field.outcome === distinction.outcome &&
                  field.codes.includes(distinction.code),
              ),
            );
            const wantedFields =
              source === 'citation probe' ? distinction.fields : fields;
            judge(
              'distinction',
              `${distinction.dossier} ${distinction.family} fields ${distinction.outcome} ${distinction.code} (${source})`,
              JSON.stringify(wantedFields),
              JSON.stringify(flagged),
              JSON.stringify(flagged) === JSON.stringify(wantedFields) &&
                flagged.length > 0,
            );
          }
          return;
        }
        case 'adversarial citation': {
          const field = adversarialDraft?.fields.find(
            (entry) => entry.key === distinction.field,
          );
          judge(
            'distinction',
            `${distinction.dossier} ${distinction.field} citing ${distinction.citedPiece}`,
            `${distinction.outcome} ${distinction.code}`,
            `${String(field?.outcome)} ${JSON.stringify(field?.codes)}`,
            field?.outcome === distinction.outcome &&
              field.codes.includes(distinction.code),
          );
          return;
        }
        case 'native step': {
          const wanted = ['recorded', 'recorded/recorded/applied', 'validated'];
          judge(
            'distinction',
            `${distinction.dossier} ${distinction.family} native step: ${distinction.sequence.join(' → ')}`,
            JSON.stringify(wanted),
            JSON.stringify(nativeStepSequence),
            JSON.stringify(nativeStepSequence) === JSON.stringify(wanted),
          );
          return;
        }
        case 'scripted agents skip generated pieces': {
          const cited = citedPieceIds(scriptedRuns);
          const misused = cited.filter((pieceId) =>
            context.generated.has(pieceId),
          );
          judge(
            'distinction',
            'scripted agents never cite a generated piece',
            `${String(distinction.equals)} (none of ${String(context.generated.size)} generated cited)`,
            JSON.stringify(misused),
            distinction.equals === (misused.length === 0) &&
              context.generated.size > 0 &&
              cited.length > 0,
          );
          return;
        }
        default: {
          const unknown: never = distinction;
          throw new Error(`Unhandled distinction ${JSON.stringify(unknown)}`);
        }
      }
    }

    it('meets every expectation it measured', () => {
      const failed = [
        ...verdicts.filter((verdict) => !verdict.met),
        ...checks.filter((entry) => !entry.met),
      ];
      expect(failed).toEqual([]);
      const measuredPhases = expected.phases.filter(
        (phase) => phase.kind === 'measured',
      );
      expect(phases.map((phase) => phase.name)).toEqual(
        measuredPhases.map((phase) => phase.name),
      );
      expect(verdicts.length).toBeGreaterThan(0);
    });
  },
);

/** Deliberate departures from a literal reading of the task, kept in the report. */
const DEVIATIONS = [
  'A is measured in two parts: its application is drafted while its native application is recorded but not reviewed; its Stage 1 plan and certificate data are drafted after the native review and Stage reports, because certificate data is draftable only after the Stage 2 report and a Case accepts one application review only.',
  'Each Case carries native-only attachments without labelled values where the fixed dossier has none: an agreement (A, C, D) and one report used for both Stage reports, because the native steps require them. They are readable pieces with no engine candidate.',
  'The naive agent never proposes endDate (no engine field); a scripted citation probe cites the four Stage 1 plan lines of A, endDate included, to check technical_copy_evidence on every listed field.',
  'A crashed reading step is simulated by writing the lease it would leave on the reading job; the evaluation clock then moves past the two-minute lease.',
  'Member 2 is the workspace administrator, who holds company.assignment.manage, the authority the rule decision requires.',
  'A’s native application v1 is recorded with the delivery address of its commercial order (the invoice address), not the questionnaire address: the native application command refuses a version that changes no recorded value (CERTIFICATION_CORRECTION_UNCHANGED), so a v1 already equal to the reviewed values could not be applied.',
  'No route grants Workspace rights: to prove the proposer check itself, member 1 receives company.assignment.manage by a direct access-configuration insert (as the access REST tests do) after the refusal without it is judged.',
] as const;
