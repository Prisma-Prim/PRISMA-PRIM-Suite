import { expect, type Locator, type Page } from '@playwright/test';
import type { InterfaceLocale } from '../src/localization/interface-locale';
import {
  isPhoneLayout,
  openClarity,
  openClarityEntry,
} from './clarity.fixture';
import { selectOption } from './select-option';

export const documentInterfaces = ['current', 'clarity'] as const;
export type DocumentInterface = (typeof documentInterfaces)[number];

export function documentBrowser(
  page: Page,
  browserInterface: DocumentInterface,
) {
  const clarity = browserInterface === 'clarity';
  const currentPhone = !clarity && isPhoneLayout(page);
  const register = page.locator(
    clarity ? 'section#documents' : '.working-documents',
  );
  const detail = register.getByRole(clarity ? 'dialog' : 'article');

  return {
    clarity,
    currentPhone,
    register,
    detail,
    start: (path = '/') =>
      clarity ? openClarity(page, path) : page.goto(path),
    async selectCompany(company: Parameters<typeof selectOption>[1]) {
      if (currentPhone)
        await page.getByRole('button', { name: 'Open navigation' }).click();
      await selectOption(
        page.getByLabel('Active Company', { exact: true }),
        company,
      );
      if (currentPhone)
        await page.getByRole('button', { name: 'Close navigation' }).click();
    },
    async navigate(current: string, entry: string, view?: string) {
      if (clarity) {
        // The phone bar adds Documents once the Company's rights have loaded;
        // before that the entry would only be looked for under More.
        if (isPhoneLayout(page) && entry === 'Documents')
          await expect(
            page
              .getByRole('navigation', { name: 'Quick navigation' })
              .getByRole('link', { name: entry, exact: true }),
          ).toBeVisible();
        await openClarityEntry(page, entry);
        if (view)
          await page
            .getByRole('navigation', { name: `${entry} views` })
            .getByRole('link', { name: view, exact: true })
            .click();
        return;
      }
      if (currentPhone)
        await page.getByRole('button', { name: 'Open navigation' }).click();
      await page
        .getByRole('navigation', { name: 'Primary navigation' })
        .getByRole('link', { name: current, exact: true })
        .click();
    },
    async openRegistration() {
      if (!clarity) return;
      // Clarity places the register's primary action in the page header.
      const action = page
        .locator('.clarity-screen-head')
        .getByRole('button', { name: 'Register a Document', exact: true });
      // Waits as long as a click would, then requires exactly one button.
      await action.waitFor();
      await expect(action).toHaveCount(1);
      await action.click();
    },
    closeDetail(label = 'Back to references') {
      return detail
        .getByRole('button', { name: clarity ? 'Close' : label, exact: true })
        .click();
    },
    async showVersionDetails(panel: Locator = detail) {
      if (clarity) {
        const show = panel.getByRole('button', {
          name: 'Show version details',
          exact: true,
        });
        await expect(panel).toBeVisible();
        await expect(
          panel.getByRole('button', { name: /^(Show|Hide) version details$/u }),
        ).toBeVisible();
        if (await show.isVisible()) await show.click();
      }
    },
  };
}

const languageNames = {
  ro: 'Română',
  ru: 'Русский',
  fr: 'Français',
  en: 'English',
};

export async function changeDocumentLocale(
  page: Page,
  browserInterface: DocumentInterface,
  locale: InterfaceLocale,
) {
  if (browserInterface === 'current') {
    await selectOption(page.locator('#interface-locale'), { value: locale });
  } else {
    // The keyboard can reach the user menu while a document panel is open.
    const menu = page.locator('.clarity-avatar-button');
    await menu.press('Enter');
    await page
      .getByRole('radio', { name: languageNames[locale], exact: true })
      .press('Space');
    await menu.press('Escape');
  }
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
}

/** Select the active Company through the keyboard while a Clarity modal covers the header. */
export async function selectDocumentCompany(
  control: Locator,
  id: string,
  clarity: boolean,
) {
  if (!clarity) return selectOption(control, { value: id });
  const page = control.page();
  const trigger = control.and(page.getByRole('combobox'));
  const listbox = page.getByRole('listbox');
  await expect(trigger).toBeEnabled();
  await trigger.press('Home');
  const listboxId = await trigger.getAttribute('aria-controls');
  if (!listboxId)
    throw new Error('Active Company does not identify its listbox');
  await expect(listbox).toHaveAttribute('id', listboxId);
  const options = listbox.getByRole('option');
  await expect(options.first()).toBeVisible();
  const values = await options.evaluateAll((elements) =>
    elements
      .filter((option) => option.getAttribute('aria-disabled') !== 'true')
      .map((option) => option.getAttribute('data-value')),
  );
  const index = values.indexOf(id);
  if (index < 0)
    throw new Error('Company is absent from the active Company control');
  for (let step = 0; step < index; step += 1) await trigger.press('ArrowDown');
  await trigger.press('Enter');
}
