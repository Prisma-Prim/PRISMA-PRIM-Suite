import { expect, type Locator, type Page } from '@playwright/test';
import { companyContextMessages } from '../src/company/company-context.copy';
import type { InterfacePreference } from '../src/clarity/interface-preference';
import type { InterfaceLocale } from '../src/localization/interface-locale';
import { resolveMessage } from '../src/localization/messages';
import { invoiceRecordMessages } from '../src/invoice-record/invoice-record-copy';
import { paymentCopy } from '../src/payment-observation/ui/payment-copy';
import { prismeMessages } from '../src/production-shell/prisme/prisme-localized.copy';
import {
  isPhoneLayout,
  openClarity,
  openClarityEntry,
} from './clarity.fixture';
import { selectOption } from './select-option';

export const financeInterfaces = ['current', 'clarity'] as const;
export const financeInterfaceTitle = {
  current: 'Current interface',
  clarity: 'Clarity',
} satisfies Record<InterfacePreference, string>;

const currentWorkspaces = {
  'invoice-records': '.invoice-record-workspace',
  payments: '.payment-observation',
  'payment-proofs': '.payment-evidence-source',
};
type FinanceView = keyof typeof currentWorkspaces;
const clarityViewLabels = {
  'invoice-records': 'Invoices',
  payments: 'Collections',
  'payment-proofs': 'Proofs',
} satisfies Record<FinanceView, string>;
const currentViewTitles = {
  'invoice-records': invoiceRecordMessages.en.title,
  payments: paymentCopy.en.title,
  'payment-proofs': 'Documents',
} satisfies Record<FinanceView, string>;

export class FinanceBrowser {
  constructor(
    private readonly page: Page,
    private readonly mode: InterfacePreference,
  ) {}

  get sidePanels() {
    return this.mode === 'clarity';
  }

  async start(path: string) {
    if (this.sidePanels) await openClarity(this.page, path);
    else await this.page.goto(path);
  }

  workspace(view: FinanceView) {
    return this.page
      .locator(this.sidePanels ? `section#${view}` : currentWorkspaces[view])
      .first();
  }

  panel(view: FinanceView) {
    const workspace = this.workspace(view);
    return this.sidePanels ? workspace.getByRole('dialog') : workspace;
  }

  /**
   * Opens a Finance view the way a user does, through the application's own
   * link, so that the destination section takes focus after the company switch
   * has settled. A plain address change can land before that and lose focus.
   */
  async openView(view: FinanceView) {
    if (this.sidePanels) {
      const link = this.page
        .getByRole('navigation', { name: 'Finance views' })
        .getByRole('link', { name: clarityViewLabels[view], exact: true });
      if (!(await link.isVisible()))
        await openClarityEntry(this.page, 'Finance');
      // A member with one Finance view sees no view links, only that view.
      await expect(link.or(this.workspace(view)).first()).toBeVisible();
      if (await link.isVisible()) await link.click();
    } else if (view !== 'invoice-records') {
      await this.page.goto(`/#${view}`);
    } else {
      const menu = isPhoneLayout(this.page);
      const navigationButton = (key: 'openNavigation' | 'closeNavigation') =>
        this.page.getByRole('button', {
          name: resolveMessage(prismeMessages, 'en', key),
          exact: true,
        });
      if (menu) await navigationButton('openNavigation').click();
      await this.page
        .getByRole('navigation', { name: 'Primary navigation' })
        .getByRole('link', { name: currentViewTitles[view], exact: true })
        .click();
      // The menu closes itself once a link is followed on a fast page.
      const close = navigationButton('closeNavigation');
      if (menu && (await close.isVisible())) await close.click();
    }
    await expect(this.workspace(view)).toBeVisible();
  }

  invoiceRow(reference: string) {
    const list = this.workspace('invoice-records');
    return this.sidePanels
      ? list.getByRole('button', { name: reference.trim(), exact: true })
      : list
          .locator('.invoice-record-row')
          .filter({ hasText: reference.trim() });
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
    if (this.sidePanels)
      return list
        .getByRole('row')
        .filter({
          has: this.page.getByText(`${copy.revision} ${revision}`, {
            exact: true,
          }),
        })
        .getByRole('button')
        .filter({ hasText: method.trim() + ' ·' });
    return list.getByRole('button', {
      name: `${copy.values} · ${copy.revision} ${revision}`,
      exact: true,
    });
  }

  proofRow(title: string) {
    const list = this.workspace('payment-proofs');
    return this.sidePanels
      ? list.getByRole('row').filter({
          has: this.page.getByRole('button', { name: title, exact: true }),
        })
      : list.locator('.payment-evidence-inventory li').filter({
          has: this.page.getByText(title, { exact: true }),
        });
  }

  async withCompanyControl(
    locale: InterfaceLocale,
    useControl: (control: Locator) => Promise<void>,
  ) {
    await expect(this.page.getByRole('banner')).toBeVisible();
    const menu = !this.sidePanels && isPhoneLayout(this.page);
    const navigationButton = (key: 'openNavigation' | 'closeNavigation') =>
      this.page.getByRole('button', {
        name: resolveMessage(prismeMessages, locale, key),
        exact: true,
      });
    if (menu) await navigationButton('openNavigation').click();
    await useControl(
      this.page.getByRole('combobox', {
        name: resolveMessage(companyContextMessages, locale, 'activeCompany'),
        exact: true,
      }),
    );
    if (menu) await navigationButton('closeNavigation').click();
  }

  async chooseCompany(companyId: string, locale: InterfaceLocale = 'en') {
    await this.withCompanyControl(locale, async (control) => {
      if (this.sidePanels && (await this.panel('payments').isVisible())) {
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
    if (!this.sidePanels) {
      await selectOption(this.page.locator('#interface-locale'), {
        value: locale,
      });
      return;
    }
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
