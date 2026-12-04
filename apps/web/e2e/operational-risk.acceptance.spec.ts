import { removeRoute } from './route-removal';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { selectOption } from './select-option';
import { openClarityEntry } from './clarity.fixture';
import {
  changeImprovementLocale,
  improvementInterfaces,
  improvementView,
  type ImprovementInterface,
} from './improvement-browser.fixture';

import {
  ada,
  apiOrigin,
  createCompany,
  grant,
  navigate,
  object,
  owner,
  required,
  string,
} from './operational-risk.acceptance.fixture';

// Every identity, fact, Company and observation is synthetic. Commands reach
// the real API/PostgreSQL; interception loses only one committed response.
for (const browserInterface of improvementInterfaces) {
  test(`[${browserInterface}] explicitly records, replays, follows and corrects a confidential Company Risk while preserving independent access`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    await riskJourney(page, testInfo, browserInterface);
  });
}

async function riskJourney(
  page: Page,
  testInfo: TestInfo,
  browserInterface: ImprovementInterface,
) {
  const narrow = testInfo.project.name.endsWith('narrow');
  const redesign = browserInterface === 'clarity';
  const view = improvementView(page, {
    interface: browserInterface,
    view: 'operational-risks',
    narrow,
  });
  const risks = view.workspace;
  const company = await createCompany(
    page.request,
    `Synthetic Risk ${browserInterface} ${narrow ? '390' : '1440'}`,
  );
  const membershipId = required('ACCEPTANCE_PRIMARY_MEMBERSHIP_ID');
  for (const path of [
    'company-context-assignments',
    'company-director-client-assignments',
    'company-project-assignments',
    'company-task-manager-assignments',
    'company-operational-risk-reader-assignments',
  ])
    await grant({
      request: page.request,
      path,
      workspaceMembershipId: membershipId,
      companyId: company.id,
    });
  const rejectedWrite = await page.request.post(
    `${apiOrigin}/api/operational-risks`,
    {
      headers: {
        ...ada,
        'x-company-context-id': company.id,
        'idempotency-key': randomUUID(),
      },
      data: {
        process: 'No recorder',
        cause: 'Cause',
        effect: 'Effect',
        plannedMeasure: 'Measure',
      },
    },
  );
  expect(rejectedWrite.status()).toBe(403);
  await view.start();
  if (!redesign)
    await expect(
      page.getByRole('heading', { name: 'Hello, Ada Ionescu.' }),
    ).toBeVisible();
  await view.selectCompany(company.id);
  await view.open();
  await expect(risks.getByText('No risks recorded.')).toBeVisible();
  await expect(view.everyRecordButton).toHaveCount(0);
  await grant({
    request: page.request,
    path: 'company-operational-risk-recorder-assignments',
    workspaceMembershipId: membershipId,
    companyId: company.id,
  });
  await page.reload();
  await expect(view.recordButton).toBeVisible();
  const panel = await view.openRecording('keyboard');
  const literal = ` Synthetic literal risk ${narrow ? '390' : '1440'}\n${'LongText'.repeat(15)}\n<script>safe text</script> `;
  await panel.getByLabel(/^Process \/ activity/u).fill(literal);
  await panel
    .getByLabel(/^Possible cause/u)
    .fill(' Synthetic cause\nwith a preserved second line ');
  await panel.getByLabel(/^Possible effect/u).fill(' Synthetic effect ');
  await panel
    .getByLabel(/^Planned measure/u)
    .fill(' Synthetic manual measure ');
  await panel
    .getByLabel('Planned date (optional)', { exact: true })
    .fill('2024-02-29');
  const writes: {
    body: string | null;
    key: string | undefined;
    company: string | undefined;
  }[] = [];
  let recordedId: string | undefined;
  await page.route('**/api/operational-risks', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    writes.push({
      body: route.request().postData(),
      key: route.request().headers()['idempotency-key'],
      company: route.request().headers()['x-company-context-id'],
    });
    if (writes.length === 1) {
      const response = await route.fetch();
      expect(response.status()).toBe(201);
      const body: unknown = await response.json();
      recordedId = string(object(object(body).risk).id);
      return route.fulfill({
        status: 503,
        body: 'Synthetic lost confirmation',
      });
    }
    return route.continue();
  });
  await panel.getByRole('button', { name: 'Record', exact: true }).click();
  await expect(
    risks.getByRole('button', { name: 'Retry the same record' }),
  ).toBeVisible();
  for (const [locale, process, retry] of [
    ['fr', /^Processus \/ activité/u, 'Réessayer le même enregistrement'],
    ['ru', /^Процесс \/ деятельность/u, 'Повторить ту же запись'],
    ['ro', /^Proces \/ activitate/u, 'Reîncercați aceeași înregistrare'],
    ['en', /^Process \/ activity/u, 'Retry the same record'],
  ] as const) {
    await changeImprovementLocale(page, browserInterface, locale);
    await expect(panel.getByLabel(process)).toHaveValue(literal);
    await expect(panel.getByLabel(process)).toBeDisabled();
    await expect(
      panel.getByRole('button', { name: retry, exact: true }),
    ).toBeEnabled();
    expect(writes).toHaveLength(1);
    await page.screenshot({
      path: testInfo.outputPath(`risk-uncertain-${locale}.png`),
      fullPage: true,
    });
  }
  await panel
    .getByRole('button', { name: 'Retry the same record', exact: true })
    .click();
  await expect(risks.getByText('Recorded.', { exact: true })).toBeVisible();
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual(writes[0]);
  expect(writes[0]?.company).toBe(company.id);
  if (!recordedId) throw new Error('The real committed Risk was not observed.');
  await expect(panel.getByText('Assessment: not assessed')).toBeVisible();
  await expect(
    risks.getByText(/The note author is not the risk owner/u),
  ).toBeVisible();
  // Unroute only after the refreshed Risk is visible. Removing the last route
  // turns request interception off, and a read still in flight at that moment
  // never settles (#1082).
  await removeRoute(page, '**/api/operational-risks');
  await expect(risks.locator('script')).toHaveCount(0);

  for (const [kind, label] of [
    ['observation', 'Observation'],
    ['reassessment', 'Narrative reassessment'],
  ]) {
    await panel
      .getByRole('button', {
        name: redesign
          ? 'Add a log note'
          : 'Observation / Narrative reassessment',
        exact: true,
      })
      .click();
    if (redesign)
      await panel.getByRole('radio', { name: label, exact: true }).check();
    else
      await selectOption(
        panel.getByRole('combobox', { name: 'Note type', exact: true }),
        kind,
      );
    await risks
      .getByLabel('Note', { exact: true })
      .fill(` Synthetic ${kind}\n<literal note> `);
    await risks
      .getByLabel('Occurrence date (optional)', { exact: true })
      .fill('2024-02-29');
    const written = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith(`/operational-risks/${recordedId}/journal`),
    );
    await risks.getByRole('button', { name: 'Record', exact: true }).click();
    expect((await written).status()).toBe(201);
    await expect(risks.getByText('Recorded.', { exact: true })).toBeVisible();
    await expect(
      risks.getByText(` Synthetic ${kind}\n<literal note> `, { exact: true }),
    ).toBeVisible();
  }
  await risks
    .getByRole('button', { name: 'Correct intake facts', exact: true })
    .click();
  await expect(risks.getByLabel(/^Process \/ activity/u)).toHaveValue(literal);
  await risks
    .getByLabel(/^Possible cause/u)
    .fill(' Corrected synthetic cause ');
  await risks
    .getByLabel('Correction reason', { exact: true })
    .fill(' Synthetic verified source ');
  const corrected = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      response
        .url()
        .endsWith(`/operational-risks/${recordedId}/intake-corrections`),
  );
  await risks.getByRole('button', { name: 'Record', exact: true }).click();
  expect((await corrected).status()).toBe(201);
  await expect(risks.getByText('Recorded.', { exact: true })).toBeVisible();
  if (redesign) await expect(panel.getByText(/^Revision 4 ·/u)).toBeVisible();
  await page.reload();
  await view.openRecord(/Synthetic literal risk/u);
  const history = redesign
    ? panel.getByRole('region', { name: 'Immutable history', exact: true })
    : panel.locator('.risk-history');
  await expect(
    panel.getByRole('heading', { name: 'Immutable history' }),
  ).toBeVisible();
  await expect(history.getByRole('listitem')).toHaveCount(4);
  if (redesign) await expect(panel.getByText(/^Revision 4 ·/u)).toBeVisible();
  else await expect(panel.locator('.risk-revision')).toHaveText('Revision 4');
  await panel.locator('summary').click();
  await expect(panel.locator('details')).toContainText('Synthetic cause');
  await expect(panel.locator('details')).not.toContainText(
    'Corrected synthetic cause',
  );
  await expect(history).toContainText('Synthetic verified source');
  await expect(panel.locator('select, input[type=checkbox]')).toHaveCount(0);
  const fits = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(fits).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath('risk-history.png'),
    fullPage: true,
  });

  const correctedOriginalId = await journalCorrectionJourney({
    page,
    view,
    history,
    riskId: recordedId,
    companyId: company.id,
    membershipId,
    narrow,
    testInfo,
    browserInterface,
  });

  const foreign = await createCompany(
    page.request,
    `Synthetic separate Risk Company ${browserInterface} ${narrow ? '390' : '1440'}`,
  );
  for (const path of [
    'company-context-assignments',
    'company-operational-risk-reader-assignments',
  ])
    await grant({
      request: page.request,
      path,
      workspaceMembershipId: membershipId,
      companyId: foreign.id,
    });
  const forbiddenTarget = await page.request.get(
    `${apiOrigin}/api/operational-risks/${recordedId}/history?limit=1`,
    { headers: { ...ada, 'x-company-context-id': foreign.id } },
  );
  expect(forbiddenTarget.status()).toBe(404);
  const foreignCurrent = await page.request.get(
    `${apiOrigin}/api/operational-risks/${recordedId}/journal/${correctedOriginalId}`,
    { headers: { ...ada, 'x-company-context-id': foreign.id } },
  );
  expect(foreignCurrent.status()).toBe(404);
  const privateActivity = await page.request.get(
    `${apiOrigin}/api/activity-log`,
    { headers: { ...owner, 'x-company-context-id': company.id } },
  );
  expect(privateActivity.status()).toBe(200);
  expect(JSON.stringify(await privateActivity.json())).not.toContain(
    recordedId,
  );

  // Feature-only revocation must not discard independently valid Company,
  // Project, Client and Task authority. The same Company survives revalidation.
  await view.closePanel();
  const openProjects = () =>
    redesign
      ? openClarityEntry(page, 'Missions and audits')
      : navigate(page, 'Projects', narrow);
  const projects = redesign
    ? page.getByRole('region', { name: 'Projects', exact: true })
    : page.locator('.project-workspace');
  const registration = redesign
    ? projects.getByRole('dialog', { name: 'New preparatory Project' })
    : projects;
  const openProjectDraft = async () => {
    if (redesign) {
      await projects
        .getByRole('button', { name: 'New Project', exact: true })
        .click();
      await projects
        .getByRole('dialog', { name: 'New Project', exact: true })
        .getByRole('button', { name: 'Preparatory Project', exact: true })
        .click();
    }
  };
  const closeProjectDraft = async () => {
    if (redesign)
      await registration
        .getByRole('button', { name: 'Close', exact: true })
        .click();
  };
  await openProjects();
  await openProjectDraft();
  const projectTitle = registration.getByRole('textbox', {
    name: 'Project title',
    exact: true,
  });
  await projectTitle.fill('Synthetic independent Project draft');
  await closeProjectDraft();
  await view.open();
  const revoke = await page.request.delete(
    `${apiOrigin}/api/company-operational-risk-reader-assignments/${membershipId}/${company.id}`,
    { headers: { ...owner, 'idempotency-key': randomUUID() } },
  );
  expect(revoke.status()).toBe(200);
  await view.register
    .getByRole('button', { name: 'Reload', exact: true })
    .click();
  await expect(risks).toHaveCount(0);
  await openProjects();
  await expect(projects).toBeVisible();
  await openProjectDraft();
  await expect(projectTitle).toHaveValue('Synthetic independent Project draft');
  await closeProjectDraft();
  if (redesign) {
    await openClarityEntry(page, 'Tasks');
    await expect(
      page.getByRole('region', { name: 'My Tasks', exact: true }),
    ).toBeVisible();
    await openClarityEntry(page, 'Clients');
    await expect(page.locator('.clarity-clients-directory')).toBeVisible();
  } else {
    await navigate(page, 'My Tasks', narrow);
    await expect(page.locator('.my-tasks')).toBeVisible();
    await navigate(page, 'Clients', narrow);
    await expect(page.locator('.client-workspace')).toBeVisible();
  }
}

async function journalCorrectionJourney({
  page,
  view,
  history,
  riskId,
  companyId,
  membershipId,
  narrow,
  testInfo,
  browserInterface,
}: {
  page: Page;
  view: ReturnType<typeof improvementView>;
  history: ReturnType<Page['locator']>;
  riskId: string;
  companyId: string;
  membershipId: string;
  narrow: boolean;
  testInfo: TestInfo;
  browserInterface: ImprovementInterface;
}): Promise<string> {
  const redesign = browserInterface === 'clarity';
  const risks = view.panel;
  const historyRows = history.getByRole('listitem');
  // The Clarity panel header reloads the Risk read; the journal statement
  // region repeats a Reload button after it in the same dialog.
  const reload = (redesign ? risks : view.register)
    .getByRole('button', { name: 'Reload', exact: true })
    .first();
  const headers = { ...ada, 'x-company-context-id': companyId };
  const response = await page.request.get(
    `${apiOrigin}/api/operational-risks/${riskId}/history`,
    { headers },
  );
  expect(response.status()).toBe(200);
  const rows = object(await response.json()).items;
  if (!Array.isArray(rows)) throw new Error('Missing real original history.');
  const originals = rows
    .map(object)
    .filter(
      (entry) => entry.kind === 'observation' || entry.kind === 'reassessment',
    );
  expect(originals).toHaveLength(2);
  let observationId: string | undefined;
  for (const original of originals) {
    const originalId = string(original.id);
    const originalNarrative = string(original.narrative);
    const root = `${apiOrigin}/api/operational-risks/${riskId}/journal/${originalId}`;
    const browserRoot = new URL(new URL(root).pathname, page.url()).href;
    if (original.kind === 'observation') observationId = originalId;
    const originalRow = historyRows
      .filter({ has: page.getByText(originalNarrative, { exact: true }) })
      .filter({
        has: page.getByText(`Revision ${original.revision}`, { exact: true }),
      });
    await originalRow
      .getByRole('button', { name: 'View current statement', exact: true })
      .click();
    const statement = risks.getByRole('region', {
      name: 'Current journal statement',
      exact: true,
    });
    await expect(
      statement.getByRole('button', {
        name: 'Correct journal statement',
        exact: true,
      }),
    ).toBeVisible();
    await expect(statement).toContainText(
      redesign ? 'Original author' : 'Original author:',
    );
    await expect(statement).toContainText(
      'This statement has not been corrected.',
    );
    for (let round = 0; round < 3; round++) {
      const correct = statement.getByRole('button', {
        name: 'Correct journal statement',
        exact: true,
      });
      await correct.focus();
      await page.keyboard.press('Enter');
      const note = risks.getByLabel('Note', { exact: true });
      await expect(note).toBeFocused();
      const narrative =
        round === 2
          ? originalNarrative
          : ` Synthetic ${original.kind} correction ${round}\n${'Literal Î Ж <safe> '.repeat(25)} `;
      await note.fill(narrative);
      await risks
        .getByLabel('Occurrence date (optional)', { exact: true })
        .fill(round === 0 ? '' : round === 1 ? '2020-01-01' : '2024-02-29');
      await risks
        .getByLabel('Correction reason', { exact: true })
        .fill(` Synthetic reason ${round} Î / Ж `);
      const captured: {
        path: string;
        body: string | null;
        key: string | undefined;
      }[] = [];
      const lose = original.kind === 'observation' && round === 0;
      const refreshFailure = original.kind === 'reassessment' && round === 2;
      if (lose)
        await page.route(`${browserRoot}/corrections`, async (route) => {
          captured.push({
            path: route.request().url(),
            body: route.request().postData(),
            key: route.request().headers()['idempotency-key'],
          });
          if (captured.length === 1) {
            const committed = await route.fetch();
            expect(committed.status()).toBe(201);
            const result = object(await committed.json());
            expect(object(result.entry).kind).toBe('journal-corrected');
            return route.fulfill({
              status: 503,
              body: 'Synthetic acknowledgement lost after real commit',
            });
          }
          return route.continue();
        });
      if (refreshFailure)
        await page.route(browserRoot, (route) =>
          route.fulfill({
            status: 503,
            body: 'Synthetic current read failure after confirmed commit',
          }),
        );
      const written = page.waitForResponse(
        (reply) =>
          reply.request().method() === 'POST' &&
          reply.url() === `${browserRoot}/corrections`,
      );
      await risks.getByRole('button', { name: 'Record', exact: true }).click();
      const result = await written;
      expect(result.status()).toBe(lose ? 503 : 201);
      if (lose) {
        await expect(
          risks.getByRole('button', {
            name: 'Retry the same correction',
            exact: true,
          }),
        ).toBeVisible();
        const committed = await page.request.get(root, { headers });
        expect(committed.status()).toBe(200);
        expect(
          object(object(await committed.json()).currentEntry).narrative,
        ).toBe(narrative);
        for (const [locale, label, retry] of [
          ['fr', 'Note', 'Réessayer la même correction'],
          ['ru', 'Заметка', 'Повторить то же исправление'],
          ['ro', 'Notă', 'Reîncercați aceeași corectare'],
          ['en', 'Note', 'Retry the same correction'],
        ] as const) {
          await changeImprovementLocale(page, browserInterface, locale);
          await expect(risks.getByLabel(label, { exact: true })).toHaveValue(
            narrative,
          );
          await expect(risks.getByLabel(label, { exact: true })).toBeDisabled();
          await expect(
            risks.getByRole('button', { name: retry, exact: true }),
          ).toBeEnabled();
          expect(captured).toHaveLength(1);
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= window.innerWidth,
            ),
          ).toBe(true);
          const editor = redesign
            ? risks
                .getByRole('form')
                .filter({ has: page.getByLabel(label, { exact: true }) })
            : risks.locator('.risk-editor');
          await editor.screenshot({
            path: testInfo.outputPath(`risk-journal-uncertain-${locale}.png`),
          });
        }
        await risks
          .getByRole('button', {
            name: 'Retry the same correction',
            exact: true,
          })
          .click();
        await expect(
          risks.getByText('Recorded.', { exact: true }),
        ).toBeVisible();
        expect(captured).toHaveLength(2);
        expect(captured[1]).toEqual(captured[0]);
      } else if (refreshFailure) {
        await expect(
          risks.getByText(/The record is confirmed, but refresh failed/u),
        ).toBeVisible();
        await expect(
          risks.getByRole('button', {
            name: 'Retry the same correction',
            exact: true,
          }),
        ).toHaveCount(0);
        await expect(
          risks.getByRole('region', {
            name: 'Confirmed correction (historical)',
            exact: true,
          }),
        ).toContainText(originalNarrative);
        await removeRoute(page, browserRoot);
        await reload.click();
        await expect(
          risks.getByText(/The record is confirmed, but refresh failed/u),
        ).toHaveCount(0);
      } else
        await expect(
          risks.getByText('Recorded.', { exact: true }),
        ).toBeVisible();
      await expect(statement).toContainText(narrative);
      await expect(statement).toContainText(
        redesign ? 'Correction author' : 'Correction author:',
      );
      await expect(statement).toContainText(
        redesign ? 'Original author' : 'Original author:',
      );
      await expect(risks.getByText('Assessment: not assessed')).toBeVisible();
      // The corrected statement is the refresh's last read: no read is in
      // flight when this unroute turns request interception off (#1082).
      if (lose) await removeRoute(page, `${browserRoot}/corrections`);
    }
  }
  if (!observationId)
    throw new Error('Missing synthetic observation original.');
  // Cross the real aggregate-history page boundary using ordinary authorized
  // journal commands. These are distinct deliberate synthetic observations.
  const detail = await page.request.get(
    `${apiOrigin}/api/operational-risks/${riskId}`,
    { headers },
  );
  const revision = object(await detail.json()).revision;
  if (typeof revision !== 'number')
    throw new Error('Missing real Risk revision.');
  for (let index = 0; index < 24; index++) {
    const appended = await page.request.post(
      `${apiOrigin}/api/operational-risks/${riskId}/journal`,
      {
        headers: { ...headers, 'idempotency-key': randomUUID() },
        data: {
          expectedRevision: revision + index,
          kind: 'observation',
          narrative: `Synthetic history continuation ${index}`,
          occurredOn: null,
        },
      },
    );
    expect(appended.status()).toBe(201);
  }
  await reload.click();
  await expect(historyRows).toHaveCount(25);
  await risks.getByRole('button', { name: 'Load more', exact: true }).click();
  await expect(historyRows).toHaveCount(34);
  const observation = originals.find((entry) => entry.kind === 'observation');
  if (!observation) throw new Error('Missing original observation.');
  await historyRows
    .filter({
      has: page.getByText(string(observation.narrative), { exact: true }),
    })
    .filter({
      has: page.getByText(`Revision ${observation.revision}`, { exact: true }),
    })
    .getByRole('button', { name: 'View current statement', exact: true })
    .click();
  await expect(
    risks.getByRole('button', {
      name: 'Correct journal statement',
      exact: true,
    }),
  ).toBeEnabled();
  for (const [locale, label] of [
    ['fr', 'Déclaration actuelle du journal'],
    ['ru', 'Текущее заявление журнала'],
    ['ro', 'Declarația actuală din jurnal'],
    ['en', 'Current journal statement'],
  ] as const) {
    await changeImprovementLocale(page, browserInterface, locale);
    await expect(
      risks.getByRole('region', { name: label, exact: true }),
    ).toContainText(string(observation.narrative));
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await risks.getByRole('region', { name: label, exact: true }).screenshot({
      path: testInfo.outputPath(`risk-journal-current-${locale}.png`),
    });
  }
  await page.screenshot({
    path: testInfo.outputPath('risk-journal-complete-history.png'),
    fullPage: true,
  });
  // Consultation survives independent Recorder loss, without a correction action.
  const revoked = await page.request.delete(
    `${apiOrigin}/api/company-operational-risk-recorder-assignments/${membershipId}/${companyId}`,
    { headers: { ...owner, 'idempotency-key': randomUUID() } },
  );
  expect(revoked.status()).toBe(200);
  await page.reload();
  await view.openRecord(/Synthetic literal risk/u);
  await risks.getByRole('button', { name: 'Load more', exact: true }).click();
  await historyRows
    .filter({
      has: page.getByText(string(observation.narrative), { exact: true }),
    })
    .filter({
      has: page.getByText(`Revision ${observation.revision}`, { exact: true }),
    })
    .getByRole('button', { name: 'View current statement', exact: true })
    .click();
  await expect(
    risks.getByRole('heading', {
      name: 'Current journal statement',
      level: 3,
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    risks.getByRole('button', {
      name: 'Correct journal statement',
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(view.everyRecordButton).toHaveCount(0);
  const denied = await page.request.post(
    `${apiOrigin}/api/operational-risks/${riskId}/journal/${observationId}/corrections`,
    {
      headers: { ...headers, 'idempotency-key': randomUUID() },
      data: {
        expectedRevision: 34,
        predecessorId: observationId,
        narrative: 'Denied correction',
        occurredOn: null,
        reason: 'No Recorder',
      },
    },
  );
  expect(denied.status()).toBe(403);
  await page.screenshot({
    path: testInfo.outputPath(
      `risk-journal-reader-${narrow ? '390' : '1440'}.png`,
    ),
    fullPage: true,
  });
  return observationId;
}
