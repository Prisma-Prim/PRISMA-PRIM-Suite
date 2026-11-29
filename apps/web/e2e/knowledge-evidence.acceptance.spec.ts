import {
  changeDocumentLocale,
  documentBrowser,
  documentInterfaces,
} from './document-browser.fixture';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { selectOption } from './select-option';
import { evidenceFixture } from './knowledge-evidence.acceptance.fixture';

for (const browserInterface of documentInterfaces) {
  test.describe(browserInterface, () => {
    test(`reads exact admitted evidence, earlier equal-byte PDF and deliberate known-version history`, async ({
      page,
    }, testInfo) => {
      test.setTimeout(120_000);
      const browser = documentBrowser(page, browserInterface);
      const fixture = await evidenceFixture(
        page.request,
        browserInterface + '-' + testInfo.project.name,
      );
      const calls: string[] = [];
      const cachePolicies: string[] = [];
      page.on('request', (request) => {
        if (
          request.url().includes('/api/knowledge/') ||
          request.url().includes('/content')
        )
          calls.push(request.url());
      });
      page.on('response', (response) => {
        if (
          response.url().includes('/api/knowledge/evidence/') ||
          response.url().includes('/content')
        )
          cachePolicies.push(response.headers()['cache-control'] ?? '');
      });
      await browser.start();
      await browser.selectCompany({ label: fixture.companyName });
      await browser.navigate(
        'Knowledge evidence',
        'Documents',
        'Knowledge base',
      );
      const panel = page.locator('section#knowledge-evidence');
      await expect(panel).toHaveAccessibleName(
        browser.clarity ? 'Knowledge base' : 'Knowledge evidence',
      );
      await expect(
        panel.getByText(fixture.sources[0]?.title ?? 'missing'),
      ).toBeVisible();
      expect(
        calls.filter((url) => url.includes('/knowledge/evidence/sources')),
      ).toHaveLength(1);
      for (const source of fixture.sources) {
        expect(source.representationId).not.toBe(source.laterRepresentationId);
        const query = panel.getByRole('textbox');
        await expect(query).toHaveAccessibleName('Literal search');
        await query.fill(source.passageText);
        await panel
          .getByRole('button', { name: 'Search passages', exact: true })
          .click();
        await expect(
          panel.locator(browser.clarity ? 'blockquote' : 'pre'),
        ).toHaveText(source.passageText, {
          useInnerText: false,
        });
        await panel
          .getByRole('button', { name: 'Open passage', exact: true })
          .focus();
        await page.keyboard.press('Enter');
        const citation = panel.getByRole('article', { name: source.title });
        await expect(citation).toBeVisible();
        // Clarity mounts the citation heading after the focus request, so it
        // keeps no focus there: #1645.
        if (browser.clarity)
          await expect(
            panel.getByRole('heading', { name: source.title, exact: true }),
          ).toBeVisible();
        else
          await expect(
            panel.getByRole('heading', {
              name: 'Knowledge evidence',
              exact: true,
            }),
          ).toBeFocused();
        expect(
          await citation
            .locator(browser.clarity ? 'blockquote' : 'pre')
            .textContent(),
        ).toBe(source.passageText);
        const downloads = page.waitForEvent('download');
        const beforePdf = calls.length;
        await citation
          .getByRole('button', { name: 'Download exact source PDF' })
          .click();
        const download = await downloads,
          path = await download.path();
        if (!path) throw new Error('Missing native download.');
        const actual = await readFile(path);
        expect(actual).toEqual(source.bytes);
        expect(createHash('sha256').update(actual).digest('hex')).toBe(
          source.sourceSha256,
        );
        const native = calls.filter((url) => url.includes('/content'));
        const exactNativeUrl = `${new URL(page.url()).origin}/api/documents/${source.documentId}/versions/${source.documentVersionId}/content/${source.representationId}`;
        expect(native.at(-1)).toBe(exactNativeUrl);
        expect(calls.slice(beforePdf)).toEqual([
          `${new URL(page.url()).origin}/api/knowledge/evidence/sources/${source.sourceId}/passages/p1`,
          exactNativeUrl,
        ]);
        expect(
          native.some((url) =>
            url.endsWith('/' + source.laterRepresentationId),
          ),
        ).toBe(false);
        const before = calls.length;
        for (const locale of ['ro', 'ru', 'fr', 'en'] as const) {
          await changeDocumentLocale(page, browserInterface, locale);
          expect(
            await citation
              .locator(browser.clarity ? 'blockquote' : 'pre')
              .textContent(),
          ).toBe(source.passageText);
          await expect(query).toHaveValue(source.passageText);
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= window.innerWidth,
            ),
          ).toBe(true);
          if (source.sourceId === fixture.sources[0]?.sourceId)
            await page.screenshot({
              path: testInfo.outputPath(`knowledge-locale-${locale}.png`),
              fullPage: true,
            });
        }
        expect(calls).toHaveLength(before);
        await page.screenshot({
          path: testInfo.outputPath(
            `knowledge-${source.draftBody.language}.png`,
          ),
          fullPage: true,
        });
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);
        await fixture.supersede(source.documentId);
        const beforeHistory = calls.length;
        const exactHistoryUrl = `${new URL(page.url()).origin}/api/knowledge/evidence/sources/${source.sourceId}/passages/p1?mode=historical&documentVersionId=${source.documentVersionId}`;
        const historyRequest = page.waitForRequest((request) =>
          request
            .url()
            .includes(
              `/knowledge/evidence/sources/${source.sourceId}/passages/p1?mode=historical&documentVersionId=${source.documentVersionId}`,
            ),
        );
        await citation
          .getByRole('button', {
            name: 'Reopen this cited version — ' + source.title,
          })
          .click();
        await historyRequest;
        await expect(
          panel.getByText('Historical evidence', { exact: true }),
        ).toBeVisible();
        await expect(
          panel.getByText('Exact cited version · Superseded', { exact: true }),
        ).toBeVisible();
        if (browser.clarity)
          await expect(
            panel.getByText('Superseded', { exact: true }),
          ).toBeVisible();
        expect(calls.slice(beforeHistory)).toEqual([exactHistoryUrl]);
        expect(
          await panel
            .locator(browser.clarity ? 'blockquote' : 'pre')
            .textContent(),
        ).toBe(source.passageText);
        const historicalDownload = page.waitForEvent('download');
        await panel
          .getByRole('button', { name: 'Download exact source PDF' })
          .click();
        const historicalFile = await historicalDownload,
          historicalPath = await historicalFile.path();
        if (!historicalPath) throw new Error('Missing exact historical PDF.');
        expect(await readFile(historicalPath)).toEqual(source.bytes);
        expect(calls.slice(-2)).toEqual([exactHistoryUrl, exactNativeUrl]);
        expect(page.url()).not.toContain(source.sourceId);
        expect(page.url()).not.toContain(source.documentVersionId);
        const stored = await page.evaluate(() =>
          JSON.stringify([
            Object.entries(localStorage),
            Object.entries(sessionStorage),
          ]),
        );
        expect(stored).not.toContain(source.sourceId);
        expect(stored).not.toContain(source.documentVersionId);
        expect(stored).not.toContain(source.passageText);
        await expect(panel.getByRole('textbox')).toHaveCount(1);
        await panel
          .getByRole('button', { name: 'Return to current sources' })
          .click();
        await expect(
          panel.getByRole('heading', { name: 'Current sources' }),
        ).toBeVisible();
      }
      expect(calls.some((url) => url.includes('/administration'))).toBe(false);
      expect(cachePolicies.length).toBeGreaterThan(0);
      expect(
        cachePolicies.every((policy) => policy === 'private, no-store'),
      ).toBe(true);
    });

    test(`withholds Knowledge navigation and direct-fragment reads from a native Source Administrator without Reader`, async ({
      page,
    }, testInfo) => {
      test.setTimeout(120_000);
      const browser = documentBrowser(page, browserInterface);
      const fixture = await evidenceFixture(
        page.request,
        `no-reader-${browserInterface}-${testInfo.project.name}`,
        { reader: false },
      );
      const reads: string[] = [];
      page.on('request', (request) => {
        if (request.url().includes('/api/knowledge/evidence/'))
          reads.push(request.url());
      });
      if (browser.clarity) {
        await browser.start('/#knowledge-evidence');
        await browser.selectCompany({ label: fixture.companyName });
        await browser.navigate('Working Documents', 'Documents');
        await expect(browser.register).toBeVisible();
        await expect(
          page.getByRole('link', { name: 'Knowledge base', exact: true }),
        ).toHaveCount(0);
      } else {
        await page.goto('/#knowledge-evidence');
        const narrow = testInfo.project.name.endsWith('narrow');
        if (narrow)
          await page.getByRole('button', { name: 'Open navigation' }).click();
        await selectOption(page.getByLabel('Active Company', { exact: true }), {
          label: fixture.companyName,
        });
        const navigation = page.getByRole('navigation', {
          name: 'Primary navigation',
        });
        await expect(
          navigation.getByRole('link', {
            name: 'Working Documents',
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          navigation.getByRole('link', {
            name: 'Knowledge evidence',
            exact: true,
          }),
        ).toHaveCount(0);
      }
      await expect(page.locator('section#knowledge-evidence')).toHaveCount(0);
      expect(reads).toEqual([]);
    });
  });
}
