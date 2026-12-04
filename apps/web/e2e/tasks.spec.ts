import { expectValue, selectOption } from './select-option';
import { expect, test } from '@playwright/test';
import {
  actorContextFixture,
  preparatoryLifecycle,
  operationalHomeFixture,
  unassignedResponsibility,
} from './actor-context.fixture';
import {
  taskPriorities,
  type TaskEvent,
  type TaskPriority,
  type TaskView,
} from '../src/project/task-response';
import { companyGrants } from '../src/access/company-grants.test-fixture';
import {
  dismissMissionPanel,
  openMissionDetailSection,
} from './clarity.fixture';
import { openCommercialSection } from './commercial-browser.fixture';
import {
  closeTaskPanel,
  navigateTaskApp,
  openProjectTask,
  openTaskApp,
  projectTasks,
  showTaskPart,
  taskDetail,
  taskInterfaces,
  taskTitleInput,
  type TaskInterface,
} from './task-interface';

const clarityTitle = (appInterface: TaskInterface) =>
  appInterface === 'clarity' ? ' [Clarity]' : '';

for (const appInterface of taskInterfaces) {
  test(`manages manual Tasks through the production shell with retained retry and attributable read-only history${clarityTitle(appInterface)}`, async ({
    page,
  }, testInfo) => {
    const company = { id: 'task-company', displayName: 'PRISMA-PRIM' };
    const client = {
      id: 'task-client',
      displayName: 'Synthetic Client',
      relatedToActiveCompany: true,
    };
    const project = {
      id: 'task-project',
      companyId: company.id,
      clientAccountId: client.id,
      clientDisplayName: client.displayName,
      title: 'ISO preparation',
      status: 'preparatory',
      createdAt: '2026-09-19T00:00:00.000Z',
    };
    const actor = {
      internalUserId: actorContextFixture.internalUserId,
      workspaceMembershipId: actorContextFixture.workspaceMembershipId,
      displayName: actorContextFixture.displayName,
    };
    const member = {
      workspaceMembershipId: 'eligible-responsible-member',
      displayLabel: 'Mira Popescu',
    };
    let task: TaskView | null = null;
    let superseded = false;
    let denied = false;
    let conflict = false;
    let completionUncertain = true;
    const events: TaskEvent[] = [];
    const receipts = new Map<string, TaskView>();
    const completionKeys: string[] = [];
    await page.route('**/api/**', async (route) => {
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
                        assignmentId: 'task-manager-grant',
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
        return route.fulfill({ json: { events: denied ? [] : events } });
      if (path === '/api/projects') return route.fulfill({ json: [project] });
      if (path === `/api/projects/${project.id}`)
        return route.fulfill({ json: project });
      if (path === `/api/projects/${project.id}/responsible`)
        return route.fulfill({ json: unassignedResponsibility });
      if (path === `/api/projects/${project.id}/lifecycle`)
        return route.fulfill({ json: preparatoryLifecycle });
      if (
        !path.includes('/tasks') &&
        !path.endsWith('/eligible-task-assignees')
      )
        return route.fulfill({ status: 403 });
      expect(request.headers()['x-company-context-id']).toBe(company.id);
      if (denied) return route.fulfill({ status: 403 });
      if (request.method() === 'POST' || request.method() === 'PATCH') {
        const key = request.headers()['idempotency-key'];
        expect(key).toBeTruthy();
        if (!key) throw new Error('Missing request key');
        if (conflict && path.endsWith('/complete'))
          return route.fulfill({ status: 409 });
        if (path.endsWith('/complete')) completionKeys.push(key);
        const receipt = receipts.get(key);
        if (receipt) return route.fulfill({ json: receipt });
        const body: unknown = request.postDataJSON();
        if (!isRecord(body)) throw new Error('Invalid command fixture');
        if (!task) {
          expect(body).toEqual({
            title: 'Collect preparation notes',
            assigneeMembershipId: null,
            dueDate: null,
            priority: 'critical',
          });
          task = {
            description: null,
            id: 'manual-task',
            companyId: company.id,
            projectId: project.id,
            clientAccountId: client.id,
            title: 'Collect preparation notes',
            assignee: null,
            dueDate: null,
            priority: 'critical',
            status: 'todo',
            completion: null,
            version: 1,
            createdAt: project.createdAt,
            updatedAt: project.createdAt,
            createdBy: actor,
          };
          events.push({
            id: 'created',
            action: 'task.created',
            occurredAt: project.createdAt,
            actor,
            target: {
              type: 'task',
              taskId: task.id,
              taskTitle: task.title,
              companyId: company.id,
            },
            metadata: {
              version: 1,
              initial: {
                title: task.title,
                description: null,
                assignee: null,
                dueDate: null,
                priority: task.priority,
              },
            },
          });
        } else {
          expect(body.expectedVersion).toBe(task.version);
          const before = task;
          const version = task.version + 1;
          const common = {
            id: `event-${version}`,
            occurredAt: project.createdAt,
            actor,
            target: {
              type: 'task',
              taskId: task.id,
              taskTitle: task.title,
              companyId: company.id,
            } satisfies TaskEvent['target'],
          };
          if (request.method() === 'PATCH') {
            expect(
              typeof body.title === 'string' || body.title === undefined,
            ).toBe(true);
            task = {
              ...task,
              title: typeof body.title === 'string' ? body.title : task.title,
              assignee:
                body.assigneeMembershipId === member.workspaceMembershipId
                  ? member
                  : body.assigneeMembershipId === null
                    ? null
                    : task.assignee,
              dueDate:
                typeof body.dueDate === 'string'
                  ? body.dueDate
                  : body.dueDate === null
                    ? null
                    : task.dueDate,
              priority:
                taskPriorities.find((priority) => priority === body.priority) ??
                task.priority,
              version,
            };
            events.push({
              ...common,
              action: 'task.updated',
              metadata: {
                version,
                changes: {
                  ...(before.title !== task.title
                    ? { title: { before: before.title, after: task.title } }
                    : {}),
                  ...(before.assignee !== task.assignee
                    ? {
                        assignee: {
                          before: before.assignee,
                          after: task.assignee,
                        },
                      }
                    : {}),
                  ...(before.dueDate !== task.dueDate
                    ? {
                        dueDate: {
                          before: before.dueDate,
                          after: task.dueDate,
                        },
                      }
                    : {}),
                  ...(before.priority !== task.priority
                    ? {
                        priority: {
                          before: before.priority,
                          after: task.priority,
                        },
                      }
                    : {}),
                },
              },
            });
          } else if (path.endsWith('/complete')) {
            task = {
              ...task,
              status: 'done',
              completion: { actor, occurredAt: project.createdAt },
              version,
            };
            events.push({
              ...common,
              action: 'task.completed',
              metadata: { version, before: 'todo', after: 'done' },
            });
          } else {
            task = { ...task, status: 'todo', completion: null, version };
            events.push({
              ...common,
              action: 'task.reopened',
              metadata: { version, before: 'done', after: 'todo' },
            });
          }
        }
        receipts.set(key, task);
        if (path.endsWith('/complete') && completionUncertain) {
          completionUncertain = false;
          return route.fulfill({ status: 500 });
        }
        return route.fulfill({ json: task });
      }
      if (path.endsWith('/eligible-task-assignees'))
        return route.fulfill({ json: { members: [member] } });
      if (path === `/api/projects/${project.id}/tasks`)
        return route.fulfill({
          json: { mutable: !superseded, tasks: task ? [task] : [] },
        });
      if (path.endsWith('/history')) return route.fulfill({ json: { events } });
      return route.fulfill({ json: { mutable: !superseded, task } });
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const narrow = testInfo.project.name === 'narrow';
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
    const projectRow = page.getByRole('button', {
      name: `${project.title} Client: ${project.clientDisplayName}`,
    });
    await projectRow.click();
    const tasks = projectTasks(page);
    // Clarity shows an opened Task in its side panel; a created Task stays inline.
    const detail = taskDetail(tasks, appInterface);
    await expect(
      tasks.getByText('No manual Tasks for this Project yet.'),
    ).toBeVisible();
    await tasks.getByLabel('Task title').fill('Collect preparation notes');
    const priority = detail.locator('form').getByLabel('Priority');
    await expectValue(tasks.locator('form').getByLabel('Priority'), 'normal');
    await selectOption(tasks.locator('form').getByLabel('Priority'), {
      label: 'Critical',
    });
    await tasks
      .getByRole('button', { name: 'Create Task', exact: true })
      .click();
    await expect(
      tasks.getByRole('heading', {
        name: 'Collect preparation notes',
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      tasks.locator('dd').getByText('Unassigned', { exact: true }),
    ).toBeVisible();
    await page.reload();
    await projectRow.click();
    // The current list labels the priority; a Clarity row shows it as a chip.
    await expect(
      tasks
        .getByRole('navigation', { name: 'Tasks' })
        .getByText(clarity ? 'Critical' : 'Priority: Critical', {
          exact: true,
        }),
    ).toBeVisible();
    await openProjectTask(tasks, appInterface, 'Collect preparation notes');
    await expect(
      detail.locator('dd').getByText('Critical', { exact: true }),
    ).toBeVisible();
    await taskTitleInput(detail, appInterface);
    await selectOption(
      detail.locator('form').getByLabel('Responsible member'),
      member.workspaceMembershipId,
    );
    await detail.getByLabel('Due date').fill('2026-10-15');
    await selectOption(priority, { label: 'Important' });
    await detail
      .getByRole('button', { name: 'Save Task', exact: true })
      .click();
    await expect(
      detail.locator('dd').getByText(member.displayLabel, { exact: true }),
    ).toBeVisible();
    await expect(
      detail.locator('dd').getByText('Important', { exact: true }),
    ).toBeVisible();
    await (
      await taskTitleInput(detail, appInterface)
    ).fill('Review preparation notes');
    await detail.getByLabel('Due date').fill('2026-10-20');
    await detail
      .getByRole('button', { name: 'Save Task', exact: true })
      .click();
    await expect(
      detail.getByRole('heading', { name: 'Review preparation notes' }),
    ).toBeVisible();
    await detail.getByRole('button', { name: 'Mark done' }).click();
    await expect(
      detail.getByRole('button', { name: 'Retry pending Task change' }),
    ).toBeVisible();
    if (clarity) {
      // The panel holds the uncertain change: it cannot be dismissed.
      await expect(
        detail.getByRole('button', { name: 'Close', exact: true }),
      ).toBeDisabled();
      // Finding: the modal panel keeps the menu out of reach meanwhile, so
      // the retry is proved held through a refused dismissal instead of a
      // trip to another section.
      await detail.press('Escape');
      await expect(detail).toBeVisible();
    } else {
      if (narrow)
        await page.getByRole('button', { name: 'Open navigation' }).click();
      await page.getByRole('link', { name: 'Overview', exact: true }).click();
      if (narrow)
        await page.getByRole('button', { name: 'Open navigation' }).click();
      await page.getByRole('link', { name: 'Projects', exact: true }).click();
    }
    await detail
      .getByRole('button', { name: 'Retry pending Task change' })
      .click();
    await expect(
      detail.getByText(`Completion declared by ${actor.displayName}`, {
        exact: false,
      }),
    ).toBeVisible();
    // A done Task keeps its priority visible but offers no priority control.
    await expect(
      detail.locator('dd').getByText('Important', { exact: true }),
    ).toBeVisible();
    await expect(priority).toHaveCount(0);
    expect(completionKeys).toHaveLength(2);
    expect(completionKeys[0]).toBe(completionKeys[1]);
    expect(
      events.filter((event) => event.action === 'task.completed'),
    ).toHaveLength(1);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath('tasks-done.png'),
      fullPage: true,
    });
    await detail.getByRole('button', { name: 'Reopen Task' }).click();
    await expect(
      detail.getByRole('button', { name: 'Mark done' }),
    ).toBeVisible();
    await expect(
      detail.locator(
        clarity ? '.clarity-task-panel-facts time' : '.task-facts time',
      ),
    ).toHaveAttribute('datetime', '2026-10-20');
    await taskTitleInput(detail, appInterface);
    await expect(detail.getByLabel('Due date')).toHaveValue('2026-10-20');
    const history = detail.getByRole('region', { name: 'Task history' });
    await showTaskPart(tasks, appInterface, 'History');
    await expect(
      history.getByText('Task reopened', { exact: true }),
    ).toBeVisible();
    await expect(
      history.getByText('Completion declared', { exact: true }),
    ).toBeVisible();
    await expect(history.getByText('Before: Oct 15, 2026')).toBeVisible();
    await expect(history.getByText('Priority: Critical')).toBeVisible();
    await expect(history.getByText('Critical → Important')).toBeVisible();
    const article = page.getByRole('article', { name: project.title });
    if (clarity) {
      await showTaskPart(tasks, appInterface, 'Task');
      await closeTaskPanel(detail, appInterface);
      await expect(detail).toBeHidden();
    }
    const lifecycle = await openMissionDetailSection(
      article,
      appInterface,
      'lifecycle',
      'Lifecycle',
    );
    await expect(
      lifecycle.getByText('Preparatory', { exact: true }),
    ).toBeVisible();
    await expect(
      article.getByText(
        'Preparation only. This record does not authorize work to start.',
      ),
    ).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath('tasks-history.png'),
      fullPage: true,
    });
    if (clarity) {
      await dismissMissionPanel(page, appInterface);
      await openProjectTask(tasks, appInterface, 'Review preparation notes');
    }
    conflict = true;
    await detail.getByRole('button', { name: 'Mark done' }).click();
    await expect(detail.getByRole('status')).toHaveText(
      'This Task or its permissions changed. Reload the Task before making another change.',
    );
    await expect(
      detail.getByRole('button', { name: 'Mark done' }),
    ).toBeDisabled();
    await reloadTask();
    await expect(
      detail.getByRole('button', { name: 'Mark done' }),
    ).toBeEnabled();
    superseded = true;
    await reloadTask();
    await expect(
      detail.getByText(
        'Read-only: the original Client has been superseded. Task history remains available.',
      ),
    ).toBeVisible();
    await expect(detail.getByRole('button', { name: 'Mark done' })).toHaveCount(
      0,
    );
    await showTaskPart(tasks, appInterface, 'History');
    await expect(history).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath('tasks-read-only.png'),
      fullPage: true,
    });
    denied = true;
    await reloadTask({ reopen: false });
    await expect((clarity ? tasks : detail).getByRole('alert')).toHaveText(
      'Task, Project and Client read access are required for this Company.',
    );
    await expect(history).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath('tasks-denied.png'),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);

    /**
     * Reloads the open Task. Clarity's Reload Task sits in the Project's
     * Tasks header behind the modal panel, so the panel closes first and the
     * Task opens again from its row.
     */
    async function reloadTask({ reopen = true } = {}) {
      if (clarity) {
        await closeTaskPanel(detail, appInterface);
        await tasks.getByRole('button', { name: 'Reload Task' }).click();
        if (reopen)
          await openProjectTask(
            tasks,
            appInterface,
            'Review preparation notes',
          );
      } else await tasks.getByRole('button', { name: 'Reload Task' }).click();
    }
  });
}
for (const appInterface of taskInterfaces) {
  test(`tracks Task execution with reasoned blockage and cancellation across reload, reopening and My Tasks${clarityTitle(appInterface)}`, async ({
    page,
  }, testInfo) => {
    const narrow = testInfo.project.name === 'narrow';
    const company = { id: 'execution-company', displayName: 'PRISMA-PRIM' };
    const client = {
      id: 'execution-client',
      displayName: 'Synthetic Client',
      relatedToActiveCompany: true,
    };
    const project = {
      id: 'execution-project',
      companyId: company.id,
      clientAccountId: client.id,
      clientDisplayName: client.displayName,
      title: 'ISO preparation',
      status: 'preparatory',
      createdAt: '2026-09-24T00:00:00.000Z',
    };
    const actor = {
      internalUserId: actorContextFixture.internalUserId,
      workspaceMembershipId: actorContextFixture.workspaceMembershipId,
      displayName: actorContextFixture.displayName,
    };
    const assignee = {
      workspaceMembershipId: actor.workspaceMembershipId,
      displayLabel: actor.displayName,
    };
    const blockageReason = "Waiting for the Client's signed questionnaire";
    const cancellationReason = 'Duplicate of A';
    const priority: TaskPriority = 'critical';
    const common = {
      id: 'execution-task',
      companyId: company.id,
      projectId: project.id,
      clientAccountId: client.id,
      title: 'Collect signed questionnaire',
      description: null,
      assignee,
      dueDate: '2026-10-15',
      priority,
      createdAt: project.createdAt,
      updatedAt: project.createdAt,
      createdBy: actor,
    };
    let task: TaskView = {
      ...common,
      status: 'todo',
      completion: null,
      version: 1,
    };
    const target = {
      type: 'task',
      taskId: common.id,
      taskTitle: common.title,
      companyId: company.id,
    } satisfies TaskEvent['target'];
    const events: TaskEvent[] = [
      {
        id: 'created',
        action: 'task.created',
        occurredAt: project.createdAt,
        actor,
        target,
        metadata: {
          version: 1,
          initial: {
            title: common.title,
            description: common.description,
            assignee,
            dueDate: common.dueDate,
            priority: common.priority,
          },
        },
      },
    ];
    await page.route('**/api/**', async (route) => {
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
                        assignmentId: 'task-manager-grant',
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
        return route.fulfill({ json: { events: [...events].reverse() } });
      if (path === '/api/projects') return route.fulfill({ json: [project] });
      if (path === `/api/projects/${project.id}`)
        return route.fulfill({ json: project });
      if (path === `/api/projects/${project.id}/responsible`)
        return route.fulfill({ json: unassignedResponsibility });
      if (path === `/api/projects/${project.id}/lifecycle`)
        return route.fulfill({ json: preparatoryLifecycle });
      if (path === '/api/assigned-tasks')
        return route.fulfill({
          json: {
            tasks:
              task.status === 'done' || task.status === 'cancelled'
                ? []
                : [
                    {
                      ...task,
                      project: {
                        id: project.id,
                        title: project.title,
                        clientDisplayName: client.displayName,
                      },
                    },
                  ],
          },
        });
      if (path === `/api/projects/${project.id}/eligible-task-assignees`)
        return route.fulfill({ json: { members: [assignee] } });
      if (path === `/api/projects/${project.id}/tasks`)
        return route.fulfill({ json: { mutable: true, tasks: [task] } });
      if (path === `/api/tasks/${common.id}/history`)
        return route.fulfill({ json: { events } });
      if (path === `/api/tasks/${common.id}` && request.method() === 'GET')
        return route.fulfill({ json: { mutable: true, task } });
      if (request.method() !== 'POST' || !path.startsWith('/api/tasks/'))
        return route.fulfill({ status: 403 });
      expect(request.headers()['x-company-context-id']).toBe(company.id);
      expect(request.headers()['idempotency-key']).toBeTruthy();
      const body: unknown = request.postDataJSON();
      if (!isRecord(body)) throw new Error('Invalid command fixture');
      expect(body.expectedVersion).toBe(task.version);
      const version = task.version + 1;
      const declared = { actor, occurredAt: '2026-09-24T10:00:00.000Z' };
      const before = task.status;
      const moved = { ...common, version, updatedAt: declared.occurredAt };
      const event = { id: `event-${version}`, ...declared, target };
      if (
        path.endsWith('/status') &&
        before !== 'done' &&
        before !== 'cancelled'
      ) {
        if (body.status === 'blocked' && typeof body.reason === 'string') {
          task = {
            ...moved,
            status: 'blocked',
            completion: null,
            blockage: { ...declared, reason: body.reason },
          };
          events.push({
            ...event,
            action: 'task.status.changed',
            metadata: {
              version,
              before,
              after: 'blocked',
              reason: body.reason,
            },
          });
        } else if (body.status === 'todo' || body.status === 'in_progress') {
          expect(body).not.toHaveProperty('reason');
          task = { ...moved, status: body.status, completion: null };
          events.push({
            ...event,
            action: 'task.status.changed',
            metadata: { version, before, after: body.status, reason: null },
          });
        } else return route.fulfill({ status: 400 });
      } else if (
        path.endsWith('/cancel') &&
        before !== 'done' &&
        before !== 'cancelled' &&
        typeof body.reason === 'string'
      ) {
        task = {
          ...moved,
          status: 'cancelled',
          completion: null,
          cancellation: { ...declared, reason: body.reason },
        };
        events.push({
          ...event,
          action: 'task.cancelled',
          metadata: {
            version,
            before,
            after: 'cancelled',
            reason: body.reason,
          },
        });
      } else if (
        path.endsWith('/complete') &&
        before !== 'done' &&
        before !== 'cancelled'
      ) {
        task = { ...moved, status: 'done', completion: declared };
        events.push({
          ...event,
          action: 'task.completed',
          metadata: { version, before, after: 'done' },
        });
      } else if (
        path.endsWith('/reopen') &&
        (before === 'done' || before === 'cancelled')
      ) {
        task = { ...moved, status: 'todo', completion: null };
        events.push({
          ...event,
          action: 'task.reopened',
          metadata: { version, before, after: 'todo' },
        });
      } else return route.fulfill({ status: 409 });
      return route.fulfill({ json: task });
    });
    const clarity = appInterface === 'clarity';
    const navigate = async (label: string) => {
      if (clarity) {
        // An open modal Task panel closes before the menu can be reached.
        if (await detail.isVisible())
          await closeTaskPanel(detail, appInterface);
        if (label === 'Activity Log')
          await openCommercialSection(page, appInterface, label, 'activity');
        else await navigateTaskApp(page, appInterface, narrow, label);
        return;
      }
      if (narrow)
        await page.getByRole('button', { name: 'Open navigation' }).click();
      await page.getByRole('link', { name: label, exact: true }).click();
    };
    const openTask = async () => {
      await page
        .getByRole('button', {
          name: `${project.title} Client: ${project.clientDisplayName}`,
        })
        .click();
      await openProjectTask(tasks, appInterface, common.title);
    };
    /** Back in the Project, Clarity opens the Task's panel from its row again. */
    const returnToTask = async () => {
      await navigate('Projects');
      if (clarity) await openProjectTask(tasks, appInterface, common.title);
    };
    const tasks = projectTasks(page);
    const detail = taskDetail(tasks, appInterface);
    const state = clarity
      ? detail
          .locator('.clarity-task-panel-facts > div')
          .filter({ has: page.getByText('Status', { exact: true }) })
          .getByRole('definition')
      : tasks.locator('.task-panel .task-status');
    const facts = detail.locator(
      clarity ? '.clarity-task-panel-facts dd' : '.task-panel dd',
    );
    const myTasks = page.getByRole('region', {
      name: 'My Tasks',
      exact: true,
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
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
    await openTask();
    await expect(state).toHaveText('To do');

    await detail.getByRole('button', { name: 'Mark in progress' }).click();
    await expect(state).toHaveText('In progress');
    await detail.getByRole('button', { name: 'Mark blocked' }).click();
    await detail.getByRole('button', { name: 'Save blockage' }).click();
    await expect(
      detail.getByText('Enter a reason of 1–500 characters.'),
    ).toBeVisible();
    await detail.getByLabel('Blockage reason').fill(`  ${blockageReason}  `);
    await detail.getByRole('button', { name: 'Save blockage' }).click();
    await expect(state).toHaveText('Blocked');

    await page.reload();
    await openTask();
    await expect(state).toHaveText('Blocked');
    await expect(
      detail.locator('dd').getByText(blockageReason, { exact: true }),
    ).toBeVisible();
    await expect(
      detail.getByText(`Blocked by ${actor.displayName}`, { exact: false }),
    ).toBeVisible();
    // A move changes no priority; the blocked Task keeps it editable.
    const priorityFact = facts.getByText('Critical', { exact: true });
    await expect(priorityFact).toBeVisible();
    await taskTitleInput(detail, appInterface);
    await expectValue(detail.getByLabel('Priority'), 'critical');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath('tasks-blocked.png'),
      fullPage: true,
    });

    await navigate('My Tasks');
    await myTasks.getByRole('button', { name: 'Refresh My Tasks' }).click();
    const assignedRow = myTasks.getByRole('listitem').filter({
      has: page.getByRole('heading', { name: common.title, exact: true }),
    });
    await expect(
      assignedRow.getByText('Blocked', { exact: true }),
    ).toBeVisible();
    await expect(
      assignedRow.getByText('Critical', { exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('tasks-my-tasks-blocked.png'),
      fullPage: true,
    });

    await returnToTask();
    await detail.getByRole('button', { name: 'Mark in progress' }).click();
    await expect(state).toHaveText('In progress');
    await detail.getByRole('button', { name: 'Cancel Task' }).click();
    await detail.getByLabel('Cancellation reason').fill(cancellationReason);
    await detail.getByRole('button', { name: 'Save cancellation' }).click();
    await expect(state).toHaveText('Cancelled');
    await expect(
      detail.locator('dd').getByText(cancellationReason, { exact: true }),
    ).toBeVisible();
    await expect(detail.getByLabel('Task title')).toHaveCount(0);
    // A cancelled Task keeps its priority readable without a priority control.
    await expect(priorityFact).toBeVisible();
    await expect(detail.getByLabel('Priority')).toHaveCount(0);

    await navigate('My Tasks');
    await myTasks.getByRole('button', { name: 'Refresh My Tasks' }).click();
    await expect(
      myTasks.getByText('No open Tasks assigned to you'),
    ).toBeVisible();
    await expect(
      myTasks.getByRole('heading', { name: common.title, exact: true }),
    ).toHaveCount(0);

    await navigate('Activity Log');
    const activity = page.getByRole('region', {
      name: 'Activity Log',
      exact: true,
    });
    await expect(
      activity.getByText(`${actor.displayName} cancelled a Task`, {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      activity
        .getByText(`${actor.displayName} changed a Task's status`, {
          exact: true,
        })
        .first(),
    ).toBeVisible();

    await returnToTask();
    await detail.getByRole('button', { name: 'Reopen Task' }).click();
    await expect(state).toHaveText('To do');
    await detail.getByRole('button', { name: 'Mark done' }).click();
    await expect(state).toHaveText('Done');
    const history = detail.getByRole('region', { name: 'Task history' });
    await showTaskPart(tasks, appInterface, 'History');
    await expect(
      history.getByText('Task cancelled', { exact: true }),
    ).toBeVisible();
    await expect(
      history.getByText(`Reason: ${cancellationReason}`, { exact: true }),
    ).toBeVisible();
    await expect(
      history.getByText(`Reason: ${blockageReason}`, { exact: true }),
    ).toBeVisible();
    await expect(history.getByText('Before: Cancelled')).toBeVisible();
    expect(events.map((event) => event.action)).toEqual([
      'task.created',
      'task.status.changed',
      'task.status.changed',
      'task.status.changed',
      'task.cancelled',
      'task.reopened',
      'task.completed',
    ]);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath('tasks-execution-history.png'),
      fullPage: true,
    });
    await showTaskPart(tasks, appInterface, 'Task');
    await expect(state).toHaveText('Done');
    await expect(
      detail.getByRole('button', { name: 'Reopen Task', exact: true }),
    ).toBeVisible();
    await showTaskPart(tasks, appInterface, 'History');
    await expect(
      history.getByText('Task cancelled', { exact: true }),
    ).toBeVisible();
    await showTaskPart(tasks, appInterface, 'Task');
    await detail
      .getByRole('button', { name: 'Reopen Task', exact: true })
      .click();
    await expect(state).toHaveText('To do');
    await detail.getByRole('button', { name: 'Mark blocked' }).click();
    await detail.getByLabel('Blockage reason').fill(blockageReason);
    await detail.getByRole('button', { name: 'Save blockage' }).click();
    await expect(state).toHaveText('Blocked');
    await tasks.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath('tasks-reopened-blocked.png'),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
