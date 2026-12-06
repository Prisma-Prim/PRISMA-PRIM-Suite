import {
  changeMissionLocale,
  chooseMissionCompany,
  missionInterfaces,
  missionProjectRows,
  missionProjects,
  openMissionInterface,
  openMissionSection,
} from './clarity.fixture';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import {
  prepareDossier,
  preserveOversizePdf,
  revokeUpload,
  startNativeVersion,
} from './dossier-analysis.acceptance-fixture';
import {
  clarityProposal,
  clarityProposalWithStatus,
  openClarityProposal,
  returnToClarityAnalysis,
} from './dossier-proposal-review.fixture';
import { openSelect } from './select-option';

for (const mode of missionInterfaces) {
  test.describe(mode, () => {
    test('an editor follows an exact native dossier source through analysis and context export', async ({
      page,
    }, info) => {
      test.setTimeout(180_000);
      const narrow = info.project.name.endsWith('narrow');
      // Clarity frames a passage in a figure; its button sits beside the quote.
      const passages = 'figure, blockquote';
      const fixture = await prepareDossier(
        page.request,
        narrow ? 'Narrow' : 'Desktop',
      );
      await openMissionInterface(page, mode);
      await chooseMissionCompany(page, mode, fixture.companyId);
      await openMissionSection(page, mode, 'Projects');
      const projects = missionProjects(page, mode);
      await missionProjectRows(projects, mode)
        .getByRole('button')
        .filter({ hasText: fixture.title })
        .click();
      await page.getByRole('tab', { name: 'Dossier analysis' }).focus();
      await page.keyboard.press('Enter');
      const selector = page.getByLabel('Document and version');
      const documents = await openSelect(selector);
      await documents
        .getByRole('option', { name: /Dossier Original.*dossier\.pdf/ })
        .click();
      await page.getByRole('button', { name: 'Add PDF' }).click();
      await page.getByLabel('Choose file').setInputFiles({
        name: 'supplement.docx',
        mimeType:
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: fixture.docx,
      });
      await page.getByRole('button', { name: 'Upload DOCX' }).click();
      await expect(page.getByText('supplement.docx')).toBeVisible();
      await page.getByRole('button', { name: 'Create run' }).click();
      await page.getByRole('button', { name: 'Open run' }).first().click();
      await expect(
        page.getByRole('button', { name: 'Context JSON' }),
      ).toBeVisible();
      const contextDownload = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Context JSON' }).click();
      const contextPath = await (await contextDownload).path();
      if (!contextPath) throw new Error('Missing context download');
      const context: unknown = JSON.parse(await readFile(contextPath, 'utf8'));
      expect(JSON.stringify(context)).toContain(fixture.versionId);
      expect(JSON.stringify(context)).toContain('Организация: учебный пример');
      await expect(page.getByText(/partial/i).first()).toBeVisible();
      await page.getByLabel('Query').fill('RO12345678');
      const currentSearch = page.waitForResponse((response) =>
        response.url().includes('/search?'),
      );
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      expect((await currentSearch).status()).toBe(200);
      await expect(page.getByText(/Tax ID: RO12345678/).first()).toBeVisible();
      const originalButton = page
        .locator(passages)
        .filter({ hasText: 'RO12345678' })
        .first()
        .getByRole('button', { name: 'Open original', exact: true });
      await expect(originalButton).toBeVisible();
      const originalDownload = page.waitForEvent('download');
      await originalButton.click();
      const originalPath = await (await originalDownload).path();
      if (!originalPath) throw new Error('Missing original download');
      expect(await readFile(originalPath)).toEqual(fixture.bytes);
      const docxPassage = page
        .locator(passages)
        .filter({ hasText: 'RO87654321' })
        .first();
      await expect(docxPassage).toBeVisible();
      const docxDownload = page.waitForEvent('download');
      await docxPassage.getByRole('button', { name: 'Open original' }).click();
      const docxPath = await (await docxDownload).path();
      if (!docxPath) throw new Error('Missing supplementary original download');
      expect(await readFile(docxPath)).toEqual(fixture.docx);
      const manual = page.getByRole('group', { name: 'Manual suggestion' });
      await manual.getByLabel('Value', { exact: true }).fill('RO12345678');
      await manual
        .getByLabel('Rationale')
        .fill('Review the synthetic tax identifier');
      const citation = manual.getByLabel('Citation passage');
      const citationOptions = await openSelect(citation);
      await citationOptions
        .getByRole('option', { name: /page:1.*RO12345678/ })
        .click();
      await manual.getByRole('button', { name: 'Submit' }).click();
      const analysis = page.getByRole('region', {
        name: 'Dossier analysis',
        exact: true,
      });
      if (mode === 'clarity') await openClarityProposal(analysis, 'RO12345678');
      await page.getByLabel('Replacement value').fill('RO12345679');
      await page.getByRole('button', { name: 'Correct', exact: true }).click();
      await expect(
        mode === 'clarity'
          ? clarityProposal(analysis, 'RO12345679')
          : page.getByText('RO12345679', { exact: false }),
      ).toBeVisible();
      // The Clarity row also shows the corrected status, in the page language.
      if (mode === 'clarity')
        await expect(
          clarityProposalWithStatus(analysis, 'RO12345679', 'corrected'),
        ).toBeVisible();
      await expect(
        page
          .getByRole('paragraph')
          .filter({ hasText: 'Review the synthetic tax identifier' }),
      ).toBeVisible();
      if (mode === 'clarity') await returnToClarityAnalysis(analysis);
      await startNativeVersion(
        page.request,
        fixture.companyId,
        fixture.documentId,
      );
      await page.getByRole('button', { name: 'Open run' }).first().click();
      await expect(page.getByText('Historical / stale').first()).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Open run' }).first().locator('..'),
      ).toContainText('Historical / stale');
      if (mode === 'clarity') await openClarityProposal(analysis, 'RO12345679');
      await expect(
        page.getByRole('button', { name: 'Correct', exact: true }),
      ).toHaveCount(0);
      if (mode === 'clarity') await returnToClarityAnalysis(analysis);
      await changeMissionLocale(page, mode, 'en', narrow ? 'ru' : 'ro');
      await expect(
        page
          .getByText(
            narrow
              ? 'Графические элементы не интерпретированы; доступный текст сохранён.'
              : 'Elementele grafice nu sunt interpretate; textul disponibil este păstrat.',
            { exact: false },
          )
          .first(),
      ).toBeVisible();
      await expect(docxPassage).toBeVisible();
      await page.screenshot({
        path: info.outputPath(
          `dossier-analysis-${narrow ? 'narrow' : 'desktop'}.png`,
        ),
        fullPage: true,
      });
      await changeMissionLocale(page, mode, narrow ? 'ru' : 'ro', 'en');
      await revokeUpload(page.request, fixture.companyId);
      await page.reload();
      await chooseMissionCompany(page, mode, fixture.companyId);
      await openMissionSection(page, mode, 'Projects');
      await missionProjectRows(missionProjects(page, mode), mode)
        .getByRole('button')
        .filter({ hasText: fixture.title })
        .click();
      await page.getByRole('tab', { name: 'Dossier analysis' }).click();
      await page.getByRole('button', { name: 'Open run' }).first().click();
      await expect(
        page.getByRole('button', { name: 'Context JSON' }),
      ).toBeVisible();
      await page.getByLabel('Query').fill('RO12345678');
      await expect(
        page.getByRole('button', { name: 'Search', exact: true }),
      ).toBeDisabled();
      await page
        .getByRole('checkbox', { name: 'Search this historical run' })
        .check();
      const historicalSearch = page.waitForResponse((response) =>
        response.url().includes('/search?'),
      );
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      const historicalResult = await historicalSearch;
      expect(historicalResult.status()).toBe(200);
      expect(new URL(historicalResult.url()).searchParams.get('history')).toBe(
        'true',
      );
      const readerPassage = page
        .locator(passages)
        .filter({ hasText: 'RO12345678' })
        .first();
      await expect(readerPassage).toBeVisible();
      const readerDownload = page.waitForEvent('download');
      await readerPassage
        .getByRole('button', { name: 'Open original' })
        .click();
      const readerPath = await (await readerDownload).path();
      if (!readerPath) throw new Error('Missing reader original download');
      expect(await readFile(readerPath)).toEqual(fixture.bytes);
      await expect(
        page.getByRole('button', { name: 'Create run' }),
      ).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Add PDF' })).toHaveCount(
        0,
      );
      if (mode === 'clarity') await openClarityProposal(analysis, 'RO12345679');
      await expect(
        page.getByRole('button', { name: 'Correct', exact: true }),
      ).toHaveCount(0);
    });

    test('an editor learns why a preserved PDF above the analysis bound is refused, then adds another document', async ({
      page,
    }, info) => {
      test.setTimeout(120_000);
      const narrow = info.project.name.endsWith('narrow');
      const width = narrow ? 'Narrow' : 'Desktop';
      const fixture = await prepareDossier(page.request, `Bound ${width}`);
      const oversize = await preserveOversizePdf(page.request, fixture, width);
      await openMissionInterface(page, mode);
      await chooseMissionCompany(page, mode, fixture.companyId);
      await openMissionSection(page, mode, 'Projects');
      await missionProjectRows(missionProjects(page, mode), mode)
        .getByRole('button')
        .filter({ hasText: fixture.title })
        .click();
      await page.getByRole('tab', { name: 'Dossier analysis' }).click();
      const analysis = page.getByRole('region', {
        name: 'Dossier analysis',
        exact: true,
      });
      const controls = analysis.getByRole('group', {
        name: 'Document and version',
      });
      const selector = page.getByLabel('Document and version');
      const addPdf = controls.getByRole('button', { name: 'Add PDF' });
      const choose = async (document: RegExp) => {
        const documents = await openSelect(selector);
        await documents.getByRole('option', { name: document }).click();
      };
      await choose(/Oversize Agreement.*oversize-agreement\.pdf/);
      const selection = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          response.url().endsWith('/dossier-analysis/sources'),
      );
      await addPdf.click();
      expect((await selection).status()).toBe(413);
      await expect(controls.getByRole('alert')).toHaveText(
        'This PDF is larger than 5 MiB, the largest size the analysis accepts for one source. It stays preserved, but it was not added to the analysis. Choose a smaller copy of this PDF, or another document.',
      );
      await expect(
        analysis.getByText('No analysis sources yet.'),
      ).toBeVisible();
      await expect(analysis.getByRole('button', { name: 'Retry' })).toHaveCount(
        0,
      );
      await expect(
        analysis.getByText('Action could not be completed.', { exact: false }),
      ).toHaveCount(0);
      // The group and the region take the page language; the alert keeps its place.
      const refusal = page.locator('fieldset').getByRole('alert');
      await refusal.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: info.outputPath('analysis-pdf-too-large-en.png'),
      });
      const locale = narrow ? 'ru' : 'ro';
      await changeMissionLocale(page, mode, 'en', locale);
      await expect(refusal).toHaveText(
        narrow
          ? 'Этот PDF больше 5 МиБ, максимального размера одного источника анализа. Он остаётся сохранённым, но в анализ не добавлен. Выберите копию этого PDF меньшего размера или другой документ.'
          : 'Acest PDF depășește 5 MiB, dimensiunea maximă acceptată de analiză pentru o sursă. Rămâne păstrat, dar nu a fost adăugat la analiză. Alegeți o copie mai mică a acestui PDF sau un alt document.',
      );
      await refusal.scrollIntoViewIfNeeded();
      const dimensions = await page.evaluate(() => ({
        viewport: innerWidth,
        document: document.documentElement.scrollWidth,
      }));
      expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);
      await page.screenshot({
        path: info.outputPath(`analysis-pdf-too-large-${locale}.png`),
      });
      await changeMissionLocale(page, mode, locale, 'en');
      await choose(/Dossier Original.*dossier\.pdf/);
      await expect(refusal).toHaveCount(0);
      await addPdf.click();
      const sources = analysis.getByRole('listitem');
      await expect(sources.filter({ hasText: 'dossier.pdf' })).toBeVisible();
      await expect(
        sources.filter({ hasText: 'oversize-agreement.pdf' }),
      ).toHaveCount(0);
      // The refusal left the preserved PDF as its Document holds it.
      expect((await oversize.preserved()).equals(oversize.bytes)).toBe(true);
    });
  });
}
