import type { TestInfo } from '@playwright/test';
import { test } from '@playwright/test';
import { openClientApp } from './client-interface.fixture';
import {
  browserInterfaceCases,
  browserClientDirectory,
  browserClientDossier,
  selectBrowserCompany,
  type BrowserInterface,
} from './clarity.fixture';
import { grantOf } from '../src/access/company-grants';
import { withCompanyGrants } from '../src/access/company-grants.test-fixture';
import { expectValue } from './select-option';
import { expect, type Page, type Route } from '@playwright/test';
import {
  actorContextFixture,
  operationalHomeFixture,
} from './actor-context.fixture';
import {
  DOCUMENT_VERSIONS_PATH,
  draftVersionsOf,
} from './document-versions.fixture';
import {
  documentGrants,
  type DocumentPermission,
} from '../src/documents/document-grants.test-fixture';

const company = { id: 'company-navigation', displayName: 'PRISMA-PRIM' };
const otherCompany = { id: 'company-second', displayName: 'BIC' };
const client = {
  id: 'client-navigation',
  displayName: 'Shared display name',
  relatedToActiveCompany: true,
};
const homonymClient = {
  id: 'client-homonym',
  displayName: 'Shared display name',
  relatedToActiveCompany: true,
};
const dossierOf = (account: { id: string; displayName: string }) => ({
  ...account,
  taxId: null,
  address: null,
  telephone: null,
  generalEmail: null,
  contacts: [],
  businessActivity: null,
  version: 1,
  involvedCompanyDisplayNames: [company.displayName],
});
const workingDocument = {
  id: 'document-navigation',
  companyId: company.id,
  clientId: 'historical-client-navigation',
  clientDossierId: client.id,
  clientDisplayName: client.displayName,
  title: 'Navigation questionnaire',
  purpose: 'Prepare the navigation interview',
  type: 'questionnaire',
  confidentiality: 'company-confidential',
  createdAt: '2026-09-19T08:00:00.000Z',
  workingRevision: 1,
  correction: 'allowed',
  version: {
    id: 'version-navigation',
    status: 'draft',
    representation: {
      id: 'representation-navigation',
      kind: 'external-reference',
      verification: 'unverified',
      access: 'granted',
      url: 'https://example.test/navigation',
    },
  },
};
const homonymDocument = {
  ...workingDocument,
  id: 'document-homonym',
  clientId: homonymClient.id,
  clientDossierId: homonymClient.id,
  title: 'Homonym questionnaire',
};
const unprojectedDocument = {
  ...workingDocument,
  id: 'document-unprojected',
  clientId: 'client-without-projection',
  clientDossierId: undefined,
  clientDisplayName: client.displayName,
  title: 'Unprojected questionnaire',
};
const otherCompanyDocument = {
  ...workingDocument,
  id: 'document-other-company',
  companyId: otherCompany.id,
  clientId: 'client-other-company',
  clientDossierId: 'client-other-company',
  clientDisplayName: 'Other Company Client',
  title: 'Other Company questionnaire',
};

function routeApi(page: Page, documentPermissions: DocumentPermission[]) {
  let documentListReads = 0;
  const handler = (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const companyContext = request.headers()['x-company-context-id'];
    if (path === '/api/access/current-actor')
      return route.fulfill({
        json: {
          ...actorContextFixture,
          workspacePermissions: ['client.manage'],
          ...(companyContext
            ? {
                activeCompany: {
                  ...(companyContext === otherCompany.id
                    ? otherCompany
                    : company),

                  grants: withCompanyGrants(
                    documentGrants(documentPermissions),
                    {
                      bundle: 'company_director_client_access',
                      version: 'v1',
                      assignmentId:
                        grantOf(
                          { grants: documentGrants(documentPermissions) },
                          'company_director_client_access',
                        )?.assignmentId ?? 'fixture-client-access',
                    },
                  ),
                },
              }
            : {}),
        },
      });
    if (path === '/api/companies')
      return route.fulfill({ json: [company, otherCompany] });
    if (path === '/api/activity-log')
      return route.fulfill({ json: { events: [] } });
    if (path === '/api/operational-home')
      return route.fulfill({
        json:
          companyContext === otherCompany.id
            ? operationalHomeFixture(otherCompany.id, { active_clients: 0 })
            : operationalHomeFixture(company.id, { active_clients: 2 }),
      });
    if (path === '/api/clients')
      return route.fulfill({
        json: companyContext === otherCompany.id ? [] : [client, homonymClient],
      });
    if (path === `/api/clients/${client.id}`)
      return route.fulfill({ json: dossierOf(client) });
    if (path === `/api/clients/${homonymClient.id}`)
      return route.fulfill({ json: dossierOf(homonymClient) });
    if (path === '/api/documents') {
      documentListReads += 1;
      return route.fulfill({
        json:
          companyContext === otherCompany.id
            ? [otherCompanyDocument]
            : [workingDocument, homonymDocument, unprojectedDocument],
      });
    }
    for (const document of [
      workingDocument,
      homonymDocument,
      unprojectedDocument,
      otherCompanyDocument,
    ]) {
      if (path === `/api/documents/${document.id}`)
        return route.fulfill({ json: document });
      if (DOCUMENT_VERSIONS_PATH.exec(path)?.[1] === document.id)
        return route.fulfill({ json: draftVersionsOf(document) });
    }
    if (path.endsWith('/legal-entities'))
      return route.fulfill({ json: { clientVersion: 1, legalEntities: [] } });
    return route.fulfill({ status: 404 });
  };
  return {
    install: () => page.route('**/api/**', handler),
    documentListReads: () => documentListReads,
  };
}

async function selectCompanyBeforeClientReload(
  page: Page,
  mode: BrowserInterface,
): Promise<void> {
  // The reload must find the choice kept. The Clients read starts after the
  // selected Company context is confirmed and the preference is stored.
  await Promise.all([
    page.waitForResponse((response) => {
      const request = response.request();
      return (
        request.method() === 'GET' &&
        new URL(response.url()).pathname === '/api/clients' &&
        request.headers()['x-company-context-id'] === company.id &&
        response.ok()
      );
    }),
    selectBrowserCompany(page, mode, company.id),
  ]);
}

async function navigateClientDocuments(
  { page }: { page: Page },
  testInfo: TestInfo,
  mode: BrowserInterface,
) {
  const api = routeApi(page, ['document.read', 'document.reference.read']);
  await api.install();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openClientApp(page, mode);
  await selectCompanyBeforeClientReload(page, mode);
  await openClientApp(page, mode);

  const workingDocuments = page.locator('.clarity-documents');
  const dossierRegion = browserClientDossier(page);
  const documentFilter = workingDocuments.getByRole('searchbox', {
    name: 'Filter working Documents',
  });
  await openDossier(page, client.displayName, 0);
  await expect(
    dossierRegion.getByRole('heading', {
      name: client.displayName,
      exact: true,
    }),
  ).toBeVisible();
  // The dossier's own Client Documents overview reads the list first; count
  // only what opening the working Documents adds.
  await expect(
    dossierRegion
      .getByRole('region', { name: 'Client Documents' })
      .getByRole('listitem')
      .first(),
  ).toBeVisible();
  const readsBeforeNavigation = api.documentListReads();
  await dossierRegion
    .getByRole('button', { name: 'Open Client working Documents' })
    .click();

  const documentsTarget = page.locator('#documents');
  await expect(documentsTarget).toBeFocused();
  expect(
    await documentsTarget.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return bounds.top < window.innerHeight && bounds.bottom > 0;
    }),
  ).toBe(true);
  await expectValue(documentFilter, client.displayName);
  // Identity equality, never the displayed name shared with the homonym Client.
  await expect(workingDocuments.getByRole('listitem')).toHaveCount(1);
  await expect(
    workingDocuments.getByRole('button', {
      name: workingDocument.title,
      exact: true,
    }),
  ).toBeVisible();
  expect(api.documentListReads()).toBe(readsBeforeNavigation);

  await documentFilter.fill(client.displayName.toLowerCase());
  await expect(workingDocuments.getByRole('listitem')).toHaveCount(3);

  await workingDocuments
    .getByRole('button', { name: workingDocument.title, exact: true })
    .click();
  await expect(
    workingDocuments.getByRole('heading', {
      name: workingDocument.title,
      exact: true,
    }),
  ).toBeVisible();
  await workingDocuments
    .getByRole('button', { name: 'Open Client dossier' })
    .click();
  await expect(
    dossierRegion.getByRole('heading', {
      name: client.displayName,
      exact: true,
    }),
  ).toBeFocused();
  await expect(
    dossierRegion.getByRole('heading', {
      name: client.displayName,
      exact: true,
    }),
  ).toBeVisible();

  await dossierRegion
    .getByRole('button', { name: 'Open Client working Documents' })
    .click();
  await expect(workingDocuments.getByRole('listitem')).toHaveCount(1);
  await selectBrowserCompany(page, mode, otherCompany.id);
  await expect(
    workingDocuments.getByRole('button', {
      name: otherCompanyDocument.title,
      exact: true,
    }),
  ).toBeVisible();
  await expectValue(documentFilter, '');

  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath('client-document-navigation.png'),
    fullPage: true,
  });
}
for (const variant of browserInterfaceCases(
  `restricts working Documents to one dossier identity and returns to it`,
  navigateClientDocuments,
)) {
  test(variant.title, variant.run);
}

async function hideUnpermittedDocuments(
  { page }: { page: Page },
  _info: TestInfo,
  mode: BrowserInterface,
) {
  const api = routeApi(page, []);
  await api.install();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openClientApp(page, mode);
  await selectCompanyBeforeClientReload(page, mode);
  await openClientApp(page, mode);

  await openDossier(page, client.displayName, 0);
  const dossierRegion = browserClientDossier(page);
  await expect(
    dossierRegion.getByRole('heading', {
      name: client.displayName,
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    dossierRegion.getByRole('button', {
      name: 'Open Client working Documents',
    }),
  ).toHaveCount(0);
}
for (const variant of browserInterfaceCases(
  `hides the dossier action for working Documents without current read access`,
  hideUnpermittedDocuments,
)) {
  test(variant.title, variant.run);
}

async function openDossier(
  page: Page,
  displayName: string,
  index: number,
): Promise<void> {
  await browserClientDirectory(page)
    .getByRole('listitem')
    .filter({
      has: page.getByRole('heading', { name: displayName, exact: true }),
    })
    .nth(index)
    .getByRole('button', { name: 'Open dossier' })
    .click();
}
