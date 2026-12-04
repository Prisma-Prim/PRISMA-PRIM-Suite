import { dealSummaryFor, dealDetailFor } from '../src/test/deal-responses';
import type { ClientRequest } from '../src/commercial-intake/CommercialIntakeWorkspace';
import { expect, type Page, type Route } from '@playwright/test';
import {
  dealMessages,
  type DealMessageKey,
} from '../src/clarity/deals/deals.copy';
import { stageLabelKeys } from '../src/clarity/deals/deal-labels';
import type { DealStage } from '../src/clarity/deals/deal-response';
import type { InterfaceLocale } from '../src/localization/interface-locale';
import { resolveMessage } from '../src/localization/messages';
import { changeCertificationLocale } from './certification-navigation.fixture';
import {
  isPhoneLayout,
  openClarity,
  openClarityEntry,
} from './clarity.fixture';
import { selectOption } from './select-option';

export const commercialInterfaces = ['current', 'clarity'] as const;
export type CommercialInterface = (typeof commercialInterfaces)[number];

export async function openCommercialApp(
  page: Page,
  mode: CommercialInterface,
  path = '/',
  locale: InterfaceLocale = 'en',
) {
  if (mode === 'clarity') await openClarity(page, path, locale);
  else await page.goto(path);
}

export async function selectCommercialCompany(
  page: Page,
  mode: CommercialInterface,
  label: string,
) {
  const drawer = mode === 'current' && isPhoneLayout(page);
  if (drawer)
    await page.getByRole('button', { name: 'Open navigation' }).click();
  await selectOption(page.getByLabel('Active Company', { exact: true }), {
    label,
  });
  if (drawer)
    await page.getByRole('button', { name: 'Close navigation' }).click();
}

export async function openCommercialSection(
  page: Page,
  mode: CommercialInterface,
  currentLabel: string,
  destination: string,
) {
  if (mode === 'clarity') {
    if (
      destination === 'requests' ||
      destination === 'clients' ||
      destination === 'projects' ||
      destination === 'overview'
    ) {
      const name = {
        requests: 'Deals',
        clients: 'Clients',
        projects: 'Missions and audits',
        overview: 'Today',
      }[destination];
      await openClarityEntry(page, name);
    } else {
      await openClarityEntry(page, 'Settings');
      const settings = page.locator(
        isPhoneLayout(page)
          ? '.clarity-settings-home'
          : '.clarity-settings-nav',
      );
      await settings
        .getByRole('link')
        .and(settings.locator('a[href="#' + destination + '"]'))
        .click();
    }
    return;
  }
  if (isPhoneLayout(page))
    await page.getByRole('button', { name: 'Open navigation' }).click();
  await page
    .getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('link', { name: currentLabel, exact: true })
    .click();
}

export function commercialWorkspace(page: Page, mode: CommercialInterface) {
  return page.locator(
    mode === 'clarity' ? '#requests' : '.commercial-intake-workspace',
  );
}

export async function showDealStage(
  page: Page,
  mode: CommercialInterface,
  stage: DealStage,
  locale: InterfaceLocale = 'en',
) {
  if (mode === 'current') return;
  const copy = (key: DealMessageKey) =>
    resolveMessage(dealMessages, locale, key);
  const label = copy(stageLabelKeys[stage]);
  const thread = page.getByRole('list', {
    name: copy('threadLabel'),
    exact: true,
  });
  const step = thread
    .getByRole('button')
    .filter({ has: page.getByText(label, { exact: true }) });
  await step.click();
  await expect(step).toHaveAttribute('aria-pressed', 'true');
  await expect(
    // The stage panel and a panel that is itself named after the stage (the
    // Contract) can both match while the latter loads; the stage panel leads.
    page.getByRole('region', { name: label, exact: true }).first(),
  ).toBeVisible();
}

export async function openCommercialRequest(
  page: Page,
  mode: CommercialInterface,
  request: {
    subject: string;
    title?: string;
    stage?: DealStage;
    locale?: InterfaceLocale;
  },
) {
  const workspace = commercialWorkspace(page, mode);
  if (mode === 'clarity') {
    const copy = (key: DealMessageKey) =>
      resolveMessage(dealMessages, request.locale ?? 'en', key);
    const back = workspace.getByRole('button', {
      name: copy('backToList'),
      exact: true,
    });
    if (await back.isVisible()) await back.click();
    const rows = workspace.locator('.clarity-row-link');
    const open = request.title
      ? rows.filter({ hasText: request.title })
      : workspace
          .getByRole('row')
          .filter({ hasText: request.subject })
          .locator('.clarity-row-link');
    await open.click();
    if (request.stage)
      await showDealStage(page, mode, request.stage, request.locale);
    return;
  }
  await workspace
    .getByRole('button')
    .filter({
      has: page.getByText(request.subject, { exact: true }),
    })
    .click();
  await expect(
    workspace.getByRole('article', { name: request.subject, exact: true }),
  ).toBeVisible();
}

export async function changeCommercialLocale(
  page: Page,
  mode: CommercialInterface,
  from: InterfaceLocale,
  to: InterfaceLocale,
) {
  if (from !== to) await changeCertificationLocale(page, mode, from, to);
  await expect(page.locator('html')).toHaveAttribute('lang', to);
}
export async function leaveCommercialRequest(
  page: Page,
  mode: CommercialInterface,
  currentLabel: string,
  locale: InterfaceLocale = 'en',
) {
  const label =
    mode === 'clarity'
      ? resolveMessage(dealMessages, locale, 'backToList')
      : currentLabel;
  await commercialWorkspace(page, mode)
    .getByRole('button', { name: label, exact: true })
    .click();
}
export function mockDealRead(
  route: Route,
  requests: readonly ClientRequest[],
  nextCursor?: string,
) {
  const path = new URL(route.request().url()).pathname;
  if (path === '/api/deals')
    return route.fulfill({
      json: {
        items: requests.map((request) => dealSummaryFor(request)),
        nextCursor,
      },
    });
  const found = requests.find(
    (request) => path === '/api/deals/' + request.initialOpportunity.id,
  );
  return found
    ? route.fulfill({ json: dealDetailFor(found) })
    : route.fulfill({ status: 404 });
}

export async function toggleCommercialAccess(
  page: Page,
  change: {
    member: string;
    company: string;
    bundle: string;
    enabled: boolean;
  },
) {
  const team = page.getByRole('region', { name: 'Team & access', exact: true });
  await team.getByRole('button', { name: change.member, exact: true }).click();
  const panel = page.getByRole('dialog', { name: change.member, exact: true });
  await panel
    .getByRole('button', { name: change.company, exact: true })
    .click();
  const grant = panel.getByRole('switch', { name: change.bundle, exact: true });
  await expect(grant).toHaveAttribute(
    'aria-checked',
    change.enabled ? 'false' : 'true',
  );
  await grant.click();
  await expect(grant).toHaveAttribute('aria-checked', String(change.enabled));
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
}
