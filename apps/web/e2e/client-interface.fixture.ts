import { expect, type Page } from '@playwright/test';
import type { InterfacePreference } from '../src/clarity/interface-preference';
import type { InterfaceLocale } from '../src/localization/interface-locale';
import { openClarity } from './clarity.fixture';

export const clientInterfaces = [
  'current',
  'clarity',
] as const satisfies readonly InterfacePreference[];

export async function openClientApp(
  page: Page,
  clientInterface: InterfacePreference,
  path = '/#clients',
  locale: InterfaceLocale = 'en',
) {
  if (clientInterface === 'clarity') await openClarity(page, path, locale);
  else await page.goto(path);
}

export async function showClientDossierView(
  page: Page,
  clientInterface: InterfacePreference,
  name: string,
  tabListName = 'Client dossier sections',
) {
  if (clientInterface === 'current') return;
  const tab = page
    .getByRole('tablist', { name: tabListName, exact: true })
    .getByRole('tab', { name, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}
