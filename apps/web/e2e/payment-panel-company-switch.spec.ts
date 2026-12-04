import { expect, test, type Route } from '@playwright/test';
import { companyGrants } from '../src/access/company-grants.test-fixture';
import type {
  PaymentCurrent,
  PaymentInventory,
} from '../src/payment-observation/payment.types';
import { paymentCopy } from '../src/payment-observation/ui/payment-copy';
import { actorContextFixture } from './actor-context.fixture';
import {
  FinanceBrowser,
  financeInterfaces,
  financeInterfaceTitle,
} from './finance-browser.fixture';

const firstCompany = {
  id: '00000000-0000-4000-8000-000000016401',
  displayName: 'Fictional Grove Company',
};
const secondCompany = {
  id: '00000000-0000-4000-8000-000000016402',
  displayName: 'Fictional Hill Company',
};
const paymentId = '00000000-0000-4000-8000-000000016403';
const readCapture = `payment-observation-read.v1.${'a'.repeat(64)}`;
const recordedAt = '2026-11-20T10:00:00.000Z';
const recorder = {
  membershipId: actorContextFixture.workspaceMembershipId,
  displayName: actorContextFixture.displayName,
};
const fact = {
  state: 'DRAFT',
  confirmation: null,
  values: {
    amountMinor: '125500',
    currency: 'MDL',
    effectiveOn: '2026-11-20',
    method: 'Fictional bank notice',
    externalReference: null,
    observationBasis: 'Fictional declaration',
  },
} satisfies Pick<
  PaymentCurrent['payment'],
  'state' | 'confirmation' | 'values'
>;
const detail = {
  format: 'PAYMENT_OBSERVATION/1',
  companyId: firstCompany.id,
  readCapture,
  payment: {
    ...fact,
    id: paymentId,
    revision: 1,
    copiedContext: {
      companyLabel: firstCompany.displayName,
      payer: {
        kind: 'PRIMARY',
        legalName: 'Fictional Payer',
        taxId: null,
        legalAddress: null,
      },
    },
    createdAt: recordedAt,
    replacesClosedPaymentId: null,
    replacementPaymentId: null,
  },
  actor: recorder,
  recordedAt,
  capabilities: {
    canCorrect: false,
    canWithdraw: false,
    canConfirm: false,
    canReverse: false,
    canReplace: false,
  },
  liveSource: { kind: 'UNAVAILABLE' },
  client: { kind: 'UNAVAILABLE' },
  history: {
    items: [
      {
        format: 'PAYMENT_REVISION/1',
        paymentId,
        revision: 1,
        action: 'CREATE',
        commandId: '00000000-0000-4000-8000-000000016404',
        actor: recorder,
        recordedAt,
        before: null,
        after: fact,
        reason: null,
      },
    ],
    nextCursor: null,
  },
} satisfies PaymentCurrent;
const inventory = {
  format: 'PAYMENT_INVENTORY/1',
  companyId: firstCompany.id,
  readCapture,
  items: [detail.payment],
  nextCursor: null,
} satisfies PaymentInventory;
const firstCompanyAccess = {
  ...firstCompany,
  grants: companyGrants({
    bundle: 'company_payment_reader',
    version: 'v1',
    assignmentId: '00000000-0000-4000-8000-000000016405',
  }),
  paymentObservationReadCapture: readCapture,
};

for (const mode of financeInterfaces) {
  test(`${financeInterfaceTitle[mode]} switches Company while a Payment observation reload is held`, async ({
    page,
  }) => {
    let actorReads = 0;
    await page.route('**/api/**', (route) => {
      const request = route.request();
      const companyId = request.headers()['x-company-context-id'];
      const path = new URL(request.url()).pathname;
      if (path === '/api/access/current-actor') {
        actorReads += 1;
        return route.fulfill({
          json: {
            ...actorContextFixture,
            activeCompany:
              companyId === secondCompany.id
                ? { ...secondCompany, grants: [] }
                : firstCompanyAccess,
          },
        });
      }
      if (path === '/api/companies')
        return route.fulfill({ json: [firstCompany, secondCompany] });
      if (companyId === firstCompany.id) {
        if (path === '/api/payments') return route.fulfill({ json: inventory });
        if (path === `/api/payments/${paymentId}`)
          return route.fulfill({ json: detail });
      }
      return route.fulfill({ status: 404, json: {} });
    });
    const finance = new FinanceBrowser(page, mode);
    await finance.start('/#payments');
    await finance.openView('payments');
    const row = finance.paymentRow({
      revision: 1,
      method: fact.values.method,
      locale: 'en',
    });
    await row.click();
    const panel = finance.panel('payments');
    await expect(
      panel
        .getByRole('region', { name: paymentCopy.en.values, exact: true })
        .getByText(fact.values.observationBasis, { exact: true }),
    ).toBeVisible();

    const held = Promise.withResolvers<Route>();
    await page.route(`**/api/payments/${paymentId}`, held.resolve, {
      times: 1,
    });
    await panel
      .getByRole('button', { name: paymentCopy.en.reload, exact: true })
      .click();
    const reload = await held.promise;
    let readsAfterSwitch: number;
    try {
      await finance.chooseCompany(secondCompany.id);
      await expect(finance.workspace('payments')).toHaveCount(0);
      await finance.chooseCompany(firstCompany.id);
      await page.goto('/#payments');
      await expect(row).toBeVisible();
      readsAfterSwitch = actorReads;
    } finally {
      await reload.fulfill({ status: 403, json: {} });
    }
    await page.waitForLoadState('networkidle');
    expect(actorReads).toBe(readsAfterSwitch);
    await expect(row).toBeVisible();
    await expect(
      panel.getByRole('button', { name: paymentCopy.en.back, exact: true }),
    ).toHaveCount(0);
  });
}
