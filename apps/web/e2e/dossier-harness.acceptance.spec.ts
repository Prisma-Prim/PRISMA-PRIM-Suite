import {
  changeMissionLocale,
  chooseMissionCompany,
  missionInterfaces,
  missionProjectRows,
  missionProjects,
  openMissionInterface,
  openMissionSection,
} from './clarity.fixture';
import { expect, test } from '@playwright/test';
import { prepareDossier } from './dossier-analysis.acceptance-fixture';
import { openSelect, selectOption } from './select-option';

for (const mode of missionInterfaces) {
  test.describe(mode, () => {
    test('an editor uses a subscription harness inside PRISMA and reviews exact native evidence', async ({
      page,
    }, info) => {
      test.setTimeout(180_000);
      const narrow = info.project.name.endsWith('narrow');
      const fixture = await prepareDossier(
        page.request,
        narrow ? 'Harness Narrow' : 'Harness Desktop',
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

      const panel = page.locator('.dossier-harness');
      // The provider's browser login is the external boundary; PRISMA OAuth/API/DB stay native.
      await page
        .context()
        .route('https://auth.openai.com/**', async (route) => {
          const auth = new URL(route.request().url());
          const callback = new URL(auth.searchParams.get('redirect_uri') ?? '');
          callback.searchParams.set(
            'state',
            auth.searchParams.get('state') ?? '',
          );
          callback.searchParams.set(
            'code',
            auth.searchParams.get('nonce') ?? '',
          );
          await route.fulfill({
            status: 302,
            headers: { location: callback.href },
            body: '',
          });
        });
      await panel
        .getByRole('button', { name: 'Continue with ChatGPT', exact: true })
        .click();
      await expect(
        panel.getByText('Connected account: fictional-plan@example.test', {
          exact: true,
        }),
      ).toBeVisible();
      await selectOption(
        panel.getByRole('combobox', { name: 'Analysis language' }),
        'ru',
      );
      await expect(
        panel.getByRole('button', {
          name: 'Start document review',
          exact: true,
        }),
      ).toBeDisabled();
      await panel.getByRole('checkbox').check();
      await panel
        .getByRole('button', { name: 'Start document review', exact: true })
        .click();
      await expect(
        panel.getByText('Review completed', { exact: true }),
      ).toBeVisible();
      await expect(
        panel.getByText('Проверить документ', { exact: true }),
      ).toBeVisible();
      await expect(panel.locator('blockquote')).toHaveCount(1);
      await expect(panel.locator('blockquote')).toContainText('Cod fiscal');
      await expect(panel.locator('blockquote')).toContainText(
        'word/document.xml#table:1/row:1',
      );
      await panel
        .getByRole('button', {
          name: 'Import proposals for review',
          exact: true,
        })
        .click();
      await expect(
        panel.getByText(
          'Proposals imported. Review them below before confirming anything.',
          { exact: true },
        ),
      ).toBeVisible();
      const analysis =
        mode === 'current'
          ? page.locator('.dossier-analysis')
          : page.getByRole('tabpanel', { name: 'Dossier analysis' });
      if (mode === 'clarity') {
        await analysis
          .getByRole('button', { name: 'Verify proposals', exact: true })
          .click();
        await analysis
          .getByRole('button', { name: /Проверить документ/u })
          .click();
      }
      await expect(
        analysis.getByRole('button', { name: 'Confirm', exact: true }),
      ).toBeVisible();
      if (mode === 'clarity')
        await analysis
          .getByRole('button', { name: 'Back to analysis', exact: true })
          .click();
      await changeMissionLocale(page, mode, 'en', narrow ? 'ru' : 'ro');
      await expect(
        panel.getByText(
          narrow ? 'Проверка завершена' : 'Verificare finalizată',
          {
            exact: true,
          },
        ),
      ).toBeVisible();
      await panel.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: info.outputPath(
          narrow
            ? 'subscription-harness-narrow.png'
            : 'subscription-harness-desktop.png',
        ),
        fullPage: true,
      });
      const { documentWidth, viewportWidth } = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
      }));
      expect(documentWidth).toBeLessThanOrEqual(viewportWidth);
    });
  });
}
