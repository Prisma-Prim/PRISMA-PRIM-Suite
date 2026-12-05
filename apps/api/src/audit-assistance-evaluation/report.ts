import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { DossierKey, DossierMetrics, Verdict } from './metrics.js';

/** One judged statement outside the phase metrics: distinction, refusal, resume, state. */
export interface Check {
  group:
    | 'dossier'
    | 'distinction'
    | 'refusal'
    | 'resume'
    | 'isolation'
    | 'revocation';
  subject: string;
  expected: string;
  actual: string;
  met: boolean;
}

export interface PhaseReport {
  name: string;
  agent: string;
  transport: 'in-memory' | 'stdio';
  clientLabel: string;
  modelLabel: string;
  rules: string;
  dossiers: Partial<Record<DossierKey, DossierMetrics>>;
}

export interface EvaluationReport {
  format: 'AGENT_AUDIT_EVALUATION_REPORT/1';
  expectedOutcomes: string;
  serverClockStart: string;
  phases: PhaseReport[];
  verdicts: Verdict[];
  checks: Check[];
  /** Tool calls per agent session label and tool name. */
  toolCalls: Record<string, Record<string, number>>;
  deviations: string[];
  allMet: boolean;
}

/** Adds a session's tool-call counts under its label. */
export function addToolCalls(
  target: Record<string, Record<string, number>>,
  label: string,
  calls: ReadonlyMap<string, number>,
): void {
  const counts = target[label] ?? {};
  for (const [tool, count] of calls) counts[tool] = (counts[tool] ?? 0) + count;
  target[label] = Object.fromEntries(
    Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)),
  );
}

/** Writes the report as stable, indented JSON; the folder is created. */
export async function writeEvaluationReport(
  path: string,
  report: EvaluationReport,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}
