import {
  commercialInterfaces,
  openCommercialApp,
  openCommercialSection,
} from './commercial-browser.fixture';
import {
  expectSelectAppearance,
  expectSelectOptionsDoNotOverlap,
} from './select-appearance';
import { expectValue, selectOption } from './select-option';
import { expect, test, type Page, type Response } from '@playwright/test';

for (const mode of commercialInterfaces) {
  test.describe(mode, () => {
    test('defines a shared Service and records a Company offering through the real API and PostgreSQL', async ({
      page,
    }, testInfo) => {
      test.setTimeout(120_000);
      const narrow = testInfo.project.name.endsWith('narrow');
      const suffix =
        (narrow ? 'NARROW' : 'DESKTOP') + (mode === 'clarity' ? '-C' : '');
      const code = `ACCEPTANCE-${suffix}`;
      const name = `Acceptance service ${suffix.toLowerCase()} with a deliberately long description for preparing and reviewing an illustrative consulting engagement`;
      const label = `Illustrative offering ${suffix.toLowerCase()}`;
      const disclaimer =
        'This illustrative offering is non-operational: it is not evidence that the Company may perform, certify, sell or contract the service. A real offering requires a separately reviewed governed transition.';

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openCommercialApp(page, mode);
      const company = page.getByLabel('Active Company', { exact: true });
      const navigation = page.getByRole('navigation', {
        name: 'Primary navigation',
      });
      if (mode === 'current' && narrow)
        await page.getByRole('button', { name: 'Open navigation' }).click();
      await expectSelectAppearance(company);
      await company.click();
      await expect(
        page.getByRole('listbox', { name: 'Active Company' }),
      ).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(
          `active-company-select-open-${suffix.toLowerCase()}.png`,
        ),
        fullPage: true,
      });
      await page
        .getByRole('listbox', { name: 'Active Company' })
        .getByRole('option', { name: 'PRISMA-PRIM', exact: true })
        .click();
      if (mode === 'current' && narrow)
        await page.getByRole('button', { name: 'Close navigation' }).click();
      await openCommercialSection(page, mode, 'Service Catalogue', 'catalogue');

      const catalogue = page.locator(
        mode === 'clarity' ? '#catalogue' : '.service-catalogue',
      );
      const form =
        mode === 'clarity' ? catalogue.getByRole('dialog') : catalogue;
      const define = catalogue.getByRole('button', {
        name: 'Define Service',
        exact: true,
      });
      const offer = catalogue.getByRole('button', {
        name: 'Record offering',
        exact: true,
      });
      const openDefinition = async () => {
        if (mode === 'clarity') await define.click();
      };
      const openOffering = async () => {
        if (mode === 'clarity') await offer.click();
      };
      await expect(
        catalogue.getByText(disclaimer, { exact: true }),
      ).toBeVisible();
      await expect(
        catalogue.getByText('Illustrative catalogue: provisional records', {
          exact: true,
        }),
      ).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(
          `service-catalogue-empty-${suffix.toLowerCase()}.png`,
        ),
        fullPage: true,
      });

      await openDefinition();
      await form
        .getByRole('button', { name: 'Define Service', exact: true })
        .click();
      await expect(form.getByRole('alert')).toContainText(
        'Enter a service code of 1 to 40 characters',
      );
      await form.getByLabel('Service code').fill(code);
      await expectValue(form.getByLabel('Service code'), code);
      await form.getByLabel('Service name').fill(name);
      const definitionResponse = page.waitForResponse(
        mutationResponse(
          'POST',
          '/api/commercial-catalogue/service-definitions',
        ),
      );
      await form
        .getByRole('button', { name: 'Define Service', exact: true })
        .click();
      expect((await definitionResponse).status()).toBe(201);
      await expect(
        catalogue.getByText(`Service Definition ${code} recorded.`, {
          exact: true,
        }),
      ).toBeVisible();
      const definitions = catalogue.getByRole(
        mode === 'clarity' ? 'table' : 'list',
        {
          name: 'Service Definitions',
        },
      );
      await expect(definitions.getByText(code, { exact: true })).toBeVisible();

      // Four long definitions plus the placeholder force a scrollable narrow menu
      // even when this journey runs alone against a fresh database.
      for (const variant of ['A', 'B', 'C']) {
        await openDefinition();
        const neighbourCode = `${code}-WRAPPED-${variant}`;
        const neighbourName = `Additional illustrative service ${suffix.toLowerCase()} ${variant} with a long description for the preparation and review of a consulting engagement`;
        await form.getByLabel('Service code').fill(neighbourCode);
        await form.getByLabel('Service name').fill(neighbourName);
        const neighbourResponse = page.waitForResponse(
          mutationResponse(
            'POST',
            '/api/commercial-catalogue/service-definitions',
          ),
        );
        await form
          .getByRole('button', { name: 'Define Service', exact: true })
          .click();
        expect((await neighbourResponse).status()).toBe(201);
        await expect(
          definitions.getByText(neighbourCode, { exact: true }),
        ).toBeVisible();
      }
      await openOffering();
      const serviceDefinition = form.getByLabel('Service Definition', {
        exact: true,
      });
      await expectSelectAppearance(serviceDefinition);
      await serviceDefinition.click();
      const serviceChoices = page.getByRole('listbox', {
        name: 'Service Definition',
      });
      await expect(serviceChoices).toBeVisible();
      if (narrow) {
        const menu = await serviceChoices.evaluate((element) => ({
          contentHeight: element.scrollHeight,
          visibleHeight: element.clientHeight,
        }));
        expect(menu.contentHeight).toBeGreaterThan(menu.visibleHeight);
      }
      await expectSelectOptionsDoNotOverlap(serviceChoices, {
        requireWrappedOption: narrow,
      });
      await page.screenshot({
        path: testInfo.outputPath(
          `service-catalogue-select-open-${suffix.toLowerCase()}.png`,
        ),
        fullPage: true,
      });
      await page
        .getByRole('listbox', { name: 'Service Definition' })
        .getByRole('option', { name: `${code} — ${name}`, exact: true })
        .click();
      await form.getByLabel('Commercial label').fill(label);
      const offeringResponse = page.waitForResponse(
        mutationResponse('POST', '/api/commercial-catalogue/offerings'),
      );
      await form
        .getByRole('button', { name: 'Record offering', exact: true })
        .click();
      expect((await offeringResponse).status()).toBe(201);
      await expect(
        catalogue.getByText(`Offering for ${name} recorded as available.`, {
          exact: true,
        }),
      ).toBeVisible();
      const offerings = catalogue.getByRole(
        mode === 'clarity' ? 'table' : 'list',
        {
          name: 'Company Service Offerings',
        },
      );
      await expect(offerings.getByText(label, { exact: true })).toBeVisible();
      // Both viewport projects share one database, so scope the badge to the
      // offering this run recorded.
      const recordedOffering = offerings
        .getByRole(mode === 'clarity' ? 'row' : 'listitem')
        .filter({ has: page.getByText(label, { exact: true }) });
      await expect(recordedOffering).toHaveCount(1);
      await expect(
        recordedOffering.getByText('Illustrative', { exact: true }),
      ).toBeVisible();

      await openOffering();
      await selectOption(
        form.getByLabel('Service Definition', { exact: true }),
        { label: `${code} — ${name}` },
      );
      await form.getByLabel('Commercial label').fill(`${label} changed`);
      const duplicateResponse = page.waitForResponse(
        mutationResponse('POST', '/api/commercial-catalogue/offerings'),
      );
      await form
        .getByRole('button', { name: 'Record offering', exact: true })
        .click();
      expect((await duplicateResponse).status()).toBe(409);
      await expect(
        catalogue.getByText(
          `This Company already offers ${name} with a different commercial label. Offerings cannot be changed here.`,
          { exact: true },
        ),
      ).toBeVisible();
      await expectValue(
        form.getByLabel('Commercial label'),
        `${label} changed`,
      );

      if (mode === 'clarity')
        await form.getByRole('button', { name: 'Close', exact: true }).click();
      await openDefinition();
      await form.getByLabel('Service code').fill(code);
      await form.getByLabel('Service name').fill(`${name} renamed`);
      const conflictResponse = page.waitForResponse(
        mutationResponse(
          'POST',
          '/api/commercial-catalogue/service-definitions',
        ),
      );
      await form
        .getByRole('button', { name: 'Define Service', exact: true })
        .click();
      expect((await conflictResponse).status()).toBe(409);
      await expect(
        catalogue.getByText(
          `Service code ${code} already exists in this Workspace with different content. Choose another code or reuse the existing definition unchanged.`,
          { exact: true },
        ),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: testInfo.outputPath(
          `service-catalogue-${suffix.toLowerCase()}.png`,
        ),
        fullPage: true,
      });

      await page.reload();
      await expect(definitions.getByText(code, { exact: true })).toBeVisible();
      await expect(offerings.getByText(label, { exact: true })).toBeVisible();
      await expect(
        catalogue.getByText(disclaimer, { exact: true }),
      ).toBeVisible();

      await expectNoHorizontalOverflow(page);

      await openCommercialSection(page, mode, 'Activity Log', 'activity');
      const activity = page.locator(
        mode === 'clarity' ? '#activity' : '.activity-log',
      );
      await expect(activity.getByText(code, { exact: false })).toHaveCount(0);

      await revokeServiceCatalogue(page);
      try {
        await page.reload();
        await expect(
          (mode === 'clarity' ? page.locator('main') : navigation).getByRole(
            'link',
            { name: 'Service Catalogue', exact: true },
          ),
        ).toHaveCount(0);
      } finally {
        await grantServiceCatalogue(page);
      }
    });
  });
}

const apiAdministratorHeaders = {
  'x-test-external-provider': 'local-demo',
  'x-test-external-subject': 'workspace-owner',
  'x-test-display-name': 'Workspace Owner',
  'x-test-email': 'owner@example.test',
};

async function revokeServiceCatalogue(page: Page): Promise<void> {
  const response = await page.request.delete(
    `http://127.0.0.1:4174/api/company-service-catalogue-assignments/${requiredEnvironment('ACCEPTANCE_PRIMARY_MEMBERSHIP_ID')}/${requiredEnvironment('ACCEPTANCE_PRIMARY_COMPANY_ID')}`,
    {
      headers: {
        ...apiAdministratorHeaders,
        'idempotency-key': `acceptance-revoke-catalogue-${crypto.randomUUID()}`,
      },
    },
  );
  expect(response.status()).toBe(200);
}

async function grantServiceCatalogue(page: Page): Promise<void> {
  const response = await page.request.post(
    'http://127.0.0.1:4174/api/company-service-catalogue-assignments',
    {
      headers: {
        ...apiAdministratorHeaders,
        'content-type': 'application/json',
        'idempotency-key': `acceptance-grant-catalogue-${crypto.randomUUID()}`,
      },
      data: {
        workspaceMembershipId: requiredEnvironment(
          'ACCEPTANCE_PRIMARY_MEMBERSHIP_ID',
        ),
        companyId: requiredEnvironment('ACCEPTANCE_PRIMARY_COMPANY_ID'),
      },
    },
  );
  expect(response.status()).toBe(201);
}

function requiredEnvironment(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function mutationResponse(method: string, pathname: string) {
  return (response: Response) =>
    response.request().method() === method &&
    new URL(response.url()).pathname === pathname;
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const dimensions = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: document.documentElement.scrollWidth,
  }));
  expect(
    dimensions.documentWidth,
    JSON.stringify(dimensions),
  ).toBeLessThanOrEqual(dimensions.viewportWidth);
}
