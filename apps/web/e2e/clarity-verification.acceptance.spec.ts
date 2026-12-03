import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { withCompanyGrants } from '../src/access/company-grants.test-fixture';
import {
  FakeCertificationServer,
  certificationActor,
  certificationIds,
} from '../src/certification/certification-fake-server';
import {
  preparatoryLifecycle,
  unassignedResponsibility,
} from './actor-context.fixture';
import { isPhoneLayout, openClarity } from './clarity.fixture';

const id = (number: number) =>
  `15370000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const timestamp = '2026-07-03T09:00:00.000Z';
const project = {
  id: certificationIds.project,
  companyId: certificationIds.company,
  clientAccountId: certificationIds.client,
  clientDisplayName: 'Fieldglass Demo',
  title: 'Fieldglass audit sources',
  status: 'preparatory',
  createdAt: timestamp,
};
const batchId = id(1);
const run = {
  id: id(2),
  snapshotHash: 'a'.repeat(64),
  createdAt: timestamp,
  stale: false,
};
const originals = [
  {
    name: 'registration.pdf',
    title: 'Registration',
    text: 'Registered name: Fieldglass Works. Audit proposed for June.',
  },
  {
    name: 'audit-schedule.pdf',
    title: 'Audit schedule',
    text: 'Audit planned for early September. The team has two members.',
  },
];

function sha(bytes: string | Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function fixtureFiles(
  certification: FakeCertificationServer,
  titleSuffix = '',
) {
  return Promise.all(
    originals.map(async ({ name, title: shortTitle, text }, index) => {
      const title = shortTitle + titleSuffix;
      const pdf = await PDFDocument.create();
      pdf.addPage().drawText(text, { x: 40, y: 700 });
      const bytes = Buffer.from(await pdf.save());
      const native = certification.addSource(title);
      Object.assign(native, { fileName: name, bytes, sha256: sha(bytes) });
      const source = {
        id: id(10 + index),
        documentId: native.documentId,
        documentVersionId: native.versionId,
        representationId: native.representationId,
        sourceSha256: native.sha256,
        sizeBytes: bytes.length,
        mediaType: 'application/pdf',
        kind: 'pdf',
        documentTitle: title,
        documentType: 'questionnaire',
        versionNumber: 1,
        versionStatus: 'draft',
        fileName: name,
        language: 'ro',
        extraction: {
          state: 'complete',
          unitsTotal: 1,
          unitsReadable: 1,
          issues: [],
          passages: [{ locator: 'page:1', text, sha256: sha(text) }],
        },
      };
      return { name, bytes, source, native };
    }),
  );
}

function suggest(files: Awaited<ReturnType<typeof fixtureFiles>>) {
  return files.map(({ source }, index) => {
    const [passage] = source.extraction.passages;
    if (!passage) throw new Error('Missing fictional passage.');
    const quote = index === 0 ? 'Fieldglass Works' : 'early September';
    const start = passage.text.indexOf(quote);
    return {
      id: id(50 + index),
      createdAt: timestamp,
      revision: 0,
      proposal: {
        field: index === 0 ? 'legalName' : 'auditDate',
        value: index === 0 ? quote : '2026-09-01',
        rationale:
          index === 0
            ? 'Name transcribed from the filing.'
            : 'Proposed date based on the schedule.',
        citations: [
          {
            sourceId: source.id,
            documentVersionId: source.documentVersionId,
            locator: passage.locator,
            passageSha256: passage.sha256,
            start,
            end: start + quote.length,
            quote,
          },
        ],
      },
    };
  });
}

function seedCase(
  server: FakeCertificationServer,
  files: Awaited<ReturnType<typeof fixtureFiles>>,
) {
  const caseId = server.seed({ orderReference: 'CASE-1537', duration: true });
  const ids = [`manual:${id(70)}`, `R04:${'b'.repeat(32)}`];
  const by = {
    workspaceMembershipId: certificationIds.member,
    displayName: 'Fictional Reviewer',
  };
  const [left, right] = files.map(({ native }, index) => ({
    value: { kind: 'text', text: index === 0 ? 'June' : 'early September' },
    detail: 'page 1',
    source: {
      kind: 'attachment',
      attachment: {
        attachmentId: server.attachAsColleague(caseId, native, 'report'),
        documentId: native.documentId,
        versionId: native.versionId,
        versionNumber: native.versionNumber,
        sourceTitle: native.sourceTitle,
      },
    },
  }));
  const step = (days: string, name: string) => ({
    value: { kind: 'days', days },
    detail: null,
    source: {
      kind: 'step',
      step: name,
      version: 1,
      versionId: `${name}-1`,
      attachment: null,
    },
  });
  const status = {
    verdict: 'to_clarify',
    blocks: null,
    status: 'open',
    openedRevision: 5,
    opened: { by, at: timestamp },
    endedRevision: null,
    resolution: null,
  };
  server.seedDiscrepancy(caseId, {
    ...status,
    id: ids[0],
    origin: 'manual',
    rule: null,
    sequence: 1,
    subject: { kind: 'manual', text: 'Proposed audit month' },
    note: null,
    left,
    right,
  });
  server.seedDiscrepancy(caseId, {
    ...status,
    id: ids[1],
    origin: 'rule',
    rule: 'R04',
    subject: { kind: 'stage_capacity', stage: 'stage_2' },
    left: step('2', 'application'),
    right: step('1', 'duration'),
  });
  return ids;
}

/** The page is never wider than the screen, so nothing scrolls sideways. */
async function fitsInsideScreen(page: Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth <= innerWidth,
  );
}

/** `titleSuffix` lengthens the document titles; `stored` starts with both originals already imported. */
async function serve(page: Page, { titleSuffix = '', stored = false } = {}) {
  const baseActor = certificationActor({
    manager: true,
    approver: true,
    documents: true,
  });
  const actor = {
    ...baseActor,
    activeCompany: {
      id: certificationIds.company,
      displayName: 'Fictional Certification Body',
      workingEvidenceContextCapture: `working-evidence-context.v1.${'a'.repeat(64)}`,
      workingEvidenceClientReadCapture: `working-evidence-client-read.v1.${'b'.repeat(64)}`,
      grants: withCompanyGrants(
        baseActor.activeCompany?.grants,
        {
          bundle: 'company_document_content_uploader',
          version: 'v1',
          assignmentId: 'upload-grant',
        },
        {
          bundle: 'company_document_project_organizer',
          version: 'v1',
          assignmentId: 'organize-grant',
        },
      ),
    },
  };
  const certification = new FakeCertificationServer({ actor: () => actor });
  const files = await fixtureFiles(certification, titleSuffix);
  const discrepancies = seedCase(certification, files);
  const proposals = suggest(files);
  const originalsUploaded = new Set<string>(
    stored ? files.map(({ name }) => name) : [],
  );
  const stages = files.map(() => 'queued');
  let admitted = false;
  let phase = 'paused';
  let revision = 1;
  let running = false;
  let pauseUpload = true;
  const uploading = Promise.withResolvers<void>();
  const allowUpload = Promise.withResolvers<void>();
  const reviews: {
    revision: number;
    decision: string;
    replacementValue?: string;
    actorDisplayName: string;
    recordedAt: string;
    id: string;
  }[] = [];
  const batch = () => ({
    format: 'DOCUMENT_INTAKE_VIEW/1',
    id: batchId,
    projectId: project.id,
    companyId: project.companyId,
    clientId: project.clientAccountId,
    revision,
    phase,
    createdAt: timestamp,
    items: files.map(({ source }, index) => ({
      id: id(60 + index),
      kind: 'file',
      file: {
        kind: 'pdf',
        fileName: source.fileName,
        title: source.documentTitle,
        size: source.sizeBytes,
        sha256: source.sourceSha256,
        language: 'ro',
        purpose: 'Fictional source intake',
      },
      progress: {
        stage: stages[index],
        target: {
          documentId: source.documentId,
          versionId: source.documentVersionId,
        },
        representationId: source.representationId,
        sourceId: source.id,
      },
      attempts: 0,
      failureCount: 0,
      lastAttempt: { outcome: 'none' },
    })),
  });

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const { pathname: path } = new URL(request.url());
    if (!path.startsWith('/api/')) return route.fallback();
    const method = request.method();
    const json = (value: unknown) => route.fulfill({ json: value });
    if (path.includes('/intake-batches')) {
      if (path.endsWith('/intake-batches')) {
        if (method === 'GET')
          return json({ items: admitted ? [batch()] : [], nextBefore: null });
        expect(request.postDataJSON()).toMatchObject({
          expectedClientId: project.clientAccountId,
          items: files.map(({ source }) => ({
            fileName: source.fileName,
            sha256: source.sourceSha256,
          })),
        });
        admitted = true;
        return json(batch());
      }
      if (method === 'GET') return json(batch());
      if (path.endsWith('/state')) phase = 'active';
      else {
        const index = files.findIndex((_, offset) =>
          path.includes(`/items/${id(60 + offset)}/`),
        );
        const file = files[index];
        if (!file) throw new Error(`Unknown synthetic intake item: ${path}`);
        if (path.endsWith('/content')) {
          expect(request.postDataBuffer()).toEqual(file.bytes);
          if (pauseUpload) {
            pauseUpload = false;
            uploading.resolve();
            await allowUpload.promise;
            return route.fulfill({ status: 503 });
          }
          originalsUploaded.add(file.name);
          stages[index] = 'pdf_stored';
        } else {
          switch (stages[index]) {
            case 'queued':
              stages[index] = 'registered';
              break;
            case 'registered':
              stages[index] = 'linked';
              break;
            case 'pdf_stored':
              stages[index] = 'source_stored';
              break;
            case 'source_stored':
              stages[index] = 'complete';
              break;
            default:
              throw new Error('Unexpected advance for a fixture item.');
          }
        }
        if (stages.every((stage) => stage === 'complete')) phase = 'completed';
      }
      revision++;
      return json(batch());
    }
    if (path.endsWith('/dossier-analysis'))
      return json({
        format: 'DOSSIER_ANALYSIS/1',
        sources: files
          .filter(({ name }) => originalsUploaded.has(name))
          .map(({ source }) => source),
        runs: running ? [run] : [],
        runsNextCursor: null,
      });
    if (path.endsWith('/dossier-analysis/inventory'))
      return json({ items: [] });
    if (path.endsWith('/dossier-analysis/harness'))
      return json({ state: 'disconnected', account: null, models: [] });
    if (path.endsWith('/dossier-analysis/harness/jobs'))
      return json({ items: [] });
    const original = files.find(({ source }) =>
      path.endsWith(`/sources/${source.id}/original`),
    );
    if (original && originalsUploaded.has(original.name))
      return route.fulfill({
        body: original.bytes,
        contentType: 'application/pdf',
      });
    if (path.endsWith('/dossier-analysis/runs') && method === 'POST') {
      expect(originalsUploaded.size).toBe(2);
      running = true;
      return json(run);
    }
    if (path.endsWith(`/runs/${run.id}`))
      return json({
        ...run,
        sources: files.map(({ source }) => source),
        candidates: [],
        comparisons: [],
        coverage: {
          truncatedCandidates: false,
          truncatedComparisons: false,
          missingDocuments: [],
          fields: [],
        },
        suggestions: proposals.map((proposal) => ({
          ...proposal,
          revision: reviews.filter((review) => review.id === proposal.id)
            .length,
          reviews: reviews.filter((review) => review.id === proposal.id),
        })),
      });
    const review = proposals.find((proposal) =>
      path.endsWith(`/suggestions/${proposal.id}/reviews`),
    );
    if (review) {
      const body: unknown = request.postDataJSON();
      const first = review.id === proposals[0]?.id;
      expect(body).toEqual(
        first
          ? { decision: 'confirm', expectedRevision: 0 }
          : {
              decision: 'correct',
              expectedRevision: 0,
              replacementValue: '2026-09-04',
            },
      );
      expect(request.headers()['idempotency-key']).toBeTruthy();
      reviews.push({
        id: review.id,
        revision: 1,
        decision: first ? 'confirm' : 'correct',
        replacementValue: first ? undefined : '2026-09-04',
        actorDisplayName: 'Fictional Reviewer',
        recordedAt: timestamp,
      });
      return json({ id: review.id, revision: 1 });
    }
    if (
      path.includes('certification') ||
      path === '/api/access/current-actor'
    ) {
      const response = await certification.fetch(request.url(), {
        method,
        headers: request.headers(),
        body: request.postData(),
      });
      return route.fulfill({
        status: response.status,
        headers: {
          'content-type':
            response.headers.get('content-type') ?? 'application/json',
        },
        body: Buffer.from(await response.arrayBuffer()),
      });
    }
    if (path === '/api/companies') return json([actor.activeCompany]);
    if (path === '/api/clients')
      return json([
        { id: project.clientAccountId, displayName: project.clientDisplayName },
      ]);
    if (path === '/api/projects') return json([project]);
    if (path === `/api/projects/${project.id}`) return json(project);
    if (path.endsWith('/responsible')) return json(unassignedResponsibility);
    if (path.endsWith('/lifecycle')) return json(preparatoryLifecycle);
    if (path.endsWith('/tasks')) return json({ mutable: true, tasks: [] });
    return route.fulfill({ status: 404, json: {} });
  });
  return {
    files,
    uploading,
    allowUpload,
    certification,
    discrepancies,
    reviews,
  };
}

test('imports two originals, verifies proposals with cited text, and resolves two discrepancies in sequence', async ({
  page,
}, info) => {
  const api = await serve(page);
  const width = isPhoneLayout(page) ? 390 : 1440;
  await openClarity(page, '/#projects');
  await page.getByRole('button', { name: /Fieldglass audit sources/ }).click();
  await page.getByRole('tab', { name: 'Dossier analysis' }).click();
  const analysis = page.getByRole('region', { name: 'Dossier analysis' });
  await analysis
    .getByRole('button', { name: 'Import PDF / Word files' })
    .click();
  const intakeDialog = analysis.getByRole('dialog', {
    name: 'Import PDF / Word files',
  });
  const intake = analysis.getByRole('region', {
    name: 'Recoverable file intake',
  });
  await intake.getByLabel('Choose PDF / Word files').setInputFiles(
    api.files.map(({ name, bytes }) => ({
      name,
      buffer: bytes,
      mimeType: 'application/pdf',
    })),
  );
  await intake
    .getByRole('checkbox', { name: /I reviewed the Project/ })
    .check();
  await intake.getByRole('button', { name: 'Register reviewed batch' }).click();
  await intake.getByRole('button', { name: 'Start / resume intake' }).click();
  await api.uploading.promise;
  try {
    await expect(
      page.getByRole('button', { name: 'Back to Projects' }),
    ).toBeDisabled();
    await expect(
      page.getByRole('tab', { name: 'Certification' }),
    ).toBeDisabled();
    await expect(
      intakeDialog.getByRole('button', { name: 'Close' }),
    ).toBeDisabled();
  } finally {
    api.allowUpload.resolve();
  }
  await expect(intake.getByText('Original preserved and selected')).toHaveCount(
    1,
  );
  await expect(
    page.getByRole('button', { name: 'Back to Projects' }),
  ).toBeEnabled();
  await intake.getByRole('button', { name: 'Start / resume intake' }).click();
  await expect(intake.getByText('Original preserved and selected')).toHaveCount(
    2,
  );
  await expect(
    page.getByRole('button', { name: 'Back to Projects' }),
  ).toBeEnabled();
  await intakeDialog.getByRole('button', { name: 'Close' }).click();
  await expect(intakeDialog).toBeHidden();
  await analysis
    .getByRole('heading', { name: 'Dossier analysis' })
    .evaluate((heading) => heading.scrollIntoView({ block: 'start' }));
  await page.screenshot({ path: info.outputPath(`sources-${width}.png`) });
  await analysis.getByRole('button', { name: 'Create run' }).click();
  await analysis.getByRole('button', { name: 'Open run' }).click();
  await analysis.getByRole('button', { name: 'Verify proposals' }).click();
  await analysis
    .getByRole('button', { name: /Fieldglass Works.*Verbatim/ })
    .click();
  await expect(analysis.locator('mark')).toHaveText('Fieldglass Works');
  const download = page.waitForEvent('download');
  await analysis
    .getByRole('figure', { name: /registration.pdf/ })
    .getByRole('button', { name: 'Open original' })
    .click();
  const originalPath = await (await download).path();
  if (!originalPath) throw new Error('Missing exact original download.');
  expect(await readFile(originalPath)).toEqual(api.files[0]?.bytes);
  await analysis
    .getByRole('heading', { name: 'Verify proposals' })
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath(`verification-${width}.png`) });
  await analysis.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(
    analysis.getByRole('button', { name: /Fieldglass Works.*Confirmed/ }),
  ).toBeVisible();
  await analysis.getByRole('button', { name: /2026-09-01.*Inferred/ }).click();
  await expect(analysis.locator('mark')).toHaveText('early September');
  await analysis.getByLabel('Replacement value').fill('2026-09-04');
  await analysis.getByRole('button', { name: 'Correct', exact: true }).click();
  await expect(
    analysis.getByRole('button', { name: /2026-09-04.*Corrected/ }),
  ).toBeVisible();
  expect(api.reviews).toHaveLength(2);

  await page.getByRole('tab', { name: 'Certification', exact: true }).click();
  await page.getByRole('button', { name: 'CASE-1537', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Certification Case · ISO 22000:2018' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Dossier consistency', exact: true })
    .click();
  const consistency = page
    .getByRole('region', { name: 'Dossier consistency' })
    .filter({ has: page.getByRole('button', { name: 'Next discrepancy' }) });
  await expect(consistency.getByText('Discrepancy 1 of 2')).toBeVisible();
  await expect(consistency.locator('mark')).toHaveText([
    'June',
    'early September',
  ]);
  await expect(
    consistency.getByRole('figure', { name: /Registration/ }),
  ).toContainText('Audit proposed for June.');
  await expect(
    consistency.getByRole('figure', { name: /Audit schedule/ }),
  ).toContainText('Audit planned for early September.');
  const linkedDownload = page.waitForEvent('download');
  await consistency
    .getByRole('figure', { name: /Audit schedule/ })
    .getByRole('button', { name: 'Open linked document' })
    .click();
  const linkedPath = await (await linkedDownload).path();
  if (!linkedPath) throw new Error('Missing linked original download.');
  expect(await readFile(linkedPath)).toEqual(api.files[1]?.bytes);
  await consistency.getByText('Discrepancy 1 of 2').scrollIntoViewIfNeeded();
  await page.screenshot({
    path: info.outputPath(`discrepancies-${width}.png`),
  });
  for (const reason of [
    'Checked against the approved duration.',
    'Checked the available audit capacity.',
  ]) {
    await consistency
      .getByRole('button', { name: 'Accept this Discrepancy' })
      .click();
    const form = consistency.getByRole('form', {
      name: 'Accept the Discrepancy',
    });
    await form.getByLabel('Reason').fill(reason);
    await form.getByRole('button', { name: 'Record the acceptance' }).click();
    await expect(form).toBeHidden();
  }
  expect(api.certification.mutations().map(({ body }) => body)).toEqual(
    api.discrepancies.map((id) =>
      expect.objectContaining({ discrepancyId: id, resolution: 'accepted' }),
    ),
  );
  expect(await fitsInsideScreen(page)).toBe(true);
});

test('keeps the dossier analysis view inside the screen when a document title is long', async ({
  page,
}) => {
  const longTitle =
    'Registration with a deliberately long supplier document title that must wrap';
  await serve(page, {
    titleSuffix: longTitle.replace('Registration', ''),
    stored: true,
  });
  await openClarity(page, '/#projects');
  await page.getByRole('button', { name: /Fieldglass audit sources/ }).click();
  await page.getByRole('tab', { name: 'Dossier analysis' }).click();
  const analysis = page.getByRole('region', { name: 'Dossier analysis' });
  // The long title must be on screen, or the width below measures nothing.
  await expect(analysis.getByText(longTitle).first()).toBeVisible();
  expect(await fitsInsideScreen(page)).toBe(true);
});
