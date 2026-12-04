import type { Page } from '@playwright/test';
import { clarityFrameMessages } from '../src/clarity/clarity-frame.copy';
import { dealMessages } from '../src/clarity/deals/deals.copy';
import { resolveMessage } from '../src/localization/messages';
import { openClarity } from './clarity.fixture';
import { selectOption } from './select-option';
import { expect } from './ui-chaos.fixture';

export function clarityPricingOwnerBrowser(
  page: Page,
  companies: { a: { id: string }; b: { id: string } },
  subject: string,
  initialLocale: 'ro' | 'ru',
) {
  let locale: 'en' | 'ro' | 'ru' = 'en';

  async function company(value: 'a' | 'b') {
    const control = page.locator('.clarity-company').getByRole('combobox');
    await selectOption(control, { value: companies[value].id });
    await expect(control).toBeEnabled();
  }

  async function navigate(hash: '#requests' | '#pricing') {
    // Keep the mounted Deal and its Costing draft while opening Settings.
    await page.evaluate((section) => {
      window.location.hash = section;
    }, hash);
  }

  async function openRequest() {
    await navigate('#requests');
    const deals = page.locator('.clarity-deals');
    const openDeal = deals.getByRole('button', { name: subject, exact: true });
    const title = deals.getByRole('heading', {
      level: 1,
      name: subject,
      exact: true,
    });
    await expect(openDeal.or(title)).toBeVisible();
    if (await openDeal.isVisible()) await openDeal.click();
    await expect(title).toBeVisible();
    await deals
      .getByRole('list', {
        name: resolveMessage(dealMessages, locale, 'threadLabel'),
      })
      .getByRole('button', {
        name: resolveMessage(dealMessages, locale, 'stageCosting'),
      })
      .click();
  }

  async function language(value: 'ro' | 'ru') {
    await page
      .getByRole('button', {
        name: resolveMessage(clarityFrameMessages, locale, 'userMenu'),
        exact: true,
      })
      .click();
    await page
      .getByRole('radio', {
        name: value === 'ro' ? 'Română' : 'Русский',
        exact: true,
      })
      .check();
    await page.keyboard.press('Escape');
    locale = value;
  }

  return {
    async open() {
      await openClarity(page, '/#requests');
      await company('a');
      await openRequest();
      await language(initialLocale);
    },
    company,
    openRequest,
    language,
    navigate,
    locale: () => locale,
  };
}
