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
  preserveLargePdf,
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

    test('an editor adds a preserved 25 MiB PDF to the analysis and opens the exact original', async ({
      page,
    }, info) => {
      test.setTimeout(120_000);
      const narrow = info.project.name.endsWith('narrow');
      const width = narrow ? 'Narrow' : 'Desktop';
      const fixture = await prepareDossier(page.request, `Bound ${width}`);
      const large = await preserveLargePdf(page.request, fixture, width);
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
      await choose(/Large Agreement.*large-agreement\.pdf/);
      const selection = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          response.url().endsWith('/dossier-analysis/sources'),
      );
      await addPdf.click();
      expect((await selection).status()).toBe(201);
      await expect(controls.getByRole('alert')).toHaveCount(0);
      const largeRow = page
        .getByRole('listitem')
        .filter({ hasText: 'large-agreement.pdf' });
      await expect(largeRow).toBeVisible();
      const download = page.waitForEvent('download');
      await largeRow.getByRole('button', { name: 'Open original' }).click();
      const originalPath = await (await download).path();
      if (!originalPath) throw new Error('Missing 25 MiB original download');
      expect((await readFile(originalPath)).equals(large.bytes)).toBe(true);
      await page.screenshot({
        path: info.outputPath('analysis-large-pdf-en.png'),
      });
      const locale = narrow ? 'ru' : 'ro';
      await changeMissionLocale(page, mode, 'en', locale);
      await largeRow.scrollIntoViewIfNeeded();
      const dimensions = await page.evaluate(() => ({
        viewport: innerWidth,
        document: document.documentElement.scrollWidth,
      }));
      expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);
      await page.screenshot({
        path: info.outputPath(`analysis-large-pdf-${locale}.png`),
      });
      await changeMissionLocale(page, mode, locale, 'en');
      await choose(/Dossier Original.*dossier\.pdf/);
      await addPdf.click();
      const sources = analysis.getByRole('listitem');
      await expect(sources.filter({ hasText: 'dossier.pdf' })).toBeVisible();
      await expect(largeRow).toBeVisible();
      expect((await large.preserved()).equals(large.bytes)).toBe(true);
    });
  });
}
