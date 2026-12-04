import { expect, type Page } from '@playwright/test';
import {
  interfacePreferenceStorageKey,
  type InterfacePreference,
} from '../src/clarity/interface-preference';
import type { InterfaceLocale } from '../src/localization/interface-locale';
import { resolveMessage } from '../src/localization/messages';
import { clarityFrameMessages } from '../src/clarity/clarity-frame.copy';
import { selectOption } from './select-option';

const userMenuName =
  /^(?:User menu|Meniul utilizatorului|Меню пользователя|Menu de l’utilisateur)$/u;
const languageName =
  /^(?:Interface language|Limba interfeței|Язык интерфейса|Langue de l’interface)$/u;
const languages = {
  en: 'English',
  ro: 'Română',
  ru: 'Русский',
  fr: 'Français',
} satisfies Record<InterfaceLocale, string>;

export async function useBrowserInterface(
  page: Page,
  appInterface: InterfacePreference,
) {
  if (appInterface === 'clarity')
    await page.addInitScript((key) => {
      if (location.protocol === 'http:' || location.protocol === 'https:')
        localStorage.setItem(key, 'clarity');
    }, interfacePreferenceStorageKey);
}

export async function chooseBrowserLocale(
  page: Page,
  appInterface: InterfacePreference,
  locale: InterfaceLocale,
) {
  const select = page.getByRole('combobox', { name: languageName });
  if (appInterface === 'current' || (await select.isVisible())) {
    await selectOption(select, { value: locale });
    return;
  }

  const userMenu = page.getByRole('button', { name: userMenuName });
  const inFrame = await userMenu.isVisible();
  if (inFrame) await userMenu.click();
  const choice = page.getByRole('radio', {
    name: languages[locale],
    exact: true,
  });
  await choice.check();
  await expect(choice).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
  if (inFrame) {
    await userMenu.click();
    await expect(userMenu).toBeFocused();
  }
}

export function workspaceContext(
  page: Page,
  appInterface: InterfacePreference,
) {
  return page.locator(
    appInterface === 'clarity' ? '.clarity-eyebrow' : '.prisme-breadcrumb',
  );
}

export async function openClarityDestination(
  page: Page,
  locale: InterfaceLocale,
  destination: 'access' | 'activity' | 'companies' | 'overview' | 'requests',
) {
  const jump = page.getByRole('button', {
    name: resolveMessage(clarityFrameMessages, locale, 'jumpOpen'),
    exact: true,
  });
  await jump.click();
  await page
    .getByRole('dialog')
    .getByRole('option')
    .and(page.locator(`[id$="-${destination}"]`))
    .click();
  await expect(page).toHaveURL(new RegExp(`#${destination}$`, 'u'));
}

export async function openClarityMember(page: Page, name: string) {
  await page.getByRole('button', { name, exact: true }).click();
  const panel = page.getByRole('dialog', { name, exact: true });
  await expect(panel).toBeVisible();
  return panel;
}
