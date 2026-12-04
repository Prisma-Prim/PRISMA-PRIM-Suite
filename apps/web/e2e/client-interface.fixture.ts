import { expect, type Page } from '@playwright/test';
import type { InterfaceLocale } from '../src/localization/interface-locale';
import { openClarity, type BrowserInterface } from './clarity.fixture';

export const clientInterfaces = [
  'clarity',
] as const satisfies readonly BrowserInterface[];

export async function openClientApp(
  page: Page,
  clientInterface: BrowserInterface,
  path = '/#clients',
  locale: InterfaceLocale = 'en',
) {
  await openClarity(page, path, locale);
}

export async function showClientDossierView(
  page: Page,
  clientInterface: BrowserInterface,
  name: string,
  tabListName = 'Client dossier sections',
) {
  const tab = page
    .getByRole('tablist', { name: tabListName, exact: true })
    .getByRole('tab', { name, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}
