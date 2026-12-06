import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript';
import { createAuditAgentMcpServer } from '../audit-agent-mcp/server.js';

/**
 * A scripted agent's only door into PRISMA: a standard MCP SDK client
 * calling the thirteen tools of the prisma-audit-agent server, in memory or over
 * the compiled stdio entry. Results are decoded from `unknown`.
 */

export const AUDIT_AGENT_TOOL_NAMES = [
  'list_audit_dossiers',
  'select_audit_dossier',
  'get_dossier_pieces',
  'read_dossier_pieces',
  'get_dossier_findings',
  'search_dossier_text',
  'list_piece_passages',
  'read_dossier_passage',
  'get_form_model',
  'submit_form_draft',
  'get_draft_reviews',
  'list_rule_questions',
  'answer_rule_question',
] as const;
export type AuditAgentToolName = (typeof AUDIT_AGENT_TOOL_NAMES)[number];

export type ToolResult<T> =
  { ok: true; value: T } | { ok: false; error: string };

function object(value: unknown, where: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`${where}: expected an object.`);
  return Object.fromEntries(Object.entries(value));
}
function text(value: unknown, where: string): string {
  if (typeof value !== 'string') throw new Error(`${where}: expected text.`);
  return value;
}
function nullableText(value: unknown, where: string): string | null {
  return value === null ? null : text(value, where);
}
function count(value: unknown, where: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value))
    throw new Error(`${where}: expected an integer.`);
  return value;
}
function flag(value: unknown, where: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${where}: expected a flag.`);
  return value;
}
function list<T>(
  value: unknown,
  where: string,
  read: (entry: unknown, at: string) => T,
): T[] {
  if (!Array.isArray(value)) throw new Error(`${where}: expected a list.`);
  return value.map((entry, index) => read(entry, `${where}[${index}]`));
}
function counts(value: unknown, where: string): Record<string, number> {
  return Object.fromEntries(
    Object.entries(object(value, where)).map(([key, entry]) => [
      key,
      count(entry, `${where}.${key}`),
    ]),
  );
}
function nullableTexts(
  value: unknown,
  where: string,
): Record<string, string | null> {
  return Object.fromEntries(
    Object.entries(object(value, where)).map(([key, entry]) => [
      key,
      nullableText(entry, `${where}.${key}`),
    ]),
  );
}
function member<const T extends readonly string[]>(
  values: T,
  value: unknown,
  where: string,
): T[number] {
  const found = values.find((entry) => entry === value);
  if (found === undefined) throw new Error(`${where}: unexpected value.`);
  return found;
}

export interface DossierListing {
  caseId: string;
  orderReference: string;
  clientName: string;
  projectId: string;
}
export interface Selection {
  selectionId: string;
  caseId: string;
  orderReference: string;
  expiresAt: string;
}
export const PIECE_PROVENANCES = [
  'as_uploaded',
  'declared_original',
  'declared_technical_copy',
  'declared_generated',
] as const;
export type PieceProvenance = (typeof PIECE_PROVENANCES)[number];
export interface Piece {
  pieceId: string;
  documentTitle: string;
  category: string;
  state: string;
  provenance: PieceProvenance;
  origin: 'received' | 'generated';
  approval: string;
  sha256: string | null;
}
export interface Pieces {
  dossierState: string;
  counts: Record<string, number>;
  originalsEstablished: boolean;
  provenanceCounts: Record<string, number>;
  pieces: Piece[];
  blockers: { pieceId: string; state: string; reason: string | null }[];
}
export interface ReadStep {
  processed: { pieceId: string; state: string; reason: string | null }[];
  remaining: number;
  dossierState: string;
  counts: Record<string, number>;
}
export interface Candidate {
  value: string;
  pieceId: string;
  category: string;
  locator: string;
  quote: string;
  provenance: PieceProvenance;
  origin: 'received' | 'generated';
  approval: string;
}
export interface FieldFinding {
  field: string;
  evidence: string;
  candidates: Candidate[];
  comparisons: { outcome: string; basis: string }[];
}
export interface Findings {
  readingSnapshotHash: string;
  dossierState: string;
  absenceEstablished: boolean;
  untrusted: boolean;
  fields: FieldFinding[];
}
export interface Passage {
  pieceId: string;
  locator: string;
  text: string;
  sha256: string;
  untrusted: boolean;
}
export interface ModelField {
  key: string;
  type: string;
  evidence: 'cited' | 'human';
  engineField: string | null;
}
export interface Guidance {
  ruleId: string;
  version: number;
  fieldKey: string;
  preferPieceCategories: string[];
  instruction: string | null;
}
export interface NativeStep {
  state: 'not_recorded' | 'recorded' | 'validated';
  validationAct: string;
}
export interface FormModel {
  family: string;
  modelVersion: string;
  caseRevision: number;
  readingSnapshotHash: string;
  ruleSetFingerprint: string | null;
  fields: ModelField[];
  nativeValues: Record<string, string | null>;
  nativeStep: NativeStep;
  guidance: Guidance[];
}
export interface ValidatedField {
  key: string;
  status: 'proposed' | 'to_complete';
  outcome: 'accepted' | 'flagged' | 'rejected';
  codes: string[];
}
export interface SubmittedDraft {
  draftId: string;
  revision: number;
  fields: ValidatedField[];
  nativePayloadPreview: Record<string, string | null>;
}
export interface DraftSummary {
  draftId: string;
  family: string;
  status: string;
  revision: number;
  fields: (ValidatedField & {
    review: { decision: string; reasonCode: string | null } | null;
  })[];
}
export interface Citation {
  pieceId: string;
  locator: string;
  quote: string;
}
export type DraftFieldInput =
  | {
      key: string;
      status: 'proposed';
      value: string;
      citations: Citation[];
      rationale?: string;
    }
  | { key: string; status: 'to_complete'; rationale?: string };
export interface DraftSubmission {
  selectionId: string;
  idempotencyKey: string;
  family: string;
  modelVersion: string;
  caseRevision: number;
  readingSnapshotHash: string;
  fields: DraftFieldInput[];
}

const ORIGINS = ['received', 'generated'] as const;
const STATUSES = ['proposed', 'to_complete'] as const;
const OUTCOMES = ['accepted', 'flagged', 'rejected'] as const;

function validatedField(value: unknown, where: string): ValidatedField {
  const row = object(value, where);
  return {
    key: text(row.key, `${where}.key`),
    status: member(STATUSES, row.status, `${where}.status`),
    outcome: member(OUTCOMES, row.outcome, `${where}.outcome`),
    codes: list(row.codes, `${where}.codes`, text),
  };
}

const decode = {
  listing(value: unknown): DossierListing[] {
    return list(object(value, 'dossiers').items, 'items', (entry, at) => {
      const row = object(entry, at);
      return {
        caseId: text(row.caseId, at),
        orderReference: text(row.orderReference, at),
        clientName: text(row.clientName, at),
        projectId: text(row.projectId, at),
      };
    });
  },
  selection(value: unknown): Selection {
    const row = object(value, 'selection');
    return {
      selectionId: text(row.selectionId, 'selectionId'),
      caseId: text(row.caseId, 'caseId'),
      orderReference: text(row.orderReference, 'orderReference'),
      expiresAt: text(row.expiresAt, 'expiresAt'),
    };
  },
  pieces(value: unknown): Pieces {
    const row = object(value, 'pieces');
    return {
      dossierState: text(row.dossierState, 'dossierState'),
      counts: counts(row.counts, 'counts'),
      originalsEstablished: flag(
        row.originalsEstablished,
        'originalsEstablished',
      ),
      provenanceCounts: counts(row.provenanceCounts, 'provenanceCounts'),
      pieces: list(row.pieces, 'pieces', (entry, at) => {
        const piece = object(entry, at);
        return {
          pieceId: text(piece.pieceId, at),
          documentTitle: text(piece.documentTitle, at),
          category: text(piece.category, at),
          state: text(piece.state, at),
          provenance: member(PIECE_PROVENANCES, piece.provenance, at),
          origin: member(ORIGINS, piece.origin, at),
          approval: text(piece.approval, at),
          sha256: nullableText(piece.sha256, at),
        };
      }),
      blockers: list(row.blockers, 'blockers', (entry, at) => {
        const blocker = object(entry, at);
        return {
          pieceId: text(blocker.pieceId, at),
          state: text(blocker.state, at),
          reason: nullableText(blocker.reason, at),
        };
      }),
    };
  },
  readStep(value: unknown): ReadStep {
    const row = object(value, 'step');
    return {
      processed: list(row.processed, 'processed', (entry, at) => {
        const piece = object(entry, at);
        return {
          pieceId: text(piece.pieceId, at),
          state: text(piece.state, at),
          reason: nullableText(piece.reason, at),
        };
      }),
      remaining: count(row.remaining, 'remaining'),
      dossierState: text(row.dossierState, 'dossierState'),
      counts: counts(row.counts, 'counts'),
    };
  },
  findings(value: unknown): Findings {
    const row = object(value, 'findings');
    return {
      readingSnapshotHash: text(row.readingSnapshotHash, 'readingSnapshotHash'),
      dossierState: text(row.dossierState, 'dossierState'),
      absenceEstablished: flag(row.absenceEstablished, 'absenceEstablished'),
      untrusted: flag(row.untrusted, 'untrusted'),
      fields: list(row.fields, 'fields', (entry, at) => {
        const field = object(entry, at);
        return {
          field: text(field.field, at),
          evidence: text(field.evidence, at),
          candidates: list(field.candidates, `${at}.candidates`, (raw, c) => {
            const candidate = object(raw, c);
            return {
              value: text(candidate.value, c),
              pieceId: text(candidate.pieceId, c),
              category: text(candidate.category, c),
              locator: text(candidate.locator, c),
              quote: text(candidate.quote, c),
              provenance: member(PIECE_PROVENANCES, candidate.provenance, c),
              origin: member(ORIGINS, candidate.origin, c),
              approval: text(candidate.approval, c),
            };
          }),
          comparisons: list(
            field.comparisons,
            `${at}.comparisons`,
            (raw, c) => {
              const comparison = object(raw, c);
              return {
                outcome: text(comparison.outcome, c),
                basis: text(comparison.basis, c),
              };
            },
          ),
        };
      }),
    };
  },
  passage(value: unknown): Passage {
    const row = object(value, 'passage');
    return {
      pieceId: text(row.pieceId, 'pieceId'),
      locator: text(row.locator, 'locator'),
      text: text(row.text, 'text'),
      sha256: text(row.sha256, 'sha256'),
      untrusted: flag(row.untrusted, 'untrusted'),
    };
  },
  formModel(value: unknown): FormModel {
    const row = object(value, 'model');
    const step = object(row.nativeStep, 'nativeStep');
    return {
      family: text(row.family, 'family'),
      modelVersion: text(row.modelVersion, 'modelVersion'),
      caseRevision: count(row.caseRevision, 'caseRevision'),
      readingSnapshotHash: text(row.readingSnapshotHash, 'readingSnapshotHash'),
      ruleSetFingerprint: nullableText(
        row.ruleSetFingerprint,
        'ruleSetFingerprint',
      ),
      fields: list(row.fields, 'fields', (entry, at) => {
        const field = object(entry, at);
        return {
          key: text(field.key, at),
          type: text(field.type, at),
          evidence: member(['cited', 'human'] as const, field.evidence, at),
          engineField: nullableText(field.engineField, at),
        };
      }),
      nativeValues: nullableTexts(row.nativeValues, 'nativeValues'),
      nativeStep: {
        state: member(
          ['not_recorded', 'recorded', 'validated'] as const,
          step.state,
          'nativeStep.state',
        ),
        validationAct: text(step.validationAct, 'nativeStep.validationAct'),
      },
      guidance: list(row.guidance, 'guidance', (entry, at) => {
        const guidance = object(entry, at);
        return {
          ruleId: text(guidance.ruleId, at),
          version: count(guidance.version, at),
          fieldKey: text(guidance.fieldKey, at),
          preferPieceCategories: list(guidance.preferPieceCategories, at, text),
          instruction: nullableText(guidance.instruction, at),
        };
      }),
    };
  },
  submitted(value: unknown): SubmittedDraft {
    const row = object(value, 'draft');
    return {
      draftId: text(row.draftId, 'draftId'),
      revision: count(row.revision, 'revision'),
      fields: list(row.fields, 'fields', validatedField),
      nativePayloadPreview: nullableTexts(
        row.nativePayloadPreview,
        'nativePayloadPreview',
      ),
    };
  },
  drafts(value: unknown): DraftSummary[] {
    return list(object(value, 'drafts').drafts, 'drafts', (entry, at) => {
      const row = object(entry, at);
      return {
        draftId: text(row.draftId, at),
        family: text(row.family, at),
        status: text(row.status, at),
        revision: count(row.revision, at),
        fields: list(row.fields, `${at}.fields`, (raw, f) => {
          const field = object(raw, f);
          const review =
            field.review === null ? null : object(field.review, `${f}.review`);
          return {
            ...validatedField(raw, f),
            review:
              review === null
                ? null
                : {
                    decision: text(review.decision, f),
                    reasonCode: nullableText(review.reasonCode, f),
                  },
          };
        }),
      };
    });
  },
};

/** The `{"error": code}` of a failed tool call, as the MCP server words it. */
function toolError(result: Record<string, unknown>): string {
  const content = result.content;
  if (!Array.isArray(content)) return 'unreadable_error';
  const first = object(content[0], 'error content');
  const body = object(JSON.parse(text(first.text, 'error text')), 'error');
  return text(body.error, 'error code');
}

export interface AgentIdentity {
  origin: string;
  workspaceId: string;
  companyId: string;
  subject: string;
  clientLabel: string;
  modelLabel: string;
}

/** The operator environment of the prisma-audit-agent server (local demo identity). */
export function agentEnvironment(
  identity: AgentIdentity,
): Record<string, string> {
  return {
    PRISMA_AUDIT_AGENT_API_ORIGIN: identity.origin,
    PRISMA_AUDIT_AGENT_WORKSPACE_ID: identity.workspaceId,
    PRISMA_AUDIT_AGENT_COMPANY_ID: identity.companyId,
    PRISMA_AUDIT_AGENT_LOCAL_DEMO_SUBJECT: identity.subject,
    PRISMA_AUDIT_AGENT_LOCAL_DEMO_DISPLAY_NAME: `Synthetic ${identity.subject}`,
    PRISMA_AUDIT_AGENT_LOCAL_DEMO_EMAIL: `${identity.subject}@example.test`,
    PRISMA_AUDIT_AGENT_CLIENT_LABEL: identity.clientLabel,
    PRISMA_AUDIT_AGENT_MODEL_LABEL: identity.modelLabel,
  };
}

/** Deterministic UUID-shaped idempotency keys: a run's label and a counter. */
export class IdempotencyKeys {
  private next = 0;
  constructor(private readonly prefix: string) {}
  key(): string {
    this.next += 1;
    const hex = createHash('sha256')
      .update(`${this.prefix}:${String(this.next)}`)
      .digest('hex');
    return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      `4${hex.slice(13, 16)}`,
      `8${hex.slice(17, 20)}`,
      hex.slice(20, 32),
    ].join('-');
  }
}

export class AuditAgentSession {
  /** Tool calls per tool name, in this session. */
  readonly toolCalls = new Map<string, number>();

  private constructor(
    readonly label: string,
    readonly transport: 'in-memory' | 'stdio',
    private readonly client: Client,
    private readonly stdio: StdioClientTransport | null,
  ) {}

  /** The server factory in this process, linked to the client in memory. */
  static async inMemory(
    environment: Record<string, string>,
    label: string,
  ): Promise<AuditAgentSession> {
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const server = createAuditAgentMcpServer(environment);
    await server.connect(serverTransport);
    const client = new Client({ name: label, version: '1.0.0' });
    await client.connect(clientTransport);
    return new AuditAgentSession(label, 'in-memory', client, null);
  }

  /** The compiled stdio entry in a child process, as an MCP host starts it. */
  static async stdio(
    entry: string,
    environment: Record<string, string>,
    label: string,
  ): Promise<AuditAgentSession> {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [entry],
      env: environment,
      stderr: 'pipe',
    });
    const client = new Client({ name: label, version: '1.0.0' });
    await client.connect(transport);
    return new AuditAgentSession(label, 'stdio', client, transport);
  }

  get pid(): number | null {
    return this.stdio?.pid ?? null;
  }

  async toolNames(): Promise<string[]> {
    return (await this.client.listTools()).tools.map((tool) => tool.name);
  }

  /** One raw tool call; transport failures reject. */
  async call(
    name: string,
    args: Record<string, unknown>,
  ): Promise<ToolResult<Record<string, unknown>>> {
    this.toolCalls.set(name, (this.toolCalls.get(name) ?? 0) + 1);
    const raw: unknown = await this.client.callTool({ name, arguments: args });
    const result = object(raw, `${name} result`);
    if (result.isError === true) return { ok: false, error: toolError(result) };
    return {
      ok: true,
      value: object(result.structuredContent, `${name} structured content`),
    };
  }

  private async typed<T>(
    name: AuditAgentToolName,
    args: Record<string, unknown>,
    read: (value: unknown) => T,
  ): Promise<ToolResult<T>> {
    const result = await this.call(name, args);
    return result.ok ? { ok: true, value: read(result.value) } : result;
  }

  listDossiers() {
    return this.typed('list_audit_dossiers', {}, decode.listing);
  }
  select(input: { caseId: string; orderReference: string; key: string }) {
    return this.typed(
      'select_audit_dossier',
      {
        caseId: input.caseId,
        orderReference: input.orderReference,
        idempotencyKey: input.key,
      },
      decode.selection,
    );
  }
  pieces(selectionId: string) {
    return this.typed('get_dossier_pieces', { selectionId }, decode.pieces);
  }
  read(input: { selectionId: string; maxPieces: number; key: string }) {
    return this.typed(
      'read_dossier_pieces',
      {
        selectionId: input.selectionId,
        maxPieces: input.maxPieces,
        idempotencyKey: input.key,
      },
      decode.readStep,
    );
  }
  findings(selectionId: string, field?: string) {
    return this.typed(
      'get_dossier_findings',
      field === undefined ? { selectionId } : { selectionId, field },
      decode.findings,
    );
  }
  passage(input: { selectionId: string; pieceId: string; locator: string }) {
    return this.typed('read_dossier_passage', { ...input }, decode.passage);
  }
  formModel(selectionId: string, family: string) {
    return this.typed(
      'get_form_model',
      { selectionId, family },
      decode.formModel,
    );
  }
  submit(draft: DraftSubmission) {
    return this.typed('submit_form_draft', { ...draft }, decode.submitted);
  }
  drafts(selectionId: string) {
    return this.typed('get_draft_reviews', { selectionId }, decode.drafts);
  }

  async close(): Promise<void> {
    await this.client.close();
  }
}

/** Unwraps a tool result the scripted flow requires to succeed. */
export function required<T>(result: ToolResult<T>, what: string): T {
  if (!result.ok) throw new Error(`${what} failed: ${result.error}`);
  return result.value;
}

/**
 * Compiles the owned stdio entry with the repository TypeScript compiler into
 * a fresh temporary folder, as `stdio.test.ts` does, so a real child process
 * speaks MCP over stdio. `cleanup` removes only that folder.
 */
export async function compileStdioEntry(): Promise<{
  entry: string;
  cleanup: () => Promise<void>;
}> {
  const directory = await mkdtemp(join(tmpdir(), 'prisma-audit-eval-stdio-'));
  try {
    for (const name of [
      'configuration',
      'wire',
      'protocol',
      'rest-client',
      'server',
      'stdio.main',
    ]) {
      const fileName = resolve('src/audit-agent-mcp', `${name}.ts`);
      const source = await readFile(fileName, 'utf8');
      const compiled = transpileModule(source, {
        fileName,
        compilerOptions: {
          module: ModuleKind.CommonJS,
          target: ScriptTarget.ES2023,
          esModuleInterop: true,
        },
      });
      await writeFile(join(directory, `${name}.js`), compiled.outputText);
    }
    await symlink(
      resolve('node_modules'),
      join(directory, 'node_modules'),
      'junction',
    );
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  return {
    entry: join(directory, 'stdio.main.js'),
    cleanup: () => rm(directory, { recursive: true, force: true }),
  };
}
