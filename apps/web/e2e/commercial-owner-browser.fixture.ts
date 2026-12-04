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
import { resolveMessage } from '../src/localization/messages';
import { prismeMessages } from '../src/production-shell/prisme/prisme-localized.copy';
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
  async function drawer(open: boolean) {
    if (interfaceMode === 'clarity' || !info.project.name.endsWith('narrow'))
      return;
    const close = page.getByRole('button', {
      name: resolveMessage(prismeMessages, locale, 'closeNavigation'),
      exact: true,
    });
    if ((await close.isVisible()) !== open)
      await page.locator('.production-menu-button').click();
  }
  async function company(value: 'a' | 'b') {
    await drawer(true);
    const control = page
      .locator(
        interfaceMode === 'clarity'
          ? '.clarity-company'
          : '.prisme-company-selector',
      )
      .getByRole('combobox');
    await selectOption(control, { value: companies[value].id });
    await expect(control).toHaveAttribute('data-value', companies[value].id);
    await drawer(false);
  }
  async function navigate(hash: '#requests' | '#pricing' | '#overview') {
    if (interfaceMode === 'clarity') {
      await page.goto('/' + hash);
      return;
    }
    await drawer(true);
    await page.locator(`nav ul a[href="${hash}"]`).click();
    await drawer(false);
  }
  async function openRequest() {
    if (interfaceMode === 'clarity') {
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
    await drawer(true);
    await page.locator('nav ul a[href="#requests"]').click();
    await drawer(false);
    const workspace = page.locator('.commercial-intake-workspace:visible');
    const detail = workspace.getByRole('article', {
      name: subject,
      exact: true,
    });
    if (!(await detail.isVisible()))
      await workspace
        .getByRole('button')
        .filter({ has: page.getByText(subject, { exact: true }) })
        .click();
    await expect(detail).toBeVisible();
  }
  async function language(value: 'ro' | 'ru') {
    if (interfaceMode === 'clarity')
      await changeCommercialLocale(page, interfaceMode, locale, value);
    else await selectOption(page.locator('#interface-locale'), { value });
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
