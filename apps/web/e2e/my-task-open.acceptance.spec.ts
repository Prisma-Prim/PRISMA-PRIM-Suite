import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { expectValue, selectOption } from './select-option';
import {
  closeTaskPanel,
  navigateTaskApp,
  openProjectTask,
  openTaskApp,
  projectTasks,
  taskInterfaces,
  taskMenu,
  taskTitleInput,
} from './task-interface';

const api = 'http://127.0.0.1:4174/api';
const owner = {
  'x-test-external-provider': 'local-demo',
  'x-test-external-subject': 'workspace-owner',
  'x-test-display-name': 'Workspace Owner',
  'x-test-email': 'owner@example.test',
};
const member = {
  ...owner,
  'x-test-external-subject': 'local-demonstration-user',
  'x-test-display-name': 'Ada Ionescu',
  'x-test-email': 'ada@example.test',
};

function responseId(value: unknown) {
  if (
    !value ||
    typeof value !== 'object' ||
    !('id' in value) ||
    typeof value.id !== 'string'
  )
    throw new Error('Expected a public record ID.');
  return value.id;
}

for (const appInterface of taskInterfaces) {
  test(`${appInterface}: opens the exact assigned Task in its Project and retains another Project's draft`, async ({
    page,
  }, info) => {
    const narrow = info.project.name.endsWith('narrow');
    const suffix = `${appInterface} ${narrow ? 'narrow' : 'desktop'}`;
    const membershipId = process.env.ACCEPTANCE_PRIMARY_MEMBERSHIP_ID;
    if (!membershipId) throw new Error('Missing acceptance member.');
    async function post(
      path: string,
      data: unknown,
      headers: Record<string, string>,
    ) {
      const response = await page.request.post(api + path, {
        headers: { ...headers, 'idempotency-key': randomUUID() },
        data,
      });
      expect(response.status(), path).toBe(201);
      return responseId(await response.json());
    }
    const companyId = await post(
      '/companies',
      { displayName: `Task navigation DEMO ${suffix}` },
      owner,
    );
    for (const bundle of [
      'context',
      'director-client',
      'project',
      'task-manager',
    ])
      await post(
        `/company-${bundle}-assignments`,
        { companyId, workspaceMembershipId: membershipId },
        owner,
      );
    const headers = { ...member, 'x-company-context-id': companyId };
    const projectTitle = `Shared mission DEMO ${suffix}`;
    const taskTitle = 'Review the fictional inventory';
    async function seedTask(client: string, dueDate: string) {
      const clientAccountId = await post(
        '/clients',
        { displayName: client },
        headers,
      );
      const projectId = await post(
        '/projects',
        { title: projectTitle, clientAccountId },
        headers,
      );
      const taskId = await post(
        `/projects/${projectId}/tasks`,
        {
          title: taskTitle,
          dueDate,
          assigneeMembershipId: membershipId,
        },
        headers,
      );
      return { client, projectId, taskId, dueDate };
    }
    const first = await seedTask(
      `North Inventory DEMO ${suffix}`,
      '2099-09-30',
    );
    const second = await seedTask(
      `South Inventory DEMO ${suffix}`,
      '2099-10-05',
    );

    const writes: string[] = [];
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (path.startsWith('/api/') && request.method() !== 'GET')
        writes.push(path);
    });
    await openTaskApp(page, appInterface, '/#projects');
    await taskMenu(page, appInterface, narrow, true);
    await selectOption(
      page.getByLabel('Active Company', { exact: true }),
      companyId,
    );
    await taskMenu(page, appInterface, narrow, false);
    const projects = page.getByRole('region', {
      name: 'Projects',
      exact: true,
    });
    const tasks = projectTasks(page);
    const firstProject = projects.getByRole('button', {
      name: `${projectTitle} Client: ${first.client}`,
      exact: true,
    });
    await firstProject.click();
    const initialTask = await openProjectTask(tasks, appInterface, taskTitle);
    const draft = 'Unsaved fictional inventory review';
    await (await taskTitleInput(initialTask, appInterface)).fill(draft);
    await closeTaskPanel(initialTask, appInterface);

    await navigateTaskApp(page, appInterface, narrow, 'My Tasks');
    const assigned = page.getByRole('region', {
      name: 'My Tasks',
      exact: true,
    });
    await expect(assigned.getByRole('listitem')).toHaveCount(2);
    const openSecond = assigned.getByRole('button', {
      name: `Open ${taskTitle} in ${projectTitle} (${second.client})`,
      exact: true,
    });
    const opened = page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname === `/api/tasks/${second.taskId}`,
    );
    await openSecond.focus();
    await openSecond.press('Enter');
    expect((await opened).status()).toBe(200);
    await expect(page).toHaveURL(/#projects$/u);
    await expect(projects).toBeFocused();
    await expect(
      tasks
        .locator('.task-panel')
        .locator(`dd time[datetime="${second.dueDate}"]`),
    ).toBeVisible();
    await expectValue(
      tasks.getByLabel('Task title', { exact: true }),
      taskTitle,
    );
    await expect(
      tasks.getByRole('region', { name: 'Task history' }),
    ).toBeVisible();
    for (const id of [second.projectId, second.taskId]) {
      expect(page.url()).not.toContain(id);
      expect(
        await page.evaluate(() => JSON.stringify(history.state)),
      ).not.toContain(id);
      await expect(page.locator('body')).not.toContainText(id);
    }
    await page.screenshot({ path: info.outputPath('exact-assigned-task.png') });

    if (appInterface === 'clarity')
      await projects
        .getByRole('button', { name: 'Back to Projects', exact: true })
        .click();
    await firstProject.click();
    const restored =
      appInterface === 'clarity'
        ? await openProjectTask(tasks, appInterface, taskTitle)
        : tasks;
    await expectValue(await taskTitleInput(restored, appInterface), draft);
    expect(writes).toEqual([]);
  });
}
