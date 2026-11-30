import {
  contractInterfaces,
  openInInterface,
  selectContractLanguage,
  selectContractCompany,
} from './contract-navigation.fixture';
import { expect, test } from '@playwright/test';
import { prepareContractDecisionQueue } from './contract-decision-queue.acceptance.fixture';
import {
  modelContractIdentities as identities,
  object,
  text,
} from './model-contract.acceptance.fixture';

for (const { mode, suffix: interfaceSuffix } of contractInterfaces) {
  test(`discovers page2 and decides the exact native Contract through an identical uncertain retry without Client read${interfaceSuffix}`, async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    const narrow = info.project.name.endsWith('narrow'),
      suffix =
        (narrow ? 'Narrow' : 'Desktop') +
        (mode === 'clarity' ? '-clarity' : '');
    const f = await prepareContractDecisionQueue(page, suffix);
    const origin = 'http://127.0.0.1:4174/api';
    expect(
      (
        await page.request.get(`${origin}/clients/${f.clientId}`, {
          headers: {
            ...identities.reader,
            'x-company-context-id': f.companyId,
          },
        })
      ).status(),
    ).toBe(403);
    let queueReads = 0;
    page.on('request', (request) => {
      if (
        new URL(request.url()).pathname.endsWith('/contract-decision-queue') &&
        request.headers()['x-company-context-id'] === f.companyId
      )
        queueReads++;
    });
    await openInInterface(page, mode, '/#overview');
    await selectContractCompany(page, mode, f.companyName);
    const queue = page.getByRole('region', {
      name: 'Contracts awaiting an internal decision',
      exact: true,
    });
    await expect(queue.getByRole('listitem')).toHaveCount(25);
    await queue.getByRole('button', { name: 'Next page', exact: true }).click();
    await expect(queue.getByRole('listitem')).toHaveCount(2);
    const target = f.versions[25];
    if (!target) throw new Error('Missing page2 Contract');
    await expect(queue.getByText(target.title, { exact: true })).toBeVisible();
    const reads = queueReads;
    for (const [locale, title] of [
      ['ro', 'Contracte în așteptarea deciziei interne'],
      ['ru', 'Договоры, ожидающие внутреннего решения'],
      ['fr', 'Contrats en attente de décision interne'],
      ['en', 'Contracts awaiting an internal decision'],
    ] as const) {
      await selectContractLanguage(page, mode, locale);
      await expect(
        page
          .getByRole('region', { name: title, exact: true })
          .getByText(target.title, { exact: true }),
      ).toBeVisible();
    }
    expect(queueReads).toBe(reads);
    await queue.screenshot({
      path: info.outputPath(
        `pending-contracts-page2-${suffix.toLowerCase()}.png`,
      ),
    });
    await queue
      .getByRole('button', {
        name: `Review Contract ${target.reference}, version 1`,
        exact: true,
      })
      .click();
    const review =
      mode === 'clarity'
        ? page.getByRole('dialog', { name: target.title })
        : queue;
    await review
      .getByRole('button', { name: 'Run Contract Quality Checks', exact: true })
      .click();
    await expect(
      review.getByText('Contract checks recorded.', { exact: true }),
    ).toBeVisible();
    const checks = review.getByRole('region', {
      name: 'Contract Quality Checks',
      exact: true,
    });
    await expect(checks.locator('li')).toHaveCount(17);
    const warnings = checks.getByRole('checkbox', {
      name: 'I acknowledge this warning',
      exact: true,
    });
    await expect(warnings).toHaveCount(2);
    for (const warning of await warnings.all()) {
      await expect(warning).not.toBeChecked();
      await warning.check();
    }
    const basis =
      ' Literal Contract and thirteen-row annex review 🌍\n exact source ';
    await checks
      .getByLabel('Exact Contract and annex review basis', { exact: true })
      .fill(basis);
    const attempts: {
      path: string;
      body: string | null;
      key: string | undefined;
    }[] = [];
    const base = `/contracts/opportunities/${target.opportunityId}/versions/${target.versionId}`;
    await page.route('**/api' + base + '/approve', async (route) => {
      const request = route.request();
      attempts.push({
        path: new URL(request.url()).pathname,
        body: request.postData(),
        key: request.headers()['idempotency-key'],
      });
      const response = await route.fetch({
        headers: { ...request.headers(), ...identities.reader },
      });
      expect(response.status()).toBe(201);
      if (attempts.length === 1) await route.abort('failed');
      else await route.fulfill({ response });
    });
    await checks
      .getByRole('button', {
        name: 'Approve exact Contract Version',
        exact: true,
      })
      .click();
    await expect(
      review.getByRole('button', {
        name: 'Retry the same Contract command',
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      review.getByRole('button', {
        name: mode === 'clarity' ? 'Close' : 'Back to pending agreements',
        exact: true,
      }),
    ).toBeDisabled();
    await selectContractLanguage(page, mode, 'fr');
    await expect(
      (mode === 'clarity' ? review : page).getByRole('button', {
        name: mode === 'clarity' ? 'Fermer' : 'Retour aux accords en attente',
        exact: true,
      }),
    ).toBeDisabled();
    await selectContractLanguage(page, mode, 'en');
    await review
      .getByRole('button', {
        name: 'Retry the same Contract command',
        exact: true,
      })
      .click();
    await expect(
      review.getByText('Internal Contract decision recorded.', { exact: true }),
    ).toBeVisible();
    expect(attempts).toHaveLength(2);
    expect(attempts[1]).toEqual(attempts[0]);
    expect(JSON.parse(attempts[0]?.body ?? '{}')).toMatchObject({
      reviewBasis: basis,
    });
    const frozen = object(
      (await f.read(base, f.companyId, identities.reader)).contract,
    );
    expect(frozen.id).toBe(target.contractId);
    expect(object(frozen.version)).toMatchObject({
      id: target.versionId,
      decisionState: 'APPROVED',
    });
    const source = object(
      (
        await f.read(
          `/offers/opportunities/${target.opportunityId}`,
          f.companyId,
          identities.reader,
        )
      ).offer,
    );
    expect(object(source.version)).toMatchObject({
      id: target.sourceOfferVersionId,
      clientResponseState: 'PENDING',
      clientResponse: null,
    });
    await review
      .getByRole('button', {
        name: 'Open exact Contract document',
        exact: true,
      })
      .click();
    await expect(review.locator('iframe')).toHaveAttribute(
      'srcdoc',
      text(object(object(frozen.version).representation).html),
    );
    const frame = review.frameLocator('iframe');
    await expect(frame.locator('tbody tr')).toHaveCount(13);
    await review.locator('iframe').scrollIntoViewIfNeeded();
    await expect(frame.getByRole('heading', { level: 1 })).toBeVisible();
    await review.screenshot({
      path: info.outputPath(
        `pending-contract-exact-decision-${suffix.toLowerCase()}.png`,
      ),
    });
    await review
      .getByRole('button', {
        name: mode === 'clarity' ? 'Close' : 'Back to pending agreements',
        exact: true,
      })
      .click();
    await expect(queue.getByRole('listitem')).toHaveCount(25);
    await queue.getByRole('button', { name: 'Next page', exact: true }).click();
    await expect(queue.getByRole('listitem')).toHaveCount(1);
    await expect(queue.getByText(target.title, { exact: true })).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await f.revoke('company-contract-approver', f.readerId);
    await queue
      .getByRole('button', { name: 'Refresh from beginning', exact: true })
      .click();
    await expect(queue).toHaveCount(0);
    await expect(
      page.getByRole('region', {
        name: 'Offers awaiting an internal decision',
        exact: true,
      }),
    ).toBeVisible();
  });
}
