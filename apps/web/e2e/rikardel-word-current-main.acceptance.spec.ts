import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { unzipSync } from 'fflate';
import { changeBrowserLocale } from './clarity.fixture';
import { expect as baseExpect, test } from '@playwright/test';
import {
  citeLine,
  fictionalPiece,
  pieceTitled,
  prepareAgentAuditCase,
  selectAndReadDossier,
  startAuditAgentMcp,
  submitDraft,
} from './agent-audit-review.acceptance.fixture';
import {
  certificationMembers,
  record,
  records,
  text,
} from './certification-journey.acceptance.fixture';
import { openCertificationCase } from './certification-navigation.fixture';

const expect = baseExpect.configure({ timeout: 15_000 });
const { manager, approver, reader } = certificationMembers;
const family = 'certification-application';
const frozenModel = 'prisma-iso22000-2018-application/v2';
const label = 'Download Word draft (non-official)';
const dossierUrl = 'http://127.0.0.1:4174/api/audit-assistance';
const questionnaire = fictionalPiece('questionnaire');
const legalName = 'Lactate Exemplu Fictiv SRL';

// The product and operational browser harness leave the pilot off by default.
test.skip(
  process.env.AUDIT_REVIEW_WORD_ENABLED !== 'true',
  'The Word pilot is opt-in.',
);

test('current MCP preparation brief leads to a human-reviewed Clarity Word draft', async ({
  page,
}, info) => {
  test.setTimeout(300_000);
  const journey = await prepareAgentAuditCase(
    page.request,
    `word-main-${randomUUID().slice(0, 8)}`,
    'mixed-coverage',
  );
  const agent = await startAuditAgentMcp(journey.companyId);
  let draftId: string;
  let quote: string;
  try {
    const { selectionId, pieces } = await selectAndReadDossier(
      agent,
      journey.caseId,
    );
    const original = pieceTitled(pieces, questionnaire.title);
    const cited = await citeLine(
      agent,
      selectionId,
      text(original.pieceId),
      'Denumire juridică:',
    );
    quote = cited.quote;
    const submitted = await submitDraft(agent, selectionId, family, [
      {
        key: 'declaredLegalName',
        status: 'proposed',
        value: legalName,
        citations: [cited],
      },
      { key: 'effectiveFte', status: 'to_complete' },
    ]);
    draftId = submitted.draftId;
    // Drive the actual preparation-brief seam on main, not a local-only legacy tool.
    const brief = await agent.value('get_audit_preparation_brief', {
      selectionId,
    });
    expect(brief.caseId).toBe(journey.caseId);
    expect(brief.caseRevision).toBe(submitted.caseRevision);
    expect(record(brief.coverage).absenceEstablished).toBe(false);
    expect(records(brief.families)).toContainEqual(
      expect.objectContaining({
        family,
        modelVersion: frozenModel,
        humanReviewPending: true,
        draft: expect.objectContaining({ draftId, status: 'in_review' }),
      }),
    );
  } finally {
    await agent.close();
  }

  await page.route('**/api/**', (route) =>
    route.fallback({ headers: { ...route.request().headers(), ...approver } }),
  );
  const article = await openCertificationCase(page, 'clarity', journey, {
    section: 'Agent proposals',
  });
  await article
    .getByRole('button', {
      name: /^Certification application Submitted .* In review$/u,
    })
    .click();
  const draft = article.getByRole('article', {
    name: /^Certification application · model /u,
  });
  const field = draft.getByRole('article', { name: 'Legal name', exact: true });
  await expect(field.locator('figure').first().locator('mark')).toHaveText(
    quote,
  );
  const before = await journey.read(manager, journey.base);
  await field.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(draft.getByText('Decision recorded.')).toBeVisible();
  await expect(
    draft.getByText('Proposal revision 2', { exact: true }),
  ).toBeVisible();

  const word = draft.getByRole('button', { name: label, exact: true });
  const reviewButton = draft.getByRole('button', {
    name: 'Export for review (non-official)',
    exact: true,
  });
  await expect(reviewButton).toBeVisible();
  const download = page.waitForEvent('download');
  await word.focus();
  await word.press('Enter');
  const saved = await download;
  expect(saved.suggestedFilename()).toBe(
    `agent-proposal-${draftId.slice(0, 8)}.docx`,
  );
  const file = info.outputPath('fictional-current-main-word-draft.docx');
  await saved.saveAs(file);
  // Keep the two exports of this same fictional draft together for review.
  const pdfDownload = page.waitForEvent('download');
  await reviewButton.click();
  const savedPdf = await pdfDownload;
  expect(savedPdf.suggestedFilename()).toBe(
    `agent-proposal-${draftId.slice(0, 8)}.pdf`,
  );
  const pdfFile = info.outputPath('fictional-current-main-review.pdf');
  await savedPdf.saveAs(pdfFile);
  const { extractDocumentText } =
    await import('../../api/dist/document-text-extraction/index.js');
  const pdf = await extractDocumentText({
    bytes: new Uint8Array(await readFile(pdfFile)),
    kind: 'pdf',
  });
  // The register draws rules and wraps table cells. Check every page's
  // native text and reject any issue beyond those layout warnings.
  expect(pdf.unitsTotal).toBeGreaterThan(0);
  expect(pdf.unitsReadable).toBe(pdf.unitsTotal);
  for (const issue of pdf.issues)
    expect(['vector_content', 'table_continuation']).toContain(issue.code);
  const review = pdf.passages
    .map((passage) => passage.text)
    .join(' ')
    .replace(/\s+/gu, ' ');
  for (const expected of [
    'Non-official draft for review — not a certification body document',
    draftId,
    `Legal name Proposed value ${legalName}`,
    quote,
    'Full-time equivalent Proposed value The agent left this field to complete.',
  ])
    expect(review).toContain(expected);
  const extracted = await extractDocumentText({
    bytes: new Uint8Array(await readFile(file)),
    kind: 'docx',
  });
  expect(extracted.state).toBe('complete');
  const body = extracted.passages.map((passage) => passage.text);
  const attachment = record(
    records(
      (await journey.read(manager, `${journey.base}/documents`)).items,
    ).find((piece) => piece.sourceTitle === questionnaire.title),
  );
  const { documentId, versionId, representationId } = attachment;
  const preserved = await journey.download(
    manager,
    `/documents/${text(documentId)}/versions/${text(versionId)}/content/${text(representationId)}`,
  );
  const digest = createHash('sha256').update(preserved).digest('hex');
  expect(digest).toBe(attachment.sha256);
  await writeFile(
    info.outputPath('fictional-current-main-questionnaire.pdf'),
    preserved,
  );
  expect(body).toContainEqual(
    expect.stringContaining(`Draft identifier: ${draftId} ·`),
  );
  for (const paragraph of [
    'Non-official draft for review — not a certification body document',
    `Legal name: ${legalName}`,
    `${questionnaire.title} · page:1`,
    quote,
    `Document ${text(documentId)} · Version ${text(versionId)} · Representation ${text(representationId)}`,
    `SHA-256 ${digest}`,
    'Full-time equivalent: Information or evidence is missing',
  ])
    expect(body).toContain(paragraph);
  // Changing the interface language relabels the action without exporting.
  for (const [locale, name] of [
    ['ro', 'Descărcați proiectul și dovezile (ZIP)'],
    ['ru', 'Скачать черновик и подтверждения (ZIP)'],
    ['fr', 'Télécharger le brouillon et les justificatifs (ZIP)'],
    ['en', 'Download draft and evidence (ZIP)'],
  ] as const) {
    await changeBrowserLocale(page, locale);
    const action = page.getByRole('button', { name, exact: true });
    await expect(action).toBeVisible();
    await action.scrollIntoViewIfNeeded();
    await expect(action).toBeInViewport({ ratio: 1 });
    await action.screenshot({
      path: info.outputPath(`clarity-review-pack-${locale}.png`),
    });
  }
  const pack = draft.getByRole('button', {
    name: 'Download draft and evidence (ZIP)',
    exact: true,
  });
  const packDownload = page.waitForEvent('download');
  await pack.focus();
  await pack.press('Enter');
  const savedPack = await packDownload;
  expect(savedPack.suggestedFilename()).toBe(
    `agent-proposal-${draftId.slice(0, 8)}.zip`,
  );
  const zipPath = info.outputPath('fictional-current-main-review-pack.zip');
  await savedPack.saveAs(zipPath);
  const archive = unzipSync(await readFile(zipPath));
  expect(Object.keys(archive).sort()).toEqual([
    'index.txt',
    'manifest.json',
    'review.docx',
    'review.pdf',
    'source-01.pdf',
  ]);
  const manifest: unknown = JSON.parse(
    new TextDecoder().decode(archive['manifest.json']),
  );
  expect(manifest).toMatchObject({
    draftId,
    draftRevision: 2,
    caseId: journey.caseId,
    modelVersion: frozenModel,
    originals: [
      {
        path: 'source-01.pdf',
        documentId,
        versionId,
        representationId,
        sha256: digest,
        byteSize: preserved.length,
      },
    ],
    supported: [
      {
        key: 'declaredLegalName',
        citations: [{ path: 'source-01.pdf', locator: 'page:1' }],
      },
    ],
  });
  for (const [path, expected] of [
    ['source-01.pdf', preserved],
    ['review.docx', await readFile(file)],
    ['review.pdf', await readFile(pdfFile)],
  ] as const)
    expect(Buffer.from(archive[path] ?? []).equals(expected), path).toBe(true);
  const index = new TextDecoder().decode(archive['index.txt']);
  for (const expected of [
    'Non-official draft for review',
    draftId,
    'Legal name',
    'source-01.pdf',
    digest,
    'Full-time equivalent',
    'Information or evidence is missing',
  ])
    expect(index).toContain(expected);
  await draft.locator('.clarity-agent-draft-head').screenshot({
    path: info.outputPath('clarity-review-pack.png'),
  });
  expect(await journey.read(manager, journey.base)).toEqual(before);
  const exported = await page.request.get(
    `${dossierUrl}/drafts/${draftId}/export?format=docx`,
    {
      headers: { ...reader, 'x-company-context-id': journey.companyId },
    },
  );
  expect(exported.status()).toBe(404);
  await word.screenshot({
    path: info.outputPath('clarity-current-main-word-action.png'),
  });
});
