import { expect, test } from '@playwright/test';
import { resolveMessage } from '../src/localization/messages';
import { paymentEvidenceMessages } from '../src/payment-evidence/payment-evidence.copy';
import {
  paymentEvidenceActor,
  paymentEvidenceIds as ids,
} from '../src/payment-evidence/payment-evidence.test-fixture';
import { FinanceBrowser, financeInterfaces } from './finance-browser.fixture';
import { selectOption } from './select-option';

const clientName = 'Fictional original payer Ș Я é uncertain-clarity-Narrow';
const payerName = 'Fictional additional payer Ș Я é uncertain-clarity-Narrow';
const longPayerName = `${payerName} FictionalInternationalPaymentClearingAndReconciliationOrganization`;

for (const [mode, legalName] of [
  ...financeInterfaces.map((mode) => [mode, payerName] as const),
  ['clarity', longPayerName] as const,
]) {
  const payer =
    legalName === longPayerName ? 'a long payer name' : 'an additional payer';
  test(`${mode} payment evidence registration with ${payer} fits across four interface languages`, async ({
    page,
  }, info) => {
    const recorder = paymentEvidenceActor();
    const actor = {
      ...recorder,
      displayName: 'Fictional Owner',
      activeCompany: {
        ...recorder.activeCompany,
        displayName: 'Fictional payment source uncertain-clarity-Narrow',
      },
    };
    const client = {
      id: ids.client,
      displayName: clientName,
      relatedToActiveCompany: true,
      version: 2,
      taxId: 'FICT-PRIMARY-uncertain-clarity-Narrow',
      address: 'Fictional primary address',
    };
    const reads: Readonly<Record<string, unknown>> = {
      '/api/access/current-actor': actor,
      '/api/companies': [actor.activeCompany],
      '/api/activity-log': { events: [] },
      '/api/documents': [],
      '/api/clients': [client],
      [`/api/clients/${ids.client}`]: client,
      [`/api/clients/${ids.client}/legal-entities`]: {
        clientVersion: client.version,
        legalEntities: [
          {
            id: ids.entity,
            legalName,
            taxId: 'FICT-ADDITIONAL-uncertain-clarity-Narrow',
            legalAddress: 'Fictional additional address',
            createdAt: '2026-01-15T09:00:00.000Z',
          },
        ],
      },
    };
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() === 'GET' && Object.hasOwn(reads, path))
        await route.fulfill({ json: reads[path] });
      else await route.fulfill({ status: 404, json: {} });
    });

    const finance = new FinanceBrowser(page, mode);
    await finance.start(
      mode === 'clarity' ? '/#payment-proofs' : '/#documents',
    );
    // Wide fallback fonts make the result the same on every machine: the CI
    // runner and a developer PC otherwise measure Cyrillic text differently.
    await page.addStyleTag({
      content:
        ".clarity-frame, .clarity-frame * { font-family: Verdana, 'DejaVu Sans', sans-serif !important; }",
    });
    await page
      .getByRole('button', {
        name:
          mode === 'clarity' ? 'Register payment evidence' : 'Payment evidence',
        exact: true,
      })
      .click();
    const form = page.getByRole('form', { name: 'Register payment evidence' });
    await selectOption(form.getByLabel('Original Client'), ids.client);
    await selectOption(form.getByLabel('Exact payer'), ids.entity);
    await expect(form.getByText(legalName, { exact: true })).toBeVisible();

    const title = form.getByLabel('Title', { exact: true });
    const submit = form.getByRole('button', {
      name: 'Preserve evidence source',
    });
    await title.press('Enter');
    await expect(form.getByRole('alert')).toBeVisible();
    await title.fill('Uncertain fictional source');
    await form
      .getByLabel('Purpose')
      .fill('Preserve fictional human-declared evidence');
    await form
      .getByLabel('Declared source')
      .fill('Fictional manual notice Ș Я é');
    await form.getByLabel('Received on').fill('unrecorded literal date');
    await submit.focus();

    for (const locale of ['ro', 'ru', 'fr', 'en'] as const) {
      await finance.changeLocale(locale);
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      const localizedForm = page.getByRole('form', {
        name: resolveMessage(paymentEvidenceMessages, locale, 'register'),
        exact: true,
      });
      const geometry = await localizedForm.evaluate(async (element) => {
        await document.fonts.ready;
        const container =
          element.closest('.clarity-side-panel-body') ?? element;
        return {
          page: document.documentElement.scrollWidth,
          viewport: window.innerWidth,
          form: container.scrollWidth,
          formViewport: container.clientWidth,
        };
      });
      expect(geometry.page, `${locale} page width`).toBeLessThanOrEqual(
        geometry.viewport,
      );
      expect(geometry.form, `${locale} form width`).toBeLessThanOrEqual(
        geometry.formViewport,
      );
    }
    if (legalName === longPayerName) {
      await form.getByText(legalName, { exact: true }).scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath('registration.png') });
    }
  });
}
