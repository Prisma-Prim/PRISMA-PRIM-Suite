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
  await clarityProposal(analysis, value).click();
}

/** A proposal row of the Clarity review whose exact value is `value`. */
export function clarityProposal(analysis: Locator, value: string) {
  return analysis
    .locator('.clarity-proposal-review')
    .getByRole('button')
    .filter({ has: analysis.page().getByText(value, { exact: true }) });
}

/** The same row once its review status badge reads `status`, in `locale`. */
export function clarityProposalWithStatus(
  analysis: Locator,
  value: string,
  status: 'corrected' | 'confirmed',
  locale: InterfaceLocale = 'en',
) {
  return clarityProposal(analysis, value).filter({
    hasText: resolveMessage(verificationMessages, locale, status),
  });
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
