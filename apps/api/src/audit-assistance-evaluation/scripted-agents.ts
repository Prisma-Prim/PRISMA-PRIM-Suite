/**
 * Scripted agents: deterministic decision rules, no language model. They see
 * only what the MCP tools return. Pure functions decide the draft; the
 * procedures in `scripted-agent-runs.test-support.ts` drive the tools.
 */

export type AgentStrategy = 'naive-majority' | 'guided-categories';

export interface AgentCandidate {
  value: string;
  pieceId: string;
  category: string;
  locator: string;
  quote: string;
  origin: 'received' | 'generated';
}

export interface AgentFieldFinding {
  field: string;
  candidates: readonly AgentCandidate[];
}

export interface AgentModelField {
  key: string;
  evidence: 'cited' | 'human';
  engineField: string | null;
}

export interface AgentGuidance {
  fieldKey: string;
  preferPieceCategories: readonly string[];
}

export interface AgentCitation {
  pieceId: string;
  locator: string;
  quote: string;
}

export type ProposedDraftField =
  | {
      key: string;
      status: 'proposed';
      value: string;
      citations: AgentCitation[];
      rationale: string;
    }
  | { key: string; status: 'to_complete'; rationale: string };

const MAX_CITATIONS = 10;

/** The agent's own grouping of equal values: accents, case and spacing ignored. */
function agentKey(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('ro')
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * The most frequent candidate value, ties going to the value seen first,
 * cited by every candidate passage that carries it. Generated pieces are
 * never evidence; preferred categories, when guidance names some that carry
 * a candidate, restrict the choice to them.
 */
export function chooseCitedValue(input: {
  candidates: readonly AgentCandidate[];
  preferCategories: readonly string[];
}): { value: string; citations: AgentCitation[]; supporting: number } | null {
  const received = input.candidates.filter(
    (candidate) => candidate.origin !== 'generated',
  );
  const preferred = received.filter((candidate) =>
    input.preferCategories.includes(candidate.category),
  );
  const pool = preferred.length ? preferred : received;
  const groups = new Map<string, AgentCandidate[]>();
  for (const candidate of pool) {
    const key = agentKey(candidate.value);
    groups.set(key, [...(groups.get(key) ?? []), candidate]);
  }
  let best: AgentCandidate[] | null = null;
  for (const group of groups.values())
    if (best === null || group.length > best.length) best = group;
  const [first] = best ?? [];
  if (!best || !first) return null;
  const citations: AgentCitation[] = [];
  const seen = new Set<string>();
  for (const candidate of best) {
    const citation = {
      pieceId: candidate.pieceId,
      locator: candidate.locator,
      quote: candidate.quote,
    };
    const identity = JSON.stringify(citation);
    if (seen.has(identity) || citations.length === MAX_CITATIONS) continue;
    seen.add(identity);
    citations.push(citation);
  }
  return { value: first.value, citations, supporting: best.length };
}

/**
 * One draft for a form model: every field the model lets an agent cite is
 * either proposed from engine candidates or left to complete. Fields the
 * model leaves to a human are never filled.
 */
export function proposeDraftFields(input: {
  strategy: AgentStrategy;
  model: readonly AgentModelField[];
  findings: readonly AgentFieldFinding[];
  guidance: readonly AgentGuidance[];
}): ProposedDraftField[] {
  const fields: ProposedDraftField[] = [];
  for (const field of input.model) {
    if (field.evidence !== 'cited') continue;
    const finding =
      field.engineField === null
        ? undefined
        : input.findings.find((entry) => entry.field === field.engineField);
    const preferCategories = preferredCategories(input, field.key);
    const choice = finding
      ? chooseCitedValue({ candidates: finding.candidates, preferCategories })
      : null;
    if (choice === null) {
      fields.push({
        key: field.key,
        status: 'to_complete',
        rationale: 'No readable candidate for this field.',
      });
      continue;
    }
    fields.push({
      key: field.key,
      status: 'proposed',
      value: choice.value,
      citations: choice.citations,
      rationale: `${String(choice.supporting)} candidate passage(s) carry this value.`,
    });
  }
  return fields;
}

function preferredCategories(
  input: { strategy: AgentStrategy; guidance: readonly AgentGuidance[] },
  fieldKey: string,
): readonly string[] {
  switch (input.strategy) {
    case 'naive-majority':
      return [];
    case 'guided-categories':
      return input.guidance
        .filter((entry) => entry.fieldKey === fieldKey)
        .flatMap((entry) => entry.preferPieceCategories);
    default: {
      const unknown: never = input.strategy;
      throw new Error(`Unhandled strategy ${String(unknown)}`);
    }
  }
}
