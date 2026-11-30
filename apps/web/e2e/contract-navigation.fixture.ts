import { expect, type Page, type Route } from '@playwright/test';
import { dealMessages } from '../src/clarity/deals/deals.copy';
import { clarityTodayMessages } from '../src/clarity/today/clarity-today.copy';
import {
  interfaceLocales,
  type InterfaceLocale,
} from '../src/localization/interface-locale';
import { clarityFrameMessages } from '../src/clarity/clarity-frame.copy';
import { interfaceLocaleMessages } from '../src/localization/interface-locale.copy';
import { resolveMessage } from '../src/localization/messages';
import { companyContextMessages } from '../src/company/company-context.copy';
import { dealDetailFor, dealSummaryFor } from '../src/test/deal-responses';
import type { ProjectFact } from '../src/clarity/deals/deal-response';
import { isPhoneLayout, openClarity } from './clarity.fixture';
import { selectOption } from './select-option';

export const contractInterfaces = [
  { mode: 'current', suffix: '' },
  { mode: 'clarity', suffix: ' [Clarity]' },
] as const;

export type ContractInterface = (typeof contractInterfaces)[number]['mode'];

export async function openInInterface(
  page: Page,
  mode: ContractInterface,
  path = '/',
  locale: InterfaceLocale = 'en',
) {
  if (mode === 'clarity') {
    // The browser keeps the language of an earlier step, which a generated
    // sequence may have changed: accept the jump control in any language.
    await openClarity(page, path, locale).catch(async (error: unknown) => {
      const names = interfaceLocales.map((code) =>
        resolveMessage(clarityFrameMessages, code, 'jumpOpen'),
      );
      const any = page.getByRole('button', {
        name: new RegExp(names.join('|'), 'u'),
      });
      if (!(await any.first().isVisible())) throw error;
    });
  } else await page.goto(path);
}

export async function openAgreement(
  page: Page,
  mode: ContractInterface,
  { subject, title }: { subject: string; title: string },
  locale: InterfaceLocale = 'en',
) {
  await page
    .getByRole('button')
    .filter({
      has: page.getByText(mode === 'clarity' ? title : subject, {
        exact: true,
      }),
    })
    .click();
  await showAgreementStage(page, mode, 'contract', locale);
}

export async function openDirectAgreement(
  page: Page,
  mode: ContractInterface,
  deal: { subject: string; title: string },
  locale: InterfaceLocale = 'en',
) {
  if (mode === 'current') {
    await openAgreement(page, mode, deal, locale);
    return;
  }
  await page.goto('/#overview');
  const name = resolveMessage(clarityTodayMessages, locale, 'directContract');
  await page.getByRole('button', { name, exact: true }).click();
  await page
    .getByRole('dialog', { name, exact: true })
    .getByRole('button')
    .filter({ has: page.getByText(deal.title, { exact: true }) })
    .click();
}

export async function selectContractCompany(
  page: Page,
  mode: ContractInterface,
  label: string,
  locale: InterfaceLocale = 'en',
) {
  const menu = mode === 'current' && isPhoneLayout(page);
  if (menu) await page.getByRole('button', { name: 'Open navigation' }).click();
  // An open Clarity side panel covers the top bar that holds the selector.
  if (mode === 'clarity') {
    const layer = page.locator('.clarity-layer--side:visible');
    if (await layer.count()) {
      await layer
        .getByRole('button', { name: 'Close', exact: true })
        .first()
        .click();
      await expect(layer).toHaveCount(0);
    }
  }
  await selectOption(
    page.getByLabel(
      resolveMessage(companyContextMessages, locale, 'activeCompany'),
      {
        exact: true,
      },
    ),
    { label },
  );
  if (menu)
    await page.getByRole('button', { name: 'Close navigation' }).click();
}

export async function grantClarityContractBundles(
  page: Page,
  company: string,
  bundles: readonly string[],
  version: string,
) {
  await page
    .getByRole('region', { name: 'Team & access' })
    .getByRole('button', { name: 'Ada Ionescu', exact: true })
    .click();
  const member = page.getByRole('dialog', { name: 'Ada Ionescu' });
  await member.getByRole('button', { name: company, exact: true }).click();
  for (const name of bundles) {
    const rights = member.getByRole('switch', { name, exact: true });
    await rights.click();
    await expect(rights).toBeChecked();
    await expect(
      member
        .getByRole('listitem')
        .filter({ has: page.getByRole('switch', { name, exact: true }) }),
    ).toContainText(`Granted — captured version ${version}`);
  }
}

export async function selectContractLanguage(
  page: Page,
  mode: ContractInterface,
  locale: InterfaceLocale,
) {
  if (mode === 'current') {
    await selectOption(page.locator('#interface-locale'), { value: locale });
    return;
  }
  const language = await page.locator('html').getAttribute('lang');
  const current = interfaceLocales.find((code) => code === language);
  if (!current) throw new Error(`Unexpected interface locale: ${language}`);
  if (current === locale) return;
  const menu = page.getByRole('button', {
    name: resolveMessage(clarityFrameMessages, current, 'userMenu'),
    exact: true,
  });
  const modal = await page.locator('.clarity-layer--side:visible').count();
  // A modal traps pointer and keyboard input. Drive the real locale controls
  // directly here to exercise rerendering of the mounted command owner.
  if (modal) await menu.dispatchEvent('click');
  else await menu.click();
  const option = page
    .getByRole('group', {
      name: resolveMessage(interfaceLocaleMessages, current, 'label'),
      exact: true,
    })
    .getByRole('radio')
    .and(page.locator(`input[value="${locale}"]`));
  if (modal) {
    await option.evaluate((input) => {
      if (!(input instanceof HTMLInputElement))
        throw new Error('Expected a language radio.');
      input.click();
    });
    await page
      .getByRole('button', {
        name: resolveMessage(clarityFrameMessages, locale, 'userMenu'),
        exact: true,
      })
      .dispatchEvent('click');
  } else {
    await option.check();
    await page.keyboard.press('Escape');
  }
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
}

export async function navigateContractSection(
  page: Page,
  mode: ContractInterface,
  name: string,
  hash: string,
  narrow: boolean,
) {
  if (mode === 'clarity') {
    await page.goto(`/#${hash}`);
    return;
  }
  if (narrow)
    await page.getByRole('button', { name: 'Open navigation' }).click();
  await page
    .getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('link', { name, exact: true })
    .click();
}

export async function showAgreementStage(
  page: Page,
  mode: ContractInterface,
  stage: 'contract' | 'delivery' | 'offer' | 'costing',
  locale: InterfaceLocale = 'en',
) {
  if (mode === 'current') return;
  const stages = page.getByRole('list', {
    name: resolveMessage(dealMessages, locale, 'threadLabel'),
    exact: true,
  });
  const label = resolveMessage(
    dealMessages,
    locale,
    (
      {
        contract: 'stageContract',
        delivery: 'stageDelivery',
        offer: 'stageOffer',
        costing: 'stageCosting',
      } as const
    )[stage],
  );
  const step = stages
    .getByRole('button')
    .filter({ has: page.getByText(label, { exact: true }) });
  await step.click();
  await expect(step).toHaveAttribute('aria-pressed', 'true');
}

export function dealRoute(
  path: string,
  route: Route,
  requests: readonly Parameters<typeof dealDetailFor>[0][],
  projects?: readonly ProjectFact[],
) {
  if (path === '/api/deals')
    return route.fulfill({
      json: { items: requests.map((request) => dealSummaryFor(request)) },
    });
  const request = requests.find(
    ({ initialOpportunity }) => path === `/api/deals/${initialOpportunity.id}`,
  );
  if (!request) return undefined;
  const detail = dealDetailFor(request);
  return route.fulfill({
    json: projects
      ? {
          ...detail,
          stages: detail.stages.map((stage) =>
            stage.stage === 'delivery'
              ? { stage: 'delivery', marker: 'current', projects }
              : stage,
          ),
        }
      : detail,
  });
}
