import { expect, test, type Page, type Route } from '@playwright/test';
import {
  createClarityMissionsApi,
  missionsClients,
  missionsMembers,
  missionsSeededProjects,
} from '../src/clarity/missions/clarity-missions.test-fixture';
import { pilotSourceFixture } from '../src/project/project-pilot-plan.test-fixtures';
import { isPhoneLayout, openClarity } from './clarity.fixture';
import { selectOption } from './select-option';
import { showCopiedMissionPlan } from './task-interface';

const [lumen, valea] = missionsClients;
const [ana, ion] = missionsMembers;
const certification = 'Fictional ISO 9001 certification support';
const diagnosis = 'Fictional HACCP preparatory diagnosis';

/** Every API request is answered by the shared fictional Projects API. */
async function serveMissions(page: Page) {
  const api = createClarityMissionsApi();
  await page.route('**/api/**', async (route: Route) => {
    const request = route.request();
    const contentType = request.headers()['content-type'] ?? '';
    const reply = api.reply({
      method: request.method(),
      url: new URL(request.url()),
      body: contentType.startsWith('application/json')
        ? request.postDataJSON()
        : undefined,
    });
    if (reply.json === undefined)
      return route.fulfill({ status: reply.status });
    return route.fulfill({ status: reply.status, json: reply.json });
  });
  return api;
}

async function screenshot(page: Page, name: string) {
  const width = isPhoneLayout(page) ? '390' : '1440';
  await page.screenshot({
    path: test.info().outputPath(`${name}-${width}.png`),
    fullPage: false,
  });
}

async function noHorizontalScroll(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}

function projectRow(page: Page, title: string) {
  return page
    .locator('section#projects')
    .getByRole('button', { name: new RegExp(`^${title} Client: `, 'u') });
}

test('lists Projects, creates one from a template, opens its mission space and runs the lifecycle, owner and next action', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const api = await serveMissions(page);
  await openClarity(page, '/#projects');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Missions and audits',
  );
  const missions = page.locator('section#projects');

  // The list: search, then the open-only view and back.
  await expect(projectRow(page, certification)).toBeVisible();
  if (isPhoneLayout(page)) {
    const row = projectRow(page, certification).locator('../..');
    const client = row.locator('td[data-label]').first();
    await expect(client).toHaveCSS('text-align', 'end');
    await expect(client).toHaveCSS('border-bottom-width', '0px');
    await expect(row).toHaveCSS('border-bottom-width', '1px');
  }
  await expect(projectRow(page, diagnosis)).toBeVisible();
  await missions
    .getByRole('searchbox', { name: 'Find Projects' })
    .fill('valea');
  await expect(projectRow(page, certification)).toBeHidden();
  await missions.getByRole('searchbox', { name: 'Find Projects' }).fill('');
  await missions.getByRole('button', { name: 'My open Projects' }).click();
  await expect(projectRow(page, diagnosis)).toBeHidden();
  await missions.getByRole('button', { name: 'All Projects' }).click();
  await expect(projectRow(page, diagnosis)).toBeVisible();
  const introduction = page.getByText(
    'Find Projects and pick up work on active missions.',
  );
  await expect(introduction).toBeVisible();
  if (isPhoneLayout(page)) {
    const search = missions.getByRole('searchbox', { name: 'Find Projects' });
    const reload = missions.getByRole('button', { name: 'Reload Projects' });
    await expect
      .poll(async () => {
        const searchBox = await search.boundingBox();
        const reloadBox = await reload.boundingBox();
        return Boolean(
          searchBox &&
          reloadBox &&
          searchBox.x + searchBox.width <= reloadBox.x &&
          reloadBox.y < searchBox.y + searchBox.height &&
          reloadBox.width >= 44 &&
          reloadBox.height >= 44,
        );
      })
      .toBe(true);
  }
  await noHorizontalScroll(page);
  await screenshot(page, 'clarity-missions-list');

  // Create a Project from a template in its side panel.
  await missions.getByRole('button', { name: 'New Project' }).click();
  const sources = page.getByRole('dialog', { name: 'New Project' });
  await expect(
    sources.getByRole('button', { name: 'Preparatory Project' }),
  ).toBeVisible();
  await expect(
    sources.getByRole('button', { name: 'From a Mission Plan' }),
  ).toBeVisible();
  await sources.getByRole('button', { name: 'From a template' }).click();
  const creation = page.getByRole('dialog', {
    name: 'Create a Project from a template',
  });
  await selectOption(
    creation.getByRole('combobox', { name: 'Project template' }),
    {
      label: 'Préparation d’une mission de conseil — Version 1',
    },
  );
  await creation
    .getByRole('textbox', { name: 'Project title', exact: true })
    .fill('Fictional ISO 22000 preparation');
  await selectOption(creation.getByRole('combobox', { name: 'Client' }), {
    label: lumen.displayName,
  });
  await creation
    .getByRole('button', { name: 'Create Project from template' })
    .click();
  const created = page.getByRole('article', {
    name: 'Fictional ISO 22000 preparation',
  });
  await expect(created.getByRole('tab', { name: 'Plan' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(created.getByText('Clarifier la demande')).toBeVisible();
  await created.getByRole('button', { name: 'Back to Projects' }).click();

  // The mission space of a running Project, on its copied plan.
  await projectRow(page, certification).click();
  const space = page.getByRole('article', { name: certification });
  await expect(space.getByRole('tab', { name: 'Plan' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const [first] = pilotSourceFixture.activities;
  await expect(space.getByText(first.intendedResult)).toBeVisible();
  await expect(space.getByText(`Owner: ${ana.displayLabel}`)).toBeVisible();
  await expect(introduction).toBeHidden();
  await expect(
    space.getByRole('button', { name: 'Back to Projects' }),
  ).toBeInViewport();
  const nextCard = space.getByRole('group', { name: 'Project next action' });
  await expect(nextCard).toHaveCSS('border-left-width', '3px');
  await expect
    .poll(() =>
      nextCard.evaluate((card) => {
        const style = getComputedStyle(card);
        return style.borderLeftColor !== style.borderRightColor;
      }),
    )
    .toBe(true);
  if (isPhoneLayout(page)) {
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    const change = nextCard.getByRole('button', { name: 'Change' });
    await expect
      .poll(() =>
        change.evaluate((button) => {
          const text = button.previousElementSibling;
          return (
            text !== null &&
            text.getBoundingClientRect().right <=
              button.getBoundingClientRect().left
          );
        }),
      )
      .toBe(true);
  }
  await noHorizontalScroll(page);
  await screenshot(page, 'clarity-missions-space');
  const { plan } = await showCopiedMissionPlan(space, 'clarity');
  await plan
    .getByRole('button', { name: `Open linked Task — ${first.key}` })
    .click();
  await expect(space.getByRole('tab', { name: 'Tasks' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(
    missions.getByRole('heading', { name: first.title }),
  ).toBeVisible();

  await page.reload();
  await projectRow(page, certification).click();
  const { activities } = await showCopiedMissionPlan(space, 'clarity');
  await expect(activities).toHaveCount(13);
  await space.getByRole('button', { name: 'Back to Projects' }).click();

  // A preparatory Project: owner, start declaration, hold and resume.
  await projectRow(page, diagnosis).click();
  const prepared = page.getByRole('article', { name: diagnosis });

  // The next action and its history, before the lifecycle moves on.
  await prepared.getByRole('button', { name: 'Change' }).click();
  const next = page.getByRole('dialog', { name: 'Project next action' });
  const editor = next.getByRole('textbox', { name: 'Next action' });
  await expect(editor).toBeEnabled();
  await editor.fill('Send the questionnaire to the Client');
  await next.getByRole('button', { name: 'Save next action' }).click();
  await expect(next.getByText('Next action saved.')).toBeVisible();
  await expect(
    next.getByRole('region', { name: 'Next action history' }),
  ).toContainText('Send the questionnaire to the Client');
  await next.getByRole('button', { name: 'Close' }).click();
  await expect(
    prepared
      .getByRole('group', { name: 'Project next action' })
      .getByText('Send the questionnaire to the Client'),
  ).toBeVisible();

  // The owner, then the start declaration with an exception, hold and resume.
  await prepared.getByRole('button', { name: 'Owner' }).click();
  const owner = page.getByRole('dialog', { name: 'Project owner' });
  await owner.getByRole('button', { name: 'Change' }).click();
  await selectOption(
    owner.getByRole('combobox', { name: 'Choose the responsible member' }),
    { label: ana.displayLabel },
  );
  await owner.getByRole('button', { name: 'Save' }).click();
  await expect(owner.getByText('Responsible member saved.')).toBeVisible();
  await owner.getByRole('button', { name: 'Close' }).click();
  await expect(prepared.getByText(`Owner: ${ana.displayLabel}`)).toBeVisible();

  await prepared.getByRole('button', { name: 'Lifecycle' }).click();
  const lifecycle = page.getByRole('dialog', { name: 'Project lifecycle' });
  await expect(lifecycle.getByText(diagnosis, { exact: true })).toBeVisible();
  await lifecycle.getByRole('button', { name: 'Activate Project' }).click();
  const items = lifecycle.getByRole('group').filter({
    has: page.getByRole('radio', { name: 'Present' }),
  });
  await expect(items).toHaveCount(7);
  const activate = lifecycle.getByRole('button', {
    name: 'Activate',
    exact: true,
  });
  const cancel = lifecycle.getByRole('button', { name: 'Cancel', exact: true });
  if (isPhoneLayout(page)) {
    await expect(items.first()).toBeInViewport({ ratio: 1 });
    await expect(activate).toBeInViewport({ ratio: 1 });
    await expect(cancel).toBeInViewport({ ratio: 1 });
  }
  for (let index = 0; index < 7; index += 1)
    await items
      .nth(index)
      .getByText(index === 3 ? 'Missing' : 'Present', { exact: true })
      .click();
  await lifecycle
    .getByLabel('Start exception reason')
    .fill('Initial documents arrive next week.');
  await selectOption(
    lifecycle.getByRole('combobox', { name: 'To be completed by' }),
    { label: ion.displayLabel },
  );
  await lifecycle.getByLabel('Completion deadline').fill('2026-12-05');
  if (isPhoneLayout(page)) {
    await expect(activate).toBeInViewport({ ratio: 1 });
    await expect(cancel).toBeInViewport({ ratio: 1 });
  }
  await screenshot(page, 'clarity-missions-activation');
  await activate.click();
  await expect(lifecycle.getByText('Project lifecycle updated.')).toBeVisible();
  await lifecycle.getByRole('button', { name: 'Put on hold' }).click();
  await lifecycle
    .getByLabel('Hold reason')
    .fill('The Client postpones the visits.');
  const hold = lifecycle.getByRole('button', { name: 'Put Project on hold' });
  await expect(lifecycle.getByLabel('Hold reason')).toBeInViewport({
    ratio: 1,
  });
  await expect(hold).toBeInViewport({ ratio: 1 });
  await expect(cancel).toBeInViewport({ ratio: 1 });
  await screenshot(page, 'clarity-missions-hold');
  await hold.click();
  await expect(prepared.locator('header').getByText('On hold')).toBeVisible();
  await lifecycle.getByRole('button', { name: 'Resume Project' }).click();
  await lifecycle.getByRole('button', { name: 'Confirm resumption' }).click();
  await expect(
    lifecycle.getByRole('button', { name: 'Put on hold' }),
  ).toBeVisible();
  await lifecycle.getByRole('button', { name: 'Close' }).click();
  await expect(prepared.locator('header').getByText('Active')).toBeVisible();
  await noHorizontalScroll(page);
  await screenshot(page, 'clarity-missions-prepared');

  // Navigate to the Client dossier.
  await prepared.getByRole('button', { name: 'Open Client dossier' }).click();
  await expect(page).toHaveURL(/#clients$/u);
  const dossier = page.getByRole('region', { name: valea.displayName });
  await expect(dossier.getByText('No additional legal entity')).toBeVisible();
  const overview = dossier.getByRole('region', { name: 'Client missions' });
  await expect(
    overview.getByRole('heading', { name: diagnosis }),
  ).toBeVisible();
  await expect(overview.getByRole('listitem')).toHaveCount(1);
  await expect(overview.getByText(ana.displayLabel)).toBeVisible();
  await noHorizontalScroll(page);
  await screenshot(page, 'clarity-missions-dossier');
  const diagnosisPath = `/projects/${missionsSeededProjects.diagnosis}`;
  expect(api.writes).toEqual([
    'POST /projects/from-template',
    `POST ${diagnosisPath}/next-action`,
    `PUT ${diagnosisPath}/responsible`,
    `POST ${diagnosisPath}/lifecycle-transitions`,
    `POST ${diagnosisPath}/lifecycle-transitions`,
    `POST ${diagnosisPath}/lifecycle-transitions`,
  ]);
});
