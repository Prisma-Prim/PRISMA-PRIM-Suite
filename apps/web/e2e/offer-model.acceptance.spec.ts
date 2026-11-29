import {
  commercialInterfaces,
  openCommercialApp,
  openCommercialSection,
  selectCommercialCompany,
  toggleCommercialAccess,
} from './commercial-browser.fixture';
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { selectOption } from './select-option';
import { syntheticContent } from '../src/offer-model/offer-model.fixture';

const apiOrigin = 'http://127.0.0.1:4174/api';
function identity(subject: string, name: string) {
  return {
    'x-test-external-provider': 'local-demo',
    'x-test-external-subject': subject,
    'x-test-display-name': name,
    'x-test-email': `${subject}@example.test`,
  };
}
const owner = identity('workspace-owner', 'Workspace Owner');
const modeller = identity('local-demonstration-user', 'Ada Ionescu');
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected response object.');
  return Object.fromEntries(Object.entries(value));
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value)
    throw new Error('Expected response identity.');
  return value;
}
for (const mode of commercialInterfaces) {
  test.describe(mode, () => {
    test('administers, configures, approves, versions, withdraws and reopens an exact synthetic model; retries literally and retires access and Company drafts', async ({
      page,
    }, info) => {
      test.setTimeout(180_000);
      const narrow = info.project.name.endsWith('narrow');
      const suffix =
        (narrow ? 'Narrow' : 'Desktop') + (mode === 'clarity' ? '-C' : '');
      const companyName = `Consulting Model DEMO ${suffix}`;
      async function command(path: string, body: unknown) {
        const response = await page.request.post(`${apiOrigin}${path}`, {
          headers: { ...owner, 'idempotency-key': randomUUID() },
          data: body,
        });
        expect(response.status(), path).toBe(201);
        return record(await response.json());
      }
      const companyId = text(
        (await command('/companies', { displayName: companyName })).id,
      );
      const otherCompanyName = `Other Model Scope DEMO ${suffix}`;
      const otherCompanyId = text(
        (await command('/companies', { displayName: otherCompanyName })).id,
      );
      const current = await page.request.get(
        `${apiOrigin}/access/current-actor`,
        {
          headers: modeller,
        },
      );
      expect(current.status()).toBe(200);
      const memberId = text(record(await current.json()).workspaceMembershipId);
      for (const id of [companyId, otherCompanyId])
        await command('/company-context-assignments', {
          companyId: id,
          workspaceMembershipId: memberId,
        });
      let browserIdentity = owner;
      await page.route('**/api/**', (route) =>
        route.continue({
          headers: { ...route.request().headers(), ...browserIdentity },
        }),
      );
      await openCommercialApp(page, mode, '/#access');
      if (mode === 'current') {
        const admin = page.locator('.company-access');
        await expect(
          admin.getByRole('heading', { name: 'Company access', exact: true }),
        ).toBeVisible();
        await selectOption(admin.getByLabel('Workspace member'), {
          value: memberId,
        });
        await selectOption(admin.getByLabel('Company', { exact: true }), {
          label: companyName,
        });
        for (const role of [
          'Company Offer Model Editor',
          'Company Offer Model Approver',
        ]) {
          await selectOption(admin.getByLabel('Access bundle'), {
            label: role,
          });
          await admin
            .getByRole('button', { name: 'Grant access', exact: true })
            .click();
          await expect(
            admin.getByText('Granted — captured version v1', { exact: true }),
          ).toBeVisible();
        }
      } else {
        for (const bundle of [
          'Company Offer Model Editor',
          'Company Offer Model Approver',
        ]) {
          await toggleCommercialAccess(page, {
            member: 'Ada Ionescu',
            company: companyName,
            bundle,
            enabled: true,
          });
        }
      }
      browserIdentity = modeller;
      await openCommercialApp(page, mode);
      await selectCommercialCompany(page, mode, companyName);
      await openCommercialSection(
        page,
        mode,
        'Consulting Offer model',
        'offer-models',
      );
      const workspace = page.locator(
        mode === 'clarity' ? '#offer-models' : '.offer-model-workspace',
      );
      const form =
        mode === 'clarity' ? workspace.getByRole('dialog') : workspace;
      await expect(
        workspace.getByText('No consulting Offer model has been configured.'),
      ).toBeVisible();
      await workspace
        .getByRole('button', { name: 'New model version', exact: true })
        .click();
      await selectOption(form.getByLabel('Source kind', { exact: true }), {
        label: 'Illustrative content',
      });
      const fields: Record<string, string> = {
        'Source description': syntheticContent.sourceDescription,
        'Issuer legal name': syntheticContent.issuer.legalName,
        'Issuer tax identifier': syntheticContent.issuer.taxId,
        'Issuer legal address': syntheticContent.issuer.legalAddress,
        'Romanian service title': syntheticContent.serviceTitle,
        'Framework name 1': 'Cadru demonstrativ',
        'Framework edition 1': 'Ediția 1',
        Introduction: syntheticContent.sections.introduction,
        'Provider profile': syntheticContent.sections.providerProfile,
        Scope: syntheticContent.sections.scope,
        Objectives: syntheticContent.sections.objectives,
        'Assessment guidance': syntheticContent.sections.assessmentGuidance,
        Methodology: syntheticContent.sections.methodology,
        Deliverables: syntheticContent.sections.deliverables,
        'Realization conditions':
          syntheticContent.sections.realizationConditions,
        'Payment conditions': syntheticContent.sections.paymentConditions,
        'Closing rationale': syntheticContent.sections.closingRationale,
      };
      for (const [label, value] of Object.entries(fields))
        await form.getByLabel(label, { exact: true }).fill(value);
      for (let number = 1; number <= 18; number++) {
        await form
          .getByLabel(`Stage title ${number}`, { exact: true })
          .fill(`Etapă ${number}`);
        await form
          .getByLabel(`Planned activity ${number}`, { exact: true })
          .fill(`Activitate ${number}`);
        await form
          .getByLabel(`Intended result ${number}`, { exact: true })
          .fill(`Rezultat ${number}`);
      }
      const attempts: { body: string | null; key: string | undefined }[] = [];
      await page.route(
        '**/api/offer-models/consulting-ro/versions',
        async (route) => {
          if (route.request().method() !== 'POST') return route.fallback();
          attempts.push({
            body: route.request().postData(),
            key: route.request().headers()['idempotency-key'],
          });
          const result = await route.fetch({
            headers: { ...route.request().headers(), ...modeller },
          });
          expect(result.status()).toBe(201);
          if (attempts.length === 1)
            await route.fulfill({
              status: 503,
              contentType: 'application/json',
              body: '{}',
            });
          else if (attempts.length === 2) {
            const receipt = record(await result.json());
            await route.fulfill({
              status: 201,
              contentType: 'application/json',
              body: JSON.stringify({
                ...receipt,
                model: { ...record(receipt.model), language: 'UNSUPPORTED' },
              }),
            });
          } else await route.fulfill({ response: result });
        },
      );
      await form
        .getByRole('button', { name: 'Submit complete version' })
        .click();
      await expect(
        workspace.getByText(
          'The result is uncertain. Retry the identical command before making another change.',
        ),
      ).toBeVisible();
      await expect(form.getByLabel('Romanian service title')).toHaveValue(
        syntheticContent.serviceTitle,
      );
      await expect(
        form.getByRole('button', { name: 'Submit complete version' }),
      ).toBeDisabled();
      await form
        .getByRole('button', { name: 'Retry identical command' })
        .click();
      await expect.poll(() => attempts.length).toBe(2);
      await expect(
        form.getByRole('button', { name: 'Retry identical command' }),
      ).toBeVisible();
      await form
        .getByRole('button', { name: 'Retry identical command' })
        .click();
      await expect(workspace.getByText('Version 1 saved.')).toBeVisible();
      expect(attempts).toHaveLength(3);
      expect(attempts[0]).toEqual(attempts[1]);
      expect(attempts[1]).toEqual(attempts[2]);
      if (mode === 'clarity')
        await workspace
          .getByRole('button', { name: 'Open version 1', exact: true })
          .click();
      const firstVersion =
        mode === 'clarity' ? workspace.getByRole('dialog') : workspace;
      await expect(
        firstVersion.getByRole('heading', {
          name: 'Version 1: Consultanță demonstrativă',
        }),
      ).toBeVisible();
      await expect(
        firstVersion
          .getByRole('heading', { name: 'Introduction', exact: true })
          .locator('..')
          .locator('p'),
      ).toHaveText(syntheticContent.sections.introduction);
      if (mode === 'clarity') {
        await firstVersion
          .getByRole('button', { name: 'Close', exact: true })
          .click();
        await workspace
          .getByRole('button', {
            name: 'Approve this exact version',
            exact: true,
          })
          .click();
      }
      await form
        .getByLabel('Decision basis', { exact: true })
        .fill('Full synthetic content and editions reviewed DEMO');
      await form
        .getByRole('button', { name: 'Approve this exact version' })
        .click();
      await expect(
        workspace.getByText('Decision for version 1 recorded.'),
      ).toBeVisible();
      await expect(
        workspace.getByText('Available approved version: 1', { exact: true }),
      ).toBeVisible();
      // Clarity writes the content kind inside the approved version's line.
      await expect(
        workspace.getByText('Illustrative content', {
          exact: mode === 'current',
        }),
      ).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: info.outputPath(`offer-model-approved-${suffix}.png`),
      });
      await workspace
        .getByRole('button', {
          name: 'Copy current version into a new draft',
        })
        .click();
      await form
        .getByLabel('Romanian service title', { exact: true })
        .fill('Conținut demonstrativ revizuit');
      await form
        .getByRole('button', { name: 'Submit complete version' })
        .click();
      await expect(workspace.getByText('Version 2 saved.')).toBeVisible();
      await expect(
        workspace.getByText('Available approved version: 1', { exact: true }),
      ).toBeVisible();
      await expect(
        workspace.getByText('Awaiting model approval', { exact: true }).first(),
      ).toBeVisible();
      if (mode === 'clarity') {
        await workspace
          .getByRole('button', {
            name: 'Withdraw the active version',
            exact: true,
          })
          .click();
      }
      await form
        .getByLabel('Withdrawal reason', { exact: true })
        .fill('Older active model deliberately withdrawn DEMO');
      await form
        .getByRole('button', {
          name: 'Withdraw the active version',
          exact: true,
        })
        .click();
      await expect(
        workspace.getByText('Withdrawal of version 1 recorded.'),
      ).toBeVisible();
      await expect(
        workspace.getByText(
          'No approved version is currently available for new use.',
        ),
      ).toBeVisible();
      await page.reload();
      if (mode === 'current')
        await workspace
          .getByRole('button', { name: 'Version history', exact: true })
          .click();
      await workspace
        .getByRole('button', { name: 'Open version 1', exact: true })
        .click();
      const history =
        mode === 'clarity'
          ? workspace.getByRole('dialog')
          : workspace.locator('.company-model-history');
      await expect(
        history.getByRole('heading', {
          name: 'Version 1: Consultanță demonstrativă',
        }),
      ).toBeVisible();
      await expect(
        history.getByText('Full synthetic content and editions reviewed DEMO', {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        history.getByText('Older active model deliberately withdrawn DEMO', {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        history.getByText('Withdrawn from new use', { exact: true }),
      ).toBeVisible();
      await expect(
        history.getByRole('button', {
          name: 'Copy this version into a new draft',
          exact: true,
        }),
      ).toBeVisible();
      await expect(page.locator('body')).toHaveJSProperty(
        'scrollWidth',
        await page.locator('body').evaluate((element) => element.clientWidth),
      );
      await history.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: info.outputPath(`offer-model-history-${suffix}.png`),
      });
      if (mode === 'clarity')
        await history
          .getByRole('button', { name: 'Close', exact: true })
          .click();
      await workspace
        .getByRole('button', {
          name:
            mode === 'clarity'
              ? 'Copy latest submitted version'
              : 'Copy current version into a new draft',
        })
        .click();
      await form
        .getByLabel('Romanian service title', { exact: true })
        .fill('PROTECTED DRAFT TO RETIRE');
      if (mode === 'clarity')
        await form.getByRole('button', { name: 'Close', exact: true }).click();
      await selectCommercialCompany(page, mode, otherCompanyName);
      await expect(
        page.getByText('PROTECTED DRAFT TO RETIRE', { exact: true }),
      ).toHaveCount(0);
      await expect(
        page.locator(
          mode === 'clarity' ? '#offer-models' : '.offer-model-workspace',
        ),
      ).toHaveCount(0);
      await selectCommercialCompany(page, mode, companyName);
      await openCommercialSection(
        page,
        mode,
        'Consulting Offer model',
        'offer-models',
      );
      await expect(
        form.getByLabel('Romanian service title', { exact: true }),
      ).toHaveCount(0);
      for (const bundle of [
        'company-offer-model-editor',
        'company-offer-model-approver',
      ]) {
        const response = await page.request.delete(
          `${apiOrigin}/${bundle}-assignments/${memberId}/${companyId}`,
          { headers: { ...owner, 'idempotency-key': randomUUID() } },
        );
        expect(response.status()).toBe(200);
      }
      if (mode === 'current')
        await workspace
          .getByRole('button', { name: 'Version history', exact: true })
          .click();
      else await page.reload();
      await expect(
        page.locator(
          mode === 'clarity' ? '#offer-models' : '.offer-model-workspace',
        ),
      ).toHaveCount(0);
    });

    test('preserves every accepted multiline title and identity when reviewing and copying an exact model', async ({
      page,
    }, info) => {
      test.setTimeout(90_000);
      const narrow = info.project.name.endsWith('narrow');
      const companyName =
        'Literal Model DEMO ' +
        (narrow ? 'Narrow' : 'Desktop') +
        (mode === 'clarity' ? '-C' : '');
      async function command(path: string, body: unknown, companyId?: string) {
        const response = await page.request.post(`${apiOrigin}${path}`, {
          headers: {
            ...owner,
            ...(companyId ? { 'x-company-context-id': companyId } : {}),
            'idempotency-key': randomUUID(),
          },
          data: body,
        });
        expect(response.status(), path).toBe(201);
        return record(await response.json());
      }
      const companyId = text(
        (await command('/companies', { displayName: companyName })).id,
      );
      const actor = await page.request.get(
        `${apiOrigin}/access/current-actor`,
        {
          headers: owner,
        },
      );
      const memberId = text(record(await actor.json()).workspaceMembershipId);
      for (const bundle of [
        'company-offer-model-editor',
        'company-offer-model-approver',
      ])
        await command(`/${bundle}-assignments`, {
          companyId,
          workspaceMembershipId: memberId,
        });
      const content = {
        ...syntheticContent,
        serviceTitle: 'Titlu unu\nTitlu doi',
        issuer: {
          ...syntheticContent.issuer,
          legalName: 'Furnizor unu\nFurnizor doi',
          taxId: 'DEMO unu\nDEMO doi',
        },
        frameworks: [
          { name: 'Cadru unu\nCadru doi', edition: 'Ediție unu\nEdiție doi' },
        ],
        stages: syntheticContent.stages.map((stage, index) =>
          index === 0 ? { ...stage, title: 'Etapă unu\nEtapă doi' } : stage,
        ),
      };
      const created = await command(
        '/offer-models/consulting-ro/versions',
        { expectedModelRevision: 0, content },
        companyId,
      );
      const id = text(record(record(created.model).head).id);
      await command(
        `/offer-models/consulting-ro/versions/${id}/decision`,
        {
          expectedModelRevision: 1,
          versionNumber: 1,
          outcome: 'APPROVE',
          basis: 'Synthetic literal formatting reviewed',
        },
        companyId,
      );
      await page.route('**/api/**', (route) =>
        route.continue({ headers: { ...route.request().headers(), ...owner } }),
      );
      await openCommercialApp(page, mode);
      await selectCommercialCompany(page, mode, companyName);
      await openCommercialSection(
        page,
        mode,
        'Consulting Offer model',
        'offer-models',
      );
      const workspace = page.locator(
        mode === 'clarity' ? '#offer-models' : '.offer-model-workspace',
      );
      const form =
        mode === 'clarity' ? workspace.getByRole('dialog') : workspace;
      if (mode === 'clarity')
        await workspace
          .getByRole('button', { name: 'Read', exact: true })
          .click();
      const version = (
        mode === 'clarity' ? workspace.getByRole('dialog') : workspace
      )
        .locator('.company-model-version')
        .first();
      await expect(version.locator('h3')).toBeVisible();
      expect(await version.locator('h3').innerText()).toBe(
        'Version 1: Titlu unu\nTitlu doi',
      );
      expect(
        await version.locator('ol').first().locator('li').first().innerText(),
      ).toContain('Cadru unu\nCadru doi');
      expect(
        await version.locator('ol').first().locator('li').first().innerText(),
      ).toContain('Ediție unu\nEdiție doi');
      expect(await version.locator('h5').first().innerText()).toBe(
        'Etapă unu\nEtapă doi',
      );
      if (mode === 'current')
        expect(
          await workspace
            .locator(':scope > p')
            .filter({ hasText: 'Titlu unu' })
            .innerText(),
        ).toContain('Titlu unu\nTitlu doi');
      if (mode === 'current')
        await workspace
          .getByRole('button', { name: 'Version history', exact: true })
          .click();
      if (mode === 'clarity')
        await form.getByRole('button', { name: 'Close', exact: true }).click();
      const historyRow = workspace
        .locator(
          mode === 'clarity'
            ? '.clarity-config-table tbody tr'
            : '.company-model-history > ol > li',
        )
        .first();
      await expect(historyRow).toBeVisible();
      expect(await historyRow.innerText()).toContain('Titlu unu\nTitlu doi');
      await workspace
        .getByRole('button', {
          name: 'Copy current version into a new draft',
        })
        .click();
      for (const [label, value] of [
        ['Romanian service title', content.serviceTitle],
        ['Issuer legal name', content.issuer.legalName],
        ['Issuer tax identifier', content.issuer.taxId],
        ['Framework name 1', content.frameworks[0]?.name],
        ['Framework edition 1', content.frameworks[0]?.edition],
        ['Stage title 1', content.stages[0]?.title],
      ]) {
        if (!label || !value) throw new Error('Missing literal fixture.');
        await expect(form.getByLabel(label, { exact: true })).toHaveValue(
          value,
        );
      }
      await form
        .getByLabel('Romanian service title', { exact: true })
        .fill('Titlu editat\nAl doilea rând');
      await form
        .getByRole('button', { name: 'Submit complete version' })
        .click();
      await expect(workspace.getByText('Version 2 saved.')).toBeVisible();
      if (mode === 'clarity')
        await workspace
          .getByRole('button', { name: 'Open version 2', exact: true })
          .click();
      expect(
        await workspace
          .locator('.company-model-version h3')
          .first()
          .innerText(),
      ).toBe('Version 2: Titlu editat\nAl doilea rând');
    });
  });
}
