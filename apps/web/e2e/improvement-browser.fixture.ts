import { expect, type Locator, type Page } from '@playwright/test';
import { openClarity, openClarityEntry } from './clarity.fixture';
import { expectValue, selectOption } from './select-option';

type View = 'ideas' | 'operational-risks';
type Activation = 'click' | 'keyboard';

function activate(locator: Locator, activation: Activation) {
  return activation === 'keyboard' ? locator.press('Enter') : locator.click();
}

export function improvementView(page: Page, options: { view: View }) {
  const ideas = options.view === 'ideas';
  const title = ideas ? 'Ideas' : 'Operational risks';
  const workspace = page.locator(`#${options.view}.clarity-improvement`);
  const register = workspace.getByRole('region', {
    name: ideas ? 'Recorded Ideas' : 'Recorded risks',
    exact: true,
  });
  const panel = workspace.getByRole('dialog');
  const recordAction = {
    name: ideas ? 'Propose an Idea' : 'Record a risk',
    exact: true,
  };
  const recordButton = page
    .locator('.clarity-screen-head')
    .getByRole('button', recordAction);
  const everyRecordButton = page.getByRole('button', recordAction);
  const rows = register.getByRole('row').getByRole('button');

  return {
    workspace,
    register,
    panel,
    recordButton,
    everyRecordButton,
    async start() {
      await openClarity(page);
    },
    async selectCompany(companyId: string) {
      const company = page.getByRole('combobox', {
        name: 'Active Company',
        exact: true,
      });
      await selectOption(company, companyId);
      await expectValue(company, companyId);
    },
    async open() {
      if (new URL(page.url()).hash !== `#${options.view}`) {
        await openClarityEntry(page, 'Improvement');
        if (new URL(page.url()).hash !== `#${options.view}`)
          await page
            .getByRole('navigation', { name: 'Improvement views' })
            .getByRole('link', { name: title, exact: true })
            .click();
      }
      await expect(register).toBeVisible();
    },
    async openRecording(activation: Activation = 'click') {
      await activate(recordButton, activation);
      await expect(panel).toBeVisible();
      return panel;
    },
    async openRecord(name: string | RegExp, activation: Activation = 'click') {
      const row = rows.and(page.getByRole('button', { name, exact: true }));
      await activate(row, activation);
      await expect(
        workspace.getByRole('dialog', { name, exact: true }),
      ).toBeVisible();
      return panel;
    },
    async closePanel() {
      await panel.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(panel).toHaveCount(0);
    },
  };
}

const languageNames = {
  ro: 'Română',
  ru: 'Русский',
  fr: 'Français',
  en: 'English',
};

export async function changeImprovementLocale(
  page: Page,
  locale: keyof typeof languageNames,
) {
  // Exercise the frame's locale control while the modal keeps its frozen
  // command open. The backdrop prevents pointer access to the user menu.
  const menu = page.locator('.clarity-avatar-button');
  await menu.press('Enter');
  await page.getByRole('radio', { name: languageNames[locale] }).press('Space');
  await menu.press('Escape');
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
}
