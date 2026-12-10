import type { ServerClock } from '../clock/server-clock.js';
import { randomUUID } from 'node:crypto';
import { strToU8, zipSync } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { expect } from 'vitest';
import {
  CERTIFICATION_OWNER,
  openCertificationFixture,
  record,
  text,
} from '../certification/certification.test-support.js';
import type { ReadingRuntime } from './reading-runtime.js';

/**
 * Shared world of the agent audit assistance coverage tests: one isolated
 * database and App from the certification fixture, the agent channel and the
 * human channel as their actors call them, and fictional PDF and DOCX pieces
 * built deterministically in memory. Everything goes through PRISMA's public
 * API; SQL is left to each test, for counts and for the few states no route
 * can produce (a crashed step's lease).
 */

export { CERTIFICATION_OWNER, record, text };
export type CertificationFixture = Awaited<
  ReturnType<typeof openCertificationFixture>
>;

export function rows(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error('Expected a public array.');
  return value.map(record);
}

export async function json(
  response: Response,
  status: number,
): Promise<Record<string, unknown>> {
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(status);
  return record(body);
}

export async function code(response: Response, status: number) {
  return text((await json(response, status)).code);
}

/** A 1×1 PNG: drawn alone, it makes a page without native text. */
const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/** One page: native text lines, or an image and nothing else (a scan). */
export type FictionalPage = readonly string[] | 'image-only';

/** A fictional PDF with fixed metadata, so the same pages give the same bytes. */
export async function fictionalPdf(
  pages: readonly FictionalPage[],
): Promise<Uint8Array<ArrayBuffer>> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const instant = new Date('2026-01-15T00:00:00Z');
  pdf.setCreationDate(instant);
  pdf.setModificationDate(instant);
  const image = pages.includes('image-only')
    ? await pdf.embedPng(PIXEL_PNG)
    : null;
  for (const lines of pages) {
    const page = pdf.addPage([595, 842]);
    if (lines === 'image-only') {
      if (image)
        page.drawImage(image, { x: 60, y: 300, width: 400, height: 400 });
      continue;
    }
    lines.forEach((line, index) =>
      page.drawText(line, { x: 40, y: 780 - index * 30, size: 12, font }),
    );
  }
  return new Uint8Array(await pdf.save({ useObjectStreams: false }));
}

function escapeXml(value: string): string {
  return value
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;');
}

/**
 * A minimal fictional DOCX, zipped in memory as the Dossier Analysis tests do
 * (no new dependency). An empty string is an empty paragraph.
 */
export function fictionalDocx(
  paragraphs: readonly string[],
): Uint8Array<ArrayBuffer> {
  const body = paragraphs
    .map((paragraph) =>
      paragraph === ''
        ? '<w:p/>'
        : `<w:p><w:r><w:t xml:space="preserve">${escapeXml(paragraph)}</w:t></w:r></w:p>`,
    )
    .join('');
  const parts: Record<string, string> = {
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="root" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/_rels/document.xml.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>',
    'word/document.xml': `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
  };
  return zipSync(
    Object.fromEntries(
      Object.entries(parts).map(([name, value]) => [name, strToU8(value)]),
    ),
    { mtime: new Date('2026-01-15T00:00:00Z') },
  );
}

interface ChannelOptions {
  subject?: string;
  method?: 'GET' | 'POST';
  body?: unknown;
  key?: string;
  /** Company context; the fixture's Company by default. */
  company?: string;
  signal?: AbortSignal;
}

export interface DraftFieldProposal {
  key: string;
  status: 'proposed' | 'to_complete';
  value?: string;
  citations?: { pieceId: string; locator: string; quote: string }[];
}

/** The fixture plus both channels and the native steps the tests drive. */
export async function openCoverageWorld(input: {
  databaseUrl: string;
  namePrefix: string;
  workspaceId: string;
  additionalSubjects?: readonly string[];
  readingRuntime?: ReadingRuntime;
  serverClock?: ServerClock;
}) {
  process.env.AUDIT_AGENT_ENABLED = 'true';
  const fixture = await openCertificationFixture({
    databaseUrl: input.databaseUrl,
    namePrefix: input.namePrefix,
    workspaceId: input.workspaceId,
    additionalSubjects: input.additionalSubjects,
    readingRuntime: input.readingRuntime,
    serverClock: input.serverClock,
  });
  const probe = await fixture.call(
    CERTIFICATION_OWNER,
    '/access/current-actor',
    { company: null },
  );
  const origin = new URL(probe.url).origin;
  const project = await fixture.databasePool.query<{ client: string }>(
    'SELECT client_account_id AS client FROM projects WHERE id = $1',
    [fixture.projectId],
  );
  const clientId = text(project.rows[0]?.client);

  function identity(subject: string) {
    return {
      'x-test-external-provider': 'deterministic-test',
      'x-test-external-subject': subject,
      'x-test-display-name': `Synthetic ${subject}`,
      'x-test-email': `${subject}@example.test`,
    };
  }

  /** The agent channel, with declared (never trusted) client and model labels. */
  function agent(path: string, options: ChannelOptions = {}) {
    return fetch(`${origin}/api/audit-agent${path}`, {
      method: options.method ?? 'GET',
      headers: {
        ...identity(options.subject ?? CERTIFICATION_OWNER),
        'x-company-context-id': options.company ?? fixture.companyId,
        'x-agent-client': 'fictional-client/1.0',
        'x-agent-model': 'fictional-model',
        'content-type': 'application/json',
        'idempotency-key': options.key ?? randomUUID(),
      },
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.body === undefined
        ? {}
        : { body: JSON.stringify(options.body) }),
    });
  }

  /** The human channel, as the ordinary web actor. */
  function human(path: string, options: ChannelOptions = {}) {
    return fixture.call(
      options.subject ?? CERTIFICATION_OWNER,
      `/audit-assistance${path}`,
      {
        method: options.method ?? 'GET',
        body: options.body,
        key: options.key,
        company: options.company,
      },
    );
  }

  async function caseRevision(caseId: string, company?: string) {
    const body = await json(
      await fixture.call(
        CERTIFICATION_OWNER,
        `/certification-cases/${caseId}`,
        {
          company,
        },
      ),
      200,
    );
    const revision = body.revision;
    if (typeof revision !== 'number') throw new Error('Expected a revision.');
    return revision;
  }

  /** One native certification command at the Case's current revision. */
  async function native(
    subject: string,
    caseId: string,
    path: string,
    body: Record<string, unknown>,
    company?: string,
  ) {
    return json(
      await fixture.call(subject, `/certification-cases/${caseId}${path}`, {
        method: 'POST',
        company,
        body: {
          expectedRevision: await caseRevision(caseId, company),
          ...body,
        },
      }),
      201,
    );
  }

  async function register(input: {
    type: 'received-audit-source' | 'project-source';
    clientId: string;
    title: string;
    company?: string;
  }) {
    const document = await fixture.created(
      await fixture.call(CERTIFICATION_OWNER, '/documents', {
        method: 'POST',
        company: input.company,
        body: {
          type: input.type,
          clientId: input.clientId,
          title: input.title,
          purpose: 'Fictional piece of the agent audit coverage tests',
        },
      }),
    );
    return {
      documentId: text(document.id),
      versionId: text(record(document.version).id),
    };
  }

  async function upload(input: {
    documentId: string;
    versionId: string;
    bytes: Uint8Array<ArrayBuffer>;
    company?: string;
    expectedRevision?: number;
  }) {
    const uploaded = await fetch(
      `${origin}/api/documents/${input.documentId}/versions/${input.versionId}/content?expectedRevision=${input.expectedRevision ?? 1}&fileName=fictional.pdf`,
      {
        method: 'POST',
        headers: {
          ...identity(CERTIFICATION_OWNER),
          'x-company-context-id': input.company ?? fixture.companyId,
          'content-type': 'application/pdf',
          'idempotency-key': randomUUID(),
        },
        body: input.bytes,
      },
    );
    return text((await fixture.created(uploaded)).representationId);
  }

  /** A received, officially designated Case attachment; returns its attachment id. */
  async function attachPdf(input: {
    caseId: string;
    role: string;
    title: string;
    bytes: Uint8Array<ArrayBuffer>;
    clientId?: string;
    company?: string;
  }) {
    const { documentId, versionId } = await register({
      type: 'received-audit-source',
      clientId: input.clientId ?? clientId,
      title: input.title,
      company: input.company,
    });
    const representationId = await upload({
      documentId,
      versionId,
      bytes: input.bytes,
      company: input.company,
    });
    const designated = await fixture.call(
      CERTIFICATION_OWNER,
      `/documents/${documentId}/versions/${versionId}/official-designation`,
      {
        method: 'POST',
        company: input.company,
        body: { expectedRevision: 2 },
      },
    );
    expect(designated.status).toBe(200);
    await fixture.created(
      await fixture.call(
        CERTIFICATION_OWNER,
        `/certification-cases/${input.caseId}/documents`,
        {
          method: 'POST',
          company: input.company,
          body: {
            expectedRevision: await caseRevision(input.caseId, input.company),
            role: input.role,
            documentId,
            versionId,
            representationId,
          },
        },
      ),
    );
    const attached = rows(
      (
        await json(
          await fixture.call(
            CERTIFICATION_OWNER,
            `/certification-cases/${input.caseId}/documents`,
            { company: input.company },
          ),
          200,
        )
      ).items,
    );
    return text(attached.find((item) => item.documentId === documentId)?.id);
  }

  /**
   * A Project source: a draft working document linked to the Project, with a
   * PDF when bytes are given and with no supported representation otherwise.
   */
  async function projectSource(input: {
    projectId: string;
    clientId: string;
    title: string;
    bytes: Uint8Array<ArrayBuffer> | null;
  }) {
    const { documentId, versionId } = await register({
      type: 'project-source',
      clientId: input.clientId,
      title: input.title,
    });
    if (input.bytes)
      await upload({ documentId, versionId, bytes: input.bytes });
    await fixture.created(
      await fixture.call(
        CERTIFICATION_OWNER,
        `/documents/${documentId}/project-association`,
        {
          method: 'POST',
          body: {
            action: 'link',
            projectId: input.projectId,
            expectedRevision: 0,
          },
        },
      ),
    );
    return { documentId, versionId };
  }

  /** Selects a supplementary DOCX source through Dossier Analysis intake. */
  function docxSource(input: {
    projectId: string;
    documentId: string;
    versionId: string;
    bytes: Uint8Array<ArrayBuffer>;
  }) {
    const query = new URLSearchParams({
      documentId: input.documentId,
      documentVersionId: input.versionId,
      fileName: 'fictional.docx',
      language: 'en',
    });
    return fetch(
      `${origin}/api/projects/${input.projectId}/dossier-analysis/sources/docx?${query.toString()}`,
      {
        method: 'POST',
        headers: {
          ...identity(CERTIFICATION_OWNER),
          'x-company-context-id': fixture.companyId,
          'content-type':
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'idempotency-key': randomUUID(),
        },
        body: input.bytes,
      },
    );
  }

  /** A new Client with its legal entity and Project in a Company. */
  async function clientProject(input: { name: string; company?: string }) {
    const client = text(
      (
        await fixture.created(
          await fixture.call(CERTIFICATION_OWNER, '/clients', {
            method: 'POST',
            company: input.company,
            body: { displayName: input.name },
          }),
        )
      ).id,
    );
    const entityId = text(
      record(
        (
          await fixture.created(
            await fixture.call(
              CERTIFICATION_OWNER,
              `/clients/${client}/legal-entities`,
              {
                method: 'POST',
                company: input.company,
                body: {
                  expectedClientVersion: 1,
                  legalName: `${input.name} SRL`,
                  taxId: null,
                  legalAddress: 'Str. Exemplu 1, Demo City',
                },
              },
            ),
          )
        ).legalEntity,
      ).id,
    );
    const projectId = text(
      (
        await fixture.created(
          await fixture.call(CERTIFICATION_OWNER, '/projects', {
            method: 'POST',
            company: input.company,
            body: {
              title: `Certification ISO 22000 — ${input.name}`,
              clientAccountId: client,
            },
          }),
        )
      ).id,
    );
    return { clientId: client, entityId, projectId };
  }

  /**
   * Opens a Case of a Project, with a fresh order reference unless one is
   * given; the application is recorded when facts are given.
   */
  async function openCase(input: {
    projectId: string;
    entityId: string;
    facts: Record<string, unknown> | null;
    company?: string;
    orderReference?: string;
  }) {
    const caseId = text(
      (
        await fixture.created(
          await fixture.call(
            CERTIFICATION_OWNER,
            `/projects/${input.projectId}/certification-cases`,
            {
              method: 'POST',
              company: input.company,
              body: {
                clientLegalEntityId: input.entityId,
                orderReference:
                  input.orderReference ?? `CERT-${randomUUID().slice(0, 8)}`,
              },
            },
          ),
        )
      ).id,
    );
    if (input.facts)
      await native(
        CERTIFICATION_OWNER,
        caseId,
        '/application',
        { facts: input.facts },
        input.company,
      );
    return caseId;
  }

  /** Lists the dossiers page by page, then selects one by echoing its order reference. */
  async function select(
    caseId: string,
    options: { subject?: string; company?: string } = {},
  ) {
    const listed: Record<string, unknown>[] = [];
    let cursor: unknown = null;
    do {
      const page = await json(
        await agent(
          typeof cursor === 'string'
            ? `/dossiers?cursor=${encodeURIComponent(cursor)}`
            : '/dossiers',
          options,
        ),
        200,
      );
      listed.push(...rows(page.items));
      cursor = page.nextCursor;
    } while (typeof cursor === 'string');
    const orderReference = text(
      listed.find((entry) => entry.caseId === caseId)?.orderReference,
    );
    return text(
      (
        await json(
          await agent('/selections', {
            ...options,
            method: 'POST',
            body: { caseId, orderReference },
          }),
          201,
        )
      ).selectionId,
    );
  }

  /** Every piece of a selection over its pages, with the last page's other fields. */
  async function pieces(
    selectionId: string,
    options: { subject?: string; company?: string } = {},
  ): Promise<Record<string, unknown>> {
    let page = await json(
      await agent(`/selections/${selectionId}/pieces`, options),
      200,
    );
    const all = [...rows(page.pieces)];
    let cursor = page.nextCursor;
    while (typeof cursor === 'string') {
      page = await json(
        await agent(
          `/selections/${selectionId}/pieces?cursor=${encodeURIComponent(cursor)}`,
          options,
        ),
        200,
      );
      all.push(...rows(page.pieces));
      cursor = page.nextCursor;
    }
    return { ...page, pieces: all };
  }

  /** Reads every pending piece in steps of five; returns each step receipt. */
  async function readAll(
    selectionId: string,
    options: { subject?: string; company?: string } = {},
  ) {
    const receipts: Record<string, unknown>[] = [];
    for (let step = 0; step < 100; step += 1) {
      const receipt = await json(
        await agent(`/selections/${selectionId}/reading-steps`, {
          ...options,
          method: 'POST',
          body: { maxPieces: 5 },
        }),
        200,
      );
      receipts.push(receipt);
      if (receipt.remaining === 0) return receipts;
    }
    throw new Error('The dossier did not finish reading.');
  }

  /** The current form model of a family for the selection's actor. */
  async function formModel(
    selectionId: string,
    family: string,
    options: { subject?: string; company?: string } = {},
  ) {
    return json(
      await agent(`/selections/${selectionId}/form-models/${family}`, options),
      200,
    );
  }

  /** Submits a draft bound to the current model, Case revision and reading snapshot. */
  async function submit(input: {
    selectionId: string;
    family: string;
    fields: readonly DraftFieldProposal[];
    subject?: string;
    company?: string;
  }) {
    const options = { subject: input.subject, company: input.company };
    const model = await formModel(input.selectionId, input.family, options);
    return agent(`/selections/${input.selectionId}/drafts`, {
      ...options,
      method: 'POST',
      body: {
        family: input.family,
        modelVersion: model.modelVersion,
        caseRevision: model.caseRevision,
        readingSnapshotHash: model.readingSnapshotHash,
        fields: input.fields,
      },
    });
  }

  /** Field outcomes of a submitted draft, keyed by field. */
  async function drafted(response: Response) {
    const body = await json(response, 201);
    return {
      draftId: text(body.draftId),
      preview: record(body.nativePayloadPreview),
      fields: Object.fromEntries(
        rows(body.fields).map((field) => [
          text(field.key),
          { outcome: field.outcome, codes: field.codes },
        ]),
      ),
    };
  }

  /** The human channel's view of one draft of a Case. */
  async function draftView(
    caseId: string,
    draftId: string,
    options: { subject?: string; company?: string } = {},
  ) {
    const drafts = rows(
      (await json(await human(`/cases/${caseId}/drafts`, options), 200)).drafts,
    );
    const draft = drafts.find((entry) => entry.draftId === draftId);
    if (!draft) throw new Error(`Draft ${draftId} is not listed.`);
    return draft;
  }

  return {
    fixture,
    origin,
    clientId,
    agent,
    human,
    caseRevision,
    native,
    upload,
    attachPdf,
    projectSource,
    docxSource,
    clientProject,
    openCase,
    select,
    pieces,
    readAll,
    formModel,
    submit,
    drafted,
    draftView,
    close: () => fixture.close(),
  };
}

export type CoverageWorld = Awaited<ReturnType<typeof openCoverageWorld>>;

/** The field of a human-channel draft view. */
export function viewField(draft: Record<string, unknown>, key: string) {
  const field = rows(draft.fields).find((entry) => entry.key === key);
  if (!field) throw new Error(`Field ${key} is not in the draft view.`);
  return field;
}

/** Polls a condition every 50 ms for at most 20 seconds. */
export async function until(
  condition: () => Promise<boolean>,
  what: string,
): Promise<void> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Timed out waiting for ${what}.`);
}
