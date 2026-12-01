import { expect, type Locator, type Page } from '@playwright/test';
import { openClarity, openClarityEntry } from './clarity.fixture';
import { expectValue, selectOption } from './select-option';

export const improvementInterfaces = ['current', 'clarity'] as const;
export type ImprovementInterface = (typeof improvementInterfaces)[number];

type View = 'ideas' | 'operational-risks';
type Activation = 'click' | 'keyboard';

function activate(locator: Locator, activation: Activation) {
  return activation === 'keyboard' ? locator.press('Enter') : locator.click();
}

export function improvementView(
  page: Page,
  options: { interface: ImprovementInterface; view: View; narrow: boolean },
) {
  const redesign = options.interface === 'clarity';
  const ideas = options.view === 'ideas';
  const title = ideas ? 'Ideas' : 'Operational risks';
  const workspace = page.locator(
    redesign
      ? `#${options.view}.clarity-improvement`
      : ideas
        ? '.ideas-workspace'
        : '.risk-workspace',
  );
  const register = ideas
    ? redesign
      ? workspace.getByRole('region', { name: 'Recorded Ideas', exact: true })
      : workspace.locator('.ideas-register')
    : workspace.getByRole('region', { name: 'Recorded risks', exact: true });
  const panel = redesign ? workspace.getByRole('dialog') : workspace;
  const recordAction = {
    name: ideas
      ? redesign
        ? 'Propose an Idea'
        : 'Record Idea'
      : 'Record a risk',
    exact: true,
  };
  // Clarity places a screen's primary action in the frame's page header.
  const recordButton = (
    redesign ? page.locator('.clarity-screen-head') : workspace
  ).getByRole('button', recordAction);
  // Counts the action on the whole Clarity page, so it is absent everywhere.
  const everyRecordButton = (redesign ? page : workspace).getByRole(
    'button',
    recordAction,
  );
  const rows = redesign
    ? register.getByRole('row').getByRole('button')
    : ideas
      ? workspace.locator('.ideas-list').getByRole('button')
      : register.locator('.risk-list').getByRole('button');

  return {
    workspace,
    register,
    panel,
    recordButton,
    everyRecordButton,
    async start() {
      if (redesign) await openClarity(page);
      else await page.goto('/');
    },
    async selectCompany(companyId: string) {
      const openMenu = !redesign && options.narrow;
      if (openMenu)
        await page.getByRole('button', { name: 'Open navigation' }).click();
      const company = page.getByRole('combobox', {
        name: 'Active Company',
        exact: true,
      });
      await selectOption(company, companyId);
      await expectValue(company, companyId);
      if (openMenu)
        await page.getByRole('button', { name: 'Close navigation' }).click();
    },
    async open() {
      if (redesign) {
        if (new URL(page.url()).hash !== `#${options.view}`) {
          await openClarityEntry(page, 'Improvement');
          if (new URL(page.url()).hash !== `#${options.view}`)
            await page
              .getByRole('navigation', { name: 'Improvement views' })
              .getByRole('link', { name: title, exact: true })
              .click();
        }
      } else {
        if (options.narrow)
          await page.getByRole('button', { name: 'Open navigation' }).click();
        await page
          .getByRole('navigation', { name: 'Primary navigation' })
          .getByRole('link', { name: title, exact: true })
          .click();
      }
      await expect(register).toBeVisible();
    },
    async openRecording(activation: Activation = 'click') {
      // The current Ideas form is already open beside its register.
      if (ideas && !redesign) return workspace;
      await activate(recordButton, activation);
      await expect(panel).toBeVisible();
      return panel;
    },
    async openRecord(name: string | RegExp, activation: Activation = 'click') {
      const row = rows.and(page.getByRole('button', { name, exact: true }));
      await activate(row, activation);
      await expect(
        redesign ? workspace.getByRole('dialog', { name, exact: true }) : panel,
      ).toBeVisible();
      return panel;
    },
    async closePanel() {
      if (!redesign) return;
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
  browserInterface: ImprovementInterface,
  locale: keyof typeof languageNames,
) {
  if (browserInterface === 'current') {
    await selectOption(page.locator('#interface-locale'), locale);
  } else {
    // Exercise the frame's locale control while the modal keeps its frozen
    // command open. The backdrop prevents pointer access to the user menu.
    const menu = page.locator('.clarity-avatar-button');
    await menu.press('Enter');
    await page
      .getByRole('radio', { name: languageNames[locale] })
      .press('Space');
    await menu.press('Escape');
  }
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
}
