import {
  changeCommercialLocale,
  commercialInterfaces,
  openCommercialApp,
  openCommercialSection,
  selectCommercialCompany,
  showDealStage,
  type CommercialInterface,
} from './commercial-browser.fixture';
import { isPhoneLayout } from './clarity.fixture';
import { removeRoute } from './route-removal';
import { companyGrantOf } from './public-company-grants.test-support';
import { expectSelectAppearance } from './select-appearance';
import { expectValue, openSelect, selectOption } from './select-option';
import { clarityFrameMessages } from '../src/clarity/clarity-frame.copy';
import {
  dealMessages,
  type DealMessageKey,
} from '../src/clarity/deals/deals.copy';
import type { InterfaceLocale } from '../src/localization/interface-locale';
import { resolveMessage } from '../src/localization/messages';
import {
  expect,
  test,
  type Locator,
  type Page,
  type Request,
  type Response,
  type TestInfo,
} from '@playwright/test';

// Both interfaces run every journey against one acceptance database, so each
// Clarity run marks its data with its own suffix.
for (const mode of commercialInterfaces) {
  test.describe(mode, () => {
    test('captures and reopens manual Client Requests through the real API and PostgreSQL', async ({
      page,
    }, testInfo) => {
      test.setTimeout(mode === 'clarity' ? 180_000 : 120_000);
      const narrow = testInfo.project.name.endsWith('narrow');
      if (mode === 'clarity') {
        await clarityCaptureJourney(page, testInfo, narrow);
        return;
      }
      const suffix = narrow ? 'Narrow' : 'Desktop';
      const requestSubject = `Commercial request ${suffix}`;
      const linkedSubject = `Linked commercial request ${suffix}`;
      const clientName = `Commercial Client ${suffix}`;
      const originalText = `Exact manual source for the ${suffix} commercial journey.`;
      const linkedOriginalText = `Exact Client-linked source for the ${suffix} journey.`;
      const opportunityTitle = `Qualify ${suffix} commercial request`;

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/');
      const company = page.getByLabel('Active Company', { exact: true });
      const navigation = page.getByRole('navigation', {
        name: 'Primary navigation',
      });
      await selectCompany(page, company, narrow);
      await navigate(page, navigation, 'Client Requests', narrow);

      const intake = page.locator('.commercial-intake-workspace');
      const listItems = intake.locator('.commercial-intake-list > li');
      const filter = intake.getByLabel('Filter loaded Client Requests', {
        exact: true,
      });
      const clearFilter = intake.getByRole('button', {
        name: 'Show all loaded Requests',
      });
      if (!narrow)
        await expect(
          intake.getByText('No Client Requests for PRISMA-PRIM yet.', {
            exact: true,
          }),
        ).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(
          `commercial-intake-form-${suffix.toLowerCase()}.png`,
        ),
        fullPage: true,
      });
      await intake.getByRole('button', { name: 'Capture Request' }).click();
      await expect(intake.locator(':scope > [role="alert"]')).toHaveText(
        'Enter the required request and Opportunity fields.',
      );
      await captureRequest(page, intake, {
        originalText,
        subject: requestSubject,
        reportedReceivedAt: '2026-09-20T09:30',
        opportunityTitle,
        nextAction: 'Arrange a qualification call',
      });
      await expect(
        intake.getByRole('heading', { name: requestSubject, exact: true }),
      ).toBeVisible();
      await expect(
        intake.getByText(originalText, { exact: true }),
      ).toBeVisible();

      await page.reload();
      const requestButton = intake.getByRole('button').filter({
        has: page.getByText(requestSubject, { exact: true }),
      });
      await expect(requestButton.locator('time')).not.toBeEmpty();
      await page.screenshot({
        path: testInfo.outputPath(
          `commercial-intake-traceability-list-${suffix.toLowerCase()}.png`,
        ),
        fullPage: true,
      });
      await requestButton.click();
      await expect(
        intake.getByText(originalText, { exact: true }),
      ).toBeVisible();
      // Traceability survives the reload: the server capture time and the
      // responsible actor come back from PostgreSQL, not from the browser.
      const detailCapturedAt = intake
        .locator('.commercial-intake-detail dl > div')
        .filter({ hasText: 'Captured at' })
        .locator('time');
      await expect(detailCapturedAt).toHaveAttribute(
        'datetime',
        /^\d{4}-\d{2}-\d{2}T/u,
      );
      await expect(detailCapturedAt).not.toBeEmpty();
      await expect(
        intake.getByText('Responsible actor: Ada Ionescu', { exact: true }),
      ).toBeVisible();
      await expect(
        intake.getByText('Reported received at', { exact: true }),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: testInfo.outputPath(
          `commercial-intake-traceability-detail-${suffix.toLowerCase()}.png`,
        ),
        fullPage: true,
      });

      // Real next-action edit at the observed version, then reload and conflict.
      // The edit uses the maximum length, so the detail and the list row must wrap.
      const editedNextAction =
        `Confirm the ${suffix} qualification call`.padEnd(
          500,
          ' and prepare the audit evidence',
        );
      await expect(
        intake.getByText('Version: 1', { exact: true }),
      ).toBeVisible();
      await intake.getByRole('button', { name: 'Edit next action' }).click();
      await intake.getByLabel('Next action').fill('   ');
      await intake.getByRole('button', { name: 'Save next action' }).click();
      await expect(intake.locator(':scope > [role="alert"]')).toHaveText(
        'Enter a next action between 1 and 500 characters.',
      );
      await intake.getByLabel('Next action').fill(editedNextAction);
      const updateResponse = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          /\/api\/commercial-intake\/opportunities\/[^/]+\/next-action$/u.test(
            new URL(response.url()).pathname,
          ),
      );
      await intake.getByRole('button', { name: 'Save next action' }).click();
      expect((await updateResponse).status()).toBe(200);
      await expect(intake.locator(':scope > [role="alert"]')).toHaveText(
        'Next action saved.',
      );
      await expect(
        intake.getByText(`Next action: ${editedNextAction}`, { exact: true }),
      ).toBeVisible();
      await expect(
        intake.getByText('Version: 2', { exact: true }),
      ).toBeVisible();
      await expect(
        intake.getByText(originalText, { exact: true }),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: testInfo.outputPath(
          `commercial-intake-next-action-${suffix.toLowerCase()}.png`,
        ),
        fullPage: true,
      });

      // Going Back shows the saved next action on the Request's own row, and a
      // browser reload reads it again from PostgreSQL.
      const rowNextAction = requestButton.getByText(
        `Next action: ${editedNextAction}`,
        { exact: true },
      );
      await intake.getByRole('button', { name: 'Back to Requests' }).click();
      await expect(rowNextAction).toBeVisible();
      await page.reload();
      await expect(rowNextAction).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: testInfo.outputPath(
          `commercial-intake-next-action-list-${suffix.toLowerCase()}.png`,
        ),
        fullPage: true,
      });
      await requestButton.click();
      await expect(
        intake.getByText(`Next action: ${editedNextAction}`, { exact: true }),
      ).toBeVisible();
      await expect(
        intake.getByText('Version: 2', { exact: true }),
      ).toBeVisible();

      const opportunityId = await findOpportunityId(page, requestSubject);
      const concurrentUpdate = await page.request.post(
        `http://127.0.0.1:4174/api/commercial-intake/opportunities/${opportunityId}/next-action`,
        {
          headers: {
            ...apiIdentityHeaders,
            'x-company-context-id': requiredEnvironment(
              'ACCEPTANCE_PRIMARY_COMPANY_ID',
            ),
            'content-type': 'application/json',
            'idempotency-key': `acceptance-concurrent-${suffix}`,
          },
          data: { expectedVersion: 2, nextAction: `Moved first ${suffix}` },
        },
      );
      expect(concurrentUpdate.status()).toBe(200);
      await intake.getByRole('button', { name: 'Edit next action' }).click();
      await intake.getByLabel('Next action').fill(`Stale edit ${suffix}`);
      await intake.getByRole('button', { name: 'Save next action' }).click();
      await expect(intake.locator(':scope > [role="alert"]')).toHaveText(
        'This Opportunity changed since you loaded it. Reload the Request before editing again.',
      );
      await expect(intake.getByLabel('Next action')).toHaveCount(0);
      await intake.getByRole('button', { name: 'Reload Request' }).click();
      await expect(
        intake.getByText('Version: 3', { exact: true }),
      ).toBeVisible();
      await expect(
        intake.getByText(`Next action: Moved first ${suffix}`, { exact: true }),
      ).toBeVisible();
      await expect(
        intake.getByRole('button', { name: 'Edit next action' }),
      ).toBeVisible();

      await navigate(page, navigation, 'Clients', narrow);
      const clients = page.locator('.client-workspace');
      await clients
        .getByRole('button', { name: 'New Client', exact: true })
        .click();
      await clients.getByLabel('Client display name').fill(clientName);
      const clientResponse = page.waitForResponse(
        mutationResponse('POST', '/api/clients'),
      );
      await clients
        .getByRole('button', { name: 'Create Client', exact: true })
        .click();
      expect((await clientResponse).status()).toBe(201);
      await clients.getByRole('button', { name: 'Close registration' }).click();

      await navigate(page, navigation, 'Client Requests', narrow);
      await expect(
        intake.getByText('No Client associated', { exact: true }),
      ).toBeVisible();
      await searchAndSelectClient(intake, clientName);
      const associationResponse = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          /\/api\/commercial-intake\/requests\/[^/]+\/client-association$/u.test(
            new URL(response.url()).pathname,
          ),
      );
      await intake
        .getByRole('button', { name: 'Confirm Client association' })
        .click();
      expect((await associationResponse).status()).toBe(200);
      await expect(intake.locator(':scope > [role="alert"]')).toHaveText(
        'Client associated.',
      );
      await expect(
        intake.getByRole('heading', { name: 'Associate a Client' }),
      ).toHaveCount(0);
      await expect(
        intake
          .locator('.commercial-intake-detail dl > div')
          .filter({
            has: page.getByRole('term').filter({ hasText: /^Client$/u }),
          })
          .getByRole('definition'),
      ).toContainText(clientName);
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: testInfo.outputPath(
          `commercial-intake-client-association-${suffix.toLowerCase()}.png`,
        ),
        fullPage: true,
      });

      await page.reload();
      await requestButton.click();
      await expect(
        intake
          .locator('.commercial-intake-detail dl > div')
          .filter({
            has: page.getByRole('term').filter({ hasText: /^Client$/u }),
          })
          .getByRole('definition'),
      ).toContainText(clientName);
      await intake.getByRole('button', { name: 'Back to Requests' }).click();
      await captureRequest(page, intake, {
        originalText: linkedOriginalText,
        subject: linkedSubject,
        clientName,
        opportunityTitle: `Qualify ${clientName}`,
        nextAction: 'Confirm the Client qualification call',
      });
      await expect(
        intake.getByRole('heading', { name: linkedSubject, exact: true }),
      ).toBeVisible();
      // The Client value also holds the dossier action, so the display name is
      // proven inside the Client term's own definition.
      const detailClient = intake
        .locator('.commercial-intake-detail dl > div')
        .filter({
          has: page.getByRole('term').filter({ hasText: /^Client$/u }),
        })
        .getByRole('definition');
      await expect(detailClient).toBeVisible();
      await expect(detailClient).toContainText(clientName);
      await expect(
        detailClient.getByRole('button', { name: 'Open Client dossier' }),
      ).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(
          `commercial-intake-detail-${suffix.toLowerCase()}.png`,
        ),
        fullPage: true,
      });

      await intake.getByRole('button', { name: 'Back to Requests' }).click();
      await searchAndSelectClient(intake, clientName);
      await intake
        .getByLabel('Original request text')
        .fill('Unavailable Client request');
      await intake.getByLabel('Subject').fill('Unavailable Client');
      await intake
        .getByLabel('Opportunity title')
        .fill('Unavailable Client check');
      await intake.getByLabel('Next action').fill('Refresh the Client search');
      await revokeClientAccess(page);
      try {
        await intake.getByRole('button', { name: 'Capture Request' }).click();
        await expect(intake.locator(':scope > [role="alert"]')).toHaveText(
          'The selected Client is no longer available. Refresh the Client search before trying again.',
        );
      } finally {
        await grantClientAccess(page);
      }

      await expectValue(
        intake.getByLabel('Original request text'),
        'Unavailable Client request',
      );
      await expect(intake.locator(':scope > [role="alert"]')).toBeVisible();
      // Both viewport projects share one acceptance database, so only the rows
      // loaded in this run are a stable expectation.
      const loadedBeforeFilter = await listItems.count();
      await filter.click();
      await page.keyboard.type(linkedSubject);
      await expect(listItems).toHaveCount(1);
      await page.keyboard.press('Tab');
      await expect(clearFilter).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(listItems).toHaveCount(loadedBeforeFilter);
      await expect(filter).toBeFocused();
      await expectNoHorizontalOverflow(page);
      await expect(intake.getByLabel('Existing Client')).toHaveText(clientName);

      await navigate(page, navigation, 'Activity Log', narrow);
      const activity = page.locator('.activity-log');
      await expect(
        activity.getByText('Ada Ionescu captured a Client Request', {
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(
        activity.getByText('Ada Ionescu created an initial Opportunity', {
          exact: true,
        }),
      ).toHaveCount(0);

      await grantCommercialActivityReader(page);
      try {
        await page.reload();
        await navigate(page, navigation, 'Activity Log', narrow);
        await expect(
          activity
            .getByText('Ada Ionescu captured a Client Request', { exact: true })
            .first(),
        ).toBeVisible();
        await expect(
          activity
            .getByText('Ada Ionescu created an initial Opportunity', {
              exact: true,
            })
            .first(),
        ).toBeVisible();
        await expect(
          activity
            .getByText('Ada Ionescu associated a Client with a Request', {
              exact: true,
            })
            .first(),
        ).toBeVisible();
        await expect(
          activity.getByText(originalText, { exact: true }),
        ).toHaveCount(0);
        await expect(
          activity.getByText(requestSubject, { exact: true }),
        ).toHaveCount(0);
        await expectNoHorizontalOverflow(page);
        await page.screenshot({
          path: testInfo.outputPath(
            `commercial-activity-history-${suffix.toLowerCase()}.png`,
          ),
          fullPage: true,
        });
      } finally {
        await revokeCommercialActivityReader(page);
      }
      await page.reload();
      await navigate(page, navigation, 'Activity Log', narrow);
      await expect(
        activity.getByText('Ada Ionescu captured a Client Request', {
          exact: true,
        }),
      ).toHaveCount(0);
      await navigate(page, navigation, 'Client Requests', narrow);

      await seedRequestsPastListBound(page, suffix);
      await page.reload();
      await expect(listItems).toHaveCount(25);
      // Each loaded row carries its own capture time next to the responsible actor.
      await expect(listItems.first().locator('time')).toHaveAttribute(
        'datetime',
        /^\d{4}-\d{2}-\d{2}T/u,
      );
      await expect(listItems.first().locator('time')).not.toBeEmpty();
      await filter.fill(`Bounded list Request ${suffix} 7`);
      await expect(listItems).toHaveCount(1);

      // The oldest Request is only reachable through the unchanged older page.
      await filter.fill(`Qualify ${suffix} commercial request`);
      await expect(listItems).toHaveCount(0);
      await expect(
        intake.getByText('No loaded Client Requests match this filter.', {
          exact: true,
        }),
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: testInfo.outputPath(
          `commercial-intake-filter-${suffix.toLowerCase()}.png`,
        ),
        fullPage: true,
      });
      await intake.getByRole('button', { name: 'Show older Requests' }).click();
      await expect(listItems).toHaveCount(1);
      await requestButton.click();
      await expect(
        intake.getByText('Client Request detail', { exact: true }),
      ).toBeVisible();
      await intake.getByRole('button', { name: 'Back to Requests' }).click();
      await expectValue(filter, `Qualify ${suffix} commercial request`);
      await expect(listItems).toHaveCount(1);
      await clearFilter.click();
      await expect(
        intake.getByText(`Bounded list Request ${suffix} 7`, { exact: true }),
      ).toBeVisible();
      await expectValue(filter, '');

      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: testInfo.outputPath(
          `commercial-intake-${suffix.toLowerCase()}.png`,
        ),
        fullPage: true,
      });

      await revokeCommercialIntake(page);
      try {
        await page.reload();
        await expect(
          navigation.getByRole('link', {
            name: 'Client Requests',
            exact: true,
          }),
        ).toHaveCount(0);
      } finally {
        await grantCommercialIntake(page);
      }
    });

    test('navigates between same-named Client dossiers and their loaded Requests through the real API and PostgreSQL', async ({
      page,
    }, testInfo) => {
      test.setTimeout(120_000);
      const narrow = testInfo.project.name.endsWith('narrow');
      if (mode === 'clarity') {
        await clarityDossierNavigation(page, testInfo, narrow);
        return;
      }
      const suffix = narrow ? 'Narrow' : 'Desktop';
      const clientName = `Shared display name ${suffix}`;
      const firstSubject = `First dossier Request ${suffix}`;
      const secondSubject = `Second dossier Request ${suffix}`;
      const unlinkedSubject = `Request without Client ${suffix}`;

      // Registered through the same real API and PostgreSQL the browser reads,
      // newest last so the unlinked Request leads the server order.
      const firstClientId = await seed(page, '/api/clients', {
        displayName: clientName,
      });
      const secondClientId = await seed(page, '/api/clients', {
        displayName: clientName,
      });
      for (const [subject, clientAccountId] of [
        [firstSubject, firstClientId],
        [secondSubject, secondClientId],
        [unlinkedSubject, undefined],
      ] as const)
        await seed(page, '/api/commercial-intake/requests', {
          originalText: `Exact source of ${subject}`,
          subject,
          ...(clientAccountId ? { clientAccountId } : {}),
          opportunity: {
            title: `Qualify ${subject}`,
            nextAction: 'Confirm the dossier navigation',
          },
        });

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/');
      const company = page.getByLabel('Active Company', { exact: true });
      const navigation = page.getByRole('navigation', {
        name: 'Primary navigation',
      });
      const clients = page.locator('.client-workspace');
      const dossier = page.locator('.client-dossier-detail');
      const intake = page.locator('.commercial-intake-workspace');
      const listItems = intake.locator('.commercial-intake-list > li');
      const rowFor = (subject: string) =>
        listItems.filter({ has: page.getByText(subject, { exact: true }) });
      const filter = intake.getByLabel('Filter loaded Client Requests', {
        exact: true,
      });
      const scope = intake.getByRole('group', {
        name: `Loaded Client Requests for ${clientName}`,
      });
      const clearScope = scope.getByRole('button', {
        name: 'Show loaded Requests for every Client',
      });
      const openDossier = async (clientId: string) => {
        await navigate(page, navigation, 'Clients', narrow);
        await clients
          .getByRole('listitem')
          .filter({ hasText: `Client ID: ${clientId}` })
          .getByRole('button', { name: 'Open dossier' })
          .click();
        await expect(
          dossier.getByRole('heading', { name: clientName, exact: true }),
        ).toBeVisible();
      };
      await selectCompany(page, company, narrow);
      await navigate(page, navigation, 'Client Requests', narrow);
      await expect(rowFor(unlinkedSubject)).toHaveCount(1);

      const mutations: string[] = [];
      const recordMutation = (request: Request) => {
        const { pathname } = new URL(request.url());
        if (pathname.startsWith('/api/') && request.method() !== 'GET')
          mutations.push(`${request.method()} ${pathname}`);
      };
      page.on('request', recordMutation);

      await openDossier(firstClientId);
      await dossier
        .getByRole('button', { name: 'Open Client Requests' })
        .click();
      await expect(page.locator('#requests')).toBeFocused();
      await expect(scope).toBeVisible();
      await expect(listItems).toHaveCount(1);
      await expect(rowFor(firstSubject)).toHaveCount(1);
      await capture(
        page,
        testInfo,
        `client-requests-${suffix.toLowerCase()}-prisme.png`,
      );

      // The #303 text filter composes with the identity restriction.
      await filter.fill(secondSubject);
      await expect(listItems).toHaveCount(0);
      await expect(
        intake.getByText('No loaded Client Requests match this filter.', {
          exact: true,
        }),
      ).toBeVisible();
      await filter.fill('');
      await expect(listItems).toHaveCount(1);
      await clearScope.focus();
      await page.keyboard.press('Enter');
      await expect(filter).toBeFocused();
      await expect(scope).toHaveCount(0);
      expect(
        (await listItems.locator('strong').allTextContents()).slice(0, 3),
      ).toEqual([unlinkedSubject, secondSubject, firstSubject]);

      // With the same-named other dossier open, returning must switch dossiers.
      await openDossier(secondClientId);
      await navigate(page, navigation, 'Client Requests', narrow);
      await rowFor(firstSubject)
        .getByRole('button', { name: new RegExp(`^${firstSubject}`, 'u') })
        .click();
      await expect(
        intake.getByText(`Exact source of ${firstSubject}`, { exact: true }),
      ).toBeVisible();
      await capture(
        page,
        testInfo,
        `client-request-detail-${suffix.toLowerCase()}-prisme.png`,
      );
      const returnRead = page.waitForRequest(
        (request) =>
          new URL(request.url()).pathname === `/api/clients/${firstClientId}`,
      );
      await intake.getByRole('button', { name: 'Open Client dossier' }).click();
      await returnRead;
      await expect(page.locator('#clients')).toBeFocused();
      await expect(
        dossier.getByRole('heading', { name: clientName, exact: true }),
      ).toBeVisible();
      page.off('request', recordMutation);
      expect(mutations).toEqual([]);

      // The shortcut also works from the returned dossier.
      await dossier
        .getByRole('button', { name: 'Open Client Requests' })
        .click();
      await expect(page.locator('#requests')).toBeFocused();
      await expect(scope).toBeVisible();
      await expect(listItems).toHaveCount(1);
      await expect(rowFor(firstSubject)).toHaveCount(1);
      await capture(
        page,
        testInfo,
        `client-requests-${suffix.toLowerCase()}-return.png`,
      );
    });

    test('opens the Request from its commercial Activity events through the real API and PostgreSQL', async ({
      page,
    }, testInfo) => {
      test.setTimeout(120_000);
      const narrow = testInfo.project.name.endsWith('narrow');
      const suffix =
        (narrow ? 'Narrow' : 'Desktop') + (mode === 'clarity' ? '-C' : '');
      const subject = `Pregătire audit demo ${suffix}`;
      const originalText = `Exact source of the ${suffix} Activity navigation.`;

      await page.emulateMedia({ reducedMotion: 'reduce' });
      const intake = requestDetailScope(page, mode);
      const activity = page.locator(
        mode === 'clarity' ? '.clarity-activity-list' : '.activity-log',
      );
      await openIntake(page, mode, narrow);
      await captureIntakeRequest(page, mode, intake, {
        originalText,
        subject,
        opportunityTitle: `Qualify ${subject}`,
        nextAction: 'Arrange the audit call',
      });
      await intake.getByRole('button', { name: 'Edit next action' }).click();
      await intake
        .getByLabel('Next action')
        .fill(`Confirm the ${suffix} audit window`);
      const updateResponse = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          /\/api\/commercial-intake\/opportunities\/[^/]+\/next-action$/u.test(
            new URL(response.url()).pathname,
          ),
      );
      await intake.getByRole('button', { name: 'Save next action' }).click();
      expect((await updateResponse).status()).toBe(200);
      await expect(intake.locator(':scope > [role="alert"]')).toHaveText(
        'Next action saved.',
      );
      await leaveRequest(page, mode, intake);

      await grantCommercialActivityReader(page);
      try {
        await page.reload();
        const mutations: string[] = [];
        const recordMutation = (request: Request) => {
          const { pathname } = new URL(request.url());
          if (pathname.startsWith('/api/') && request.method() !== 'GET')
            mutations.push(`${request.method()} ${pathname}`);
        };
        page.on('request', recordMutation);
        // This run's events are the newest of their kind in the Company page.
        const openRequestOf = (description: string) =>
          activity
            .locator(
              mode === 'clarity' ? ':scope > li' : '.activity-log-list > li',
            )
            .filter({ hasText: `Ada Ionescu ${description}` })
            .first()
            .getByRole('button', { name: 'Open Request' });
        const detailRead = () =>
          page.waitForResponse(
            (response) =>
              response.request().method() === 'GET' &&
              /^\/api\/commercial-intake\/requests\/[^/]+$/u.test(
                new URL(response.url()).pathname,
              ),
          );

        await openIntakeSection(page, mode, 'Activity Log', narrow);
        const fromUpdate = openRequestOf('updated an Opportunity next action');
        await expect(fromUpdate).toBeVisible();
        await capture(
          page,
          testInfo,
          `commercial-activity-open-request-${suffix.toLowerCase()}.png`,
        );
        let read = detailRead();
        await fromUpdate.click();
        expect((await read).status()).toBe(200);
        await expectRequestOpened(page, mode, `Qualify ${subject}`);
        await expect(
          intake.getByText(originalText, { exact: true }),
        ).toBeVisible();
        await expect(
          intake.getByText(`Next action: Confirm the ${suffix} audit window`, {
            exact: true,
          }),
        ).toBeVisible();
        await capture(
          page,
          testInfo,
          `commercial-activity-opened-request-${suffix.toLowerCase()}.png`,
        );

        await openIntakeSection(page, mode, 'Activity Log', narrow);
        const fromCapture = openRequestOf('captured a Client Request');
        read = detailRead();
        await fromCapture.focus();
        await page.keyboard.press('Enter');
        expect((await read).status()).toBe(200);
        await expectRequestOpened(page, mode, `Qualify ${subject}`);
        await expect(
          intake.getByText(originalText, { exact: true }),
        ).toBeVisible();
        await expectNoHorizontalOverflow(page);
        page.off('request', recordMutation);
        expect(mutations).toEqual([]);
      } finally {
        await revokeCommercialActivityReader(page);
      }
    });

    test('changes the responsible actor of a Request within its Company through the real API and PostgreSQL', async ({
      page,
    }, testInfo) => {
      test.setTimeout(120_000);
      const narrow = testInfo.project.name.endsWith('narrow');
      const suffix =
        (narrow ? 'Narrow' : 'Desktop') + (mode === 'clarity' ? '-C' : '');
      const subject = `Solicitare audit ISO 9001 — ${suffix}`;
      const originalText = `Exact source of the ${suffix} reassignment.`;
      const opportunityTitle = `Prepare the ${suffix} ISO 9001 audit`;
      const colleague = await colleagueMembershipId(page);
      await grantOpportunityManager(page);
      await grantColleagueIntake(page, colleague);
      try {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const intake = requestDetailScope(page, mode);
        await openIntake(page, mode, narrow);
        await captureIntakeRequest(page, mode, intake, {
          originalText,
          subject,
          opportunityTitle,
          nextAction: 'Arrange the audit call',
        });
        await expect(
          intake.getByText('Responsible actor: Ada Ionescu', { exact: true }),
        ).toBeVisible();

        await intake
          .getByRole('button', { name: 'Change responsible' })
          .click();
        const choice = intake.getByLabel('New responsible actor', {
          exact: true,
        });
        await expectValue(
          choice,
          requiredEnvironment('ACCEPTANCE_PRIMARY_MEMBERSHIP_ID'),
        );
        const choices = await openSelect(choice);
        const colleagueOption = choices.getByRole('option', {
          name: /^Ion Popa · [0-9A-Z]+$/u,
        });
        await expect(colleagueOption).toHaveCount(1);
        await expect(colleagueOption).toHaveAttribute('data-value', colleague);
        await colleagueOption.click();
        await expectValue(choice, colleague);
        await expect(
          intake.getByRole('button', { name: 'Edit next action' }),
        ).toBeDisabled();
        await capture(
          page,
          testInfo,
          `commercial-responsible-editor-${suffix.toLowerCase()}.png`,
        );
        const change = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            /\/api\/commercial-intake\/opportunities\/[^/]+\/responsible$/u.test(
              new URL(response.url()).pathname,
            ),
        );
        await intake.getByRole('button', { name: 'Save responsible' }).click();
        expect((await change).status()).toBe(200);
        const responsibleFeedback = intake.getByRole('alert').filter({
          hasText: /^Responsible actor changed\.$/u,
        });
        await expect(responsibleFeedback).toHaveCount(1);
        await expect(responsibleFeedback).toBeVisible();
        await expect(
          intake.getByText('Responsible actor: Ion Popa', { exact: true }),
        ).toBeVisible();
        await expect(
          intake.getByText('Next action: Arrange the audit call', {
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          intake.getByText('Version: 2', { exact: true }),
        ).toBeVisible();

        await page.reload();
        await showRequestList(page, mode);
        const row = requestRow(page, mode, intake, subject);
        // The Deals list names the responsible actor in its Owner column.
        await expect(
          mode === 'clarity'
            ? row
                .locator('.clarity-deal-owner-cell')
                .getByText('Ion Popa', { exact: true })
            : row.getByText('Responsible actor: Ion Popa', { exact: true }),
        ).toBeVisible();
        await capture(
          page,
          testInfo,
          `commercial-responsible-list-${suffix.toLowerCase()}.png`,
        );
        await openRequestRow(page, mode, row, subject);
        await expect(
          intake.getByText(originalText, { exact: true }),
        ).toBeVisible();
        await expect(
          intake.getByText('Responsible actor: Ion Popa', { exact: true }),
        ).toBeVisible();

        await grantCommercialActivityReader(page);
        try {
          await page.reload();
          await openIntakeSection(page, mode, 'Activity Log', narrow);
          const entry = activityEntries(page, mode)
            .filter({
              hasText:
                /Ada Ionescu changed the responsible actor of an Opportunity \(Ada Ionescu · [0-9A-Z]+ → Ion Popa · [0-9A-Z]+\)/u,
            })
            .first();
          await expect(entry).toBeVisible();
          await capture(
            page,
            testInfo,
            `commercial-responsible-activity-${suffix.toLowerCase()}.png`,
          );
          await entry.getByRole('button', { name: 'Open Request' }).click();
          await expectRequestOpened(page, mode, opportunityTitle);
          await expect(
            intake.getByText(originalText, { exact: true }),
          ).toBeVisible();
          await expect(
            intake.getByText('Responsible actor: Ion Popa', { exact: true }),
          ).toBeVisible();
          await expectNoHorizontalOverflow(page);
        } finally {
          await revokeCommercialActivityReader(page);
        }
      } finally {
        await revokeOpportunityManager(page);
        await revokeColleagueIntake(page, colleague);
      }
    });

    test('changes, reloads and consults the outcome status of an Opportunity through the real API and PostgreSQL', async ({
      page,
    }, testInfo) => {
      test.setTimeout(120_000);
      const narrow = testInfo.project.name.endsWith('narrow');
      const suffix =
        (narrow ? 'Narrow' : 'Desktop') + (mode === 'clarity' ? '-C' : '');
      const subject = `Outcome status request — ${suffix}`;
      const originalText = `Exact source of the ${suffix} outcome status.`;
      await grantOpportunityManager(page);
      await grantOfferPreparer(page);
      try {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const intake = requestDetailScope(page, mode);
        const status = (label: string) =>
          intake
            .locator('p')
            .filter({ hasText: new RegExp(`^Status: ${label} · Since`, 'u') });
        await openIntake(page, mode, narrow);
        await captureIntakeRequest(page, mode, intake, {
          originalText,
          subject,
          opportunityTitle: `Qualify the ${suffix} outcome`,
          nextAction: 'Call the Client back',
        });
        await expect(status('Open')).toBeVisible();
        await expect(
          intake.getByText('No status change recorded yet.', { exact: true }),
        ).toBeVisible();

        async function changeStatus(
          transition: string,
          fields: { reason?: string; lossReason?: string; note?: string } = {},
        ): Promise<void> {
          await intake.getByRole('button', { name: 'Change status' }).click();
          await selectOption(
            intake.getByLabel('Status change', { exact: true }),
            {
              label: transition,
            },
          );
          if (fields.reason !== undefined)
            await intake
              .getByLabel('Reason', { exact: true })
              .fill(fields.reason);
          else
            await expect(
              intake.getByLabel('Reason', { exact: true }),
            ).toHaveCount(0);
          if (fields.lossReason !== undefined)
            await selectOption(
              intake.getByLabel('Loss reason', { exact: true }),
              {
                label: fields.lossReason,
              },
            );
          if (fields.note !== undefined)
            await intake
              .getByLabel('Note (required for Other)', { exact: true })
              .fill(fields.note);
          await expect(
            intake.getByRole('button', { name: 'Edit next action' }),
          ).toBeDisabled();
          const change = page.waitForResponse(
            (response) =>
              response.request().method() === 'POST' &&
              /\/api\/commercial-intake\/opportunities\/[^/]+\/outcome$/u.test(
                new URL(response.url()).pathname,
              ),
          );
          await intake.getByRole('button', { name: 'Save status' }).click();
          expect((await change).status()).toBe(200);
          await expect(
            intake
              .getByRole('alert')
              .filter({ hasText: /^Status changed\.$/u }),
          ).toBeVisible();
        }

        await changeStatus('Put on hold', {
          reason: 'The Client postponed the audit',
        });
        await expect(status('On hold')).toBeVisible();
        await changeStatus('Resume');
        await expect(status('Open')).toBeVisible();
        await intake.getByRole('button', { name: 'Change status' }).click();
        await selectOption(
          intake.getByLabel('Status change', { exact: true }),
          {
            label: 'Mark as lost',
          },
        );
        await capture(
          page,
          testInfo,
          `commercial-outcome-editor-${suffix.toLowerCase()}.png`,
        );
        await intake
          .locator('.commercial-intake-outcome')
          .getByRole('button', { name: 'Cancel' })
          .click();
        await changeStatus('Mark as lost', {
          lossReason: 'Competitor',
          note: 'They chose a local auditor',
        });
        await expect(status('Lost')).toBeVisible();

        await page.reload();
        await showRequestList(page, mode);
        const row = requestRow(page, mode, intake, subject);
        // A closed deal shows its outcome in the Deals list's Stage column.
        if (mode === 'clarity')
          await expect(row.locator('.clarity-deal-stage-cell')).toHaveText(
            'Lost',
          );
        else
          await expect(
            row.getByText('Status: Lost', { exact: true }),
          ).toBeVisible();
        await openRequestRow(page, mode, row, subject);
        await expect(
          intake.getByText(originalText, { exact: true }),
        ).toBeVisible();
        await expect(status('Lost')).toBeVisible();
        const history = intake.getByRole('list', { name: 'Status history' });
        const entries = history.getByRole('listitem');
        await expect(entries).toHaveCount(3);
        await expect(entries.nth(0)).toContainText('Open → Lost');
        await expect(entries.nth(0)).toContainText('Loss reason: Competitor');
        await expect(entries.nth(0)).toContainText(
          'Note: They chose a local auditor',
        );
        await expect(entries.nth(0)).toContainText(/Ada Ionescu · [0-9A-Z]+/u);
        await expect(entries.nth(1)).toContainText('On hold → Open');
        await expect(entries.nth(2)).toContainText('Open → On hold');
        await expect(entries.nth(2)).toContainText(
          'Reason: The Client postponed the audit',
        );
        await capture(
          page,
          testInfo,
          `commercial-outcome-history-${suffix.toLowerCase()}.png`,
        );

        // A closed Opportunity refuses a new Offer.
        const opportunityId = await findOpportunityId(page, subject);
        const offer = await page.request.post(
          `http://127.0.0.1:4174/api/offers/opportunities/${opportunityId}`,
          {
            headers: {
              ...apiIdentityHeaders,
              'x-company-context-id': requiredEnvironment(
                'ACCEPTANCE_PRIMARY_COMPANY_ID',
              ),
              'content-type': 'application/json',
              'idempotency-key': `acceptance-closed-offer-${crypto.randomUUID()}`,
            },
            data: { recipient: { kind: 'PRIMARY' } },
          },
        );
        expect(offer.status()).toBe(409);
        expect(await offer.json()).toMatchObject({
          code: 'OPPORTUNITY_NOT_OPEN',
        });

        // A closed Opportunity offers only Reopen, which asks for a reason.
        await intake.getByRole('button', { name: 'Change status' }).click();
        const choices = await openSelect(
          intake.getByLabel('Status change', { exact: true }),
        );
        await expect(choices.getByRole('option')).toHaveText([
          'Select a status change',
          'Reopen',
        ]);
        await choices
          .getByRole('option', { name: 'Reopen', exact: true })
          .click();
        await intake
          .getByLabel('Reason', { exact: true })
          .fill('The Client came back');
        const reopened = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            /\/api\/commercial-intake\/opportunities\/[^/]+\/outcome$/u.test(
              new URL(response.url()).pathname,
            ),
        );
        await intake.getByRole('button', { name: 'Save status' }).click();
        expect((await reopened).status()).toBe(200);
        await expect(status('Open')).toBeVisible();
        await expect(entries).toHaveCount(4);

        await grantCommercialActivityReader(page);
        try {
          await page.reload();
          await openIntakeSection(page, mode, 'Activity Log', narrow);
          const entry = activityEntries(page, mode)
            .filter({
              hasText:
                'Ada Ionescu changed the status of an Opportunity (Open → Lost: Competitor)',
            })
            .first();
          await expect(entry).toBeVisible();
          await expect(entry).not.toContainText('local auditor');
          await expectNoHorizontalOverflow(page);
        } finally {
          await revokeCommercialActivityReader(page);
        }
      } finally {
        await revokeOfferPreparer(page);
        await revokeOpportunityManager(page);
      }
    });

    test('configures Sales Stages, then assigns, changes and clears one on an Opportunity through the real API and PostgreSQL', async ({
      page,
    }, testInfo) => {
      test.setTimeout(120_000);
      const narrow = testInfo.project.name.endsWith('narrow');
      const suffix =
        (narrow ? 'Narrow' : 'Desktop') + (mode === 'clarity' ? '-C' : '');
      const subject = `Sales Stage request — ${suffix}`;
      // Tenant labels, shown exactly as entered in every interface locale.
      const qualification = `Calificare ${suffix}`;
      const negotiation = `Negociere finală ${suffix}`;
      await grantSalesStageConfiguration(page);
      try {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const intake = requestDetailScope(page, mode);
        await openIntake(page, mode, narrow);

        // The configuration holder creates two stages in the Company settings,
        // which Clarity gathers in its Settings console.
        let settings: Locator;
        if (mode === 'clarity') {
          await openCommercialSection(
            page,
            mode,
            'Sales Stage settings',
            'sales-stages',
          );
          settings = page.getByRole('region', {
            name: 'Sales stages',
            exact: true,
          });
          for (const label of [qualification, negotiation]) {
            await settings
              .getByRole('button', { name: 'Add a stage', exact: true })
              .click();
            const form = page.getByRole('dialog', {
              name: 'Sales Stage settings',
              exact: true,
            });
            await form
              .getByLabel('New stage label', { exact: true })
              .fill(label);
            const created = page.waitForResponse(
              mutationResponse('POST', '/api/sales-stages'),
            );
            await form.getByRole('button', { name: 'Add stage' }).click();
            expect((await created).status()).toBe(201);
            await expect(form).toHaveCount(0);
            await expect(
              settings
                .getByRole('status')
                .filter({ hasText: /^Sales Stage added\.$/u }),
            ).toBeVisible();
          }
        } else {
          await intake
            .getByRole('button', { name: 'Sales Stage settings' })
            .click();
          settings = intake.getByRole('region', {
            name: 'Sales Stage settings',
          });
          for (const label of [qualification, negotiation]) {
            await settings
              .getByLabel('New stage label', { exact: true })
              .fill(label);
            const created = page.waitForResponse(
              mutationResponse('POST', '/api/sales-stages'),
            );
            await settings.getByRole('button', { name: 'Add stage' }).click();
            expect((await created).status()).toBe(201);
            await expect(
              settings
                .getByRole('alert')
                .filter({ hasText: /^Sales Stage added\.$/u }),
            ).toBeVisible();
          }
        }
        const stages = settings.getByRole('list', { name: 'Sales Stages' });
        await expect(
          stages.getByText(qualification, { exact: true }),
        ).toBeVisible();
        await expect(
          stages.getByText(negotiation, { exact: true }),
        ).toBeVisible();
        await capture(
          page,
          testInfo,
          `commercial-sales-stage-settings-${suffix.toLowerCase()}.png`,
        );
        if (mode === 'current')
          await settings
            .getByRole('button', { name: 'Back to Requests' })
            .click();

        // Keep identical stage labels on independently identified prior rows.
        const priorSubjects = [
          `Prior Sales Stage request 1 — ${suffix}`,
          `Prior Sales Stage request 2 — ${suffix}`,
        ];
        for (const priorSubject of priorSubjects) {
          await captureIntakeRequest(page, mode, intake, {
            originalText: `Exact source of ${priorSubject}.`,
            subject: priorSubject,
            opportunityTitle: `Qualify ${priorSubject}`,
            nextAction: 'Review the prior Request',
          });
          const priorDetail = intake.getByRole('article', {
            name: priorSubject,
            exact: true,
          });
          await expect(
            priorDetail.getByRole('heading', {
              name: priorSubject,
              exact: true,
            }),
          ).toBeVisible();
          // Each prior deal's Request stage shows that it has none.
          if (mode === 'clarity')
            await expect(
              priorDetail.getByText('Sales Stage: No Sales Stage', {
                exact: true,
              }),
            ).toBeVisible();
          else
            await priorDetail
              .getByRole('button', { name: 'Back to Requests' })
              .click();
        }
        // The Deals list's Sales Stage column shows that each prior row has none.
        // Clarity's list was read before these captures from Today, so the
        // page is reloaded to read the stored rows, as the capture journey does.
        if (mode === 'clarity') await page.reload();
        await showRequestList(page, mode);
        for (const priorSubject of priorSubjects) {
          const priorRow = requestRow(page, mode, intake, priorSubject);
          if (mode === 'clarity')
            await expect(
              priorRow.locator('.clarity-deal-sales-stage-cell'),
            ).toHaveText('No Sales Stage');
          else
            await expect(
              priorRow.getByText('Sales Stage: No Sales Stage', {
                exact: true,
              }),
            ).toBeVisible();
        }
        await capture(
          page,
          testInfo,
          `commercial-sales-stage-prior-requests-${suffix.toLowerCase()}.png`,
        );

        const detail = intake.getByRole('article', {
          name: subject,
          exact: true,
        });
        const current = (label: string) =>
          detail.getByText(`Sales Stage: ${label}`, { exact: true });
        const stageRequest = {
          originalText: `Exact source of the ${suffix} Sales Stage request.`,
          subject,
          opportunityTitle: `Qualify the ${suffix} Sales Stage`,
          nextAction: 'Call the Client back',
        };
        if (mode === 'clarity') {
          // The capture opens from Today; the deal page then shows only its detail.
          await captureIntakeRequest(page, mode, intake, stageRequest);
          await expect(current('No Sales Stage')).toBeVisible();
        } else {
          const capturing = captureRequest(page, intake, stageRequest);
          try {
            // Prior list rows must not satisfy detail readiness during capture.
            await Promise.all([
              capturing,
              expect(current('No Sales Stage')).toBeVisible(),
            ]);
          } finally {
            await capturing;
          }
        }
        await expect(
          detail.getByRole('heading', { name: subject, exact: true }),
        ).toBeVisible();
        await expect(
          detail.getByText('No Sales Stage change recorded yet.', {
            exact: true,
          }),
        ).toBeVisible();

        async function setStage(label: string): Promise<void> {
          await intake
            .getByRole('button', { name: 'Change Sales Stage' })
            .click();
          await selectOption(
            intake.getByLabel('New Sales Stage', { exact: true }),
            {
              label,
            },
          );
          await expect(
            intake.getByRole('button', { name: 'Edit next action' }),
          ).toBeDisabled();
          const change = page.waitForResponse(
            (response) =>
              response.request().method() === 'POST' &&
              /\/api\/commercial-intake\/opportunities\/[^/]+\/stage$/u.test(
                new URL(response.url()).pathname,
              ),
          );
          await intake
            .getByRole('button', { name: 'Save Sales Stage' })
            .click();
          expect((await change).status()).toBe(200);
          await expect(
            intake
              .getByRole('alert')
              .filter({ hasText: /^Sales Stage changed\.$/u }),
          ).toBeVisible();
        }

        await setStage(qualification);
        await expect(current(qualification)).toBeVisible();

        // The stage survives a reload, in the list row and the detail; Clarity
        // also shows it in the deal header.
        await page.reload();
        await showRequestList(page, mode);
        const row = requestRow(page, mode, intake, subject);
        if (mode === 'clarity') {
          await expect(
            row.locator('.clarity-deal-sales-stage-cell'),
          ).toHaveText(qualification);
          await openRequestRow(page, mode, row, subject);
          await expect(page.locator('.clarity-deal-kicker')).toContainText(
            `Sales Stage: ${qualification}`,
          );
        } else {
          await expect(
            row.getByText(`Sales Stage: ${qualification}`, { exact: true }),
          ).toBeVisible();
          await row.click();
        }
        await expect(
          detail.getByRole('heading', { name: subject, exact: true }),
        ).toBeVisible();
        await expect(current(qualification)).toBeVisible();
        await intake
          .getByRole('button', { name: 'Change Sales Stage' })
          .click();
        await capture(
          page,
          testInfo,
          `commercial-sales-stage-editor-${suffix.toLowerCase()}.png`,
        );
        await intake
          .locator('.commercial-intake-stage')
          .getByRole('button', { name: 'Cancel' })
          .click();
        await setStage(negotiation);
        await expect(current(negotiation)).toBeVisible();
        await setStage('No Sales Stage');
        await expect(current('No Sales Stage')).toBeVisible();

        const history = detail.getByRole('list', {
          name: 'Sales Stage history',
        });
        const entries = history.getByRole('listitem');
        await expect(entries).toHaveCount(3);
        await expect(entries.nth(0)).toContainText(
          `${negotiation} → No Sales Stage`,
        );
        await expect(entries.nth(1)).toContainText(
          `${qualification} → ${negotiation}`,
        );
        await expect(entries.nth(2)).toContainText(
          `No Sales Stage → ${qualification}`,
        );
        await expect(entries.nth(0)).toContainText(/Ada Ionescu · [0-9A-Z]+/u);
        await capture(
          page,
          testInfo,
          `commercial-sales-stage-history-${suffix.toLowerCase()}.png`,
        );

        await grantCommercialActivityReader(page);
        try {
          await page.reload();
          await openIntakeSection(page, mode, 'Activity Log', narrow);
          const activity = activityEntries(page, mode);
          await expect(
            activity
              .filter({
                hasText: `Ada Ionescu changed the Sales Stage of an Opportunity (${qualification} → ${negotiation})`,
              })
              .first(),
          ).toBeVisible();
          const configured = activity
            .filter({
              hasText: `Ada Ionescu configured a Sales Stage (created: ${negotiation})`,
            })
            .first();
          await expect(configured).toBeVisible();
          await expect(configured).toContainText(
            'Target: Sales Stage settings',
          );
          await expectNoHorizontalOverflow(page);
        } finally {
          await revokeCommercialActivityReader(page);
        }
      } finally {
        await revokeSalesStageConfiguration(page);
      }
    });

    test('finds an older personal open case, preserves its uncertain next action and reloads the real stored result', async ({
      page,
    }, testInfo) => {
      test.setTimeout(120_000);
      const narrow = testInfo.project.name.endsWith('narrow');
      const suffix =
        (narrow ? 'narrow' : 'desktop') + (mode === 'clarity' ? '-c' : '');
      const subject = `My older open case ${suffix}`;
      const literal = `  Confirm {Client} / Позвонить — ${suffix}  `;
      const colleague = await colleagueMembershipId(page);
      await grantColleagueIntake(page, colleague);
      let releaseAll: () => void = () => undefined;
      let allReady: () => void = () => undefined;
      let allSettled: () => void = () => undefined;
      const heldAll = new Promise<void>((resolve) => {
        releaseAll = resolve;
      });
      const readyAll = new Promise<void>((resolve) => {
        allReady = resolve;
      });
      const settledAll = new Promise<void>((resolve) => {
        allSettled = resolve;
      });
      // Clarity's Deals list reads the same Request pages through the deal read.
      const allPattern =
        mode === 'clarity'
          ? /\/api\/deals\?limit=25$/u
          : /\/api\/commercial-intake\/requests\?limit=25$/u;
      const nextActionPattern =
        /\/api\/commercial-intake\/opportunities\/[^/]+\/next-action$/u;
      const commands: Array<{ body: string | null; key: string | undefined }> =
        [];
      let capturedAll = false;
      try {
        const target = await seedOpenCase(page, {
          subject,
          headers: apiIdentityHeaders,
        });
        for (let index = 0; index < 26; index += 1) {
          await seedOpenCase(page, {
            subject: `Newer own open case ${suffix} ${index}`,
            headers: apiIdentityHeaders,
          });
        }
        for (let index = 0; index < 26; index += 1) {
          await seedOpenCase(page, {
            subject: `Newer colleague open case ${suffix} ${index}`,
            headers: colleagueIdentityHeaders,
          });
        }
        await page.route(allPattern, async (route) => {
          if (capturedAll) {
            await route.continue();
            return;
          }
          capturedAll = true;
          const response = await route.fetch();
          expect(response.status()).toBe(200);
          allReady();
          await heldAll;
          try {
            // Fulfill the real API reply after the new view has loaded. Browser
            // cancellation may reject delivery; either way old rows must stay retired.
            await route.fulfill({ response });
          } catch {
            // The component tests separately resolve an abort-ignoring transport.
          } finally {
            allSettled();
          }
        });
        await page.route(nextActionPattern, async (route) => {
          const request = route.request();
          commands.push({
            body: request.postData(),
            key: request.headers()['idempotency-key'],
          });
          if (commands.length === 1) {
            const response = await route.fetch();
            expect(response.status()).toBe(200);
            // PostgreSQL committed the real command; lose only its browser response.
            await route.abort('failed');
          } else await route.continue();
        });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const intake = requestDetailScope(page, mode);
        const view = intake.getByRole('combobox', { name: 'Request view' });
        const targetRow = requestRow(page, mode, intake, subject);
        const locales = [
          {
            code: 'ro',
            name: 'Română',
            language: 'Limba interfeței',
            next: 'Acțiunea următoare',
            view: 'Vizualizarea Solicitărilor',
            mine: 'Cazurile mele deschise',
          },
          {
            code: 'ru',
            name: 'Русский',
            language: 'Язык интерфейса',
            next: 'Следующее действие',
            view: 'Вид Запросов',
            mine: 'Мои открытые дела',
          },
          {
            code: 'fr',
            name: 'Français',
            language: 'Langue de l’interface',
            next: 'Prochaine action',
            view: 'Vue des Demandes',
            mine: 'Mes dossiers ouverts',
          },
          {
            code: 'en',
            name: 'English',
            language: 'Interface language',
            next: 'Next action',
            view: 'Request view',
            mine: 'My open cases',
          },
        ] as const;
        if (mode === 'clarity') {
          // Clarity's Deals list offers the same two views as pressed buttons.
          await openCommercialApp(page, mode);
          await selectCommercialCompany(page, mode, 'PRISMA-PRIM');
          await showClarityDeals(page);
          const allDeals = clarityDealView(page, 'viewAll');
          const myDeals = clarityDealView(page, 'viewMine');
          await readyAll;
          await expect(allDeals).toHaveAttribute('aria-pressed', 'true');
          await myDeals.focus();
          await myDeals.press('Enter');
          await expect(myDeals).toHaveAttribute('aria-pressed', 'true');
          await expect(clarityDealRows(page)).toHaveCount(25);
          releaseAll();
          await settledAll;
          await removeRoute(page, allPattern);
          await expect(targetRow).toHaveCount(0);
          await loadOlderDeals(page);
          await expect(targetRow).toBeVisible();
          await capture(page, testInfo, `my-open-cases-list-${suffix}.png`);
          await openRequestRow(page, mode, targetRow, subject);
          await intake
            .getByRole('button', { name: 'Edit next action' })
            .click();
          await intake.getByLabel('Next action', { exact: true }).fill(literal);
          let shownLocale: InterfaceLocale = 'en';
          for (const locale of locales) {
            await changeCommercialLocale(page, mode, shownLocale, locale.code);
            shownLocale = locale.code;
            await expect(
              intake.getByLabel(locale.next, { exact: true }),
            ).toHaveValue(literal);
            // The Deals list under the open deal keeps My open dossiers.
            await expect(
              clarityDealView(page, 'viewMine', locale.code),
            ).toHaveAttribute('aria-pressed', 'true');
            // The language is chosen in the user menu, which returns focus to
            // its own button.
            await expect(
              page.getByRole('button', {
                name: resolveMessage(
                  clarityFrameMessages,
                  locale.code,
                  'userMenu',
                ),
                exact: true,
              }),
            ).toBeFocused();
            expect(commands).toHaveLength(0);
            await capture(
              page,
              testInfo,
              `my-open-cases-${locale.code}-${suffix}.png`,
            );
          }
          await intake
            .getByRole('button', { name: 'Save next action' })
            .click();
          await expect(
            intake.getByRole('button', { name: 'Retry update' }),
          ).toBeVisible();
        } else {
          await page.goto('/');
          const company = page.getByLabel('Active Company', { exact: true });
          const navigation = page.getByRole('navigation', {
            name: 'Primary navigation',
          });
          await selectCompany(page, company, narrow);
          await navigate(page, navigation, 'Client Requests', narrow);
          await readyAll;
          await expect(view).toHaveAttribute('data-value', 'all');
          await view.focus();
          await view.press('ArrowDown');
          await view.press('End');
          await view.press('Enter');
          await expect(view).toHaveAttribute('data-value', 'mine_open');
          await expect(
            intake.locator('.commercial-intake-list > li'),
          ).toHaveCount(25);
          releaseAll();
          await settledAll;
          await removeRoute(page, allPattern);
          await expect(targetRow).toHaveCount(0);
          await intake
            .getByRole('button', { name: 'Show older Requests' })
            .click();
          await expect(targetRow).toBeVisible();
          await capture(page, testInfo, `my-open-cases-list-${suffix}.png`);
          await targetRow.click();
          await intake
            .getByRole('button', { name: 'Edit next action' })
            .click();
          await intake.getByLabel('Next action', { exact: true }).fill(literal);
          let languageLabel = 'Interface language';
          for (const locale of locales) {
            await selectOption(
              page.getByLabel(languageLabel, { exact: true }),
              {
                label: locale.name,
              },
            );
            languageLabel = locale.language;
            await expect(
              intake.getByLabel(locale.next, { exact: true }),
            ).toHaveValue(literal);
            await expect(
              intake.getByRole('combobox', { name: locale.view }),
            ).toContainText(locale.mine);
            await expect(
              page.getByLabel(locale.language, { exact: true }),
            ).toBeFocused();
            expect(commands).toHaveLength(0);
            await capture(
              page,
              testInfo,
              `my-open-cases-${locale.code}-${suffix}.png`,
            );
          }
          await intake
            .getByRole('button', { name: 'Save next action' })
            .click();
          await expect(
            intake.getByRole('button', { name: 'Retry update' }),
          ).toBeVisible();
          await selectOption(view, { label: 'All Requests' });
          await selectOption(view, { label: 'My open cases' });
        }
        await expect(
          intake.getByLabel('Next action', { exact: true }),
        ).toHaveValue(literal);
        await expect(
          intake.getByLabel('Next action', { exact: true }),
        ).toBeDisabled();
        await expect(
          intake.getByText('Version: 1', { exact: true }),
        ).toBeVisible();
        await intake.getByRole('button', { name: 'Retry update' }).click();
        await expect(
          intake.getByText('Version: 2', { exact: true }),
        ).toBeVisible();
        expect(commands).toHaveLength(2);
        expect(commands[0]).toEqual(commands[1]);
        expect(commands[0]?.key).toBeTruthy();
        expect(commands[0]?.body).toBe(
          JSON.stringify({ expectedVersion: 1, nextAction: literal }),
        );
        await removeRoute(page, nextActionPattern);
        await page.reload();
        if (mode === 'clarity') {
          await showClarityDeals(page);
          await clarityDealView(page, 'viewMine').click();
          await expect(clarityDealView(page, 'viewMine')).toHaveAttribute(
            'aria-pressed',
            'true',
          );
          await loadOlderDeals(page);
          await openRequestRow(page, mode, targetRow, subject);
        } else {
          await selectOption(view, { label: 'My open cases' });
          await intake
            .getByRole('button', { name: 'Show older Requests' })
            .click();
          await targetRow.click();
        }
        await expect(
          intake.getByText('Version: 2', { exact: true }),
        ).toBeVisible();
        const reloaded = await page.request.get(
          `http://127.0.0.1:4174/api/commercial-intake/requests/${target.id}`,
          {
            headers: {
              ...apiIdentityHeaders,
              'x-company-context-id': requiredEnvironment(
                'ACCEPTANCE_PRIMARY_COMPANY_ID',
              ),
            },
          },
        );
        expect(reloaded.status()).toBe(200);
        const stored: unknown = await reloaded.json();
        if (!isRecord(stored) || !isRecord(stored.initialOpportunity))
          throw new Error('Expected the exact reloaded Request.');
        expect(stored.initialOpportunity.nextAction).toBe(literal);
        expect(stored.initialOpportunity.version).toBe(2);
        await capture(
          page,
          testInfo,
          `my-open-cases-saved-reloaded-${suffix}.png`,
        );
        if (mode === 'clarity') {
          // Clarity switches views on the Deals list, which the deal page covers.
          await expect(
            intake.getByText('Version: 2', { exact: true }),
          ).toBeVisible();
          await showClarityDeals(page);
          await clarityDealView(page, 'viewAll').click();
          await expect(clarityDealView(page, 'viewAll')).toHaveAttribute(
            'aria-pressed',
            'true',
          );
        } else {
          await selectOption(view, { label: 'All Requests' });
          await expect(
            intake.getByText('Version: 2', { exact: true }),
          ).toBeVisible();
          await intake
            .getByRole('button', { name: 'Back to Requests' })
            .click();
          await expect(view).toHaveAttribute('data-value', 'all');
        }
      } finally {
        releaseAll();
        await removeRoute(page, allPattern);
        await removeRoute(page, nextActionPattern);
        await revokeColleagueIntake(page, colleague);
      }
    });

    test('opens a personal case with real captured Intake v1 and keeps the next action read-only', async ({
      page,
    }, testInfo) => {
      test.setTimeout(120_000);
      const narrow = testInfo.project.name.endsWith('narrow');
      const suffix =
        (narrow ? 'narrow' : 'desktop') + (mode === 'clarity' ? '-c' : '');
      const membershipId = requiredEnvironment(
        'ACCEPTANCE_COMMERCIAL_READER_MEMBERSHIP_ID',
      );
      const companyId = requiredEnvironment('ACCEPTANCE_PRIMARY_COMPANY_ID');
      const headers = {
        'x-test-external-provider': 'local-demo',
        'x-test-external-subject': 'commercial-readonly-member',
        'x-test-display-name': 'Commercial Reader',
        'x-test-email': 'commercial-reader@example.test',
      };
      const context = await page.request.post(
        'http://127.0.0.1:4174/api/company-context-assignments',
        {
          headers: {
            ...apiAdministratorHeaders,
            'idempotency-key': crypto.randomUUID(),
          },
          data: { companyId, workspaceMembershipId: membershipId },
        },
      );
      expect(context.status()).toBe(201);
      try {
        const subject = `Read-only personal case ${suffix}`;
        const target = await seedOpenCase(page, { subject, headers });
        const actorResponse = await page.request.get(
          'http://127.0.0.1:4174/api/access/current-actor',
          {
            headers: { ...headers, 'x-company-context-id': companyId },
          },
        );
        expect(actorResponse.status()).toBe(200);
        const actor: unknown = await actorResponse.json();
        if (!isRecord(actor) || !isRecord(actor.activeCompany))
          throw new Error('Expected the synthetic reader Company.');
        expect(
          companyGrantOf(actor.activeCompany, 'company_commercial_intake')
            ?.permissionSetVersion,
        ).toBe('v1');
        await page.route('**/api/**', async (route) =>
          route.continue({
            headers: { ...route.request().headers(), ...headers },
          }),
        );
        const intake = requestDetailScope(page, mode);
        if (mode === 'clarity') {
          await openIntake(page, mode, narrow);
          await showClarityDeals(page);
          await clarityDealView(page, 'viewMine').click();
          await openRequestRow(
            page,
            mode,
            requestRow(page, mode, intake, subject),
            subject,
          );
        } else {
          await page.goto('/');
          await selectCompany(
            page,
            page.getByLabel('Active Company', { exact: true }),
            narrow,
          );
          await navigate(
            page,
            page.getByRole('navigation', { name: 'Primary navigation' }),
            'Client Requests',
            narrow,
          );
          await selectOption(
            intake.getByRole('combobox', { name: 'Request view' }),
            {
              label: 'My open cases',
            },
          );
          await intake
            .getByRole('button')
            .filter({ has: page.getByText(subject, { exact: true }) })
            .click();
        }
        await expect(
          intake.getByRole('article', { name: subject, exact: true }),
        ).toBeVisible();
        await expect(
          intake.getByRole('button', { name: 'Edit next action' }),
        ).toHaveCount(0);
        // The deal page's Next step card offers no next-action command either.
        if (mode === 'clarity')
          await expect(
            page.getByRole('button', { name: 'Change the next action' }),
          ).toHaveCount(0);
        const denied = await page.request.post(
          `http://127.0.0.1:4174/api/commercial-intake/opportunities/${target.opportunityId}/next-action`,
          {
            headers: {
              ...headers,
              'x-company-context-id': companyId,
              'idempotency-key': crypto.randomUUID(),
            },
            data: { expectedVersion: 1, nextAction: 'Must not be saved' },
          },
        );
        expect(denied.status()).toBe(403);
        await page.reload();
        if (mode === 'clarity') {
          await showClarityDeals(page);
          await clarityDealView(page, 'viewMine').click();
          await openRequestRow(
            page,
            mode,
            requestRow(page, mode, intake, subject),
            subject,
          );
        } else {
          await selectOption(
            intake.getByRole('combobox', { name: 'Request view' }),
            {
              label: 'My open cases',
            },
          );
          await intake
            .getByRole('button')
            .filter({ has: page.getByText(subject, { exact: true }) })
            .click();
        }
        await expect(
          intake.getByText('Version: 1', { exact: true }),
        ).toBeVisible();
        const reloaded = await page.request.get(
          `http://127.0.0.1:4174/api/commercial-intake/requests/${target.id}`,
          {
            headers: { ...headers, 'x-company-context-id': companyId },
          },
        );
        expect(reloaded.status()).toBe(200);
        const stored: unknown = await reloaded.json();
        if (!isRecord(stored) || !isRecord(stored.initialOpportunity))
          throw new Error('Expected the read-only Request after reload.');
        expect(stored.initialOpportunity.nextAction).toBe('Call the Client');
        expect(stored.initialOpportunity.version).toBe(1);
        await capture(
          page,
          testInfo,
          `my-open-cases-v1-readonly-${suffix}.png`,
        );
      } finally {
        await removeRoute(page, '**/api/**');
        const revoked = await page.request.delete(
          `http://127.0.0.1:4174/api/company-context-assignments/${membershipId}/${companyId}`,
          {
            headers: {
              ...apiAdministratorHeaders,
              'idempotency-key': crypto.randomUUID(),
            },
          },
        );
        expect(revoked.status()).toBe(200);
      }
    });
  });
}

async function seedOpenCase(
  page: Page,
  input: { subject: string; headers: Readonly<Record<string, string>> },
): Promise<{ id: string; opportunityId: string }> {
  const response = await page.request.post(
    'http://127.0.0.1:4174/api/commercial-intake/requests',
    {
      headers: {
        ...input.headers,
        'x-company-context-id': requiredEnvironment(
          'ACCEPTANCE_PRIMARY_COMPANY_ID',
        ),
        'idempotency-key': crypto.randomUUID(),
      },
      data: {
        originalText: `Synthetic source for ${input.subject}`,
        subject: input.subject,
        opportunity: { title: input.subject, nextAction: 'Call the Client' },
      },
    },
  );
  expect(response.status()).toBe(201);
  const value: unknown = await response.json();
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    !isRecord(value.initialOpportunity) ||
    typeof value.initialOpportunity.id !== 'string'
  )
    throw new Error(
      'Expected an identified synthetic Request and Opportunity.',
    );
  return { id: value.id, opportunityId: value.initialOpportunity.id };
}

async function grantSalesStageConfiguration(page: Page): Promise<void> {
  const response = await page.request.post(
    'http://127.0.0.1:4174/api/company-sales-stage-configuration-assignments',
    {
      headers: {
        ...apiAdministratorHeaders,
        'content-type': 'application/json',
        'idempotency-key': `acceptance-grant-stages-${crypto.randomUUID()}`,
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

async function revokeSalesStageConfiguration(page: Page): Promise<void> {
  const response = await page.request.delete(
    `http://127.0.0.1:4174/api/company-sales-stage-configuration-assignments/${requiredEnvironment('ACCEPTANCE_PRIMARY_MEMBERSHIP_ID')}/${requiredEnvironment('ACCEPTANCE_PRIMARY_COMPANY_ID')}`,
    {
      headers: {
        ...apiAdministratorHeaders,
        'idempotency-key': `acceptance-revoke-stages-${crypto.randomUUID()}`,
      },
    },
  );
  expect(response.status()).toBe(200);
}

async function grantOfferPreparer(page: Page): Promise<void> {
  const response = await page.request.post(
    'http://127.0.0.1:4174/api/company-offer-preparer-assignments',
    {
      headers: {
        ...apiAdministratorHeaders,
        'content-type': 'application/json',
        'idempotency-key': `acceptance-grant-offer-${crypto.randomUUID()}`,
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

async function revokeOfferPreparer(page: Page): Promise<void> {
  const response = await page.request.delete(
    `http://127.0.0.1:4174/api/company-offer-preparer-assignments/${requiredEnvironment('ACCEPTANCE_PRIMARY_MEMBERSHIP_ID')}/${requiredEnvironment('ACCEPTANCE_PRIMARY_COMPANY_ID')}`,
    {
      headers: {
        ...apiAdministratorHeaders,
        'idempotency-key': `acceptance-revoke-offer-${crypto.randomUUID()}`,
      },
    },
  );
  expect(response.status()).toBe(200);
}

const colleagueIdentityHeaders = {
  'x-test-external-provider': 'local-demo',
  'x-test-external-subject': 'responsible-colleague',
  'x-test-display-name': 'Ion Popa',
  'x-test-email': 'ion@example.test',
};

async function colleagueMembershipId(page: Page): Promise<string> {
  const response = await page.request.get(
    'http://127.0.0.1:4174/api/access/current-actor',
    { headers: colleagueIdentityHeaders },
  );
  expect(response.status()).toBe(200);
  const actor: unknown = await response.json();
  if (!isRecord(actor) || typeof actor.workspaceMembershipId !== 'string')
    throw new Error('Expected the responsible colleague actor.');
  return actor.workspaceMembershipId;
}

async function grantOpportunityManager(page: Page): Promise<void> {
  const response = await page.request.post(
    'http://127.0.0.1:4174/api/company-opportunity-manager-assignments',
    {
      headers: {
        ...apiAdministratorHeaders,
        'content-type': 'application/json',
        'idempotency-key': `acceptance-grant-manager-${crypto.randomUUID()}`,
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

async function revokeOpportunityManager(page: Page): Promise<void> {
  const response = await page.request.delete(
    `http://127.0.0.1:4174/api/company-opportunity-manager-assignments/${requiredEnvironment('ACCEPTANCE_PRIMARY_MEMBERSHIP_ID')}/${requiredEnvironment('ACCEPTANCE_PRIMARY_COMPANY_ID')}`,
    {
      headers: {
        ...apiAdministratorHeaders,
        'idempotency-key': `acceptance-revoke-manager-${crypto.randomUUID()}`,
      },
    },
  );
  expect(response.status()).toBe(200);
}

async function grantColleagueIntake(
  page: Page,
  workspaceMembershipId: string,
): Promise<void> {
  const response = await page.request.post(
    'http://127.0.0.1:4174/api/company-commercial-intake-assignments',
    {
      headers: {
        ...apiAdministratorHeaders,
        'content-type': 'application/json',
        'idempotency-key': `acceptance-grant-colleague-${crypto.randomUUID()}`,
      },
      data: {
        workspaceMembershipId,
        companyId: requiredEnvironment('ACCEPTANCE_PRIMARY_COMPANY_ID'),
      },
    },
  );
  expect(response.status()).toBe(201);
}

async function revokeColleagueIntake(
  page: Page,
  workspaceMembershipId: string,
): Promise<void> {
  const response = await page.request.delete(
    `http://127.0.0.1:4174/api/company-commercial-intake-assignments/${workspaceMembershipId}/${requiredEnvironment('ACCEPTANCE_PRIMARY_COMPANY_ID')}`,
    {
      headers: {
        ...apiAdministratorHeaders,
        'idempotency-key': `acceptance-revoke-colleague-${crypto.randomUUID()}`,
      },
    },
  );
  expect(response.status()).toBe(200);
}

const apiIdentityHeaders = {
  'x-test-external-provider': 'local-demo',
  'x-test-external-subject': 'local-demonstration-user',
  'x-test-display-name': 'Ada Ionescu',
  'x-test-email': 'ada@example.test',
};

async function seed(
  page: Page,
  path: string,
  data: Record<string, unknown>,
): Promise<string> {
  const response = await page.request.post(`http://127.0.0.1:4174${path}`, {
    headers: {
      ...apiIdentityHeaders,
      'x-company-context-id': requiredEnvironment(
        'ACCEPTANCE_PRIMARY_COMPANY_ID',
      ),
      'content-type': 'application/json',
      'idempotency-key': `acceptance-client-requests-${crypto.randomUUID()}`,
    },
    data,
  });
  expect(response.status()).toBe(201);
  const value: unknown = await response.json();
  if (!isRecord(value) || typeof value.id !== 'string')
    throw new Error(`Expected an identified record from ${path}.`);
  return value.id;
}

async function capture(
  page: Page,
  testInfo: TestInfo,
  filename: string,
): Promise<void> {
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath(filename),
    fullPage: true,
  });
}
const apiAdministratorHeaders = {
  'x-test-external-provider': 'local-demo',
  'x-test-external-subject': 'workspace-owner',
  'x-test-display-name': 'Workspace Owner',
  'x-test-email': 'owner@example.test',
};

/**
 * Registers a Company of its own for this run and grants the primary member
 * its context and Commercial Intake; `revoke` withdraws both grants again.
 */
async function registerEmptyCommercialCompany(
  page: Page,
  suffix: string,
): Promise<{ displayName: string; revoke: () => Promise<void> }> {
  const api = 'http://127.0.0.1:4174/api';
  const membershipId = requiredEnvironment('ACCEPTANCE_PRIMARY_MEMBERSHIP_ID');
  const displayName = `Empty deals ${suffix} ${crypto.randomUUID().slice(0, 8)}`;
  const registered = await page.request.post(`${api}/companies`, {
    headers: {
      ...apiAdministratorHeaders,
      'content-type': 'application/json',
      'idempotency-key': `acceptance-empty-company-${crypto.randomUUID()}`,
    },
    data: { displayName },
  });
  expect(registered.status()).toBe(201);
  const company: unknown = await registered.json();
  if (!isRecord(company) || typeof company.id !== 'string')
    throw new Error('Expected the registered Company.');
  const companyId = company.id;
  const nouns = ['context', 'commercial-intake'] as const;
  for (const noun of nouns) {
    const granted = await page.request.post(
      `${api}/company-${noun}-assignments`,
      {
        headers: {
          ...apiAdministratorHeaders,
          'content-type': 'application/json',
          'idempotency-key': `acceptance-empty-grant-${crypto.randomUUID()}`,
        },
        data: { workspaceMembershipId: membershipId, companyId },
      },
    );
    expect(granted.status(), noun).toBe(201);
  }
  return {
    displayName,
    revoke: async () => {
      for (const noun of [...nouns].reverse()) {
        const revoked = await page.request.delete(
          `${api}/company-${noun}-assignments/${membershipId}/${companyId}`,
          {
            headers: {
              ...apiAdministratorHeaders,
              'idempotency-key': `acceptance-empty-revoke-${crypto.randomUUID()}`,
            },
          },
        );
        expect(revoked.status(), noun).toBe(200);
      }
    },
  };
}

async function seedRequestsPastListBound(
  page: Page,
  suffix: string,
): Promise<void> {
  const companyId = requiredEnvironment('ACCEPTANCE_PRIMARY_COMPANY_ID');
  const responses = await Promise.all(
    Array.from({ length: 24 }, async (_, index) =>
      page.request.post(
        'http://127.0.0.1:4174/api/commercial-intake/requests',
        {
          headers: {
            ...apiIdentityHeaders,
            'x-company-context-id': companyId,
            'content-type': 'application/json',
            'idempotency-key': `acceptance-list-${suffix}-${index}`,
          },
          data: {
            originalText: `Bounded list source ${suffix} ${index}`,
            subject: `Bounded list Request ${suffix} ${index}`,
            opportunity: {
              title: `Bounded list Opportunity ${suffix} ${index}`,
              nextAction: 'Keep the visible list bounded',
            },
          },
        },
      ),
    ),
  );
  expect(responses.every((response) => response.status() === 201)).toBe(true);
}

async function findOpportunityId(page: Page, subject: string): Promise<string> {
  const headers = {
    ...apiIdentityHeaders,
    'x-company-context-id': requiredEnvironment(
      'ACCEPTANCE_PRIMARY_COMPANY_ID',
    ),
  };
  const list = await page.request.get(
    'http://127.0.0.1:4174/api/commercial-intake/requests?limit=25',
    { headers },
  );
  expect(list.status()).toBe(200);
  const page1: unknown = await list.json();
  if (!isRecord(page1) || !Array.isArray(page1.items))
    throw new Error('Expected a Request page.');
  const item = page1.items.find(
    (candidate: unknown) =>
      isRecord(candidate) && candidate.subject === subject,
  );
  if (!isRecord(item) || typeof item.id !== 'string')
    throw new Error(`Expected the Request "${subject}".`);
  const detail = await page.request.get(
    `http://127.0.0.1:4174/api/commercial-intake/requests/${item.id}`,
    { headers },
  );
  expect(detail.status()).toBe(200);
  const request: unknown = await detail.json();
  if (
    !isRecord(request) ||
    !isRecord(request.initialOpportunity) ||
    typeof request.initialOpportunity.id !== 'string'
  )
    throw new Error('Expected the Request detail.');
  return request.initialOpportunity.id;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function revokeCommercialIntake(page: Page): Promise<void> {
  const response = await page.request.delete(
    `http://127.0.0.1:4174/api/company-commercial-intake-assignments/${requiredEnvironment('ACCEPTANCE_PRIMARY_MEMBERSHIP_ID')}/${requiredEnvironment('ACCEPTANCE_PRIMARY_COMPANY_ID')}`,
    {
      headers: {
        ...apiAdministratorHeaders,
        'idempotency-key': `acceptance-revoke-${crypto.randomUUID()}`,
      },
    },
  );
  expect(response.status()).toBe(200);
}

async function grantCommercialIntake(page: Page): Promise<void> {
  const response = await page.request.post(
    'http://127.0.0.1:4174/api/company-commercial-intake-assignments',
    {
      headers: {
        ...apiAdministratorHeaders,
        'content-type': 'application/json',
        'idempotency-key': `acceptance-grant-${crypto.randomUUID()}`,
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

async function grantCommercialActivityReader(page: Page): Promise<void> {
  const response = await page.request.post(
    'http://127.0.0.1:4174/api/company-commercial-activity-reader-assignments',
    {
      headers: {
        ...apiAdministratorHeaders,
        'content-type': 'application/json',
        'idempotency-key': `acceptance-grant-reader-${crypto.randomUUID()}`,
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

async function revokeCommercialActivityReader(page: Page): Promise<void> {
  const response = await page.request.delete(
    `http://127.0.0.1:4174/api/company-commercial-activity-reader-assignments/${requiredEnvironment('ACCEPTANCE_PRIMARY_MEMBERSHIP_ID')}/${requiredEnvironment('ACCEPTANCE_PRIMARY_COMPANY_ID')}`,
    {
      headers: {
        ...apiAdministratorHeaders,
        'idempotency-key': `acceptance-revoke-reader-${crypto.randomUUID()}`,
      },
    },
  );
  expect(response.status()).toBe(200);
}

async function revokeClientAccess(page: Page): Promise<void> {
  const response = await page.request.delete(
    `http://127.0.0.1:4174/api/company-director-client-assignments/${requiredEnvironment('ACCEPTANCE_PRIMARY_MEMBERSHIP_ID')}/${requiredEnvironment('ACCEPTANCE_PRIMARY_COMPANY_ID')}`,
    {
      headers: {
        ...apiAdministratorHeaders,
        'idempotency-key': `acceptance-revoke-client-${crypto.randomUUID()}`,
      },
    },
  );
  expect(response.status()).toBe(200);
}

async function grantClientAccess(page: Page): Promise<void> {
  const response = await page.request.post(
    'http://127.0.0.1:4174/api/company-director-client-assignments',
    {
      headers: {
        ...apiAdministratorHeaders,
        'content-type': 'application/json',
        'idempotency-key': `acceptance-grant-client-${crypto.randomUUID()}`,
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

async function selectCompany(
  page: Page,
  company: ReturnType<Page['getByLabel']>,
  narrow: boolean,
): Promise<void> {
  if (narrow)
    await page.getByRole('button', { name: 'Open navigation' }).click();
  await selectOption(company, { label: 'PRISMA-PRIM' });
  if (narrow)
    await page.getByRole('button', { name: 'Close navigation' }).click();
}

async function navigate(
  page: Page,
  navigation: ReturnType<Page['getByRole']>,
  label: string,
  narrow: boolean,
): Promise<void> {
  if (narrow)
    await page.getByRole('button', { name: 'Open navigation' }).click();
  await navigation.getByRole('link', { name: label, exact: true }).click();
}

type CapturedRequest = {
  originalText: string;
  subject: string;
  clientName?: string;
  reportedReceivedAt?: string;
  opportunityTitle: string;
  nextAction: string;
};

/** Fills the capture form the Requests section and Today's panel share. */
async function fillRequestCapture(
  form: Locator,
  input: CapturedRequest,
): Promise<void> {
  await form.getByLabel('Original request text').fill(input.originalText);
  await form.getByLabel('Subject').fill(input.subject);
  if (input.reportedReceivedAt)
    await form
      .getByLabel('Reported received at')
      .fill(input.reportedReceivedAt);
  if (input.clientName) await searchAndSelectClient(form, input.clientName);
  await form.getByLabel('Opportunity title').fill(input.opportunityTitle);
  await form.getByLabel('Next action').fill(input.nextAction);
}

async function captureRequest(
  page: Page,
  intake: ReturnType<Page['locator']>,
  input: CapturedRequest,
): Promise<void> {
  await fillRequestCapture(intake, input);
  const response = page.waitForResponse(
    mutationResponse('POST', '/api/commercial-intake/requests'),
  );
  await intake.getByRole('button', { name: 'Capture Request' }).click();
  expect((await response).status()).toBe(201);
  const detail = intake.getByRole('article', {
    name: input.subject,
    exact: true,
  });
  await expect(detail).toBeVisible();
  await expect(
    detail.getByText(input.originalText, { exact: true }),
  ).toBeVisible();
}

async function searchAndSelectClient(
  intake: ReturnType<Page['locator']>,
  clientName: string,
): Promise<void> {
  await intake
    .getByLabel('Search Clients by name', { exact: true })
    .fill(clientName);
  await intake.getByRole('button', { name: 'Search Clients' }).click();
  await expectSelectAppearance(
    intake.getByLabel('Existing Client', { exact: true }),
  );
  await selectOption(intake.getByLabel('Existing Client', { exact: true }), {
    label: clientName,
  });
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

/** Where a Request's detail and Opportunity commands live in each interface. */
function requestDetailScope(page: Page, mode: CommercialInterface): Locator {
  return mode === 'clarity'
    ? clarityStage(page)
    : page.locator('.commercial-intake-workspace');
}

/** The open deal's Request stage, which reuses Commercial Intake's detail. */
function clarityStage(page: Page): Locator {
  return page.locator('#requests .commercial-intake-request-stage');
}

function clarityDealRows(page: Page): Locator {
  return page.locator('#requests .clarity-deals-table tbody tr');
}

/** A Deals list row, identified by its Request subject. */
function clarityDealRow(page: Page, subject: string): Locator {
  return clarityDealRows(page).filter({
    has: page.getByText(subject, { exact: true }),
  });
}

function clarityDealFilter(page: Page): Locator {
  return page
    .locator('#requests')
    .getByLabel('Filter loaded deals', { exact: true });
}

function clarityBackToDeals(page: Page): Locator {
  return page
    .locator('#requests .clarity-deal')
    .getByRole('button', { name: 'Back to deals', exact: true });
}

/** A Deals list view, also while an open deal page hides the list. */
function clarityDealView(
  page: Page,
  view: 'viewAll' | 'viewMine',
  locale: InterfaceLocale = 'en',
): Locator {
  const copy = (key: DealMessageKey) =>
    resolveMessage(dealMessages, locale, key);
  return page
    .locator('#requests')
    .getByRole('group', {
      name: copy('viewsLabel'),
      exact: true,
      includeHidden: true,
    })
    .getByRole('button', {
      name: copy(view),
      exact: true,
      includeHidden: true,
    });
}

/** Shows the Clarity Deals list, leaving an open deal page first. */
async function showClarityDeals(page: Page): Promise<void> {
  await openCommercialSection(page, 'clarity', 'Client Requests', 'requests');
  await expect(page.locator('#requests')).toBeVisible();
  const back = clarityBackToDeals(page);
  if (await back.isVisible()) await back.click();
  await expect(page.locator('#requests .clarity-deals-list')).toBeVisible();
}

async function loadOlderDeals(page: Page): Promise<void> {
  await page
    .locator('#requests')
    .getByRole('button', { name: 'Load older deals', exact: true })
    .click();
}

/**
 * Opens the interface on the active Company. The current interface lands on
 * its Requests section, where it captures; Clarity captures from Today.
 */
async function openIntake(
  page: Page,
  mode: CommercialInterface,
  narrow: boolean,
): Promise<void> {
  if (mode === 'clarity') {
    await openCommercialApp(page, mode);
    await selectCommercialCompany(page, mode, 'PRISMA-PRIM');
    return;
  }
  await page.goto('/');
  const company = page.getByLabel('Active Company', { exact: true });
  const navigation = page.getByRole('navigation', {
    name: 'Primary navigation',
  });
  await selectCompany(page, company, narrow);
  await navigate(page, navigation, 'Client Requests', narrow);
}

/** Clarity's Activity Log is a Settings section; its Requests are Deals. */
async function openIntakeSection(
  page: Page,
  mode: CommercialInterface,
  label: 'Client Requests' | 'Clients' | 'Activity Log',
  narrow: boolean,
): Promise<void> {
  if (mode === 'current') {
    await navigate(
      page,
      page.getByRole('navigation', { name: 'Primary navigation' }),
      label,
      narrow,
    );
    return;
  }
  const destinations = {
    'Client Requests': 'requests',
    Clients: 'clients',
    'Activity Log': 'activity',
  } as const;
  await openCommercialSection(page, mode, label, destinations[label]);
}

/** After a reload the current Requests section is shown again by itself. */
async function showRequestList(
  page: Page,
  mode: CommercialInterface,
): Promise<void> {
  if (mode === 'clarity') await showClarityDeals(page);
}

function requestRow(
  page: Page,
  mode: CommercialInterface,
  intake: Locator,
  subject: string,
): Locator {
  return mode === 'clarity'
    ? clarityDealRow(page, subject)
    : intake.getByRole('button').filter({
        has: page.getByText(subject, { exact: true }),
      });
}

async function openRequestRow(
  page: Page,
  mode: CommercialInterface,
  row: Locator,
  subject: string,
): Promise<void> {
  if (mode === 'current') {
    await row.click();
    return;
  }
  await row.locator('.clarity-row-link').click();
  await expect(
    clarityStage(page).getByRole('article', { name: subject, exact: true }),
  ).toBeVisible();
}

async function leaveRequest(
  page: Page,
  mode: CommercialInterface,
  intake: Locator,
): Promise<void> {
  if (mode === 'clarity') await showClarityDeals(page);
  else await intake.getByRole('button', { name: 'Back to Requests' }).click();
}

function activityEntries(page: Page, mode: CommercialInterface): Locator {
  return page.locator(
    mode === 'clarity'
      ? '.clarity-activity-list > li'
      : '.activity-log .activity-log-list > li',
  );
}

/**
 * The current interface focuses its Requests section; the Clarity deal page
 * moves focus to the deal's title once the deal is read.
 */
async function expectRequestOpened(
  page: Page,
  mode: CommercialInterface,
  opportunityTitle: string,
): Promise<void> {
  if (mode === 'clarity')
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: opportunityTitle,
        exact: true,
      }),
    ).toBeFocused();
  else await expect(page.locator('#requests')).toBeFocused();
}

async function captureIntakeRequest(
  page: Page,
  mode: CommercialInterface,
  intake: Locator,
  input: CapturedRequest,
): Promise<void> {
  if (mode === 'current') {
    await captureRequest(page, intake, input);
    return;
  }
  await submitClarityCapture(page, await openClarityCapture(page), input);
}

/** Today's "New Client Request" quick action: the same capture in a panel. */
async function openClarityCapture(page: Page): Promise<Locator> {
  await openCommercialSection(page, 'clarity', 'Overview', 'overview');
  await page
    .getByRole('button', { name: 'New Client Request', exact: true })
    .click();
  const panel = page.getByRole('dialog', {
    name: 'New Client Request',
    exact: true,
  });
  await expect(panel).toBeVisible();
  return panel;
}

function clarityCaptureFeedback(panel: Locator): Locator {
  return panel.locator('.commercial-intake-capture > [role="alert"]');
}

/** Captures, then opens the recorded Request's deal at its Request stage. */
async function submitClarityCapture(
  page: Page,
  panel: Locator,
  input: CapturedRequest,
): Promise<void> {
  await fillRequestCapture(panel, input);
  const response = page.waitForResponse(
    mutationResponse('POST', '/api/commercial-intake/requests'),
  );
  await panel
    .getByRole('button', { name: 'Capture Request', exact: true })
    .click();
  expect((await response).status()).toBe(201);
  await panel
    .getByRole('button', { name: 'Open the Request', exact: true })
    .click();
  const detail = clarityStage(page).getByRole('article', {
    name: input.subject,
    exact: true,
  });
  await expect(detail).toBeVisible();
  await expect(
    detail.getByText(input.originalText, { exact: true }),
  ).toBeVisible();
}

function nextActionCommand(response: Response): boolean {
  return (
    response.request().method() === 'POST' &&
    /\/api\/commercial-intake\/opportunities\/[^/]+\/next-action$/u.test(
      new URL(response.url()).pathname,
    )
  );
}

/**
 * The first journey in Clarity: Today captures, the Deals list replaces the
 * Requests list, and each deal's Request stage holds the same detail and
 * Opportunity commands. Clarity's Deals filter has no clear button, and the
 * empty-Company message cannot hold once the current interface has run.
 */
async function clarityCaptureJourney(
  page: Page,
  testInfo: TestInfo,
  narrow: boolean,
): Promise<void> {
  const suffix = `${narrow ? 'Narrow' : 'Desktop'}-C`;
  const requestSubject = `Commercial request ${suffix}`;
  const linkedSubject = `Linked commercial request ${suffix}`;
  const clientName = `Commercial Client ${suffix}`;
  // Exact punctuation proves the source is shown as it was captured.
  const originalText = `Exact manual source for the ${suffix} commercial journey {example}.`;
  const linkedOriginalText = `Exact Client-linked source for the ${suffix} journey.`;
  const opportunityTitle = `Qualify ${suffix} commercial request`;
  const shot = async (name: string) =>
    page.screenshot({
      path: testInfo.outputPath(`${name}-${suffix.toLowerCase()}.png`),
      fullPage: true,
    });
  const stage = clarityStage(page);
  const feedback = stage.locator(':scope > [role="alert"]');
  const rows = clarityDealRows(page);
  const filter = clarityDealFilter(page);
  const subjectRow = clarityDealRow(page, requestSubject);
  const detailClient = stage
    .locator('.commercial-intake-detail dl > div')
    .filter({ has: page.getByRole('term').filter({ hasText: /^Client$/u }) })
    .getByRole('definition');

  // A fresh Company has no deal, so its Deals list shows the empty state;
  // the shared acceptance Company already holds rows from other journeys.
  const emptyCompany = await registerEmptyCommercialCompany(page, suffix);
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openCommercialApp(page, 'clarity');
    await selectCommercialCompany(page, 'clarity', emptyCompany.displayName);
    await showClarityDeals(page);
    await expect(
      page.locator('#requests').getByText('No deal yet.', { exact: true }),
    ).toBeVisible();
    await expect(rows).toHaveCount(0);
    await shot('clarity-deals-empty-company');
    await selectCommercialCompany(page, 'clarity', 'PRISMA-PRIM');
  } finally {
    await emptyCompany.revoke();
  }

  let panel = await openClarityCapture(page);
  await shot('commercial-intake-form');
  await panel
    .getByRole('button', { name: 'Capture Request', exact: true })
    .click();
  await expect(clarityCaptureFeedback(panel)).toHaveText(
    'Enter the required request and Opportunity fields.',
  );
  await submitClarityCapture(page, panel, {
    originalText,
    subject: requestSubject,
    reportedReceivedAt: '2026-09-20T09:30',
    opportunityTitle,
    nextAction: 'Arrange a qualification call',
  });
  await showDealStage(page, 'clarity', 'request');
  await expect(
    stage.getByRole('heading', { name: requestSubject, exact: true }),
  ).toBeVisible();
  await expect(stage.getByText(originalText, { exact: true })).toBeVisible();
  const detailCapturedAt = stage
    .locator('.commercial-intake-detail dl > div')
    .filter({ hasText: 'Captured at' })
    .locator('time');
  await expect(detailCapturedAt).toHaveAttribute(
    'datetime',
    /^\d{4}-\d{2}-\d{2}T/u,
  );
  const capturedAt = await detailCapturedAt.getAttribute('datetime');
  if (!capturedAt) throw new Error('Expected the server capture time.');

  await page.reload();
  await showClarityDeals(page);
  await expect(subjectRow.locator('time')).not.toBeEmpty();
  await shot('commercial-intake-traceability-list');
  await openRequestRow(page, 'clarity', subjectRow, requestSubject);
  await expect(stage.getByText(originalText, { exact: true })).toBeVisible();
  // Traceability survives the reload: the server capture time and the
  // responsible actor come back from PostgreSQL, not from the browser.
  await expect(detailCapturedAt).toHaveAttribute('datetime', capturedAt);
  await expect(detailCapturedAt).not.toBeEmpty();
  await expect(
    stage.getByText('Responsible actor: Ada Ionescu', { exact: true }),
  ).toBeVisible();
  await expect(
    stage.getByText('Reported received at', { exact: true }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await shot('commercial-intake-traceability-detail');
  await shot('clarity-request-exact-source');

  // Real next-action edit at the observed version, then reload and conflict.
  // The edit uses the maximum length, so the detail and the row must wrap.
  const editedNextAction = `Confirm the ${suffix} qualification call`.padEnd(
    500,
    ' and prepare the audit evidence',
  );
  const nextActionField = stage.getByLabel('Next action', { exact: true });
  await expect(stage.getByText('Version: 1', { exact: true })).toBeVisible();
  await stage.getByRole('button', { name: 'Edit next action' }).click();
  await nextActionField.fill('   ');
  await stage.getByRole('button', { name: 'Save next action' }).click();
  await expect(feedback).toHaveText(
    'Enter a next action between 1 and 500 characters.',
  );
  await nextActionField.fill(editedNextAction);
  const updateResponse = page.waitForResponse(nextActionCommand);
  await stage.getByRole('button', { name: 'Save next action' }).click();
  expect((await updateResponse).status()).toBe(200);
  await expect(feedback).toHaveText('Next action saved.');
  await expect(
    stage.getByText(`Next action: ${editedNextAction}`, { exact: true }),
  ).toBeVisible();
  await expect(stage.getByText('Version: 2', { exact: true })).toBeVisible();
  await expect(stage.getByText(originalText, { exact: true })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await shot('commercial-intake-next-action');

  // Back on the Deals list the deal's own row shows the saved next action,
  // and a browser reload reads it again from PostgreSQL.
  const rowNextAction = subjectRow.locator('.clarity-deal-action-cell');
  await showClarityDeals(page);
  await expect(rowNextAction).toHaveText(editedNextAction);
  await page.reload();
  await showClarityDeals(page);
  await expect(rowNextAction).toHaveText(editedNextAction);
  await expectNoHorizontalOverflow(page);
  await shot('commercial-intake-next-action-list');
  await openRequestRow(page, 'clarity', subjectRow, requestSubject);
  await expect(
    stage.getByText(`Next action: ${editedNextAction}`, { exact: true }),
  ).toBeVisible();
  await expect(stage.getByText('Version: 2', { exact: true })).toBeVisible();

  const opportunityId = await findOpportunityId(page, requestSubject);
  const concurrentUpdate = await page.request.post(
    `http://127.0.0.1:4174/api/commercial-intake/opportunities/${opportunityId}/next-action`,
    {
      headers: {
        ...apiIdentityHeaders,
        'x-company-context-id': requiredEnvironment(
          'ACCEPTANCE_PRIMARY_COMPANY_ID',
        ),
        'content-type': 'application/json',
        'idempotency-key': `acceptance-concurrent-${suffix}`,
      },
      data: { expectedVersion: 2, nextAction: `Moved first ${suffix}` },
    },
  );
  expect(concurrentUpdate.status()).toBe(200);
  await stage.getByRole('button', { name: 'Edit next action' }).click();
  await nextActionField.fill(`Stale edit ${suffix}`);
  await stage.getByRole('button', { name: 'Save next action' }).click();
  await expect(feedback).toHaveText(
    'This Opportunity changed since you loaded it. Reload the Request before editing again.',
  );
  await expect(nextActionField).toHaveCount(0);
  await stage.getByRole('button', { name: 'Reload Request' }).click();
  await expect(stage.getByText('Version: 3', { exact: true })).toBeVisible();
  await expect(
    stage.getByText(`Next action: Moved first ${suffix}`, { exact: true }),
  ).toBeVisible();
  await expect(
    stage.getByRole('button', { name: 'Edit next action' }),
  ).toBeVisible();

  // A Client registered in Clarity's Clients screen; a confirmed
  // registration closes its panel.
  await openCommercialSection(page, 'clarity', 'Clients', 'clients');
  await page.getByRole('button', { name: 'New Client', exact: true }).click();
  const registration = page.getByRole('dialog', {
    name: 'Register a Client',
    exact: true,
  });
  await registration.getByLabel('Client display name').fill(clientName);
  const clientResponse = page.waitForResponse(
    mutationResponse('POST', '/api/clients'),
  );
  await registration
    .getByRole('button', { name: 'Create Client', exact: true })
    .click();
  expect((await clientResponse).status()).toBe(201);
  await expect(registration).toHaveCount(0);

  await showClarityDeals(page);
  await openRequestRow(page, 'clarity', subjectRow, requestSubject);
  await expect(
    stage.getByText('No Client associated', { exact: true }),
  ).toBeVisible();
  await searchAndSelectClient(stage, clientName);
  const associationResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      /\/api\/commercial-intake\/requests\/[^/]+\/client-association$/u.test(
        new URL(response.url()).pathname,
      ),
  );
  await stage
    .getByRole('button', { name: 'Confirm Client association' })
    .click();
  expect((await associationResponse).status()).toBe(200);
  await expect(feedback).toHaveText('Client associated.');
  await expect(
    stage.getByRole('heading', { name: 'Associate a Client' }),
  ).toHaveCount(0);
  await expect(detailClient).toContainText(clientName);
  await expectNoHorizontalOverflow(page);
  await shot('commercial-intake-client-association');

  await page.reload();
  await showClarityDeals(page);
  await openRequestRow(page, 'clarity', subjectRow, requestSubject);
  await expect(detailClient).toContainText(clientName);

  panel = await openClarityCapture(page);
  await submitClarityCapture(page, panel, {
    originalText: linkedOriginalText,
    subject: linkedSubject,
    clientName,
    opportunityTitle: `Qualify ${clientName}`,
    nextAction: 'Confirm the Client qualification call',
  });
  await expect(
    stage.getByRole('heading', { name: linkedSubject, exact: true }),
  ).toBeVisible();
  // The Client value also holds the dossier action, so the display name is
  // proven inside the Client term's own definition.
  await expect(detailClient).toBeVisible();
  await expect(detailClient).toContainText(clientName);
  await expect(
    detailClient.getByRole('button', { name: 'Open Client dossier' }),
  ).toBeVisible();
  await shot('commercial-intake-detail');

  panel = await openClarityCapture(page);
  await searchAndSelectClient(panel, clientName);
  await panel
    .getByLabel('Original request text')
    .fill('Unavailable Client request');
  await panel.getByLabel('Subject').fill('Unavailable Client');
  await panel.getByLabel('Opportunity title').fill('Unavailable Client check');
  await panel.getByLabel('Next action').fill('Refresh the Client search');
  await revokeClientAccess(page);
  try {
    await panel
      .getByRole('button', { name: 'Capture Request', exact: true })
      .click();
    await expect(clarityCaptureFeedback(panel)).toHaveText(
      'The selected Client is no longer available. Refresh the Client search before trying again.',
    );
  } finally {
    await grantClientAccess(page);
  }
  await expectValue(
    panel.getByLabel('Original request text'),
    'Unavailable Client request',
  );
  await expect(clarityCaptureFeedback(panel)).toBeVisible();
  await expect(panel.getByLabel('Existing Client')).toHaveText(clientName);
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel).toHaveCount(0);

  // Both viewport projects share one acceptance database, so only the rows
  // loaded in this run are a stable expectation.
  await page.reload();
  await showClarityDeals(page);
  await expect(rows.first()).toBeVisible();
  const loadedBeforeFilter = await rows.count();
  await filter.click();
  await page.keyboard.type(linkedSubject);
  await expect(rows).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(
    page
      .locator('#requests')
      .getByRole('button', { name: 'Clear filter', exact: true }),
  ).toBeFocused();
  await shot('clarity-deals-clear-filter');
  await page.keyboard.press('Enter');
  await expect(rows).toHaveCount(loadedBeforeFilter);
  await expect(filter).toBeFocused();
  await expectValue(filter, '');
  await expectNoHorizontalOverflow(page);

  const activity = page.locator('.clarity-activity-list');
  await openCommercialSection(page, 'clarity', 'Activity Log', 'activity');
  await expect(
    activity.getByText('Ada Ionescu captured a Client Request', {
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    activity.getByText('Ada Ionescu created an initial Opportunity', {
      exact: true,
    }),
  ).toHaveCount(0);

  await grantCommercialActivityReader(page);
  try {
    await page.reload();
    await openCommercialSection(page, 'clarity', 'Activity Log', 'activity');
    await expect(
      activity
        .getByText('Ada Ionescu captured a Client Request', { exact: true })
        .first(),
    ).toBeVisible();
    await expect(
      activity
        .getByText('Ada Ionescu created an initial Opportunity', {
          exact: true,
        })
        .first(),
    ).toBeVisible();
    await expect(
      activity
        .getByText('Ada Ionescu associated a Client with a Request', {
          exact: true,
        })
        .first(),
    ).toBeVisible();
    await expect(activity.getByText(originalText, { exact: true })).toHaveCount(
      0,
    );
    await expect(
      activity.getByText(requestSubject, { exact: true }),
    ).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await shot('commercial-activity-history');
  } finally {
    await revokeCommercialActivityReader(page);
  }
  await page.reload();
  await openCommercialSection(page, 'clarity', 'Activity Log', 'activity');
  await expect(
    activity.getByText('Ada Ionescu captured a Client Request', {
      exact: true,
    }),
  ).toHaveCount(0);

  await showClarityDeals(page);
  await seedRequestsPastListBound(page, suffix);
  await page.reload();
  await showClarityDeals(page);
  await expect(rows).toHaveCount(25);
  // Each loaded row carries its own last change time.
  await expect(rows.first().locator('time')).toHaveAttribute(
    'datetime',
    /^\d{4}-\d{2}-\d{2}T/u,
  );
  await expect(rows.first().locator('time')).not.toBeEmpty();
  await filter.fill(`Bounded list Request ${suffix} 7`);
  await expect(rows).toHaveCount(1);

  // The oldest deal is only reachable through the unchanged older page.
  await filter.fill(opportunityTitle);
  await expect(rows).toHaveCount(0);
  await expect(
    page
      .locator('#requests')
      .getByText('No loaded deal matches the filter.', { exact: true }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await shot('commercial-intake-filter');
  // Both viewport projects seed this Company, so the oldest deal can sit
  // several older pages back: load them until it shows.
  const olderDeals = page
    .locator('#requests')
    .getByRole('button', { name: 'Load older deals', exact: true });
  await expect
    .poll(
      async () => {
        if (
          (await rows.count()) === 0 &&
          (await olderDeals.isVisible()) &&
          (await olderDeals.isEnabled())
        )
          await olderDeals.click();
        return rows.count();
      },
      { timeout: 60_000 },
    )
    .toBe(1);
  await openRequestRow(page, 'clarity', subjectRow, requestSubject);
  await expect(
    stage.getByText('Client Request detail', { exact: true }),
  ).toBeVisible();
  await showClarityDeals(page);
  await expectValue(filter, opportunityTitle);
  await expect(rows).toHaveCount(1);
  await filter.fill('');
  await expect(
    page
      .locator('#requests .clarity-deals-table')
      .getByText(`Bounded list Request ${suffix} 7`, { exact: true }),
  ).toBeVisible();
  await expectValue(filter, '');

  await expectNoHorizontalOverflow(page);
  await shot('commercial-intake');

  await revokeCommercialIntake(page);
  try {
    await page.reload();
    const navigation = page.getByRole('navigation', {
      name: isPhoneLayout(page) ? 'Quick navigation' : 'Primary navigation',
    });
    await expect(
      navigation.getByRole('link', { name: 'Today', exact: true }),
    ).toBeVisible();
    await expect(
      navigation.getByRole('link', { name: 'Deals', exact: true }),
    ).toHaveCount(0);
  } finally {
    await grantCommercialIntake(page);
  }
}

/**
 * The dossier journey in Clarity: a dossier's "Open Client Requests" opens
 * the Deals list restricted to that Client, and a deal's Request stage opens
 * the exact dossier again. Clarity leaves focus where it was when the
 * restriction is cleared, so that one focus move is not asserted here.
 */
async function clarityDossierNavigation(
  page: Page,
  testInfo: TestInfo,
  narrow: boolean,
): Promise<void> {
  const suffix = `${narrow ? 'Narrow' : 'Desktop'}-C`;
  const clientName = `Shared display name ${suffix}`;
  const firstSubject = `First dossier Request ${suffix}`;
  const secondSubject = `Second dossier Request ${suffix}`;
  const unlinkedSubject = `Request without Client ${suffix}`;

  // Registered through the same real API and PostgreSQL the browser reads,
  // newest last so the unlinked Request leads the server order.
  const firstClientId = await seed(page, '/api/clients', {
    displayName: clientName,
  });
  const secondClientId = await seed(page, '/api/clients', {
    displayName: clientName,
  });
  for (const [subject, clientAccountId] of [
    [firstSubject, firstClientId],
    [secondSubject, secondClientId],
    [unlinkedSubject, undefined],
  ] as const)
    await seed(page, '/api/commercial-intake/requests', {
      originalText: `Exact source of ${subject}`,
      subject,
      ...(clientAccountId ? { clientAccountId } : {}),
      opportunity: {
        title: `Qualify ${subject}`,
        nextAction: 'Confirm the dossier navigation',
      },
    });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openCommercialApp(page, 'clarity');
  await selectCommercialCompany(page, 'clarity', 'PRISMA-PRIM');
  const dossier = page.locator('.clarity-client-dossier');
  const dossierName = dossier.getByRole('heading', {
    level: 2,
    name: clientName,
    exact: true,
  });
  const stage = clarityStage(page);
  const rows = clarityDealRows(page);
  const rowFor = (subject: string) => clarityDealRow(page, subject);
  const filter = clarityDealFilter(page);
  const scope = page.locator('#requests .clarity-deals-restriction');
  const clearScope = scope.getByRole('button', {
    name: 'Show all deals',
    exact: true,
  });
  const openDossier = async (clientId: string) => {
    await openCommercialSection(page, 'clarity', 'Clients', 'clients');
    const back = dossier.getByRole('button', {
      name: 'Back to Clients',
      exact: true,
    });
    if (await back.isVisible()) await back.click();
    await page
      .locator(`[data-client-card="${clientId}"]`)
      .getByRole('button', { name: 'Open dossier' })
      .click();
    await expect(dossierName).toBeVisible();
  };
  await showClarityDeals(page);
  await expect(rowFor(unlinkedSubject)).toHaveCount(1);

  const mutations: string[] = [];
  const recordMutation = (request: Request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/') && request.method() !== 'GET')
      mutations.push(`${request.method()} ${pathname}`);
  };
  page.on('request', recordMutation);

  await openDossier(firstClientId);
  await dossier.getByRole('button', { name: 'Open Client Requests' }).click();
  await expect(page.locator('#requests')).toBeFocused();
  await expect(scope).toContainText(`Deals of the Client ${clientName}`);
  await expect(rows).toHaveCount(1);
  await expect(rowFor(firstSubject)).toHaveCount(1);
  await capture(
    page,
    testInfo,
    `client-requests-${suffix.toLowerCase()}-clarity.png`,
  );

  // The text filter composes with the identity restriction.
  await filter.fill(secondSubject);
  await expect(rows).toHaveCount(0);
  await expect(
    page
      .locator('#requests')
      .getByText('No loaded deal matches the filter.', { exact: true }),
  ).toBeVisible();
  await filter.fill('');
  await expect(rows).toHaveCount(1);
  await clearScope.focus();
  await page.keyboard.press('Enter');
  await expect(filter).toBeFocused();
  await expect(scope).toHaveCount(0);
  await expect(rowFor(unlinkedSubject)).toHaveCount(1);
  expect(
    (
      await rows.locator('.clarity-deal-title-cell small').allTextContents()
    ).slice(0, 3),
  ).toEqual([unlinkedSubject, secondSubject, firstSubject]);

  // With the same-named other dossier open, returning must switch dossiers.
  await openDossier(secondClientId);
  await showClarityDeals(page);
  await openRequestRow(page, 'clarity', rowFor(firstSubject), firstSubject);
  await expect(
    stage.getByText(`Exact source of ${firstSubject}`, { exact: true }),
  ).toBeVisible();
  await capture(
    page,
    testInfo,
    `client-request-detail-${suffix.toLowerCase()}-clarity.png`,
  );
  const returnRead = page.waitForRequest(
    (request) =>
      new URL(request.url()).pathname === `/api/clients/${firstClientId}`,
  );
  await stage.getByRole('button', { name: 'Open Client dossier' }).click();
  await returnRead;
  // The dossier moves focus to its name once it is read.
  await expect(dossierName).toBeFocused();
  page.off('request', recordMutation);
  expect(mutations).toEqual([]);

  // The shortcut also works from the returned dossier.
  await dossier.getByRole('button', { name: 'Open Client Requests' }).click();
  await expect(page.locator('#requests')).toBeFocused();
  await expect(scope).toContainText(`Deals of the Client ${clientName}`);
  await expect(rows).toHaveCount(1);
  await expect(rowFor(firstSubject)).toHaveCount(1);
  await capture(
    page,
    testInfo,
    `client-requests-${suffix.toLowerCase()}-return.png`,
  );
}
