import { expect, type Page } from '@playwright/test';
import { companyContextMessages } from '../src/company/company-context.copy';
import type { InterfaceLocale } from '../src/localization/interface-locale';
import { resolveMessage } from '../src/localization/messages';
import { expectValue } from './select-option';

/**
 * Clarity names the active Company only in its top-bar selector (#1575). The
 * identifier and the title come from the actor's active Company, the text from
 * the loaded Company list. The identifier is checked first and each check
 * waits for its exact value, so a Company left by a switch never passes.
 */
export async function expectClarityActiveCompany(
  page: Page,
  {
    locale,
    company,
  }: Readonly<{
    locale: InterfaceLocale;
    company: Readonly<{ id: string; name: string }>;
  }>,
) {
  const selector = page.getByRole('combobox', {
    name: resolveMessage(companyContextMessages, locale, 'activeCompany'),
    exact: true,
  });
  await expectValue(selector, company.id);
  await expect(selector).toHaveAttribute('title', company.name);
  await expect(selector).toHaveText(company.name);
}
