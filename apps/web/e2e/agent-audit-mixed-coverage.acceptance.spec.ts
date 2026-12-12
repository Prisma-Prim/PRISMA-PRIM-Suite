import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect as baseExpect, test } from '@playwright/test';
import {
  compactPdfText,
  inspectCommercialPdf,
} from '../../api/src/commercial-pdf/pdf-inspection.test-support.mjs';
import {
  citeLine,
  fictionalLine,
  fictionalPiece,
  PAGE_LIMITED_SOURCE,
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
const { manager, approver: reviewer } = certificationMembers;
const questionnaire = fictionalPiece('questionnaire');
const scan = fictionalPiece('registration-scan');
const legalName = 'Lactate Exemplu Fictiv SRL';
const legalNameLabel = 'Denumire juridică:';

async function pdfText(bytes: Uint8Array) {
  const pages = await inspectCommercialPdf(bytes);
  expect(pages.length).toBeGreaterThan(0);
  return compactPdfText(pages.map((page) => page.text).join('\n'));
}

test('mixed dossier coverage stays unknown while a separate Clarity reviewer applies traceable evidence', async ({
  page,
}, info) => {
  test.setTimeout(300_000);
  const journey = await prepareAgentAuditCase(
    page.request,
    `mixed-${randomUUID().slice(0, 8)}`,
    'mixed-coverage',
  );
  const incompleteSource = await journey.addPageLimitedSource();
  // Independent inspection includes the conflicting value on the final page.
  expect(await pdfText(incompleteSource)).toContain(
    compactPdfText(`Legal name: ${PAGE_LIMITED_SOURCE.legalName}`),
  );

  const before = await journey.read(manager, journey.base);
  const agent = await startAuditAgentMcp(journey.companyId);
  try {
    const { selectionId, pieces } = await selectAndReadDossier(
      agent,
      journey.caseId,
    );
    const readable = pieceTitled(pieces, questionnaire.title);
    const pageLimited = pieceTitled(pieces, PAGE_LIMITED_SOURCE.title);
    const imageOnly = pieceTitled(pieces, scan.title);

    expect(readable).toMatchObject({ state: 'readable', reason: null });
    expect(pageLimited).toMatchObject({
      state: 'partial',
      reason: 'partially_readable',
      unitsReadable: 200,
      unitsTotal: 201,
    });
    expect(imageOnly).toMatchObject({
      state: 'unreadable',
      reason: 'no_native_text',
      unitsReadable: 0,
    });

    const missing = await agent.value('get_dossier_findings', {
      selectionId,
      field: 'validUntil',
    });
    expect(missing).toMatchObject({
      dossierState: 'incomplete',
      absenceEstablished: false,
      fields: [
        { field: 'validUntil', evidence: 'not_establishable', candidates: [] },
      ],
    });

    const citation = await citeLine(
      agent,
      selectionId,
      text(readable.pieceId),
      legalNameLabel,
    );
    expect(citation.quote).toBe(fictionalLine(questionnaire, legalNameLabel));
    const finding = await agent.value('get_dossier_findings', {
      selectionId,
      field: 'legalName',
    });
    const [field] = records(finding.fields);
    expect(field).toMatchObject({ field: 'legalName', evidence: 'found' });
    const candidates = records(record(field).candidates);
    expect(candidates).toContainEqual(
      expect.objectContaining({
        pieceId: citation.pieceId,
        locator: citation.locator,
        quote: legalName,
        value: legalName,
      }),
    );
    expect(candidates.map((candidate) => candidate.value)).not.toContain(
      PAGE_LIMITED_SOURCE.legalName,
    );
    expect(candidates.map((candidate) => candidate.pieceId)).not.toContain(
      pageLimited.pieceId,
    );

    const submitted = await submitDraft(
      agent,
      selectionId,
      'certification-application',
      [
        {
          key: 'declaredLegalName',
          status: 'proposed',
          value: legalName,
          citations: [citation],
        },
      ],
    );
    expect(submitted.fields).toEqual([
      expect.objectContaining({
        key: 'declaredLegalName',
        status: 'proposed',
      }),
    ]);
    // Submitting a proposal must not update the recorded application.
    expect(await journey.read(manager, journey.base)).toEqual(before);
  } finally {
    await agent.close();
  }

  await page.route('**/api/**', (route) =>
    route.fallback({ headers: { ...route.request().headers(), ...reviewer } }),
  );
  const article = await openCertificationCase(page, 'clarity', journey, {
    section: 'Dossier pieces',
  });
  const register = article.getByRole('region', { name: 'Dossier pieces' });
  const pageLimitedPiece = register.getByRole('article', {
    name: PAGE_LIMITED_SOURCE.title,
    exact: true,
  });
  await expect(pageLimitedPiece).toContainText(
    'Partly readable: 200 of 201 parts',
  );
  await expect(pageLimitedPiece).toContainText(
    'never proves that a fact is absent',
  );
  await expect(
    register.getByRole('article', { name: scan.title }),
  ).toContainText('Unreadable: no text layer');
  await pageLimitedPiece.screenshot({
    path: info.outputPath('page-limited-piece.png'),
  });

  // Reopen with the separate human identity and review the exact passage.
  const proposal = await openCertificationCase(page, 'clarity', journey, {
    section: 'Agent proposals',
  });
  await proposal
    .getByRole('button', {
      name: /^Certification application Submitted .* In review$/u,
    })
    .click();
  const draft = proposal.getByRole('article', {
    name: /^Certification application · model /u,
  });
  const name = draft.getByRole('article', { name: 'Legal name', exact: true });
  const passage = name.locator('figure').first();
  const exactQuote = fictionalLine(questionnaire, legalNameLabel);
  await expect(passage).toContainText(questionnaire.title);
  await expect(passage).toContainText(
    'Case attachment: Application questionnaire · Page 1',
  );
  await expect(passage.locator('mark')).toHaveText(exactQuote);
  await name.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(draft.getByText('Decision recorded.')).toBeVisible();
  expect(await journey.read(manager, journey.base)).toEqual(before);
  await draft.getByRole('button', { name: 'Apply reviewed values' }).click();
  await page
    .getByRole('dialog')
    .or(page.getByRole('alertdialog'))
    .getByRole('button', { name: 'Apply', exact: true })
    .click();
  await expect(draft).toContainText('Recorded, not validated');
  await expect(
    draft.getByRole('note').filter({ hasText: /Applied .* as Case revision/u }),
  ).toContainText('Workspace Owner');
  const after = await journey.read(manager, journey.base);
  expect(after.revision).toBe(Number(before.revision) + 1);
  const previous = record(record(before.application).value);
  expect(previous.declaredLegalName).not.toBe(legalName);
  expect(record(record(after.application).value)).toEqual({
    ...previous,
    declaredLegalName: legalName,
  });

  const downloaded = page.waitForEvent('download');
  await draft
    .getByRole('button', { name: 'Export for review (non-official)' })
    .click();
  const exported = await downloaded;
  expect(exported.suggestedFilename()).toMatch(
    /^agent-proposal-[0-9a-f]{8}\.pdf$/u,
  );
  const exportPath = info.outputPath('mixed-dossier-review.pdf');
  await exported.saveAs(exportPath);
  const exportedText = await pdfText(await readFile(exportPath));
  for (const value of [
    'Non-official draft for review',
    'Recorded, not validated',
    questionnaire.title,
    'Application questionnaire · Page 1',
    exactQuote,
  ])
    expect(exportedText).toContain(compactPdfText(value));
  expect(exportedText).not.toContain(
    compactPdfText(PAGE_LIMITED_SOURCE.legalName),
  );
  await name.screenshot({ path: info.outputPath('reviewed-source.png') });
});
