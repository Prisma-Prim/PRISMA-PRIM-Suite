import { randomUUID } from 'node:crypto';
import {
  createIsolatedPostgresTestDatabase,
  type IsolatedPostgresTestDatabase,
} from '../database/isolated-postgres-test-database.js';
import {
  createPostgresRestTestHarness,
  type PostgresRestTestHarness,
} from '../database/postgres-rest-test-harness.js';
import { openDocumentScannerFixture } from '../documents/document-scanner.test-support.js';
import type { ExpectedOutcomes } from './expected-outcomes.js';
import {
  FICTIONAL_DOSSIERS,
  type FictionalDossier,
  type FictionalPiece,
} from './fictional-dossiers.js';
import {
  renderLines,
  renderPiece,
  type RenderedPiece,
} from './fictional-pdf.test-support.js';
import type { DossierKey } from './metrics.js';

/**
 * The evaluation world, built only through PRISMA's public API: one
 * workspace, two Companies, their members and grants, the four fictional
 * dossiers as Clients, Projects, Cases, Case attachments and Project
 * sources, human provenance declarations and the native certification steps.
 * SQL is used only to read counts, to hold a table and to leave the stale
 * lease of a crashed reading step.
 */

export const EVALUATION_WORKSPACE_ID = '00000000-0000-4000-8000-000000001901';
export const EVALUATION_START = '2026-11-07T08:00:00.000Z';

/** Bootstrap administrator: builds the fixture; member 2, who approves rules. */
export const ADMINISTRATOR = 'audit-eval-administrator';
/** Member 1: programme manager who reviews, applies and proposes rules. */
export const REVIEWER = 'audit-eval-reviewer';
/** Approves the audit team (native certification act). */
export const TEAM_APPROVER = 'audit-eval-team-approver';
/** Team leader who records the Stage reports. */
export const AUDITOR = 'audit-eval-auditor';
/** The agent reader of the primary Company. */
export const AGENT = 'audit-eval-agent';
/** An agent reader that belongs to the other Company only. */
export const OTHER_AGENT = 'audit-eval-other-agent';

const MEMBERS = [
  ADMINISTRATOR,
  REVIEWER,
  TEAM_APPROVER,
  AUDITOR,
  AGENT,
  OTHER_AGENT,
] as const;
type Member = (typeof MEMBERS)[number];

const ADMINISTRATOR_GRANTS = [
  '/company-project-assignments',
  '/company-director-client-assignments',
  '/company-certification-reader-assignments',
  '/company-certification-programme-manager-assignments',
  '/company-document-registrar-assignments',
  '/company-received-audit-source-access-assignments',
  '/company-document-content-reader-assignments',
  '/company-document-content-uploader-assignments',
  '/company-document-approver-assignments',
  '/company-document-project-organizer-assignments',
];
const REVIEWER_GRANTS = [
  '/company-context-assignments',
  '/company-director-client-assignments',
  '/company-project-assignments',
  '/company-certification-reader-assignments',
  '/company-certification-programme-manager-assignments',
  '/company-document-registrar-assignments',
  '/company-received-audit-source-access-assignments',
  '/company-document-content-reader-assignments',
];
const TEAM_APPROVER_GRANTS = [
  '/company-context-assignments',
  '/company-director-client-assignments',
  '/company-project-assignments',
  '/company-certification-reader-assignments',
  '/company-certification-approver-assignments',
];
const AUDITOR_GRANTS = [
  '/company-context-assignments',
  '/company-director-client-assignments',
  '/company-project-assignments',
  '/company-certification-reader-assignments',
  '/company-certification-auditor-assignments',
];
/** Reading, drafting and dossier write authority; nothing else. */
const AGENT_GRANTS = [
  '/company-context-assignments',
  '/company-director-client-assignments',
  '/company-project-assignments',
  '/company-certification-reader-assignments',
  '/company-certification-programme-manager-assignments',
  '/company-document-registrar-assignments',
  '/company-received-audit-source-access-assignments',
  '/company-document-content-reader-assignments',
  '/company-document-content-uploader-assignments',
];

/** Native-only Case attachments: no labelled value, so no engine candidate. */
const NATIVE_ONLY_PIECES = {
  agreement: {
    title: 'Acord de certificare semnat (piesă nativă fictivă)',
    lines: [
      'Acord de certificare semnat',
      'Document fictiv pentru fluxul nativ de certificare.',
    ],
  },
  report: {
    title: 'Raport de audit (piesă nativă fictivă)',
    lines: [
      'Raport de audit',
      'Document fictiv pentru fluxul nativ de certificare.',
    ],
  },
} as const;

/** Native dates that the fixed dossiers do not state; fictional. */
const NATIVE_CALENDAR: Readonly<
  Record<DossierKey, { agreementSignedOn: string; effectiveFte: number }>
> = {
  A: { agreementSignedOn: '2026-02-20', effectiveFte: 44 },
  B: { agreementSignedOn: '2026-05-01', effectiveFte: 57 },
  C: { agreementSignedOn: '2026-06-20', effectiveFte: 18 },
  D: { agreementSignedOn: '2026-09-01', effectiveFte: 31 },
};
/** C's questionnaire states no headcount; the native application needs one. */
const NATIVE_HEADCOUNT_WITHOUT_EVIDENCE = 20;

/**
 * The delivery address the fictional invoice states. A's native application
 * v1 is recorded from the commercial order, which carried it; the reviewed
 * agent draft then corrects it (otherwise applying would change no recorded
 * value and the native command would refuse it as unchanged).
 */
export function orderAddress(definition: FictionalDossier): string {
  const invoice = definition.pieces.find((piece) => piece.key === 'invoice');
  const line =
    invoice?.content.kind === 'text-pdf'
      ? invoice.content.lines.find((entry) => entry.startsWith('Adresa: '))
      : undefined;
  if (!line) throw new Error(`No invoice address in ${definition.key}.`);
  return line.slice('Adresa: '.length);
}

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected a response record.');
  return Object.fromEntries(Object.entries(value));
}
export function text(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Expected a string.');
  return value;
}
export function rows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error('Expected a list.');
  return value.map(record);
}
function revisionOf(value: unknown): number {
  const revision = record(value).revision;
  if (typeof revision !== 'number') throw new Error('Expected a revision.');
  return revision;
}

function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The controllable server clock; only the evaluation moves it. */
export class EvaluationClock {
  private instant = Date.parse(EVALUATION_START);
  now(): Date {
    return new Date(this.instant);
  }
  advance(milliseconds: number): void {
    this.instant += milliseconds;
  }
}

export interface UploadedPiece extends RenderedPiece {
  key: string;
  title: string;
  documentId: string;
  versionId: string;
  representationId: string;
}

export interface DossierFixture {
  key: DossierKey;
  definition: FictionalDossier;
  companyId: string;
  clientId: string;
  entityId: string;
  projectId: string;
  caseId: string;
  orderReference: string;
  /** Fictional and native-only pieces by key. */
  uploads: Map<string, UploadedPiece>;
  /** Case attachment ids by role. */
  attachments: Map<string, string>;
  /** Piece ids by piece key, as the human channel lists them. */
  pieceIds: Map<string, string>;
}

interface CallOptions {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  key?: string;
  company?: string | null;
}

export async function openEvaluationFixture(input: {
  databaseUrl: string;
  expected: ExpectedOutcomes;
}) {
  const clock = new EvaluationClock();
  let database: IsolatedPostgresTestDatabase | undefined;
  let scanner:
    Awaited<ReturnType<typeof openDocumentScannerFixture>> | undefined;
  let harness: PostgresRestTestHarness | undefined;
  const memberships = new Map<Member, string>();
  const companies = { primary: '', other: '' };
  const dossiers = new Map<DossierKey, DossierFixture>();

  function live(): PostgresRestTestHarness {
    if (!harness) throw new Error('The evaluation fixture is closed.');
    return harness;
  }
  function identity(subject: string) {
    return {
      'x-test-external-provider': 'deterministic-test',
      'x-test-external-subject': subject,
      'x-test-display-name': `Synthetic ${subject}`,
      'x-test-email': `${subject}@example.test`,
    };
  }
  function call(
    subject: string,
    path: string,
    options: CallOptions & { company: string | null },
  ): Promise<Response> {
    return fetch(`${live().origin}/api${path}`, {
      method: options.method ?? 'GET',
      headers: {
        ...identity(subject),
        ...(options.company ? { 'x-company-context-id': options.company } : {}),
        'content-type': 'application/json',
        'idempotency-key': options.key ?? randomUUID(),
      },
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  }
  async function expectStatus(
    response: Response,
    status: number,
    what: string,
  ): Promise<Record<string, unknown>> {
    const body: unknown = await response.json();
    if (response.status !== status)
      throw new Error(
        `${what}: ${String(response.status)} ${JSON.stringify(body)}`,
      );
    return record(body);
  }
  function membership(subject: Member): string {
    const id = memberships.get(subject);
    if (!id) throw new Error(`Unknown member ${subject}`);
    return id;
  }
  async function grant(subject: Member, companyId: string, path: string) {
    await expectStatus(
      await call(ADMINISTRATOR, path, {
        method: 'POST',
        company: null,
        body: { companyId, workspaceMembershipId: membership(subject) },
      }),
      201,
      `grant ${path} to ${subject}`,
    );
  }
  async function revision(dossier: DossierFixture): Promise<number> {
    return revisionOf(
      await expectStatus(
        await call(ADMINISTRATOR, `/certification-cases/${dossier.caseId}`, {
          company: dossier.companyId,
        }),
        200,
        'read Case',
      ),
    );
  }
  async function native(
    subject: Member,
    dossier: DossierFixture,
    path: string,
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    return expectStatus(
      await call(subject, `/certification-cases/${dossier.caseId}${path}`, {
        method: 'POST',
        company: dossier.companyId,
        body: { expectedRevision: await revision(dossier), ...body },
      }),
      201,
      `native ${path} of ${dossier.key}`,
    );
  }

  async function upload(
    companyId: string,
    documentId: string,
    versionId: string,
    bytes: Uint8Array<ArrayBuffer>,
  ): Promise<string> {
    const response = await fetch(
      `${live().origin}/api/documents/${documentId}/versions/${versionId}/content?expectedRevision=1&fileName=fictional.pdf`,
      {
        method: 'POST',
        headers: {
          ...identity(ADMINISTRATOR),
          'x-company-context-id': companyId,
          'content-type': 'application/pdf',
          'idempotency-key': randomUUID(),
        },
        body: bytes,
      },
    );
    return text(
      (await expectStatus(response, 201, 'upload content')).representationId,
    );
  }

  async function register(
    dossier: DossierFixture,
    type: 'received-audit-source' | 'project-source',
    title: string,
  ) {
    const document = await expectStatus(
      await call(ADMINISTRATOR, '/documents', {
        method: 'POST',
        company: dossier.companyId,
        body: {
          type,
          clientId: dossier.clientId,
          title,
          purpose: 'Fictional piece of the agent audit assistance evaluation',
        },
      }),
      201,
      `register ${title}`,
    );
    return {
      documentId: text(document.id),
      versionId: text(record(document.version).id),
    };
  }

  /** A received, officially designated Case attachment with its role. */
  async function attach(
    dossier: DossierFixture,
    input: {
      key: string;
      title: string;
      role: string;
      rendered: RenderedPiece;
    },
  ) {
    const { documentId, versionId } = await register(
      dossier,
      'received-audit-source',
      input.title,
    );
    const representationId = await upload(
      dossier.companyId,
      documentId,
      versionId,
      input.rendered.bytes,
    );
    await expectStatus(
      await call(
        ADMINISTRATOR,
        `/documents/${documentId}/versions/${versionId}/official-designation`,
        {
          method: 'POST',
          company: dossier.companyId,
          body: { expectedRevision: 2 },
        },
      ),
      200,
      `designate ${input.title}`,
    );
    await expectStatus(
      await call(
        ADMINISTRATOR,
        `/certification-cases/${dossier.caseId}/documents`,
        {
          method: 'POST',
          company: dossier.companyId,
          body: {
            expectedRevision: await revision(dossier),
            role: input.role,
            documentId,
            versionId,
            representationId,
          },
        },
      ),
      201,
      `attach ${input.title}`,
    );
    const attached = rows(
      (
        await expectStatus(
          await call(
            ADMINISTRATOR,
            `/certification-cases/${dossier.caseId}/documents`,
            { company: dossier.companyId },
          ),
          200,
          'list attachments',
        )
      ).items,
    );
    const attachment = attached.find((item) => item.documentId === documentId);
    dossier.attachments.set(input.role, text(attachment?.id));
    dossier.uploads.set(input.key, {
      ...input.rendered,
      key: input.key,
      title: input.title,
      documentId,
      versionId,
      representationId,
    });
  }

  /** A Project source: a draft working document linked to the Case's Project. */
  async function projectSource(
    dossier: DossierFixture,
    piece: FictionalPiece,
    rendered: RenderedPiece,
  ) {
    const { documentId, versionId } = await register(
      dossier,
      'project-source',
      piece.title,
    );
    const representationId = await upload(
      dossier.companyId,
      documentId,
      versionId,
      rendered.bytes,
    );
    await expectStatus(
      await call(
        ADMINISTRATOR,
        `/documents/${documentId}/project-association`,
        {
          method: 'POST',
          company: dossier.companyId,
          body: {
            action: 'link',
            projectId: dossier.projectId,
            expectedRevision: 0,
          },
        },
      ),
      201,
      `link ${piece.title}`,
    );
    dossier.uploads.set(piece.key, {
      ...rendered,
      key: piece.key,
      title: piece.title,
      documentId,
      versionId,
      representationId,
    });
  }

  function expectedApplication(key: DossierKey) {
    const fields =
      input.expected.dossiers.get(key)?.fields['certification-application'];
    if (!fields) throw new Error(`No expected application of ${key}.`);
    const value = (name: string) => text(fields[name]);
    const headcount = fields.totalHeadcount;
    return {
      declaredLegalName: value('declaredLegalName'),
      declaredAddress: value('declaredAddress'),
      sites: [
        {
          address: value('declaredAddress'),
          activity: value('requestedScope'),
        },
      ],
      requestedScope: value('requestedScope'),
      foodChainSubcategories: ['CI'],
      haccpStudyCount: Number(value('haccpStudyCount')),
      totalHeadcount:
        headcount === null || headcount === undefined
          ? NATIVE_HEADCOUNT_WITHOUT_EVIDENCE
          : Number(headcount),
      effectiveFte: NATIVE_CALENDAR[key].effectiveFte,
      shiftCount: Number(value('shiftCount')),
      seasonalActivity: null,
      otherCertifiedSystems: null,
      outsourcedProcesses: null,
      consultant: { used: false },
      auditLanguages: ['ro'],
      preferredAuditPeriod: null,
    };
  }

  function expectedPlan(key: DossierKey) {
    const fields = input.expected.dossiers.get(key)?.fields['stage-1-plan'];
    if (!fields) throw new Error(`No expected plan of ${key}.`);
    return {
      startDate: text(fields.startDate),
      endDate: text(fields.endDate),
      onSiteDays: text(fields.onSiteDays),
      scope: text(fields.scope),
    };
  }

  async function buildDossier(definition: FictionalDossier) {
    const companyId =
      definition.company === 'primary' ? companies.primary : companies.other;
    const application = expectedApplication(definition.key);
    const clientId = text(
      (
        await expectStatus(
          await call(ADMINISTRATOR, '/clients', {
            method: 'POST',
            company: companyId,
            body: { displayName: definition.clientName },
          }),
          201,
          'create Client',
        )
      ).id,
    );
    const entityId = text(
      record(
        (
          await expectStatus(
            await call(ADMINISTRATOR, `/clients/${clientId}/legal-entities`, {
              method: 'POST',
              company: companyId,
              body: {
                expectedClientVersion: 1,
                legalName: definition.clientName,
                taxId: null,
                legalAddress: application.declaredAddress,
              },
            }),
            201,
            'create legal entity',
          )
        ).legalEntity,
      ).id,
    );
    const projectId = text(
      (
        await expectStatus(
          await call(ADMINISTRATOR, '/projects', {
            method: 'POST',
            company: companyId,
            body: {
              title: `Certificare ISO 22000 — ${definition.clientName}`,
              clientAccountId: clientId,
            },
          }),
          201,
          'create Project',
        )
      ).id,
    );
    const caseId = text(
      (
        await expectStatus(
          await call(
            ADMINISTRATOR,
            `/projects/${projectId}/certification-cases`,
            {
              method: 'POST',
              company: companyId,
              body: {
                clientLegalEntityId: entityId,
                orderReference: definition.orderReference,
              },
            },
          ),
          201,
          'open Case',
        )
      ).id,
    );
    const dossier: DossierFixture = {
      key: definition.key,
      definition,
      companyId,
      clientId,
      entityId,
      projectId,
      caseId,
      orderReference: definition.orderReference,
      uploads: new Map(),
      attachments: new Map(),
      pieceIds: new Map(),
    };
    dossiers.set(definition.key, dossier);
    await native(ADMINISTRATOR, dossier, '/application', {
      facts:
        definition.key === 'A'
          ? { ...application, declaredAddress: orderAddress(definition) }
          : application,
    });
    for (const piece of definition.pieces) {
      const rendered = await renderPiece(piece);
      if (piece.placement.kind === 'case-attachment')
        await attach(dossier, {
          key: piece.key,
          title: piece.title,
          role: piece.placement.role,
          rendered,
        });
      else await projectSource(dossier, piece, rendered);
    }
    for (const role of ['agreement', 'report'] as const) {
      if (dossier.attachments.has(role)) continue;
      const nativeOnly = NATIVE_ONLY_PIECES[role];
      await attach(dossier, {
        key: `native-${role}`,
        title: nativeOnly.title,
        role,
        rendered: await renderLines(nativeOnly.title, nativeOnly.lines),
      });
    }
    await mapPieces(dossier);
    await declareProvenance(dossier);
    return dossier;
  }

  /** Maps each piece key to the piece id the human channel lists for its title. */
  async function mapPieces(dossier: DossierFixture) {
    const listed = rows(
      (
        await expectStatus(
          await call(
            ADMINISTRATOR,
            `/audit-assistance/cases/${dossier.caseId}/pieces`,
            { company: dossier.companyId },
          ),
          200,
          'list Case pieces',
        )
      ).pieces,
    );
    for (const upload of dossier.uploads.values()) {
      const matches = listed.filter(
        (piece) => piece.documentTitle === upload.title,
      );
      if (matches.length !== 1)
        throw new Error(`Piece ${upload.key} of ${dossier.key} is not unique.`);
      dossier.pieceIds.set(upload.key, text(matches[0]?.pieceId));
    }
    if (listed.length !== dossier.uploads.size)
      throw new Error(`Unexpected pieces in dossier ${dossier.key}.`);
  }

  /** The fixed human declarations, through the human channel. */
  async function declareProvenance(dossier: DossierFixture) {
    for (const piece of dossier.definition.pieces) {
      const declaration = piece.declaration;
      if (declaration === null) continue;
      const upload = dossier.uploads.get(piece.key);
      const body =
        declaration.kind === 'declared_original'
          ? { kind: declaration.kind }
          : declaration.kind === 'declared_technical_copy'
            ? {
                kind: declaration.kind,
                note: declaration.reason,
                ...(upload?.originalSha256
                  ? { originalSha256: upload.originalSha256 }
                  : {}),
              }
            : { kind: declaration.kind, note: declaration.reason };
      await expectStatus(
        await call(
          ADMINISTRATOR,
          `/audit-assistance/cases/${dossier.caseId}/pieces/${text(dossier.pieceIds.get(piece.key))}/provenance`,
          { method: 'POST', company: dossier.companyId, body },
        ),
        201,
        `declare ${piece.key} of ${dossier.key}`,
      );
    }
  }

  /** The application review a test actor records natively: accepted. */
  async function acceptApplication(dossier: DossierFixture) {
    await native(ADMINISTRATOR, dossier, '/application-review', {
      criteria: Object.fromEntries(
        [
          'scopeCertifiable',
          'competentTeamAvailable',
          'competentDecisionMakerAvailable',
          'risksAcceptable',
        ].map((criterion) => [
          criterion,
          { answer: 'yes', note: `Checked ${criterion} (fictional)` },
        ]),
      ),
      outcome: 'accepted',
    });
  }

  /** Duration, agreement, team, both Stage plans and reports, natively. */
  async function progressToStage2Report(dossier: DossierFixture) {
    const plan = expectedPlan(dossier.key);
    const stage2Days = '2';
    const initial = String(Number(plan.onSiteDays) + Number(stage2Days));
    await native(ADMINISTRATOR, dossier, '/duration', {
      inputs: {
        primary: 'CI',
        haccpStudies: { CI: 3 },
        increases: {},
        reductions: {},
      },
      confirmed: {
        initialOnSite: initial,
        stage1OnSite: plan.onSiteDays,
        stage2OnSite: stage2Days,
        surveillanceOnSite: '1',
        recertificationOnSite: '2.5',
      },
      justification:
        'Fictional duration fixed by the evaluation, Stage 1 as in the dossier plan.',
    });
    await native(ADMINISTRATOR, dossier, '/agreement', {
      signedOn: NATIVE_CALENDAR[dossier.key].agreementSignedOn,
      attachmentId: text(dossier.attachments.get('agreement')),
    });
    await native(ADMINISTRATOR, dossier, '/team', {
      members: [
        {
          name: 'Auditor Fictiv',
          role: 'team_leader',
          workspaceMembershipId: membership(AUDITOR),
          holdsCategory: true,
          competenceNote: 'ISO 22000 lead auditor (fictional)',
          declarations: {
            noConsultancy: 'confirmed',
            noEmployment: 'confirmed',
            noManagementInvolvement: 'confirmed',
            confidentiality: 'confirmed',
          },
          conflictNote: null,
        },
      ],
    });
    await native(TEAM_APPROVER, dossier, '/team-decision', {
      teamVersion: 1,
      decision: 'approved',
      independenceAttested: true,
    });
    const planAttachmentId = text(dossier.attachments.get('plan'));
    const reportAttachmentId = text(dossier.attachments.get('report'));
    await native(ADMINISTRATOR, dossier, '/stages/stage-1/plan', {
      startDate: plan.startDate,
      endDate: plan.endDate,
      onSiteDays: plan.onSiteDays,
      remoteDays: '0',
      objectives: 'Evaluate the documented system (fictional).',
      scope: plan.scope,
      planAttachmentId,
      sentToClientOn: addDays(plan.startDate, -7),
      deviationNote: null,
    });
    await native(AUDITOR, dossier, '/stages/stage-1/report', {
      reportDate: plan.endDate,
      documentReviewCompleted: true,
      conclusion: 'ready',
      conclusionNote: 'Ready for Stage 2 (fictional).',
      reportAttachmentId,
      participantListAttachmentId: null,
    });
    const stage2Start = addDays(plan.endDate, 14);
    const stage2End = addDays(stage2Start, 1);
    await native(ADMINISTRATOR, dossier, '/stages/stage-2/plan', {
      startDate: stage2Start,
      endDate: stage2End,
      onSiteDays: stage2Days,
      remoteDays: '0',
      objectives: 'Evaluate the implementation (fictional).',
      scope: plan.scope,
      planAttachmentId,
      sentToClientOn: addDays(stage2Start, -7),
      deviationNote: null,
    });
    await native(AUDITOR, dossier, '/stages/stage-2/report', {
      reportDate: stage2End,
      summary: 'Stage 2 completed as planned (fictional).',
      reportAttachmentId,
      participantListAttachmentId: null,
      annexAttachmentId: null,
    });
  }

  /** Holds every write to one table from another transaction until released. */
  async function holdTable(table: string, mode: 'SHARE' | 'ACCESS EXCLUSIVE') {
    if (!/^[a-z_]+$/u.test(table)) throw new Error('Not a table name.');
    const pool = live().pool;
    const client = await pool.connect();
    await client.query('BEGIN');
    await client.query(`LOCK TABLE ${table} IN ${mode} MODE`);
    let released = false;
    return {
      async waiting(): Promise<boolean> {
        const result = await pool.query<{ total: string }>(
          `SELECT count(*)::text AS total FROM pg_locks
            WHERE relation = $1::regclass AND NOT granted
              AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
          [table],
        );
        return Number(result.rows[0]?.total) > 0;
      },
      async release(): Promise<void> {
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

  try {
    scanner = await openDocumentScannerFixture();
    database = await createIsolatedPostgresTestDatabase({
      baseDatabaseUrl: input.databaseUrl,
      namePrefix: 'audit_eval',
    });
    harness = await createPostgresRestTestHarness({
      databaseUrl: database.targetUrl,
      serverClock: { now: () => clock.now() },
      environment: {
        NODE_ENV: 'test',
        ACCESS_IDENTITY_MODE: 'test',
        ACCESS_BOOTSTRAP_EXTERNAL_PROVIDER: 'deterministic-test',
        ACCESS_BOOTSTRAP_EXTERNAL_SUBJECT: ADMINISTRATOR,
        ACCESS_BOOTSTRAP_WORKSPACE_ID: EVALUATION_WORKSPACE_ID,
        ACCESS_BOOTSTRAP_WORKSPACE_NAME: 'Fictional Evaluation Workspace',
        ACCESS_ACCEPTED_INVITATIONS_JSON: JSON.stringify(
          MEMBERS.filter((subject) => subject !== ADMINISTRATOR).map(
            (subject) => ({
              provider: 'deterministic-test',
              subject,
              workspaceId: EVALUATION_WORKSPACE_ID,
            }),
          ),
        ),
        AUDIT_AGENT_ENABLED: 'true',
        ...scanner.environment,
      },
    });
    for (const subject of MEMBERS) {
      const actor = await expectStatus(
        await call(subject, '/access/current-actor', { company: null }),
        200,
        `actor ${subject}`,
      );
      memberships.set(subject, text(actor.workspaceMembershipId));
    }
    for (const [name, displayName] of [
      ['primary', 'Organism de certificare fictiv principal'],
      ['other', 'Organism de certificare fictiv secundar'],
    ] as const)
      companies[name] = text(
        (
          await expectStatus(
            await call(ADMINISTRATOR, '/companies', {
              method: 'POST',
              company: null,
              body: { displayName },
            }),
            201,
            'create Company',
          )
        ).id,
      );
    for (const companyId of [companies.primary, companies.other]) {
      for (const path of ADMINISTRATOR_GRANTS)
        await grant(ADMINISTRATOR, companyId, path);
      for (const path of TEAM_APPROVER_GRANTS)
        await grant(TEAM_APPROVER, companyId, path);
      for (const path of AUDITOR_GRANTS) await grant(AUDITOR, companyId, path);
    }
    for (const path of REVIEWER_GRANTS)
      await grant(REVIEWER, companies.primary, path);
    for (const path of AGENT_GRANTS)
      await grant(AGENT, companies.primary, path);
    for (const path of AGENT_GRANTS)
      await grant(OTHER_AGENT, companies.other, path);
    for (const definition of FICTIONAL_DOSSIERS) {
      const dossier = await buildDossier(definition);
      // A stays at its recorded application: its draft is reviewed and
      // applied before the native review validates it (native step check).
      if (dossier.key !== 'A') {
        await acceptApplication(dossier);
        await progressToStage2Report(dossier);
      }
    }
  } catch (error) {
    await harness?.close();
    await database?.close();
    await scanner?.close();
    throw error;
  }

  return {
    clock,
    get origin() {
      return live().origin;
    },
    get pool() {
      return live().pool;
    },
    companies,
    membership,
    dossier(key: DossierKey): DossierFixture {
      const dossier = dossiers.get(key);
      if (!dossier) throw new Error(`No dossier ${key}.`);
      return dossier;
    },
    call(subject: string, path: string, options: CallOptions = {}) {
      return call(subject, path, {
        ...options,
        company:
          options.company === undefined ? companies.primary : options.company,
      });
    },
    expectStatus,
    revision,
    acceptApplication,
    progressToStage2Report,
    holdTable,
    /**
     * Gives a member the Workspace right that decides rules. No route grants
     * Workspace rights, so this access configuration is written directly,
     * as the access REST tests do.
     */
    async grantRuleDecisionRight(subject: Member): Promise<void> {
      await live().pool.query(
        "INSERT INTO workspace_permission_grants (workspace_id, workspace_membership_id, permission) VALUES ($1, $2, 'company.assignment.manage')",
        [EVALUATION_WORKSPACE_ID, membership(subject)],
      );
    },
    async close() {
      await harness?.close();
      await database?.close();
      await scanner?.close();
    },
  };
}

export type EvaluationFixture = Awaited<
  ReturnType<typeof openEvaluationFixture>
>;
