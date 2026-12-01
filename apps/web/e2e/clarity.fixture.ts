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
