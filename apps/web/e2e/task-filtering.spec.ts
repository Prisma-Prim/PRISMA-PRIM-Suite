import { expectSelectAppearance } from './select-appearance';
import { expectValue, openSelect, selectOption } from './select-option';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  actorContextFixture,
  preparatoryLifecycle,
  operationalHomeFixture,
  unassignedResponsibility,
} from './actor-context.fixture';
import type { TaskView } from '../src/project/task-response';
import { companyGrants } from '../src/access/company-grants.test-fixture';
import { clarityComponentMessages } from '../src/clarity/components/clarity-components.copy';
import { resolveMessage } from '../src/localization/messages';
import {
  changeTaskLanguage,
  closeTaskPanel,
  openProjectTask,
  openTaskApp,
  projectTasks,
  taskDetail,
  taskInterfaces,
  taskTitleInput,
  type TaskInterface,
} from './task-interface';

const company = { id: 'filter-company', displayName: 'PRISMA-PRIM' };
const client = {
  id: 'filter-client',
  displayName: 'Synthetic Client',
  relatedToActiveCompany: true,
};
const project = {
  id: 'filter-project',
  companyId: company.id,
  clientAccountId: client.id,
  clientDisplayName: client.displayName,
  title: 'Filtering preparation',
  status: 'preparatory',
  createdAt: '2026-09-19T00:00:00.000Z',
};
const attribution = {
  internalUserId: actorContextFixture.internalUserId,
  workspaceMembershipId: actorContextFixture.workspaceMembershipId,
  displayName: actorContextFixture.displayName,
};
const anaPop = {
  workspaceMembershipId: 'filter-membership-ana',
  displayLabel: 'Ana Pop',
};
const ionRadu = {
  workspaceMembershipId: 'filter-membership-ion',
  displayLabel: 'Ion Radu',
};

/**
 * Each interface draws keyboard focus and the primary action in its own
 * palette. Finding: Clarity's Project Task filters still draw the current
 * interface's focus ring; its Task panel form draws Clarity's accent.
 */
const palette = {
  current: {
    filterFocus: 'rgb(75, 54, 181)',
    formFocus: 'rgb(75, 54, 181)',
    action: 'rgb(100, 81, 232)',
  },
  clarity: {
    filterFocus: 'rgb(75, 54, 181)',
    formFocus: 'rgb(107, 78, 255)',
    action: 'rgb(107, 78, 255)',
  },
} as const satisfies Record<
  TaskInterface,
  { filterFocus: string; formFocus: string; action: string }
>;

async function openFilteringProject(
  page: Page,
  appInterface: TaskInterface,
  narrow: boolean,
) {
  const clarity = appInterface === 'clarity';
  await openTaskApp(page, appInterface, '/#projects');
  if (narrow && !clarity)
    await page.getByRole('button', { name: 'Open navigation' }).click();
  await selectOption(
    page.getByLabel('Active Company', { exact: true }),
    company.id,
  );
  if (narrow && !clarity)
    await page.getByRole('button', { name: 'Close navigation' }).click();
  await openTaskApp(page, appInterface, '/#projects');
  await page
    .getByRole('button', {
      name: `${project.title} Client: ${client.displayName}`,
      exact: true,
    })
    .click();
}

for (const appInterface of taskInterfaces) {
  const clarity = appInterface === 'clarity';
  const suffix = clarity ? ' [Clarity]' : '';
  test(`finds loaded Tasks locally and keeps detail state through authoritative status refreshes${suffix}`, async ({
    page,
  }, testInfo) => {
    const tasks = taskFixtures();
    let listReads = 0;
    await interceptApplication(page, tasks, () => {
      listReads += 1;
    });

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openFilteringProject(
      page,
      appInterface,
      testInfo.project.name === 'narrow',
    );

    const region = projectTasks(page);
    // Clarity opens a chosen Task in a modal side panel inside the region.
    const detail = taskDetail(region, appInterface);
    const navigation = region.getByRole('navigation', { name: 'Tasks' });
    // Filter controls live beside the list, so listed rows are read through the list items.
    const listed = navigation.getByRole('listitem').getByRole('button');
    const search = navigation.getByLabel('Search Tasks');
    const status = navigation.getByLabel('Task status');
    const { filterFocus, formFocus, action } = palette[appInterface];
    await expectValue(status, 'all');
    // Finding: the Project's Task filters keep the shared 3 px focus ring in
    // Clarity, where other Clarity fields draw 2 px.
    await expectSelectAppearance(status, '3px');
    await expect(listed).toHaveText([
      'Collect preparation notes',
      'Archive preparation evidence',
      'Review archive notes',
    ]);
    expect(listReads).toBe(1);

    const responsible = navigation.getByLabel('Task responsible member');
    await expectValue(responsible, 'all');
    // The eligible-member query answers with no member, so these options come from the loaded rows.
    const responsibleChoices = await openSelect(responsible);
    await expect(responsibleChoices.getByRole('option')).toHaveText([
      'All',
      'Unassigned',
      'Ana Pop',
      'Ion Radu',
    ]);
    await responsible.press('Escape');
    await selectOption(responsible, { label: 'Unassigned' });
    await expect(listed).toHaveText(['Review archive notes']);
    await selectOption(responsible, { label: 'Ana Pop' });
    await expect(listed).toHaveText(['Collect preparation notes']);
    await selectOption(status, 'done');
    await expect(
      navigation.getByText('No Tasks match the current filters.'),
    ).toBeVisible();
    await selectOption(status, 'all');
    await search.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(responsible).toBeFocused();
    expect(
      await responsible.evaluate(
        (element) => getComputedStyle(element).outlineStyle,
      ),
    ).toBe('solid');
    expect(
      await responsible.evaluate(
        (element) => getComputedStyle(element).outlineColor,
      ),
    ).toBe(filterFocus);
    await selectOption(responsible, { label: 'All' });
    expect(listReads).toBe(1);

    const dates = navigation.getByLabel('Task date filter');
    const dateChoices = await openSelect(dates);
    await expect(dateChoices.getByRole('option')).toHaveText([
      'All dates',
      'Without a date',
      'Date range',
    ]);
    await dates.press('Escape');
    await selectOption(dates, { label: 'Without a date' });
    await expect(listed).toHaveText(['Review archive notes']);
    // A Date range never keeps an undated Task, even while both bounds stay open.
    await selectOption(dates, { label: 'Date range' });
    await expect(listed).toHaveText([
      'Collect preparation notes',
      'Archive preparation evidence',
    ]);
    const from = navigation.getByLabel('Task date from');
    const through = navigation.getByLabel('Task date through');
    await from.fill('2026-10-05');
    await through.fill('2026-10-31');
    await expect(listed).toHaveText(['Collect preparation notes']);
    await through.fill('2026-09-30');
    await expect(navigation.getByRole('alert')).toHaveText(
      'Enter calendar dates with the from date on or before the through date. No date filter is applied until then.',
    );
    await expect(listed).toHaveText([
      'Collect preparation notes',
      'Archive preparation evidence',
      'Review archive notes',
    ]);
    // A real calendar control answers 30 February by clearing its value and reporting bad input, which
    // must not read as the open bound that would apply the remaining through date on its own.
    await from.fill('');
    await through.fill('2026-10-31');
    await expect(listed).toHaveText(['Collect preparation notes']);
    await from.focus();
    await from.pressSequentially('02302026');
    // The control keeps the entry visible while refusing to produce a date.
    expect(
      await from.evaluate(
        (element) =>
          element instanceof HTMLInputElement &&
          element.value === '' &&
          element.validity.badInput,
      ),
    ).toBe(true);
    // Tab walks the control's own month, day and year fields, so the reader is moved to another control
    // and focus is proved to have left the rejected entry.
    await expect(from).toBeFocused();
    await search.focus();
    await expect(search).toBeFocused();
    await expect(from).not.toBeFocused();
    await expect(navigation.getByRole('alert')).toHaveText(
      'Enter calendar dates with the from date on or before the through date. No date filter is applied until then.',
    );
    await expect(listed).toHaveText([
      'Collect preparation notes',
      'Archive preparation evidence',
      'Review archive notes',
    ]);
    await from.fill('2026-10-01');
    await expect(navigation.getByRole('alert')).toHaveCount(0);
    await expect(listed).toHaveText(['Collect preparation notes']);
    await from.fill('');

    await dates.focus();
    await page.keyboard.press('Tab');
    await expect(from).toBeFocused();
    expect(
      await from.evaluate((element) => getComputedStyle(element).outlineStyle),
    ).toBe('solid');
    expect(
      await from.evaluate((element) => getComputedStyle(element).outlineColor),
    ).toBe(filterFocus);
    await navigation.getByRole('button', { name: 'Reset date filter' }).click();
    await expectValue(dates, 'all');
    await expect(navigation.getByLabel('Task date from')).toHaveCount(0);
    await expect(navigation.getByRole('alert')).toHaveCount(0);
    await expect(listed).toHaveText([
      'Collect preparation notes',
      'Archive preparation evidence',
      'Review archive notes',
    ]);
    expect(listReads).toBe(1);

    await search.focus();
    await expect(search).toBeFocused();
    expect(
      await search.evaluate(
        (element) => getComputedStyle(element).outlineStyle,
      ),
    ).toBe('solid');
    expect(
      await search.evaluate(
        (element) => getComputedStyle(element).outlineColor,
      ),
      await search.evaluate((element) =>
        JSON.stringify({
          focusVisible: element.matches(':focus-visible'),
          focus: element.matches(':focus'),
        }),
      ),
    ).toBe(filterFocus);
    await search.fill('EVIDENCE');
    await expect(listed).toHaveText(['Archive preparation evidence']);
    await selectOption(status, 'todo');
    await expect(
      navigation.getByText('No Tasks match the current filters.'),
    ).toBeVisible();
    await expect(
      navigation.getByText('No manual Tasks for this Project yet.'),
    ).toHaveCount(0);
    expect(listReads).toBe(1);

    await selectOption(status, 'done');
    await openProjectTask(region, appInterface, 'Archive preparation evidence');
    const archiveHeading = detail.getByRole('heading', {
      name: 'Archive preparation evidence',
    });
    await expect(archiveHeading).toBeVisible();
    // Finding: Clarity's Task panel is modal, so the filters behind it are
    // changed after closing it; the closed panel stays mounted, hidden, with
    // the Task and draft it showed.
    const keptPanel = region.locator('.clarity-side-panel');
    const expectKeptTask = (name: string) =>
      clarity
        ? expect(keptPanel.locator('h2')).toHaveText(name)
        : expect(
            detail.getByRole('heading', { name, exact: true }),
          ).toBeVisible();
    await closeTaskPanel(detail, appInterface);
    await selectOption(status, 'todo');
    await expect(
      navigation.getByText('No Tasks match the current filters.'),
    ).toBeVisible();
    await expectKeptTask('Archive preparation evidence');

    await search.fill('');
    await openProjectTask(region, appInterface, 'Collect preparation notes');
    const title = await taskTitleInput(detail, appInterface);
    const keptTitle = clarity
      ? keptPanel.getByLabel('Task title', { exact: true })
      : title;
    const taskForm = detail.locator('form');
    const taskAssignee = taskForm.getByLabel('Responsible member');
    const taskPriority = taskForm.getByLabel('Priority');
    const saveTask = taskForm.getByRole('button', {
      name: 'Save Task',
      exact: true,
    });
    await expect(taskAssignee).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    );
    await expect(taskPriority).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    );
    await expect(saveTask).toHaveCSS('background-color', action);
    await expect(saveTask).toHaveCSS('color', 'rgb(255, 255, 255)');
    await title.focus();
    await page.keyboard.press('Tab');
    await expect(
      taskForm.getByLabel('Task instructions (optional)'),
    ).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(
      taskForm.getByRole('button', { name: 'Clear instructions', exact: true }),
    ).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(taskAssignee).toBeFocused();
    expect(
      await taskAssignee.evaluate(
        (element) => getComputedStyle(element).outlineStyle,
      ),
    ).toBe('solid');
    expect(
      await taskAssignee.evaluate(
        (element) => getComputedStyle(element).outlineColor,
      ),
    ).toBe(formFocus);
    // A narrow Clarity mission form sizes its controls to Clarity's 44 px
    // touch target (mission-work.css).
    const formHeight =
      clarity && testInfo.project.name === 'narrow' ? '44px' : undefined;
    await expectSelectAppearance(taskAssignee, undefined, formHeight);
    await expectSelectAppearance(taskPriority, undefined, formHeight);
    await title.fill('Unsaved preparation title');
    const collectHeading = detail.getByRole('heading', {
      name: 'Collect preparation notes',
    });
    await closeTaskPanel(detail, appInterface);
    await search.fill('review archive');
    await expect(
      navigation.getByRole('button', { name: 'Collect preparation notes' }),
    ).toHaveCount(0);
    await expectKeptTask('Collect preparation notes');
    await expectValue(keptTitle, 'Unsaved preparation title');
    const readsBeforeTabs = listReads;
    await page
      .getByRole('tab', { name: 'Working Documents', exact: true })
      .click();
    await expect(
      page.getByRole('tabpanel', { name: 'Working Documents' }),
    ).toBeVisible();
    await page.getByRole('tab', { name: 'Tasks', exact: true }).click();
    await expect(page.getByRole('tabpanel', { name: 'Tasks' })).toBeVisible();
    await expectValue(search, 'review archive');
    await expectValue(status, 'todo');
    await expectValue(keptTitle, 'Unsaved preparation title');
    expect(listReads).toBe(readsBeforeTabs);

    await search.fill('');
    if (clarity) {
      // Opened again, the panel shows the draft the closed panel kept.
      await openProjectTask(region, appInterface, 'Collect preparation notes');
      await expect(collectHeading).toBeVisible();
      await expectValue(title, 'Unsaved preparation title');
    }
    await title.fill('Collect preparation notes');
    const readsBeforeComplete = listReads;
    await detail.getByRole('button', { name: 'Mark done' }).click();
    await expect(
      navigation.getByRole('button', { name: 'Collect preparation notes' }),
    ).toHaveCount(0);
    await expect(collectHeading).toBeVisible();
    await expect(
      detail.getByRole('button', { name: 'Reopen Task' }),
    ).toBeVisible();
    expect(listReads).toBe(readsBeforeComplete + 1);

    const readsBeforeReopen = listReads;
    await detail.getByRole('button', { name: 'Reopen Task' }).click();
    await expect(
      navigation.getByRole('button', { name: 'Collect preparation notes' }),
    ).toBeVisible();
    await expect(
      detail.getByRole('button', { name: 'Mark done' }),
    ).toBeVisible();
    expect(listReads).toBe(readsBeforeReopen + 1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath(
        `task-filtering-${clarity ? 'clarity' : 'prisme'}-${testInfo.project.name}.png`,
      ),
      fullPage: true,
    });
  });

  test(`finds a literal Romanian Task with plain spelling and preserves its draft and query through four interface languages${suffix}`, async ({
    page,
  }, testInfo) => {
    const narrow = testInfo.project.name === 'narrow';
    const title = 'Pregătire Ștefan — Țară';
    const draft = 'Ciornă literală — Черновик';
    const rows = taskFixtures().map((task, index) =>
      index === 0 ? { ...task, title } : task,
    );
    const requests: string[] = [];
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith('/api/'))
        requests.push(`${request.method()} ${path}`);
    });
    await interceptApplication(page, rows, () => {});
    await openFilteringProject(page, appInterface, narrow);
    const tasks = page.locator('.project-tasks').filter({ visible: true });
    const detail = taskDetail(tasks, appInterface);
    const navigation = tasks.getByRole('navigation', {
      name: 'Tasks',
      exact: true,
    });
    await expect(
      navigation.getByRole('button', { name: title, exact: true }),
    ).toBeVisible();
    await tasks
      .getByRole('searchbox', { name: 'Search Tasks', exact: true })
      .fill(' STEFAN ');
    await expect(
      navigation.getByRole('listitem').getByRole('button'),
    ).toHaveText([title]);
    await openProjectTask(tasks, appInterface, title);
    await taskTitleInput(detail, appInterface);
    await expect(
      detail.getByRole('button', { name: 'Save Task', exact: true }),
    ).toBeEnabled();
    await detail
      .getByRole('textbox', { name: 'Task title', exact: true })
      .fill(draft);
    let before = requests.length;

    for (const language of [
      {
        code: 'ro',
        name: 'Română',
        search: 'Căutați Sarcini',
        titleLabel: 'Titlul Sarcinii',
      },
      {
        code: 'ru',
        name: 'Русский',
        search: 'Поиск Задач',
        titleLabel: 'Название Задачи',
      },
      {
        code: 'fr',
        name: 'Français',
        search: 'Rechercher des Tâches',
        titleLabel: 'Titre de la Tâche',
      },
      {
        code: 'en',
        name: 'English',
        search: 'Search Tasks',
        titleLabel: 'Task title',
      },
    ] as const) {
      if (clarity)
        await changeTaskLanguage(page, appInterface, narrow, language.name);
      else await selectOption(page.locator('#interface-locale'), language.code);
      const search = tasks.getByRole('searchbox', {
        name: language.search,
        exact: true,
      });
      await expect(search).toHaveValue(' STEFAN ');
      await expect(
        tasks.getByRole('button', { name: title, exact: true }),
      ).toBeVisible();
      await expect(
        detail.getByRole('heading', { name: title, exact: true }),
      ).toBeVisible();
      await expect(
        detail.getByRole('textbox', { name: language.titleLabel, exact: true }),
      ).toHaveValue(draft);
      expect(requests).toHaveLength(before);
      // The search sits behind Clarity's modal panel, which closes first and
      // opens again on the same Task with its draft.
      await closeTaskPanel(
        detail,
        appInterface,
        resolveMessage(clarityComponentMessages, language.code, 'close'),
      );
      await search.focus();
      await search.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await expect(search).toBeFocused();
      const focus = await search.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          visible:
            element.matches(':focus-visible') &&
            style.outlineStyle !== 'none' &&
            parseFloat(style.outlineWidth) > 0,
          state: JSON.stringify({
            focused: document.activeElement === element,
            focusVisible: element.matches(':focus-visible'),
            outline: `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`,
          }),
        };
      });
      expect(focus.visible, focus.state).toBe(true);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      if (clarity) {
        // The Tasks navigation is named in the current language.
        await tasks
          .getByRole('listitem')
          .getByRole('button', { name: title, exact: true })
          .click();
        await expect(
          detail.getByRole('textbox', {
            name: language.titleLabel,
            exact: true,
          }),
        ).toHaveValue(draft);
        // Opening the row reads its Task again; the next switch reads nothing.
        before = requests.length;
      }
      await tasks.screenshot({
        path: testInfo.outputPath(
          `task-romanian-${clarity ? 'clarity-' : ''}${language.code}-${testInfo.project.name}.png`,
        ),
      });
    }
    expect(
      requests.filter((request) => /^(POST|PATCH|PUT|DELETE) /u.test(request)),
    ).toEqual([]);
  });
}

function taskFixtures(): TaskView[] {
  const base: TaskView = {
    description: null,
    id: 'collect-task',
    companyId: company.id,
    projectId: project.id,
    clientAccountId: client.id,
    title: 'Collect preparation notes',
    assignee: null,
    dueDate: null,
    priority: 'normal',
    status: 'todo',
    completion: null,
    version: 1,
    createdAt: project.createdAt,
    updatedAt: project.createdAt,
    createdBy: attribution,
  };
  return [
    { ...base, assignee: anaPop, dueDate: '2026-10-05' },
    {
      ...base,
      id: 'archive-task',
      title: 'Archive preparation evidence',
      status: 'done',
      completion: { actor: attribution, occurredAt: project.createdAt },
      assignee: ionRadu,
      dueDate: '2026-11-20',
    },
    { ...base, id: 'review-task', title: 'Review archive notes' },
  ];
}

async function interceptApplication(
  page: Page,
  tasks: TaskView[],
  onListRead: () => void,
) {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/access/current-actor')
      return route.fulfill({
        json: {
          ...actorContextFixture,
          workspacePermissions: ['company.manage', 'client.manage'],
          ...(request.headers()['x-company-context-id']
            ? {
                activeCompany: {
                  ...company,

                  grants: companyGrants(
                    {
                      bundle: 'company_task_manager',
                      version: 'v1',
                      assignmentId: 'task-filter-grant',
                    },
                    {
                      bundle: 'company_project_access',
                      version: 'v1',
                      assignmentId: 'project-grant',
                    },
                  ),
                },
              }
            : {}),
        },
      });
    if (path === '/api/companies') return route.fulfill({ json: [company] });
    if (path === '/api/operational-home')
      return route.fulfill({
        json: operationalHomeFixture(company.id, {
          active_clients: 1,
          open_projects: 1,
          overdue_tasks: 0,
        }),
      });
    if (path === '/api/clients') return route.fulfill({ json: [client] });
    if (path === '/api/activity-log')
      return route.fulfill({ json: { events: [] } });
    if (path === '/api/projects') return route.fulfill({ json: [project] });
    if (path === `/api/projects/${project.id}`)
      return route.fulfill({ json: project });
    if (path === `/api/projects/${project.id}/eligible-task-assignees`)
      return route.fulfill({ json: { members: [] } });
    if (path === `/api/projects/${project.id}/responsible`)
      return route.fulfill({ json: unassignedResponsibility });
    if (path === `/api/projects/${project.id}/lifecycle`)
      return route.fulfill({ json: preparatoryLifecycle });
    if (path === `/api/projects/${project.id}/tasks`) {
      onListRead();
      return route.fulfill({ json: { mutable: true, tasks } });
    }
    if (path === `/api/projects/${project.id}/documents`)
      return route.fulfill({ json: { mutable: true, documents: [] } });
    if (path === '/api/documents') return route.fulfill({ json: [] });
    if (path.endsWith('/history'))
      return route.fulfill({ json: { events: [] } });
    const taskId = path.split('/')[3];
    const taskIndex = tasks.findIndex((task) => task.id === taskId);
    const task = tasks[taskIndex];
    if (!task) return route.fulfill({ status: 404 });
    if (request.method() === 'POST') {
      const done = path.endsWith('/complete');
      const reopened = path.endsWith('/reopen');
      if (!done && !reopened) return route.fulfill({ status: 405 });
      const updated: TaskView = done
        ? {
            ...task,
            status: 'done',
            completion: {
              actor: attribution,
              occurredAt: project.createdAt,
            },
            version: task.version + 1,
          }
        : {
            ...task,
            status: 'todo',
            completion: null,
            version: task.version + 1,
          };
      tasks[taskIndex] = updated;
      return route.fulfill({ json: updated });
    }
    return route.fulfill({ json: { mutable: true, task } });
  });
}
