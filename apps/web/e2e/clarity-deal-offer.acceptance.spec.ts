import { expect, test, type Page, type Route } from '@playwright/test';
import {
  commercialClient,
  commercialRequest,
  createDealCommercialApi,
  type CommercialApiOptions,
} from '../src/clarity/deals/commercial-stages.test-fixture';
import { pdfReply } from '../src/commercial-pdf/commercial-pdf.test-fixture';
import { isPhoneLayout, openClarity } from './clarity.fixture';
import { selectOption } from './select-option';

/** Every API request is answered by the shared fictional deal API. */
async function serveDeal(page: Page, options?: CommercialApiOptions) {
  const api = createDealCommercialApi(options);
  await page.route('**/api/**', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/pdf')) {
      const reply = await pdfReply(api.pdfTarget());
      return route.fulfill({
        status: reply.status,
        headers: Object.fromEntries(reply.headers),
        body: Buffer.from(await reply.arrayBuffer()),
      });
    }
    const contentType = request.headers()['content-type'] ?? '';
    const reply = api.reply({
      method: request.method(),
      url,
      body: contentType.startsWith('application/json')
        ? request.postDataJSON()
        : undefined,
    });
    return route.fulfill({ status: reply.status, json: reply.json });
  });
  return api;
}

async function screenshot(page: Page, name: string) {
  const width = isPhoneLayout(page) ? '390' : '1440';
  await page.screenshot({
    path: test.info().outputPath(`${name}-${width}.png`),
    fullPage: false,
  });
}

async function noHorizontalScroll(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}

const dealTitle = commercialRequest.initialOpportunity.title;

test('records a snapshot, approves an estimate, then prepares, checks, approves and sends an Offer to its accepted PDF', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const api = await serveDeal(page);
  await openClarity(page, '/#requests');
  await page.getByRole('button', { name: dealTitle }).click();
  // The deal page owns its header: the deal title is the page title.
  await expect(
    page.getByRole('heading', { level: 1, name: dealTitle }),
  ).toBeFocused();
  const thread = page.getByRole('list', { name: 'Deal stages' });

  // Costing: a recorded snapshot, then an estimate approved beside it.
  await thread.getByRole('button', { name: /Costing/u }).click();
  const costing = page.getByRole('region', { name: 'Costing', exact: true });
  const pricing = costing.getByRole('region', { name: 'Illustrative pricing' });
  await pricing
    .getByRole('checkbox', { name: 'ISO 22000 certification audit' })
    .check();
  await pricing.getByLabel('Quantity').fill('5');
  await pricing.getByRole('button', { name: 'Calculate and save' }).click();
  await expect(
    pricing.getByRole('button', { name: 'Close snapshot' }),
  ).toBeVisible();
  await expect(thread.getByRole('button', { name: /Costing/u })).toContainText(
    'Current stage',
  );
  const estimate = costing.getByRole('region', {
    name: 'Profitability Estimate',
  });
  for (const [label, value] of [
    ['ISO currency', 'MDL'],
    ['Executor cost', '9800.00'],
    ['Confirmed fiscal cost', '1700.00'],
    ['Explicit allocated overhead', '1200.00'],
    ['Proposed commercial price', '21000.00'],
    ['Target profitability (%)', '30'],
  ] as const)
    await estimate.getByLabel(label, { exact: true }).fill(value);
  await selectOption(estimate.getByLabel('Executor type'), {
    label: 'Director or employee',
  });
  await selectOption(estimate.getByLabel('Pricing intent'), {
    label: 'Ordinary pricing',
  });
  await estimate.getByRole('checkbox').check();
  await estimate
    .getByRole('button', { name: 'Save confirmed version' })
    .click();
  const decision = estimate.getByRole('region', {
    name: 'Decision for this version',
  });
  await expect(decision).toBeVisible();
  if (!isPhoneLayout(page)) {
    // The decision sits beside the exact figures it decides.
    const figures = await estimate
      .locator('.profitability-version-record')
      .boundingBox();
    const form = await decision.boundingBox();
    expect(figures && form && form.x > figures.x + figures.width - 1).toBe(
      true,
    );
  }
  await noHorizontalScroll(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await screenshot(page, 'deal-costing');
  await decision.scrollIntoViewIfNeeded();
  await screenshot(page, 'deal-costing-decision');
  await decision.getByRole('button', { name: 'Approve this version' }).click();
  await expect(decision).toContainText('Approved');
  await expect(
    costing.getByRole('region', { name: 'At a glance' }),
  ).toContainText('Approved');

  // Offer: version 1 from the snapshot, checked and approved beside it.
  await thread.getByRole('button', { name: /Offer/u }).click();
  const stage = page.getByRole('region', { name: 'Offer', exact: true });
  await stage
    .getByLabel('Commercial conditions')
    .fill('Half on signature, half after the audit');
  await stage.getByRole('button', { name: 'Prepare version 1' }).click();
  await expect(
    stage.getByTitle('Illustrative Offer representation'),
  ).toBeVisible();
  await expect(thread.getByRole('button', { name: /Offer/u })).toContainText(
    'Current stage',
  );
  const commands = stage.locator('.offer-version-commands');
  await commands.getByRole('button', { name: 'Run Quality Checks' }).click();
  await expect(
    commands
      .getByRole('status')
      .filter({ hasText: 'All Quality Checks passed.' }),
  ).toBeVisible();
  const approval = commands.getByRole('region', { name: 'Internal decision' });
  if (!isPhoneLayout(page)) {
    const document = await stage
      .locator('.offer-version-document')
      .boundingBox();
    const form = await approval.boundingBox();
    expect(document && form && form.x > document.x + document.width - 1).toBe(
      true,
    );
  }
  await noHorizontalScroll(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await screenshot(page, 'deal-offer');
  await approval.scrollIntoViewIfNeeded();
  await screenshot(page, 'deal-offer-decision');
  await approval.getByRole('button', { name: 'Approve this version' }).click();
  await expect(stage.getByText('Version approved.')).toBeVisible();

  // The simulated transmission and the Client's acceptance.
  await commands
    .getByLabel('Simulation note')
    .fill('Sent by e-mail to the Client');
  await commands
    .getByRole('button', { name: 'Record simulated transmission' })
    .click();
  await commands
    .getByLabel('Reported received time (UTC)')
    .fill('2026-10-03T12:35:00.000Z');
  await commands
    .getByRole('button', { name: 'Record simulated acceptance' })
    .click();
  await expect(
    stage.getByText('Simulated Client acceptance recorded'),
  ).toBeVisible();
  await expect(stage.getByRole('region', { name: 'Offer path' })).toContainText(
    'Accepted by the Client',
  );

  // The exact unofficial PDF of the accepted version.
  const download = page.waitForEvent('download');
  await stage
    .locator('.offer-version-document')
    .getByRole('button', { name: 'Download non-official PDF' })
    .click();
  expect((await download).suggestedFilename()).toBe(
    'offer-12-v1-non-official-en.pdf',
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await screenshot(page, 'deal-offer-accepted');

  expect(api.writes.map((write) => write.split('/').at(-1))).toEqual([
    'snapshots',
    'profitability-estimates',
    'decision',
    commercialRequest.initialOpportunity.id,
    'quality-checks',
    'approve',
    'transmission',
    'client-response',
  ]);
  expect(api.dealReads()).toBeGreaterThanOrEqual(9);
  expect(
    [...api.unhandled].filter((request) =>
      /\/api\/(deals|commercial-intake|pricing\/|opportunities\/|offers)/u.test(
        request,
      ),
    ),
  ).toEqual([]);
  await expect(
    page.locator('.clarity-deal-head').getByText(commercialClient.displayName),
  ).toBeVisible();
});

test('opens the estimate named by Next step while its history shows an earlier version', async ({
  page,
}) => {
  const api = await serveDeal(page, { initial: 'awaiting-estimate' });
  await openClarity(page, '/#requests');
  await page.getByRole('button', { name: dealTitle }).click();

  const estimate = page.getByRole('region', { name: 'Profitability Estimate' });
  await estimate.getByRole('button', { name: 'Open version 1' }).click();
  await expect(
    estimate.getByRole('article', { name: 'Version 1' }),
  ).toBeVisible();

  await page
    .getByRole('region', { name: 'Next step' })
    .getByRole('button', { name: 'Decide estimate version 2' })
    .click();

  const version = estimate.getByRole('article', { name: 'Version 2' });
  const approve = version
    .getByRole('region', { name: 'Decision for this version' })
    .getByRole('button', { name: 'Approve this version' });
  await expect(approve).toBeEnabled();
  await approve.scrollIntoViewIfNeeded();
  await screenshot(page, 'deal-next-step-estimate');
  await noHorizontalScroll(page);
  expect(api.writes).toEqual([]);
});

test('opens the Offer named by Next step from history and the Activity Log', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const api = await serveDeal(page, { initial: 'costed' });
  await openClarity(page, '/#requests');
  await page.getByRole('button', { name: dealTitle }).click();
  await page
    .getByRole('list', { name: 'Deal stages' })
    .getByRole('button', { name: /Offer/u })
    .click();
  const stage = page.getByRole('region', { name: 'Offer', exact: true });
  await stage.getByRole('button', { name: 'Prepare version 1' }).click();
  await stage.getByRole('button', { name: 'Prepare a new version' }).click();
  const revisedConditions = 'Second warehouse added to the scope';
  await stage.getByLabel('Commercial conditions').fill(revisedConditions);
  await stage.getByRole('button', { name: 'Create new version' }).click();
  await expect(stage.getByText('New Offer version created.')).toBeVisible();
  const writes = [...api.writes];

  const decide = page
    .getByRole('region', { name: 'Next step' })
    .getByRole('button', { name: 'Decide Offer version 2' });
  const approve = stage
    .getByRole('region', { name: 'Internal decision' })
    .getByRole('button', { name: 'Approve this version' });
  const details = stage.locator('.offer-version-details');

  await stage.getByRole('button', { name: 'Open version 1' }).click();
  await expect(
    stage.getByText(/^Historical version.*read only$/u),
  ).toBeVisible();
  await decide.click();
  await expect(details.getByText(revisedConditions)).toBeVisible();
  await expect(approve).toBeVisible();
  await approve.scrollIntoViewIfNeeded();
  await screenshot(page, 'deal-next-step-offer-history');

  await openClarity(page, '/#activity');
  await page.getByRole('button', { name: 'Open Offer Version' }).click();
  await expect(
    stage.getByText(/^Historical version.*read only$/u),
  ).toBeVisible();
  await decide.click();
  await expect(details.getByText(revisedConditions)).toBeVisible();
  await expect(approve).toBeVisible();
  await approve.scrollIntoViewIfNeeded();
  await screenshot(page, 'deal-next-step-offer-activity');
  await noHorizontalScroll(page);
  expect(api.writes).toEqual(writes);
});
