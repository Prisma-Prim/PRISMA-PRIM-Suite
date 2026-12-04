import { expect, test, type Page } from '@playwright/test';
import { openClarity } from './clarity.fixture';
import { actorContextFixture } from './actor-context.fixture';

test('server-denied registration reveals no protected Company metadata', async ({
  page,
}, testInfo) => {
  const protectedCompany = {
    id: 'protected-company-id',
    displayName: 'Protected Company Name',
  };
  await page.route('**/api/access/current-actor', (route) =>
    route.fulfill({ json: actorContextFixture }),
  );
  await page.route('**/api/activity-log', (route) =>
    route.fulfill({ json: { events: [] } }),
  );
  await page.route('**/api/companies', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 403,
          json: { message: 'Forbidden', ...protectedCompany },
        })
      : route.fulfill({ json: [] }),
  );

  await openClarity(page, '/#companies');
  const registration = page.getByRole('region', {
    name: 'Provider Company',
  });
  await registration
    .getByLabel('Company display name')
    .fill('Denied registration');
  await registration.getByRole('button', { name: 'Register Company' }).click();
  await expect(registration.getByRole('alert')).toHaveText(
    'You do not have permission to register or view Companies in this Workspace.',
  );
  await expect(page.getByText(protectedCompany.displayName)).toHaveCount(0);
  await expect(page.getByText(protectedCompany.id)).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath(
      `company-registration-denied-${testInfo.project.name}.png`,
    ),
    fullPage: true,
  });
});

async function expectNoHorizontalOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}
