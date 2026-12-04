import {
  changeCommercialLocale,
  openCommercialApp,
  openCommercialRequest,
  showDealStage,
  type CommercialInterface,
} from './commercial-browser.fixture';
import type { DealStage } from '../src/clarity/deals/deal-response';
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './ui-chaos.fixture';
import { selectOption } from './select-option';
/** Real shell controls only; source records and observations remain native. */
export function commercialOwnerBrowser(
  page: Page,
  info: TestInfo,
  companies: { a: { id: string }; b: { id: string } },
  subject: string,
  interfaceMode: CommercialInterface,
  stage: DealStage,
) {
  let locale: 'en' | 'ro' | 'ru' = 'en';
  async function company(value: 'a' | 'b') {
    const control = page.locator('.clarity-company').getByRole('combobox');
    await selectOption(control, { value: companies[value].id });
    await expect(control).toHaveAttribute('data-value', companies[value].id);
  }
  async function navigate(hash: '#requests' | '#pricing' | '#overview') {
    await page.goto('/' + hash);
    return;
  }
  async function openRequest() {
    await navigate('#requests');
    await expect(page.locator('#requests')).toBeVisible();
    if (
      await page
        .locator('.clarity-deal-head')
        .getByText(subject, { exact: true })
        .first()
        .isVisible()
    ) {
      await showDealStage(page, interfaceMode, stage, locale);
    } else {
      await openCommercialRequest(page, interfaceMode, {
        subject,
        stage,
        locale,
      });
    }
    return;
  }
  async function language(value: 'ro' | 'ru') {
    await changeCommercialLocale(page, interfaceMode, locale, value);
    locale = value;
  }
  async function open() {
    await company('a');
    await openRequest();
    await language(info.project.name.endsWith('narrow') ? 'ru' : 'ro');
  }
  return {
    start: () => openCommercialApp(page, interfaceMode, '/#requests', locale),
    open,
    company,
    openRequest,
    language,
    navigate,
    locale: () => locale,
  };
}
