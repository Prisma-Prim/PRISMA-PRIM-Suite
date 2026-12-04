import { expect, type Locator, type Page } from '@playwright/test';
import { openClarity, openClarityEntry } from './clarity.fixture';

export const taskInterfaces = ['clarity'] as const;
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
  await openClarity(page, path);
}

/** Opens the same destination through each interface's menus. */
export async function navigateTaskApp(
  page: Page,
  appInterface: TaskInterface,
  narrow: boolean,
  name: string,
) {
  if (taskViews.includes(name)) {
    const views = page.getByRole('navigation', { name: 'Tasks views' });
    if (!(await views.isVisible())) await openClarityEntry(page, 'Tasks');
    const link = views.getByRole('link', { name, exact: true });
    const view = page.getByRole('region', { name, exact: true });
    // With only one permitted view, the Tasks entry opens it directly.
    await expect(link.or(view).first()).toBeVisible();
    if (await link.isVisible()) await link.click();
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

export async function changeTaskLanguage(
  page: Page,
  appInterface: TaskInterface,
  narrow: boolean,
  name: string,
) {
  // Located by class: an earlier switch translated the trigger's name.
  if (!(await page.locator('#clarity-user-menu').isVisible())) {
    // Exercise the existing preference even while a review overlay is locked.
    await page.locator('.clarity-avatar-button').press('Enter');
  }
  const radio = page.getByRole('radio', { name, exact: true });
  await radio.focus();
  await radio.press('Space');
  await expect(radio).toBeFocused();
  await expect(radio).toBeChecked();
  await radio.press('Escape');
  return;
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

export async function showMissionPart(
  projects: Locator,
  appInterface: TaskInterface,
  name: 'Current work' | 'Results review' | 'Plan' | 'Tasks',
) {
  await projects.getByRole('tab', { name, exact: true }).click();
  return projects.getByRole('tabpanel', { name, exact: true });
}

export async function showCopiedMissionPlan(
  projects: Locator,
  appInterface: TaskInterface,
) {
  const part = await showMissionPart(projects, appInterface, 'Plan');
  const plan = part.getByRole('region', {
    name: /^Plan copied from .+ — version \d+$/u,
    exact: true,
  });
  const activities = plan.locator('tbody tr');
  return { plan, activities };
}

export async function openMissionReviewForm(region: Locator) {
  await region
    .getByText('Activities and results to review', { exact: true })
    .click();
  await region
    .getByRole('button', { name: 'Add a results review', exact: true })
    .click();
  // The dialog title changes with the language while the same form stays open.
  return region.getByRole('dialog');
}

/** A linked Task opened from another view is selected inline in its Project. */
export function linkedProjectTask(tasks: Locator) {
  return tasks.locator('.task-panel');
}

export function taskDetail(tasks: Locator) {
  return tasks.getByRole('dialog');
}

export async function showTaskPart(
  tasks: Locator,
  appInterface: TaskInterface,
  name: 'Task' | 'Result' | 'History' | 'Project',
) {
  const detail = taskDetail(tasks);
  await detail.getByRole('tab', { name, exact: true }).click();
  return detail;
}

export async function closeTaskPanel(
  detail: Locator,
  appInterface: TaskInterface,
  name = 'Close',
) {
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
  return taskDetail(tasks);
}

export async function taskTitleInput(detail: Locator) {
  const title = detail.getByRole('textbox', {
    name: 'Task title',
    exact: true,
  });
  await expect(
    detail.getByRole('group', { name: 'Task actions' }),
  ).toBeVisible();
  if (!(await title.isVisible()))
    await detail
      .getByRole('button', { name: 'Edit the Task', exact: true })
      .click();
  return title;
}

export function internalTaskPanel(view: Locator) {
  return view.getByRole('dialog');
}

export function readyTaskApp(page: Page) {
  return expect(
    page.getByRole('heading', {
      name: 'Today',
      exact: true,
    }),
  ).toBeVisible();
}
