import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  createMissionWorkApi,
  missionWorkActivity,
  missionWorkProject,
  missionWorkSource,
  missionWorkTask,
} from '../src/clarity/missions/mission-work.test-fixture';
import {
  isPhoneLayout,
  openClarity,
  openClarityEntry,
} from './clarity.fixture';
import { selectOption } from './select-option';
import { changeTaskLanguage, openMissionReviewForm } from './task-interface';

async function capture(page: Page, name: string, target: Locator) {
  await target.scrollIntoViewIfNeeded();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: test
      .info()
      .outputPath(`${name}-${isPhoneLayout(page) ? 390 : 1440}.png`),
  });
}

async function download(page: Page, button: Locator, name: string) {
  const result = page.waitForEvent('download');
  await button.click();
  const file = await result;
  expect(file.suggestedFilename()).toBe(name);
  expect(await file.failure()).toBeNull();
}

test('works through readiness, Task filters, applicability, frozen evidence and an immutable results review', async ({
  page,
}) => {
  test.setTimeout(100_000);
  const api = createMissionWorkApi();
  const reviewAttempts: { body: string | null; key: string | undefined }[] = [];
  let reviewReads = 0;
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const reply = api.reply({
      method: request.method(),
      url,
      body: request.postDataJSON(),
    });
    if (url.pathname.includes('/mission-result-reviews')) {
      if (request.method() === 'GET') reviewReads += 1;
      if (request.method() === 'POST') {
        reviewAttempts.push({
          body: request.postData(),
          key: request.headers()['idempotency-key'],
        });
        if (reviewAttempts.length === 1) {
          expect(reply.status).toBe(201);
          return route.abort('failed');
        }
      }
    }
    if (reply.text !== undefined)
      return route.fulfill({
        status: reply.status,
        contentType: reply.contentType,
        body: reply.text,
      });
    return route.fulfill(
      reply.json === undefined
        ? { status: reply.status }
        : { status: reply.status, json: reply.json },
    );
  });

  await openClarity(page, '/#projects');
  const openMission = () =>
    page
      .getByRole('button', { name: new RegExp(missionWorkProject, 'u') })
      .click();
  await openMission();
  const mission = page.getByRole('article', { name: missionWorkProject });

  await mission.getByRole('tab', { name: 'Current work' }).click();
  const work = mission.getByRole('region', { name: 'Current mission work' });
  await expect(work.getByText('Current declaration 1 Ж / é')).toBeVisible();
  await expect(
    mission
      .getByRole('region', { name: 'Mission readiness' })
      .getByText('Task done; no recorded result'),
  ).toBeVisible();
  await capture(
    page,
    'mission-current-work',
    work.getByRole('heading', { name: 'Current mission work' }),
  );
  const tasks = page.getByRole('region', { name: 'Tasks', exact: true });
  await tasks.getByRole('searchbox', { name: 'Search Tasks' }).fill('workshop');
  await selectOption(tasks.getByRole('combobox', { name: 'Task status' }), {
    value: 'done',
  });
  await selectOption(
    tasks.getByRole('combobox', { name: 'Task responsible member' }),
    { label: 'Ana Rusu · Director' },
  );
  await selectOption(
    tasks.getByRole('combobox', { name: 'Task date filter' }),
    { value: 'range' },
  );
  await tasks.getByLabel('Task date from').fill('2026-11-27');
  const task = tasks.getByRole('button', { name: missionWorkTask });
  await expect(task).toBeHidden();
  await tasks.getByLabel('Task date from').fill('2026-11-26');
  await task.click();
  const taskPanel = page.getByRole('dialog', { name: missionWorkTask });
  await expect(taskPanel).toBeVisible();
  await taskPanel.getByRole('button', { name: 'Close' }).click();

  await mission.getByRole('tab', { name: 'Applicability' }).click();
  const applicability = mission.getByRole('region', {
    name: 'Mission activity applicability',
  });
  const activity = applicability.getByRole('row').filter({
    has: page.getByRole('button', {
      name: missionWorkActivity.title,
      exact: true,
    }),
  });
  await expect(activity.getByText('Required')).toBeVisible();
  await capture(
    page,
    'mission-applicability',
    applicability.getByRole('heading', {
      name: 'Mission activity applicability',
    }),
  );
  await activity.getByRole('button').click();
  async function propose(reason: string) {
    await applicability
      .getByRole('textbox', { name: /Proposal reason/u })
      .fill(reason);
    await applicability
      .getByRole('textbox', { name: /Reported scope basis/u })
      .fill('Workshop scope from the signed brief');
    await applicability
      .getByRole('textbox', { name: /Reported agreement basis/u })
      .fill('Reported scope agreed at the workshop');
  }
  await propose('The workshop is outside this scope');
  await applicability
    .getByRole('button', { name: 'Review exact proposal' })
    .click();
  await applicability.getByRole('button', { name: 'Record proposal' }).click();
  await expect(
    applicability.getByRole('button', { name: 'Review exact correction' }),
  ).toBeEnabled();
  await propose('The secondary workshop is outside this scope');
  await applicability
    .getByRole('textbox', { name: /Correction reason/u })
    .fill('Identified the exact workshop');
  await applicability
    .getByRole('button', { name: 'Review exact correction' })
    .click();
  await applicability
    .getByRole('button', { name: 'Record correction' })
    .click();
  const history = applicability.getByRole('region', {
    name: 'Project-wide applicability history',
  });
  const correction = history
    .getByRole('article')
    .filter({ hasText: 'Identified the exact workshop' });
  await expect(correction).toContainText(
    'The secondary workshop is outside this scope',
  );
  await applicability
    .getByRole('textbox', { name: /Decision basis/u })
    .fill('Confirmed against the signed brief');
  await applicability
    .getByRole('button', { name: 'Review exact decision' })
    .click();
  await applicability.getByRole('button', { name: 'Record decision' }).click();
  await expect(activity.getByText('Excluded by approver')).toBeVisible();
  await applicability
    .getByRole('textbox', { name: /Restoration basis/u })
    .fill('The workshop was added to the scope');
  await applicability
    .getByRole('button', { name: 'Review exact restoration' })
    .click();
  await applicability
    .getByRole('button', { name: 'Record restoration' })
    .click();
  await expect(activity.getByText('Required')).toBeVisible();
  const restoration = history
    .getByRole('article')
    .filter({ hasText: 'The workshop was added to the scope' });
  await restoration
    .getByRole('button', { name: /^Inspect referenced fact/u })
    .click();
  await expect(
    history.getByRole('region', { name: 'Referenced applicability fact' }),
  ).toContainText('Confirmed against the signed brief');

  await mission.getByRole('tab', { name: 'Working Evidence Cases' }).click();
  const evidence = mission.getByRole('region', {
    name: 'Working Evidence Cases',
  });
  const evidenceTitle = 'Workshop inspection';
  await expect(
    evidence.getByText('No Working Evidence Cases recorded.'),
  ).toBeVisible();
  await evidence
    .getByRole('button', { name: 'Record working statement' })
    .click();
  const create = evidence.getByRole('dialog', {
    name: 'Record working statement',
  });
  await create
    .getByRole('textbox', { name: 'Title', exact: true })
    .fill(evidenceTitle);
  await create
    .getByRole('textbox', { name: 'Process' })
    .fill('Workshop safety inspection');
  await create
    .getByRole('textbox', { name: 'Human working statement' })
    .fill('The inspection log is kept at the entrance.');
  await create.getByRole('button', { name: 'Add support' }).click();
  await selectOption(
    create.getByRole('combobox', { name: 'Exact frozen source' }),
    { label: `${missionWorkSource} · Revision 1` },
  );
  await create
    .getByRole('textbox', { name: 'Support note' })
    .fill('Page one identifies the inspection log.');
  await create.getByRole('button', { name: 'Save complete revision' }).click();
  const revision = evidence.getByRole('dialog', { name: evidenceTitle });
  await expect(
    revision.getByText('The inspection log is kept at the entrance.'),
  ).toBeVisible();
  await revision
    .getByRole('button', { name: 'Correct complete revision' })
    .click();
  const correct = evidence.getByRole('dialog', {
    name: 'Correct complete revision',
  });
  await correct
    .getByRole('textbox', { name: 'Correction reason' })
    .fill('Clarify the exact location');
  await correct
    .getByRole('textbox', { name: 'Human working statement' })
    .fill('The inspection log is beside the north entrance.');
  await correct.getByRole('button', { name: 'Save complete revision' }).click();
  await expect(
    revision.getByText('The inspection log is beside the north entrance.'),
  ).toBeVisible();
  await revision.getByRole('button', { name: 'Revision history' }).click();
  await revision.getByRole('button', { name: /^Revision 1/u }).click();
  await expect(
    revision.getByText('Historical immutable revision'),
  ).toBeVisible();
  await expect(
    revision
      .locator('dd')
      .filter({ hasText: 'The inspection log is kept at the entrance.' }),
  ).toBeVisible();
  await download(
    page,
    revision.getByRole('button', { name: 'Download frozen statement' }),
    'working-evidence-statement.html',
  );
  await download(
    page,
    revision.getByRole('button', { name: 'Download original-source annex' }),
    'working-evidence-annex.zip',
  );
  await download(
    page,
    revision.getByRole('button', { name: 'Open exact original PDF' }),
    'working-evidence-original.pdf',
  );
  await revision.getByRole('button', { name: 'Close' }).click();
  await capture(
    page,
    'mission-evidence',
    evidence.getByRole('heading', { name: 'Working Evidence Cases' }),
  );
  await evidence.getByRole('button', { name: evidenceTitle }).click();
  await revision.getByRole('button', { name: 'Open frozen statement' }).click();
  await revision
    .frameLocator('iframe[title="Open frozen statement"]')
    .getByRole('link', { name: 'Workshop citation' })
    .click();
  await expect(page).toHaveURL(/#working-evidence\//u);
  const resolver = page.getByRole('region', {
    name: 'Open exact original PDF',
  });
  await download(
    page,
    resolver.getByRole('button', { name: 'Open exact original PDF' }),
    'working-evidence-original.pdf',
  );
  expect(
    api.downloads.filter((path) => path.includes('/evidence/')),
  ).toHaveLength(2);

  await openClarityEntry(page, 'Missions and audits');
  if (!(await mission.isVisible())) await openMission();
  await mission.getByRole('tab', { name: 'Results review' }).click();
  const results = mission.locator('.mission-result-review');
  const review = await openMissionReviewForm(results, 'clarity');
  await expect(review.getByRole('checkbox')).toHaveCount(13);
  await review
    .getByRole('checkbox', {
      name: `Select activity — ${missionWorkActivity.key}`,
    })
    .check();
  const basis = 'Evidence checked against the copied activities.';
  const reference = 'Workshop inspection file 12';
  await review
    .getByRole('textbox', { name: /Literal external reference/u })
    .fill(reference);
  await review
    .getByRole('textbox', { name: 'Shared review basis' })
    .fill(basis);
  await review.getByRole('button', { name: 'Record human review' }).click();
  const retry = review.getByRole('button', { name: 'Retry identical review' });
  await expect(retry).toBeVisible();
  const readsBeforeLanguageChanges = reviewReads;
  for (const [locale, label] of Object.entries({
    ro: 'Română',
    ru: 'Русский',
    fr: 'Français',
    en: 'English',
  })) {
    await changeTaskLanguage(page, 'clarity', isPhoneLayout(page), label);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(review.locator('textarea')).toHaveValue(basis);
    await expect(review.locator('input:not([type="checkbox"])')).toHaveValue(
      reference,
    );
  }
  expect(reviewReads).toBe(readsBeforeLanguageChanges);
  await retry.click();
  await expect(review.getByText('Review confirmed.')).toBeVisible();
  expect(reviewAttempts).toHaveLength(2);
  expect(reviewAttempts[0]?.key).toBeTruthy();
  expect(reviewAttempts[1]).toEqual(reviewAttempts[0]);
  await review.getByRole('button', { name: 'Close' }).click();
  await expect(
    results.getByRole('article').filter({ hasText: basis }),
  ).toContainText(reference);
  await capture(
    page,
    'mission-results-review',
    results.getByRole('heading', { name: 'Immutable review history' }),
  );

  expect(api.writes.map(({ body }) => body)).toEqual([
    expect.objectContaining({
      action: 'PROPOSE',
      expectedApplicabilityRevision: 0,
    }),
    expect.objectContaining({
      action: 'CORRECT_PROPOSAL',
      expectedApplicabilityRevision: 1,
    }),
    expect.objectContaining({
      action: 'DECIDE',
      outcome: 'APPROVE',
      expectedApplicabilityRevision: 2,
    }),
    expect.objectContaining({
      action: 'RESTORE',
      expectedApplicabilityRevision: 3,
    }),
    expect.objectContaining({ expectedRevision: 0 }),
    expect.objectContaining({
      expectedRevision: 1,
      reason: 'Clarify the exact location',
    }),
    expect.objectContaining({
      expectedReviewRevision: 0,
      outcome: 'NEEDS_WORK',
    }),
    expect.objectContaining({
      expectedReviewRevision: 0,
      outcome: 'NEEDS_WORK',
    }),
  ]);
});
