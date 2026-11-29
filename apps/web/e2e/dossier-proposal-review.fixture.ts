import type { Locator } from '@playwright/test';
import { verificationMessages } from '../src/clarity/verification/verification.copy';
import type { InterfaceLocale } from '../src/localization/interface-locale';
import { resolveMessage } from '../src/localization/messages';

export async function openClarityProposal(
  analysis: Locator,
  value: string,
  locale: InterfaceLocale = 'en',
) {
  await analysis
    .getByRole('button', {
      name: resolveMessage(verificationMessages, locale, 'verify'),
      exact: true,
    })
    .click();
  await analysis
    .getByRole('button')
    .filter({ has: analysis.page().getByText(value, { exact: true }) })
    .click();
}

export async function returnToClarityAnalysis(
  analysis: Locator,
  locale: InterfaceLocale = 'en',
) {
  await analysis
    .getByRole('button', {
      name: resolveMessage(verificationMessages, locale, 'back'),
      exact: true,
    })
    .click();
}
