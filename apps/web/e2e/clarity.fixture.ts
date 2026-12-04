import { clarityMissionsMessages } from '../src/clarity/missions/clarity-missions.copy';
import { companyContextMessages } from '../src/company/company-context.copy';
import { projectMessages } from '../src/project/project-localized.copy';
import { clientLegalEntitiesMessages } from '../src/client/client-legal-entities.copy';
import { clarityClientMessages } from '../src/clarity/clients/clarity-clients.copy';
import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { clarityFrameMessages } from '../src/clarity/clarity-frame.copy';
import {
  isInterfaceLocale,
  type InterfaceLocale,
} from '../src/localization/interface-locale';
import { interfaceLocaleMessages } from '../src/localization/interface-locale.copy';
import { resolveMessage } from '../src/localization/messages';
import { selectOption } from './select-option';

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
export async function openClarityEntry(
  page: Page,
  entry: string,
  locale: InterfaceLocale = 'en',
) {
  const text = (key: (typeof clarityFrameMessages.keys)[number]) =>
    resolveMessage(clarityFrameMessages, locale, key);
  if (!isPhoneLayout(page)) {
    await page
      .getByRole('navigation', { name: text('primaryNavigation') })
      .getByRole('link', { name: entry, exact: true })
      .click();
    return;
  }
  const bar = page.getByRole('navigation', { name: text('phoneNavigation') });
  const direct = bar.getByRole('link', { name: entry, exact: true });
  // The bar renders its entries and More together: wait for them before
  // deciding where the entry lives.
  const more = bar.getByRole('button', { name: text('more'), exact: true });
  await more.waitFor();
  if (await direct.isVisible()) {
    await direct.click();
    return;
  }
  await more.click();
  const offered = page
    .getByRole('group', { name: text('moreTitle') })
    .getByRole('link', { name: entry, exact: true });
  // The offered entries follow the loaded access, so an entry of the bar can
  // appear after More: take whichever place shows it first, never idle.
  await direct.or(offered).first().waitFor();
  if (await offered.isVisible()) await offered.click();
  else await direct.click();
}

const browserInterfaces = ['current', 'clarity'] as const;
export type BrowserInterface = (typeof browserInterfaces)[number];

/** Runs the same journey in both interfaces under each configured viewport. */
export function browserInterfaceCases(
  title: string,
  run: (
    fixtures: { page: Page },
    info: TestInfo,
    mode: BrowserInterface,
  ) => Promise<void>,
) {
  return browserInterfaces.map((mode) => ({
    title: mode === 'clarity' ? title + ' [Clarity]' : title,
    run: ({ page }: { page: Page }, info: TestInfo) =>
      run({ page }, info, mode),
  }));
}

export async function changeBrowserLocale(
  page: Page,
  to: InterfaceLocale,
  reopenWith?: string,
) {
  if (reopenWith) await page.getByRole('dialog').press('Escape');
  const from = await page.locator('html').getAttribute('lang');
  if (!isInterfaceLocale(from))
    throw new Error('Expected the current interface language.');
  const menu = page.getByRole('button', {
    name: resolveMessage(clarityFrameMessages, from, 'userMenu'),
    exact: true,
  });
  await menu.click();
  await page
    .getByRole('group', {
      name: resolveMessage(interfaceLocaleMessages, from, 'label'),
      exact: true,
    })
    .getByRole('radio')
    .and(page.locator(`input[value="${to}"]`))
    .check();
  await expect(page.locator('html')).toHaveAttribute('lang', to);
  await page.keyboard.press('Escape');
  if (reopenWith)
    await page.getByRole('button', { name: reopenWith, exact: true }).click();
}

export async function selectBrowserCompany(
  page: Page,
  mode: BrowserInterface,
  company: Parameters<typeof selectOption>[1],
) {
  const useDrawer = mode === 'current' && isPhoneLayout(page);
  if (useDrawer)
    await page.getByRole('button', { name: 'Open navigation' }).click();
  await selectOption(
    page.getByLabel('Active Company', { exact: true }),
    company,
  );
  if (useDrawer)
    await page.getByRole('button', { name: 'Close navigation' }).click();
}

export async function openBrowserSection(
  page: Page,
  mode: BrowserInterface,
  label: string,
) {
  if (mode === 'clarity') return openClarityEntry(page, label);
  const menu = page.getByRole('button', {
    name: 'Open navigation',
    exact: true,
  });
  const link = page
    .getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('link', { name: label, exact: true });
  // After a reload the shell may still be loading: wait for either control
  // before deciding whether the drawer is closed.
  if (isPhoneLayout(page)) {
    await menu.or(link).first().waitFor();
    if (await menu.isVisible()) await menu.click();
  }
  await link.click();
}

export function browserClientDossier(page: Page, mode: BrowserInterface) {
  return page.locator(
    mode === 'clarity' ? '.clarity-client-dossier' : '.client-dossier-detail',
  );
}

export function browserClientDirectory(page: Page, mode: BrowserInterface) {
  return page.locator(
    mode === 'clarity' ? '.clarity-clients-directory' : '.client-workspace',
  );
}

export async function jumpToBrowserSection(page: Page, section: string) {
  await page.keyboard.press('Control+k');
  await page
    .getByRole('option')
    .and(page.locator('[id$="-' + section + '"]'))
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
 * shows it once, in the Today card with a Company or in the frame without one.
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
  const button =
    section === 'next-action'
      ? detail
          .getByRole('group', { name: labels.dialog, exact: true })
          .getByRole('button')
      : detail.getByRole('button', { name: labels.button, exact: true });
  await button.click();
  return detail
    .page()
    .getByRole('dialog', { name: labels.dialog, exact: true })
    .getByRole('region', { name: region, exact: true });
}

export async function openClientHistory(
  page: Page,
  mode: BrowserInterface,
  locale: InterfaceLocale = 'en',
) {
  if (mode === 'current') return;
  const tab = page
    .getByRole('tablist', {
      name: resolveMessage(clarityClientMessages, locale, 'dossierSections'),
      exact: true,
    })
    .getByRole('tab', {
      name: resolveMessage(clarityClientMessages, locale, 'viewHistory'),
      exact: true,
    });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

export async function openClientLegalEntities(
  page: Page,
  mode: BrowserInterface,
  locale: InterfaceLocale = 'en',
) {
  if (mode === 'current') return;
  const tab = page
    .getByRole('tablist', {
      name: resolveMessage(clarityClientMessages, locale, 'dossierSections'),
      exact: true,
    })
    .getByRole('tab', {
      name: resolveMessage(clientLegalEntitiesMessages, locale, 'title'),
      exact: true,
    });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}
