import { expect, type Locator, type Page } from '@playwright/test';
import { companyContextMessages } from '../src/company/company-context.copy';
import type { InterfaceLocale } from '../src/localization/interface-locale';
import { resolveMessage } from '../src/localization/messages';
import { paymentCopy } from '../src/payment-observation/ui/payment-copy';
import {
  openClarity,
  openClarityEntry,
  type BrowserInterface,
} from './clarity.fixture';
import { selectOption } from './select-option';

export const financeInterfaces = ['clarity'] as const;
export const financeInterfaceTitle = {
  clarity: 'Clarity',
} satisfies Record<BrowserInterface, string>;
type FinanceView = 'invoice-records' | 'payments' | 'payment-proofs';
const clarityViewLabels = {
  'invoice-records': 'Invoices',
  payments: 'Collections',
  'payment-proofs': 'Proofs',
} satisfies Record<FinanceView, string>;

export class FinanceBrowser {
  constructor(
    private readonly page: Page,
    private readonly mode: BrowserInterface,
  ) {}

  async start(path: string) {
    await openClarity(this.page, path);
  }

  workspace(view: FinanceView) {
    return this.page.locator(`section#${view}`).first();
  }

  panel(view: FinanceView) {
    const workspace = this.workspace(view);
    return workspace.getByRole('dialog');
  }

  /**
   * Opens a Finance view the way a user does, through the application's own
   * link, so that the destination section takes focus after the company switch
   * has settled. A plain address change can land before that and lose focus.
   */
  async openView(view: FinanceView) {
    {
      const link = this.page
        .getByRole('navigation', { name: 'Finance views' })
        .getByRole('link', { name: clarityViewLabels[view], exact: true });
      if (!(await link.isVisible()))
        await openClarityEntry(this.page, 'Finance');
      // A member with one Finance view sees no view links, only that view.
      await expect(link.or(this.workspace(view)).first()).toBeVisible();
      if (await link.isVisible()) await link.click();
    }
    await expect(this.workspace(view)).toBeVisible();
  }

  invoiceRow(reference: string) {
    const list = this.workspace('invoice-records');
    return list.getByRole('button', { name: reference.trim(), exact: true });
  }

  paymentRow({
    revision,
    method,
    locale,
  }: {
    revision: number;
    method: string;
    locale: InterfaceLocale;
  }) {
    const list = this.workspace('payments');
    const copy = paymentCopy[locale];
    return list
      .getByRole('row')
      .filter({
        has: this.page.getByText(`${copy.revision} ${revision}`, {
          exact: true,
        }),
      })
      .getByRole('button')
      .filter({ hasText: method.trim() + ' ·' });
  }

  proofRow(title: string) {
    const list = this.workspace('payment-proofs');
    return list.getByRole('row').filter({
      has: this.page.getByRole('button', { name: title, exact: true }),
    });
  }

  async withCompanyControl(
    locale: InterfaceLocale,
    useControl: (control: Locator) => Promise<void>,
  ) {
    await expect(this.page.getByRole('banner')).toBeVisible();

    await useControl(
      this.page.getByRole('combobox', {
        name: resolveMessage(companyContextMessages, locale, 'activeCompany'),
        exact: true,
      }),
    );
  }

  async chooseCompany(companyId: string, locale: InterfaceLocale = 'en') {
    await this.withCompanyControl(locale, async (control) => {
      if (await this.panel('payments').isVisible()) {
        // The Payment panel covers the trigger. The Select popup opens above it.
        await expect(control).toBeEnabled();
        await control.press('Enter');
        await this.page
          .getByRole('listbox')
          .getByRole('option')
          .and(this.page.locator(`[data-value=${JSON.stringify(companyId)}]`))
          .click();
      } else {
        await selectOption(control, { value: companyId });
      }
    });
  }

  async expectCompanyDisabled(locale: InterfaceLocale) {
    const url = this.page.url();
    await this.withCompanyControl(locale, async (control) => {
      await expect(control).toBeVisible();
      await expect(control).toBeDisabled();
    });
    expect(this.page.url()).toBe(url);
  }

  userMenuButton() {
    return this.page.locator('button.clarity-avatar-button');
  }

  async changeLocale(locale: InterfaceLocale) {
    // Keyboard activation reaches the global language control with a finance
    // panel still open, so the same command owner survives the language change.
    const menu = this.userMenuButton();
    await menu.press('Enter');
    const language = this.page.locator(
      `#clarity-user-menu input[value="${locale}"]`,
    );
    await language.press('Space');
    await expect(language).toBeChecked();
    await menu.press('Enter');
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
  }

  async openMemberRights(memberName: string, companyName: string) {
    await this.page
      .getByRole('button', { name: memberName, exact: true })
      .click();
    const panel = this.page.getByRole('dialog', {
      name: memberName,
      exact: true,
    });
    await this.selectRightsCompany(panel, companyName);
    return panel;
  }

  /** The rights list follows the pressed Company, and a refresh can reset it. */
  async selectRightsCompany(panel: Locator, companyName: string) {
    const company = panel.getByRole('button', {
      name: companyName,
      exact: true,
    });
    await expect(company).toBeVisible();
    if ((await company.getAttribute('aria-pressed')) !== 'true')
      await company.click();
    await expect(company).toHaveAttribute('aria-pressed', 'true');
  }
}
