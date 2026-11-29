import { expect, test, type Page } from '@playwright/test';
import { createContractJourneyApi } from '../src/clarity/deals/contract-journey.test-fixture';
import {
  contractLocaleIds,
  contractLocalePath,
  contractLocaleRequest,
} from '../src/test/contract-localization-fixture';
import { isPhoneLayout, openClarity } from './clarity.fixture';

async function screenshot(page: Page, name: string) {
  await page.screenshot({
    path: test
      .info()
      .outputPath(`${name}-${isPhoneLayout(page) ? '390' : '1440'}.png`),
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test('creates and approves an exact Contract, records simulated signatures and creates its delivery Project', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const api = createContractJourneyApi();
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    if (!new URL(request.url()).pathname.startsWith('/api/')) {
      await route.continue();
      return;
    }
    const reply = api.reply({
      method: request.method(),
      url: new URL(request.url()),
      body: request.postData(),
    });
    await route.fulfill({ status: reply.status, json: reply.json });
  });
  await openClarity(page, '/#requests');
  await page
    .getByRole('button', {
      name: contractLocaleRequest.initialOpportunity.title,
    })
    .click();
  const thread = page.getByRole('list', { name: 'Deal stages' });
  await expect(page.getByRole('region', { name: 'Offer path' })).toContainText(
    'Accepted by the Client',
  );
  await thread.getByRole('button', { name: /Contract/u }).click();
  const stage = page
    .locator('.clarity-stage-panel')
    .filter({ has: page.getByRole('heading', { name: 'Contract', level: 3 }) });
  await stage.getByLabel('Term start', { exact: true }).fill('2028-02-29');
  await stage.getByLabel('Term end', { exact: true }).fill('2028-03-01');
  await stage
    .getByRole('button', { name: 'Create Contract', exact: true })
    .click();
  await expect(thread.getByRole('button', { name: /Contract/u })).toContainText(
    'Current stage',
  );
  await expect(page.getByRole('region', { name: 'Next step' })).toContainText(
    'Review the Contract',
  );
  const document = stage.locator(
    'iframe[title="Illustrative Contract document"]',
  );
  await expect(document).toBeVisible();
  await expect(document).toHaveAttribute('srcdoc', /Illustrative Contract/u);
  if (isPhoneLayout(page)) {
    await document.scrollIntoViewIfNeeded();
    await screenshot(page, 'contract-document');
  }
  const checks = stage.getByRole('region', { name: 'Contract Quality Checks' });
  await checks
    .getByRole('button', { name: 'Run Contract Quality Checks' })
    .click();
  await expect(checks).toContainText('All Contract Quality Checks passed.');
  const decision = stage.getByRole('region', { name: 'Contract decision' });
  if (!isPhoneLayout(page)) {
    const docBox = await document.boundingBox();
    const decisionBox = await decision.boundingBox();
    expect(
      docBox && decisionBox && decisionBox.x > docBox.x + docBox.width - 1,
    ).toBe(true);
  }
  await decision.scrollIntoViewIfNeeded();
  if (!isPhoneLayout(page)) {
    const documentBox = await document.boundingBox();
    const decisionBox = await decision.boundingBox();
    expect(
      documentBox &&
        decisionBox &&
        documentBox.y < decisionBox.y + decisionBox.height &&
        documentBox.y + documentBox.height > decisionBox.y &&
        documentBox.y < 900 &&
        documentBox.y + documentBox.height > 67,
    ).toBe(true);
    await expect(
      document
        .contentFrame()
        .getByRole('heading', { name: /Illustrative Contract/u }),
    ).toBeInViewport();
  }
  await screenshot(page, 'contract-decision');
  await decision
    .getByRole('button', { name: 'Approve exact Contract Version' })
    .click();
  await expect(decision).toContainText('Decision recorded.');
  const signatures = stage.getByRole('region', {
    name: 'Simulated Contract signatures',
  });
  await signatures
    .getByLabel('Provider signatory label')
    .fill('Fictional provider');
  await signatures
    .getByLabel('Client signatory label')
    .fill('Fictional client');
  await signatures.getByLabel('Provider signing date').fill('2026-10-17');
  await signatures.getByLabel('Client signing date').fill('2026-10-17');
  await signatures
    .getByRole('button', { name: 'Record both simulated signatures' })
    .click();
  await expect(signatures).toContainText('Both simulated signatures recorded.');
  await thread.getByRole('button', { name: /Delivery/u }).click();
  const delivery = page.getByRole('region', { name: 'Delivery', exact: true });
  const create = delivery.getByRole('region', {
    name: 'Create a preparatory Project',
  });
  await create
    .getByLabel('New Project title')
    .fill('Fictional delivery project');
  await create.getByRole('checkbox').check();
  await create.getByRole('button', { name: 'Create and link Project' }).click();
  await expect(thread.getByRole('button', { name: /Delivery/u })).toContainText(
    'Current stage',
  );
  await expect(page.getByRole('region', { name: 'Next step' })).toContainText(
    'Begin delivery',
  );
  await expect(delivery).toContainText('Fictional delivery project');
  if (isPhoneLayout(page)) {
    await delivery
      .getByText('Fictional delivery project')
      .first()
      .scrollIntoViewIfNeeded();
    await screenshot(page, 'contract-project');
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await screenshot(page, 'contract-delivery');
  const version = `${contractLocalePath}/versions/${contractLocaleIds.version}`;
  expect(api.writes).toEqual([
    `POST ${contractLocalePath}`,
    `POST ${version}/quality-checks`,
    `POST ${version}/approve`,
    `POST ${version}/signature`,
    `POST ${contractLocalePath}/projects/create`,
  ]);
  expect(api.dealReads()).toBeGreaterThanOrEqual(5);
  expect(
    [...api.unhandled].filter((path) => /\/api\/(deals|contracts)/u.test(path)),
  ).toEqual([]);
});
