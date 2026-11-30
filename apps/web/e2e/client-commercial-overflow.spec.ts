import { expect, test } from '@playwright/test';
import {
  clientsActor,
  clientsCompany,
  createClarityClientsApi,
  orchardClient,
} from '../src/clarity/clients/clarity-clients.test-fixture';
import { buildRequestListItem } from '../src/test/commercial-intake-responses';
import { openClarity } from './clarity.fixture';

const olderSubject = `Synthetic archive request ${'ABCDEFGHIJKLMNOP'.repeat(7)}`;
const newerSubject =
  'Synthetic consulting preparation for the next certification cycle';

function clientAffair(id: string, subject: string) {
  return buildRequestListItem({
    id,
    subject,
    clientDossierId: orchardClient.id,
    clientDisplayName: orchardClient.displayName,
    initialOpportunity: {
      title: subject,
      nextAction: `Review scope: ${subject}`,
      responsibleActor: {
        workspaceMembershipId: 'synthetic-commercial-member',
        displayName: 'Morgan Sample',
      },
    },
  });
}

for (const interfaceName of ['current', 'clarity'] as const) {
  test(`keeps both pages of Client commercial affairs within the viewport [${interfaceName}]`, async ({
    page,
  }, testInfo) => {
    const api = createClarityClientsApi();
    const actor = clientsActor();
    const company = {
      ...clientsCompany,
      displayName: 'Client commercial DEMO Narrow-Clarity',
    };
    if (!actor.activeCompany) throw new Error('Expected an active Company');
    const context = {
      ...actor,
      activeCompany: { ...actor.activeCompany, ...company },
    };
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === '/api/access/current-actor')
        return route.fulfill({ json: context });
      if (url.pathname === '/api/companies')
        return route.fulfill({ json: [company] });
      if (
        url.pathname === '/api/commercial-intake/requests' &&
        url.searchParams.get('clientDossierId') === orchardClient.id
      ) {
        return route.fulfill({
          json:
            url.searchParams.get('cursor') === 'older-affairs'
              ? { items: [clientAffair('older-affair', olderSubject)] }
              : {
                  items: Array.from({ length: 25 }, (_, index) =>
                    clientAffair(
                      `newer-affair-${index}`,
                      `${newerSubject} ${index + 1}`,
                    ),
                  ),
                  nextCursor: 'older-affairs',
                },
        });
      }
      const reply = api.reply({
        method: request.method(),
        url,
        body: undefined,
        companyId: request.headers()['x-company-context-id'] ?? null,
      });
      return route.fulfill({ status: reply.status, json: reply.json });
    });

    if (interfaceName === 'clarity') await openClarity(page, '/#clients');
    else await page.goto('/#clients');
    await page
      .getByRole('listitem')
      .filter({ hasText: orchardClient.displayName })
      .getByRole('button', { name: 'Open dossier', exact: true })
      .click();
    const commercial = page.getByRole('region', { name: 'Commercial affairs' });
    const affairs = commercial.getByRole('listitem');
    await expect(affairs).toHaveCount(25);
    await expect(
      commercial.getByRole('button', {
        name: `Open Request: ${newerSubject} 1`,
        exact: true,
      }),
    ).toBeVisible();
    const assertPageFits = async (label: string) => {
      const { pageWidth, viewportWidth } = await page.evaluate(async () => {
        await document.fonts.ready;
        return {
          pageWidth: document.documentElement.scrollWidth,
          viewportWidth: window.innerWidth,
        };
      });
      expect(pageWidth, label).toBeLessThanOrEqual(viewportWidth);
    };
    await assertPageFits('First page of commercial affairs');

    await commercial.getByRole('button', { name: 'Older affairs' }).click();
    await expect(affairs).toHaveCount(1);
    await expect(
      commercial.getByRole('button', {
        name: `Open Request: ${olderSubject}`,
        exact: true,
      }),
    ).toBeVisible();
    await assertPageFits('Older commercial affair');
    if (interfaceName === 'clarity') {
      await page.getByRole('tab', { name: 'Deals', exact: true }).click();
      await expect(commercial).toBeVisible();
      await assertPageFits('Older commercial affair in the Deals view');
    }
    await page.screenshot({
      path: testInfo.outputPath('older-affair.png'),
      fullPage: true,
    });
  });
}
