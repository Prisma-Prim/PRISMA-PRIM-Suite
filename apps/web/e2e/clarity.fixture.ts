import { clarityMissionsMessages } from '../src/clarity/missions/clarity-missions.copy';
import { companyContextMessages } from '../src/company/company-context.copy';
import { projectMessages } from '../src/project/project-localized.copy';
import { interfaceLocaleMessages } from '../src/localization/interface-locale.copy';
import { selectOption } from './select-option';
import { expect, type Locator, type Page } from '@playwright/test';
import { clarityFrameMessages } from '../src/clarity/clarity-frame.copy';
import type { InterfaceLocale } from '../src/localization/interface-locale';
import { resolveMessage } from '../src/localization/messages';

/**
 * Opens an application path in the Clarity interface the way a tester does:
 * with the `interface=clarity` opt-in parameter, which the page stores for
 * every later load in this browser context and removes from the URL.
 */
export async function openClarity(
  page: Page,
  path = '/',
  locale: InterfaceLocale = 'en',
): Promise<void> {
  const url = new URL(path, 'http://application.invalid');
  const separator = url.search ? '&' : '?';
  await page.goto(
    `${url.pathname}${url.search}${separator}interface=clarity${url.hash}`,
  );
  await expect(clarityJumpField(page, locale)).toBeVisible();
}

/** True at the phone layout (768 px and below), where the bottom bar replaces the left menu. */
export function isPhoneLayout(page: Page): boolean {
  return (page.viewportSize()?.width ?? 1440) <= 768;
}

/** The jump field on desktop and the search icon on phone: the same control. */
export function clarityJumpField(
  page: Page,
  locale: InterfaceLocale = 'en',
): Locator {
  return page.getByRole('button', {
    name: resolveMessage(clarityFrameMessages, locale, 'jumpOpen'),
  });
}

/**
 * Opens a Clarity entry from the left menu on desktop, or from the bottom bar
 * and its More panel on phone.
 */
export async function openClarityEntry(page: Page, entry: string) {
  if (!isPhoneLayout(page)) {
    await page
      .getByRole('navigation', { name: 'Primary navigation' })
      .getByRole('link', { name: entry, exact: true })
      .click();
    return;
  }
  const bar = page.getByRole('navigation', { name: 'Quick navigation' });
  const direct = bar.getByRole('link', { name: entry, exact: true });
  if (await direct.isVisible()) {
    await direct.click();
    return;
  }
  await bar.getByRole('button', { name: 'More' }).click();
  await page
    .getByRole('group', { name: 'More screens' })
    .getByRole('link', { name: entry, exact: true })
    .click();
}

export const missionInterfaces = ['current', 'clarity'] as const;
export type MissionInterface = (typeof missionInterfaces)[number];

export async function openMissionInterface(
  page: Page,
  mode: MissionInterface,
  path = '/',
  locale: InterfaceLocale = 'en',
) {
  if (mode === 'clarity') await openClarity(page, path, locale);
  else await page.goto(path);
}

/**
 * The greeting of the opening screen: the current interface heads it, Clarity
 * shows it as the Today description.
 */
export async function expectMissionGreeting(
  page: Page,
  mode: MissionInterface,
  name: string,
) {
  const greeting = `Hello, ${name}.`;
  await expect(
    mode === 'current'
      ? page.getByRole('heading', { name: greeting })
      : page.getByText(greeting, { exact: true }),
  ).toBeVisible();
}

export async function chooseMissionCompany(
  page: Page,
  mode: MissionInterface,
  companyId: string,
  locale: InterfaceLocale = 'en',
) {
  const drawer = mode === 'current' && isPhoneLayout(page);
  if (drawer) await page.locator('.production-menu-button').click();
  await selectOption(
    page.getByRole('combobox', {
      name: resolveMessage(companyContextMessages, locale, 'activeCompany'),
      exact: true,
    }),
    companyId,
  );
  if (drawer) await page.locator('.production-menu-button').click();
}

export async function openMissionSection(
  page: Page,
  mode: MissionInterface,
  name: string,
) {
  if (mode === 'clarity') {
    await openClarityEntry(
      page,
      name === 'Projects'
        ? 'Missions and audits'
        : name === 'Working Documents'
          ? 'Documents'
          : name === 'My Tasks'
            ? 'Tasks'
            : name,
    );
  } else {
    if (isPhoneLayout(page))
      await page.getByRole('button', { name: 'Open navigation' }).click();
    await page
      .getByRole('navigation', { name: 'Primary navigation' })
      .getByRole('link', { name, exact: true })
      .click();
  }
}

export function missionProjects(
  page: Page,
  mode: MissionInterface,
  locale: InterfaceLocale = 'en',
) {
  return mode === 'current'
    ? page.locator('.project-workspace')
    : page.getByRole('region', {
        name: resolveMessage(projectMessages, locale, 'title'),
        exact: true,
      });
}

export function missionProjectRows(
  projects: Locator,
  mode: MissionInterface,
  locale: InterfaceLocale = 'en',
) {
  return projects.getByRole(mode === 'current' ? 'list' : 'table', {
    name: resolveMessage(projectMessages, locale, 'title'),
    exact: true,
  });
}

export async function selectMissionView(
  projects: Locator,
  mode: MissionInterface,
  tab: 'Applicability' | 'Current work' | 'Plan' | 'Tasks',
) {
  if (mode === 'clarity')
    await projects.getByRole('tab', { name: tab, exact: true }).click();
}

export async function showMissionList(
  projects: Locator,
  mode: MissionInterface,
  locale: InterfaceLocale = 'en',
) {
  if (mode === 'current') return;
  const back = projects.getByRole('button', {
    name: resolveMessage(clarityMissionsMessages, locale, 'backToProjects'),
    exact: true,
  });
  if (await back.isVisible()) await back.click();
}

/**
 * Closes the Clarity side panel that is open, if any. Escape goes to the
 * panel itself, because the page holds no focus after a click disabled the
 * control that had it.
 */
export async function dismissMissionPanel(page: Page, mode: MissionInterface) {
  if (mode === 'current') return;
  const panel = page.getByRole('dialog');
  if ((await panel.count()) > 0) await panel.last().press('Escape');
}

export async function changeMissionLocale(
  page: Page,
  mode: MissionInterface,
  from: InterfaceLocale,
  to: InterfaceLocale,
) {
  if (from === to) return;
  const label = resolveMessage(interfaceLocaleMessages, from, 'label');
  if (mode === 'current') {
    await selectOption(
      page.getByRole('combobox', { name: label, exact: true }),
      to,
    );
  } else {
    const menu = page.getByRole('button', {
      name: resolveMessage(clarityFrameMessages, from, 'userMenu'),
      exact: true,
    });
    await menu.click();
    await page
      .getByRole('group', { name: label, exact: true })
      .getByRole('radio')
      .and(page.locator(`input[value="${to}"]`))
      .check();
    await page.keyboard.press('Escape');
  }
  await expect(page.locator('html')).toHaveAttribute('lang', to);
}

export async function openPreparatoryProjectForm(
  projects: Locator,
  mode: MissionInterface,
  locale: InterfaceLocale = 'en',
) {
  if (mode === 'current') return projects;
  // "New Project" opens the dialog in which the source is chosen.
  const newProject = resolveMessage(
    clarityMissionsMessages,
    locale,
    'newProject',
  );
  await projects.getByRole('button', { name: newProject, exact: true }).click();
  await projects
    .getByRole('dialog', { name: newProject, exact: true })
    .getByRole('button', {
      name: resolveMessage(clarityMissionsMessages, locale, 'newPreparatory'),
      exact: true,
    })
    .click();
  return projects.page().getByRole('dialog', {
    name: resolveMessage(
      clarityMissionsMessages,
      locale,
      'preparatoryPanelTitle',
    ),
    exact: true,
  });
}

export async function openMissionDetailSection(
  detail: Locator,
  mode: MissionInterface,
  section: 'owner' | 'lifecycle' | 'next-action',
  region: string,
  locale: InterfaceLocale = 'en',
) {
  if (mode === 'current')
    return detail.getByRole('region', { name: region, exact: true });
  const copy = <Key extends (typeof clarityMissionsMessages.keys)[number]>(
    key: Key,
  ) => resolveMessage(clarityMissionsMessages, locale, key);
  const labels = {
    owner: { button: copy('ownerAction'), dialog: copy('ownerPanelTitle') },
    lifecycle: {
      button: copy('lifecycleAction'),
      dialog: copy('lifecyclePanelTitle'),
    },
    'next-action': {
      button: copy('nextActionChange'),
      dialog: copy('nextActionKicker'),
    },
  }[section];
  await detail
    .getByRole('button', { name: labels.button, exact: true })
    .click();
  return detail
    .page()
    .getByRole('dialog', { name: labels.dialog, exact: true })
    .getByRole('region', { name: region, exact: true });
}
