import type { InterfacePreference } from './clarity/interface-preference';
import {
  chooseInterfaceLanguage,
  fillProjectRegistrationDraft,
  openProjectView,
  showProjectsList,
  openApplicabilityView,
  openProjectsSection,
  projectDetailSection,
  registrationForm,
  returnToOpenProject,
  showProjectView,
  waitForApplicabilityActivities,
} from './test/project-interface';
import { appInterfaces, renderInInterface } from './test/app-interface';
import { StrictMode } from 'react';
import { describe, afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from './test/render-with-interface-locale';
import { changeValue } from './test/select-option';
import {
  actor,
  companyId,
  clientId,
  projectId,
  project,
  plan,
  snapshot,
  installParentServer,
} from './test/mission-applicability-app-fixture';
import { App } from './App';
import { InterfaceLocaleSelect } from './localization/InterfaceLocaleSelect';
import { deterministicBrowserIdentity } from './access-composition';
import type { TaskView } from './project/task-response';
import {
  emptyNextAction,
  firstNextAction,
  nextActionActor,
} from './test/project-next-action-app';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/#projects');
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: true,
    media,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});
type IndependentDeclaration = 'applicability' | 'next-action';
async function recordIndependentDeclaration(
  panel: HTMLElement,
  kind: IndependentDeclaration,
) {
  if (kind === 'next-action') {
    const input = await within(panel).findByRole('textbox', {
      name: 'Next action',
    });
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, {
      target: { value: 'Independent next action DEMO' },
    });
    fireEvent.click(
      within(panel).getByRole('button', { name: 'Save next action' }),
    );
    await within(panel).findByText('Next action saved.');
    await within(panel).findByText(
      'The current next action could not be refreshed.',
    );
    return;
  }
  fireEvent.change(
    within(panel).getByRole('textbox', {
      name: 'Proposal reason (1–1000 characters)',
    }),
    { target: { value: 'Independent applicability proposal DEMO' } },
  );
  fireEvent.change(
    within(panel).getByRole('textbox', {
      name: 'Reported scope basis (1–2000 characters)',
    }),
    { target: { value: 'Explicit scope DEMO' } },
  );
  fireEvent.change(
    within(panel).getByRole('textbox', {
      name: 'Reported agreement basis (1–2000 characters)',
    }),
    { target: { value: 'No contractual change reported DEMO' } },
  );
  fireEvent.click(
    within(panel).getByRole('button', { name: 'Review exact proposal' }),
  );
  fireEvent.click(
    within(panel).getByRole('button', { name: 'Record proposal' }),
  );
  await within(panel).findByText('Applicability fact confirmed.');
  await within(panel).findByText('Current applicability could not be loaded.');
}
/** The panel in which the independent declaration is recorded. */
async function declarationPanel(
  appInterface: InterfacePreference,
  projects: HTMLElement,
  kind: IndependentDeclaration,
) {
  if (appInterface === 'current')
    return screen.findByRole('region', {
      name:
        kind === 'next-action'
          ? 'Project next action'
          : 'Mission activity applicability',
    });
  if (kind === 'applicability')
    return openApplicabilityView(appInterface, projects);
  const detail = await within(projects).findByRole('article', {
    name: project.title,
  });
  return waitFor(() =>
    projectDetailSection(appInterface, detail, 'Project next action'),
  );
}
/** Closes the Clarity side panel that covers the mission space, when open. */
function closeSidePanel(appInterface: InterfacePreference) {
  if (appInterface === 'current') return;
  const panel = screen.queryByRole('dialog');
  if (panel)
    fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
}
function nextActionServer() {
  let recorded = false;
  return (path: string, init: RequestInit | undefined) => {
    if (path !== `/api/projects/${projectId}/next-action`) return undefined;
    if (init?.method === 'POST') {
      recorded = true;
      return Response.json({
        format: 'project-next-action-command-v1',
        outcome: 'changed',
        record: firstNextAction('Independent next action DEMO').current,
      });
    }
    return recorded
      ? new Response(null, { status: 503 })
      : Response.json(emptyNextAction());
  };
}
async function presentationRoundtrip(
  appInterface: InterfacePreference,
  protectedReads: () => number,
) {
  await act(async () => {
    await Promise.resolve();
  });
  const before = protectedReads();
  for (const locale of ['ro', 'ru', 'fr', 'en'] as const)
    chooseInterfaceLanguage(appInterface, locale);
  await act(async () => {
    await Promise.resolve();
  });
  expect(protectedReads()).toBe(before);
  const navigation = screen.getByRole('navigation', {
    name: 'Primary navigation',
  });
  fireEvent.click(
    within(navigation).getByRole('link', {
      name: appInterface === 'current' ? 'Overview' : 'Today',
    }),
  );
  await openProjectsSection(appInterface);
}
function nativeTasks(
  author: Pick<
    typeof actor,
    'internalUserId' | 'workspaceMembershipId' | 'displayName'
  > = actor,
): TaskView[] {
  return plan.activities.map((row) => ({
    id: row.taskId,
    companyId,
    projectId,
    clientAccountId: clientId,
    title: row.title,
    description: null,
    assignee: null,
    dueDate: null,
    priority: 'normal',
    version: 1,
    createdAt: project.createdAt,
    updatedAt: project.createdAt,
    createdBy: {
      internalUserId: author.internalUserId,
      workspaceMembershipId: author.workspaceMembershipId,
      displayName: author.displayName,
    },
    status: 'todo',
    completion: null,
  }));
}

describe.each(appInterfaces)(
  'mission-applicability-independent-intents in %s',
  (appInterface) => {
    it.each(
      (['draft', 'pending', 'uncertain', 'confirmed'] as const).flatMap(
        (phase) =>
          (['applicability', 'next-action'] as const).map((kind) => ({
            phase,
            kind,
          })),
      ),
    )(
      'preserves actual native Task creation $phase and Project draft while $kind records independently, fails its refresh and changes all locales',
      async ({ phase, kind }) => {
        const tasks = nativeTasks(
            kind === 'next-action' ? nextActionActor : actor,
          ),
          base = tasks[0];
        if (!base) throw new Error('Missing native Task');
        const createdTask: TaskView = {
          ...base,
          id: '40000000-0000-4000-8000-000000000099',
          title: 'Independent ordinary Task DEMO',
        };
        const writes: Array<{ body: string | undefined; key: string | null }> =
          [];
        let created = false,
          applicabilityRecorded = false,
          finish: ((response: Response) => void) | undefined;
        const protectedRequests: string[] = [];
        const serveNextAction = nextActionServer();
        installParentServer(
          () => (kind === 'next-action' ? nextActionActor : actor),
          async (path, init) => {
            if (kind === 'next-action') {
              const response = serveNextAction(path, init);
              if (response) return response;
            }
            if (/current-actor|\/projects|\/tasks/u.test(path))
              protectedRequests.push(path);
            if (path === `/api/projects/${projectId}/tasks`) {
              if (init?.method === 'POST') {
                writes.push({
                  body: typeof init.body === 'string' ? init.body : undefined,
                  key: new Headers(init.headers).get('idempotency-key'),
                });
                if (phase === 'pending' && writes.length === 1)
                  return new Promise((resolve) => {
                    finish = resolve;
                  });
                created = true;
                if (phase === 'uncertain' && writes.length === 1)
                  throw new TypeError(
                    'Synthetic native Task reply loss after commit',
                  );
                return Response.json(createdTask, { status: 201 });
              }
              return Response.json({
                mutable: true,
                tasks: created ? [...tasks, createdTask] : tasks,
              });
            }
            if (path === `/api/tasks/${createdTask.id}`)
              return Response.json({ mutable: true, task: createdTask });
            if (path === `/api/tasks/${createdTask.id}/history`)
              return Response.json({ events: [] });
            if (path.endsWith('/results/eligible-versions'))
              return Response.json({
                taskId: createdTask.id,
                mutable: true,
                versions: [],
              });
            if (path.endsWith('/results/history'))
              return Response.json({
                taskId: createdTask.id,
                declarations: [],
                hasMore: false,
                nextBeforeRevision: null,
              });
            if (path.endsWith('/results'))
              return Response.json({
                taskId: createdTask.id,
                projectId,
                taskTitle: createdTask.title,
                taskVersion: 1,
                revision: 0,
                mutable: true,
                current: null,
              });
            if (path === `/api/projects/${projectId}/mission-applicability`) {
              if (init?.method === 'POST') {
                applicabilityRecorded = true;
                return Response.json(
                  {
                    action: 'recorded',
                    projectId,
                    factId: 'independent-fact-demo',
                    applicabilityRevision: 1,
                  },
                  { status: 201 },
                );
              }
              return applicabilityRecorded
                ? new Response(null, { status: 503 })
                : Response.json(snapshot());
            }
            return undefined;
          },
        );
        renderInInterface(
          appInterface,
          <StrictMode>
            <InterfaceLocaleSelect />
            <App identity={deterministicBrowserIdentity()} />
          </StrictMode>,
        );
        const projects = await screen.findByRole('region', {
          name: 'Projects',
        });
        await fillProjectRegistrationDraft(
          appInterface,
          projects,
          'Independent Project draft DEMO',
        );
        fireEvent.click(
          await within(projects).findByRole('button', {
            name: new RegExp(project.title),
          }),
        );
        await openProjectView(appInterface, projects, 'Tasks');
        const taskRegion = await within(projects).findByRole('region', {
            name: 'Tasks',
          }),
          title = await within(taskRegion).findByRole('textbox', {
            name: 'Task title',
          });
        await waitFor(() => expect(title).toBeEnabled());
        fireEvent.change(title, { target: { value: createdTask.title } });
        if (phase !== 'draft')
          fireEvent.click(
            within(taskRegion).getByRole('button', { name: 'Create Task' }),
          );
        if (phase === 'pending')
          await waitFor(() => expect(finish).toBeTypeOf('function'));
        if (phase === 'uncertain')
          await within(taskRegion).findByText(
            'The result is not confirmed. Retry the same change to safely recover its recorded result.',
          );
        if (phase === 'confirmed')
          await within(taskRegion).findByText('Task change recorded.');
        const panel = await declarationPanel(appInterface, projects, kind);
        if (kind === 'applicability')
          await waitForApplicabilityActivities(appInterface, panel);
        await recordIndependentDeclaration(panel, kind);
        closeSidePanel(appInterface);
        const before = writes.map((write) => ({ ...write }));
        await presentationRoundtrip(
          appInterface,
          () => protectedRequests.length,
        );
        returnToOpenProject(appInterface, projects);
        showProjectView(appInterface, projects, 'Tasks');
        expect(
          within(taskRegion).getByRole('textbox', { name: 'Task title' }),
        ).toHaveValue(createdTask.title);
        expect(writes).toEqual(before);
        if (phase === 'pending') {
          expect(
            within(taskRegion).getByRole('textbox', { name: 'Task title' }),
          ).toBeDisabled();
          created = true;
          await act(async () => {
            finish?.(Response.json(createdTask, { status: 201 }));
          });
          await within(taskRegion).findByText('Task change recorded.');
        }
        if (phase === 'uncertain') {
          fireEvent.click(
            within(taskRegion).getByRole('button', {
              name: 'Retry pending Task change',
            }),
          );
          await within(taskRegion).findByText('Task change recorded.');
          expect(writes).toHaveLength(2);
          expect(writes[1]).toEqual(writes[0]);
        }
        expect(
          within(
            registrationForm(appInterface, projects, 'preparatory'),
          ).getByRole('textbox', { name: 'Project title' }),
        ).toHaveValue('Independent Project draft DEMO');
      },
      20_000,
    );

    it.each(
      (['draft', 'pending', 'uncertain', 'confirmed'] as const).flatMap(
        (phase) =>
          (['applicability', 'next-action'] as const).map((kind) => ({
            phase,
            kind,
          })),
      ),
    )(
      'preserves actual native Project registration $phase and its open exclusions through all locales and independent $kind continuation',
      async ({ phase, kind }) => {
        const createdProject = {
          ...project,
          id: '30000000-0000-4000-8000-000000000099',
          title: 'Independent created Project DEMO',
        };
        const writes: Array<{ body: string | undefined; key: string | null }> =
          [];
        let created = false,
          applicabilityRecorded = false,
          finish: ((response: Response) => void) | undefined;
        const protectedRequests: string[] = [];
        const serveNextAction = nextActionServer();
        installParentServer(
          () => (kind === 'next-action' ? nextActionActor : actor),
          async (path, init) => {
            if (kind === 'next-action') {
              const response = serveNextAction(path, init);
              if (response) return response;
            }
            if (/current-actor|\/projects|\/tasks/u.test(path))
              protectedRequests.push(path);
            if (path === '/api/projects') {
              if (init?.method === 'POST') {
                writes.push({
                  body: typeof init.body === 'string' ? init.body : undefined,
                  key: new Headers(init.headers).get('idempotency-key'),
                });
                if (phase === 'pending' && writes.length === 1)
                  return new Promise((resolve) => {
                    finish = resolve;
                  });
                created = true;
                if (phase === 'uncertain' && writes.length === 1)
                  throw new TypeError(
                    'Synthetic native Project reply loss after commit',
                  );
                return Response.json(createdProject, { status: 201 });
              }
              return Response.json(
                created ? [project, createdProject] : [project],
              );
            }
            if (path === `/api/projects/${createdProject.id}`)
              return Response.json(createdProject);
            if (path === `/api/projects/${createdProject.id}/template`)
              return Response.json({ template: null });
            if (path === `/api/projects/${projectId}/mission-applicability`) {
              if (init?.method === 'POST') {
                applicabilityRecorded = true;
                return Response.json(
                  {
                    action: 'recorded',
                    projectId,
                    factId: 'independent-project-fact-demo',
                    applicabilityRevision: 1,
                  },
                  { status: 201 },
                );
              }
              return applicabilityRecorded
                ? new Response(null, { status: 503 })
                : Response.json(snapshot());
            }
            return undefined;
          },
        );
        renderInInterface(
          appInterface,
          <StrictMode>
            <InterfaceLocaleSelect />
            <App identity={deterministicBrowserIdentity()} />
          </StrictMode>,
        );
        const projects = await screen.findByRole('region', {
          name: 'Projects',
        });
        const createName =
          appInterface === 'current'
            ? 'Create Project'
            : 'Create preparatory Project';
        const registration = () =>
          registrationForm(appInterface, projects, 'preparatory');
        if (kind === 'next-action') {
          fireEvent.click(
            await within(projects).findByRole('button', {
              name: new RegExp(project.title),
            }),
          );
          await declarationPanel(appInterface, projects, kind);
        }
        // Clarity lists the Projects over the opened one; the registration
        // panel opens from that list.
        if (appInterface === 'clarity')
          await showProjectsList(appInterface, projects);
        const form = registration();
        const title = await within(form).findByRole('textbox', {
          name: 'Project title',
        });
        fireEvent.change(title, { target: { value: createdProject.title } });
        changeValue(
          within(form).getByRole('combobox', { name: 'Client' }),
          clientId,
        );
        if (phase !== 'draft')
          fireEvent.click(
            within(form).getByRole('button', { name: createName }),
          );
        if (phase === 'pending')
          await waitFor(() => expect(finish).toBeTypeOf('function'));
        if (phase === 'uncertain')
          await within(projects).findByText(
            'The Project could not be loaded or saved. Please try again.',
          );
        if (phase === 'confirmed')
          await within(projects).findByRole('article', {
            name: createdProject.title,
          });
        if (kind === 'next-action' && phase === 'pending') {
          // Native registration deliberately removes its selected detail while
          // pending. The independent feature must respect that existing exclusion.
          expect(
            screen.queryByRole('region', { name: 'Project next action' }),
          ).not.toBeInTheDocument();
        }
        const before = writes.map((write) => ({ ...write }));
        await presentationRoundtrip(
          appInterface,
          () => protectedRequests.length,
        );
        expect(writes).toEqual(before);
        if (phase === 'pending') {
          expect(
            within(registration()).getByRole('textbox', {
              name: 'Project title',
            }),
          ).toHaveValue(createdProject.title);
          expect(
            within(registration()).getByRole('button', { name: createName }),
          ).toBeDisabled();
          created = true;
          await act(async () => {
            finish?.(Response.json(createdProject, { status: 201 }));
          });
          await within(projects).findByRole('article', {
            name: createdProject.title,
          });
          if (kind === 'next-action') {
            if (appInterface === 'clarity')
              await showProjectsList(appInterface, projects);
            fireEvent.click(
              await within(projects).findByRole('button', {
                name: new RegExp(project.title),
              }),
            );
            const panel = await declarationPanel(appInterface, projects, kind);
            await recordIndependentDeclaration(panel, kind);
            expect(writes).toEqual(before);
          }
        } else {
          if (appInterface === 'clarity')
            await showProjectsList(appInterface, projects);
          fireEvent.click(
            await within(projects).findByRole('button', {
              name: new RegExp(project.title),
            }),
          );
          const panel = await declarationPanel(appInterface, projects, kind);
          if (kind === 'applicability')
            await waitForApplicabilityActivities(appInterface, panel);
          await recordIndependentDeclaration(panel, kind);
          closeSidePanel(appInterface);
          if (appInterface === 'clarity')
            await showProjectsList(appInterface, projects);
          fireEvent.change(
            within(projects).getByRole('searchbox', { name: 'Find Projects' }),
            { target: { value: 'Independent' } },
          );
          fireEvent.change(
            within(projects).getByRole('searchbox', { name: 'Find Projects' }),
            { target: { value: '' } },
          );
          if (phase === 'uncertain') {
            expect(
              within(registration()).getByRole('textbox', {
                name: 'Project title',
              }),
            ).toHaveValue(createdProject.title);
            fireEvent.click(
              within(registration()).getByRole('button', { name: createName }),
            );
            await within(projects).findByRole('article', {
              name: createdProject.title,
            });
            expect(writes).toHaveLength(2);
            expect(writes[1]).toEqual(writes[0]);
          }
          if (phase === 'draft')
            expect(
              within(registration()).getByRole('textbox', {
                name: 'Project title',
              }),
            ).toHaveValue(createdProject.title);
          if (phase === 'confirmed') {
            if (appInterface === 'clarity')
              await showProjectsList(appInterface, projects);
            fireEvent.click(
              await within(projects).findByRole('button', {
                name: new RegExp(createdProject.title),
              }),
            );
            await within(projects).findByRole('article', {
              name: createdProject.title,
            });
            expect(writes).toHaveLength(1);
          }
        }
      },
      20_000,
    );
  },
);
