import { expect, type Locator, type Page } from '@playwright/test';
import { openClarity, openClarityEntry } from './clarity.fixture';
import { selectOption } from './select-option';

export const taskInterfaces = ['current', 'clarity'] as const;
export type TaskInterface = (typeof taskInterfaces)[number];

const taskViews = [
  'My Tasks',
  'Unassigned Tasks',
  'Blocked Tasks',
  'Team Tasks',
  'Internal Tasks',
];

export async function openTaskApp(
  page: Page,
  appInterface: TaskInterface,
  path = '/',
) {
  if (appInterface === 'clarity') await openClarity(page, path);
  else await page.goto(path);
}

export async function taskMenu(
  page: Page,
  appInterface: TaskInterface,
  narrow: boolean,
  open: boolean,
) {
  if (appInterface !== 'current' || !narrow) return;
  const toggle = page.locator('.production-menu-button');
  if (((await toggle.getAttribute('aria-expanded')) === 'true') !== open)
    await toggle.click();
}

/** Opens the same destination through each interface's menus. */
export async function navigateTaskApp(
  page: Page,
  appInterface: TaskInterface,
  narrow: boolean,
  name: string,
) {
  if (appInterface === 'clarity') {
    if (taskViews.includes(name)) {
      const views = page.getByRole('navigation', { name: 'Tasks views' });
      if (!(await views.isVisible())) await openClarityEntry(page, 'Tasks');
      await views.getByRole('link', { name, exact: true }).click();
    } else {
      await openClarityEntry(
        page,
        name === 'Projects'
          ? 'Missions and audits'
          : name === 'Working Documents'
            ? 'Documents'
            : name,
      );
    }
    return;
  }
  await taskMenu(page, appInterface, narrow, true);
  await page
    .getByRole('navigation', { name: 'Primary navigation' })
    .getByRole('link', { name, exact: true })
    .click();
}

export async function changeTaskLanguage(
  page: Page,
  appInterface: TaskInterface,
  narrow: boolean,
  name: string,
) {
  if (appInterface === 'clarity') {
    // Located by class: an earlier switch translated the trigger's name.
    if (!(await page.locator('#clarity-user-menu').isVisible()))
      await page.locator('.clarity-avatar-button').click();
    const radio = page.getByRole('radio', { name, exact: true });
    await radio.focus();
    await radio.press('Space');
    await expect(radio).toBeFocused();
    await expect(radio).toBeChecked();
    await radio.press('Escape');
    return;
  }
  await taskMenu(page, appInterface, narrow, true);
  const picker = page
    .locator('.interface-locale-control')
    .getByRole('combobox');
  await selectOption(picker, { label: name });
  await expect(picker).toBeFocused();
  await taskMenu(page, appInterface, narrow, false);
}

/** The phone layout folds Task criteria in Clarity; wide layouts never do. */
export async function showTaskCriteria(view: Locator) {
  const toggle = view.locator('.clarity-task-filters-toggle');
  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute('aria-expanded')) === 'false'
  )
    await toggle.click();
}

export function projectTasks(page: Page) {
  return page.getByRole('region', { name: 'Tasks', exact: true });
}

export function taskDetail(tasks: Locator, appInterface: TaskInterface) {
  return appInterface === 'clarity' ? tasks.getByRole('dialog') : tasks;
}

export async function showTaskPart(
  tasks: Locator,
  appInterface: TaskInterface,
  name: 'Task' | 'Result' | 'History' | 'Project',
) {
  const detail = taskDetail(tasks, appInterface);
  if (appInterface === 'clarity')
    await detail.getByRole('tab', { name, exact: true }).click();
  return detail;
}

export async function closeTaskPanel(
  detail: Locator,
  appInterface: TaskInterface,
  name = 'Close',
) {
  if (appInterface === 'clarity')
    await detail.getByRole('button', { name, exact: true }).click();
}

export async function openProjectTask(
  tasks: Locator,
  appInterface: TaskInterface,
  title: string,
) {
  await tasks
    .getByRole('navigation', { name: 'Tasks', exact: true })
    .getByRole('button', { name: title, exact: true })
    .click();
  return taskDetail(tasks, appInterface);
}

export async function taskTitleInput(
  detail: Locator,
  appInterface: TaskInterface,
) {
  const title = detail.getByRole('textbox', {
    name: 'Task title',
    exact: true,
  });
  if (appInterface === 'clarity') {
    await expect(
      detail.getByRole('group', { name: 'Task actions' }),
    ).toBeVisible();
    if (!(await title.isVisible()))
      await detail
        .getByRole('button', { name: 'Edit the Task', exact: true })
        .click();
  }
  return title;
}

export function internalTaskPanel(view: Locator, appInterface: TaskInterface) {
  return appInterface === 'clarity' ? view.getByRole('dialog') : view;
}

export function readyTaskApp(page: Page, appInterface: TaskInterface) {
  return expect(
    page.getByRole('heading', {
      name: appInterface === 'clarity' ? 'Today' : 'Hello, Ada Ionescu.',
      exact: true,
    }),
  ).toBeVisible();
}
