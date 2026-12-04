import { openClarity } from './clarity.fixture';
import {
  mockDealRead,
  openCommercialRequest,
} from './commercial-browser.fixture';
import { actorContextFixture } from './actor-context.fixture';
import { companyGrants } from '../src/access/company-grants.test-fixture';
import { buildClientRequest } from '../src/test/commercial-intake-responses';
import { expect, test } from '@playwright/test';
import {
  openRequestCase,
  waitForRequestPage,
} from './opportunity-follow-up-case';

test('opens the Request when the last-page button disappears during its visibility check', async ({
  page,
}) => {
  await page.setContent(`
    <section class="commercial-intake-workspace">
      <ul class="commercial-intake-list"><li>Another Request</li></ul>
      <button>Show older Requests</button>
    </section>
  `);
  const target = {
    subject: 'Discovery 00',
    originalText: 'The preserved original Request.',
  };
  await page.evaluate((target) => {
    const intake = document.querySelector('.commercial-intake-workspace');
    const list = document.querySelector('.commercial-intake-list');
    const older = document.querySelector('button');
    if (!intake || !list || !older)
      throw new Error('Missing browser regression fixture.');
    older.onclick = () => {
      older.remove();
      const row = document.createElement('li');
      const open = document.createElement('button');
      open.textContent = target.subject;
      open.onclick = () => {
        const article = document.createElement('article');
        article.setAttribute('aria-label', target.subject);
        article.textContent = target.originalText;
        intake.append(article);
      };
      row.append(open);
      list.append(row);
    };
  }, target);

  const intake = page.locator('.commercial-intake-workspace');
  const row = intake
    .locator('.commercial-intake-list > li')
    .filter({ hasText: target.subject });
  const older = intake.getByRole('button', {
    name: 'Show older Requests',
    exact: true,
    disabled: false,
  });
  const readVisible = older.isVisible.bind(older);
  // Keep the real browser query and its actual result, but synchronize the
  // completed last-page render immediately after that result is captured.
  // The next locator lookup therefore sees exactly the missing-button state
  // recorded in the CI trace; no locator result or auto-wait is mocked.
  older.isVisible = async (options) => {
    const visible = await readVisible(options);
    if (visible)
      await older.evaluate((button) => {
        if (!(button instanceof HTMLButtonElement))
          throw new Error('Expected the native continuation button.');
        button.click();
      });
    return visible;
  };
  await waitForRequestPage(row, older);
  // The regression must exercise the completed final-page render before
  // opening the Request, rather than pass by clicking the older button later.
  await expect(older).toHaveCount(0);
  await expect(row).toBeVisible();
  await openRequestCase(intake, target);
  await expect(
    page.getByRole('button', { name: 'Show older Requests', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('article', { name: target.subject, exact: true }),
  ).toBeVisible();
});

test('opens an attached Request once it becomes visible without a continuation button', async ({
  page,
}) => {
  const target = {
    subject: 'Discovery 00',
    originalText: 'The preserved original Request.',
  };
  await page.setContent(`
    <section class="commercial-intake-workspace">
      <ul class="commercial-intake-list">
        <li>Another Request</li>
        <li hidden><button>Discovery 00</button></li>
      </ul>
    </section>
  `);
  await page.evaluate((target) => {
    const button = document.querySelector('button');
    const intake = document.querySelector('.commercial-intake-workspace');
    if (!button || !intake)
      throw new Error('Missing browser regression fixture.');
    button.onclick = () => {
      const article = document.createElement('article');
      article.setAttribute('aria-label', target.subject);
      article.textContent = target.originalText;
      intake.append(article);
    };
  }, target);
  const intake = page.locator('.commercial-intake-workspace');
  const row = intake
    .locator('.commercial-intake-list > li')
    .filter({ hasText: target.subject });
  const readVisible = row.isVisible.bind(row);
  row.isVisible = async (options) => {
    const visible = await readVisible(options);
    if (!visible)
      await row.evaluate((element) => element.removeAttribute('hidden'));
    return visible;
  };
  await waitForRequestPage(
    row,
    intake.getByRole('button', {
      name: 'Show older Requests',
      exact: true,
      disabled: false,
    }),
  );
  await openRequestCase(intake, target);
  await expect(
    intake.getByRole('article', { name: target.subject, exact: true }),
  ).toBeVisible();
});

const target = buildClientRequest({
  id: 'request-late-page',
  companyId: 'company-pagination',
  subject: 'Discovery 00',
  originalText: 'The preserved original Request.',
  initialOpportunity: { id: 'deal-late-page', title: 'Final page Deal' },
});
const first = buildClientRequest({
  id: 'request-first-page',
  companyId: target.companyId,
  subject: 'Another Request',
  initialOpportunity: { id: 'deal-first-page', title: 'First page Deal' },
});

for (const paged of [true, false]) {
  test(
    paged
      ? 'Clarity opens the Request after the final Deal page removes its continuation'
      : 'Clarity opens a Request that arrives with no Deal continuation',
    async ({ page }) => {
      const company = {
        id: target.companyId,
        displayName: 'Synthetic Pagination Company',
      };
      await page.route('**/api/**', (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === '/api/companies')
          return route.fulfill({ json: [company] });
        if (url.pathname === '/api/access/current-actor')
          return route.fulfill({
            json: {
              ...actorContextFixture,
              activeCompany: {
                ...company,
                grants: companyGrants({
                  bundle: 'company_commercial_intake',
                  version: 'v1',
                  assignmentId: 'pagination-reader',
                }),
              },
            },
          });
        if (url.pathname === '/api/deals' && paged) {
          return url.searchParams.has('cursor')
            ? mockDealRead(route, [target])
            : mockDealRead(route, [first], 'final');
        }
        if (url.pathname.startsWith('/api/deals'))
          return mockDealRead(route, [target]);
        if (url.pathname === '/api/commercial-intake/requests/' + target.id)
          return route.fulfill({ json: target });
        return route.fulfill({ status: 404 });
      });
      await openClarity(page, '/#requests');
      const older = page.getByRole('button', {
        name: 'Load older deals',
        exact: true,
      });
      if (paged) await older.click();
      await expect(
        page.getByRole('button', { name: 'Final page Deal' }),
      ).toBeVisible();
      await expect(older).toHaveCount(0);
      await openCommercialRequest(page, 'clarity', {
        subject: 'Discovery 00',
        stage: 'request',
      });
      await expect(
        page
          .getByRole('article', { name: 'Discovery 00' })
          .getByText(target.originalText, { exact: true }),
      ).toBeVisible();
    },
  );
}
