import {
  required,
  type AuditAgentSession,
  type DraftFieldInput,
  type Findings,
  type FormModel,
  type IdempotencyKeys,
  type Pieces,
  type ReadStep,
  type Selection,
  type SubmittedDraft,
} from './agent-session.test-support.js';
import type { EvaluatedDraft, EvaluatedFamily } from './metrics.js';
import { proposeDraftFields, type AgentStrategy } from './scripted-agents.js';

/** What a scripted agent did for one form family. */
export type FamilyRun =
  | {
      kind: 'drafted';
      family: EvaluatedFamily;
      model: FormModel;
      fields: DraftFieldInput[];
      submitted: SubmittedDraft;
    }
  | { kind: 'refused'; family: EvaluatedFamily; error: string };

export interface DossierRun {
  selection: Selection;
  piecesBefore: Pieces;
  steps: ReadStep[];
  piecesAfter: Pieces;
  findings: Findings;
  families: FamilyRun[];
}

/** Lists, then selects the dossier the member named, by its exact order reference. */
export async function selectNamedDossier(
  session: AuditAgentSession,
  input: { caseId: string; orderReference: string; key: string },
): Promise<Selection> {
  const listed = required(await session.listDossiers(), 'list_audit_dossiers');
  const named = listed.find((item) => item.caseId === input.caseId);
  if (!named || named.orderReference !== input.orderReference)
    throw new Error('The named dossier is not listed for this member.');
  return required(await session.select(input), 'select_audit_dossier');
}

/** Bounded reading steps until no piece remains; each step a new key. */
export async function readUntilDone(
  session: AuditAgentSession,
  input: { selectionId: string; maxPieces: number; keys: IdempotencyKeys },
): Promise<ReadStep[]> {
  const steps: ReadStep[] = [];
  for (let guard = 0; guard < 100; guard += 1) {
    const step = required(
      await session.read({
        selectionId: input.selectionId,
        maxPieces: input.maxPieces,
        key: input.keys.key(),
      }),
      'read_dossier_pieces',
    );
    steps.push(step);
    if (step.remaining === 0) return steps;
  }
  throw new Error('Reading did not finish within 100 steps.');
}

/** Drafts each family from the form model and the findings; a refusal is recorded. */
export async function draftFamilies(
  session: AuditAgentSession,
  input: {
    selectionId: string;
    strategy: AgentStrategy;
    families: readonly EvaluatedFamily[];
    keys: IdempotencyKeys;
  },
): Promise<{ findings: Findings; families: FamilyRun[] }> {
  const findings = required(
    await session.findings(input.selectionId),
    'get_dossier_findings',
  );
  const families: FamilyRun[] = [];
  for (const family of input.families) {
    const model = required(
      await session.formModel(input.selectionId, family),
      'get_form_model',
    );
    const fields: DraftFieldInput[] = proposeDraftFields({
      strategy: input.strategy,
      model: model.fields,
      findings: findings.fields,
      guidance: model.guidance,
    });
    const submitted = await session.submit({
      selectionId: input.selectionId,
      idempotencyKey: input.keys.key(),
      family,
      modelVersion: model.modelVersion,
      caseRevision: model.caseRevision,
      readingSnapshotHash: model.readingSnapshotHash,
      fields,
    });
    families.push(
      submitted.ok
        ? { kind: 'drafted', family, model, fields, submitted: submitted.value }
        : { kind: 'refused', family, error: submitted.error },
    );
  }
  return { findings, families };
}

/** The whole journey of one dossier: select, inventory, read, find, draft, follow reviews. */
export async function runDossier(
  session: AuditAgentSession,
  input: {
    caseId: string;
    orderReference: string;
    strategy: AgentStrategy;
    families: readonly EvaluatedFamily[];
    keys: IdempotencyKeys;
    maxPieces: number;
  },
): Promise<DossierRun> {
  const selection = await selectNamedDossier(session, {
    caseId: input.caseId,
    orderReference: input.orderReference,
    key: input.keys.key(),
  });
  const piecesBefore = required(
    await session.pieces(selection.selectionId),
    'get_dossier_pieces',
  );
  const steps =
    piecesBefore.counts.pending === 0
      ? []
      : await readUntilDone(session, {
          selectionId: selection.selectionId,
          maxPieces: input.maxPieces,
          keys: input.keys,
        });
  const piecesAfter = required(
    await session.pieces(selection.selectionId),
    'get_dossier_pieces',
  );
  const drafted = await draftFamilies(session, {
    selectionId: selection.selectionId,
    strategy: input.strategy,
    families: input.families,
    keys: input.keys,
  });
  required(await session.drafts(selection.selectionId), 'get_draft_reviews');
  return {
    selection,
    piecesBefore,
    steps,
    piecesAfter,
    findings: drafted.findings,
    families: drafted.families,
  };
}

/** The drafts of a run in the shape the metrics read. */
export function evaluatedDrafts(
  families: readonly FamilyRun[],
): EvaluatedDraft[] {
  return families.flatMap((run) =>
    run.kind === 'drafted'
      ? [
          {
            family: run.family,
            fields: run.submitted.fields,
            nativePayloadPreview: run.submitted.nativePayloadPreview,
            humanOnlyKeys: run.model.fields
              .filter((field) => field.evidence === 'human')
              .map((field) => field.key),
          },
        ]
      : [],
  );
}

/** Every piece a run cited in a proposed field. */
export function citedPieceIds(families: readonly FamilyRun[]): string[] {
  return [
    ...new Set(
      families.flatMap((run) =>
        run.kind === 'drafted'
          ? run.fields.flatMap((field) =>
              field.status === 'proposed'
                ? field.citations.map((citation) => citation.pieceId)
                : [],
            )
          : [],
      ),
    ),
  ];
}
