import { withoutCompanyGrants } from './access/company-grants.test-fixture';
import { describe, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appInterfaces, renderInInterface } from './test/app-interface';
import * as projectInterface from './test/project-interface';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from './test/render-with-interface-locale';
import { App } from './App';
import { deterministicBrowserIdentity } from './access-composition';
import type { ActorContext } from './access-types';
import { changeValue, selectOptionLabels } from './test/select-option';
import { InterfaceLocaleSelect } from './localization/InterfaceLocaleSelect';
import {
  isLifecycleRead,
  preparatoryLifecycle,
} from './project/project-lifecycle.test-fixtures';
import {
  copiedPlanFixture,
  templateFixture,
} from './project/project-template.test-fixtures';

import {
  companyGrants,
  withCompanyGrants,
} from './access/company-grants.test-fixture';
const companyId = '10000000-0000-4000-8000-000000000001';
const clientId = '20000000-0000-4000-8000-000000000001';
const projectId = '30000000-0000-4000-8000-000000000001';
const company = {
  id: companyId,
  displayName: 'Company Demo',

  grants: withoutCompanyGrants(
    companyGrants(
      {
        bundle: 'company_project_access',
        version: 'v1',
        assignmentId: 'project-grant',
      },
      {
        bundle: 'company_task_manager',
        version: 'v1',
        assignmentId: 'task-grant',
      },
    ),
    'company_director_client_access',
  ),
} satisfies NonNullable<ActorContext['activeCompany']>;
const ordinaryActor: ActorContext = {
  internalUserId: 'owner',
  workspaceMembershipId: 'member',
  workspaceId: 'workspace',
  workspaceName: 'Workspace',
  displayName: 'Owner',
  email: 'owner@example.test',
  active: true,
  workspacePermissions: ['client.manage', 'company.manage'],
  activeCompany: company,
};
const templateActor: ActorContext = {
  ...ordinaryActor,
  activeCompany: {
    ...company,
    grants: withCompanyGrants(
      company.grants,
      {
        bundle: 'company_project_stage_advancer',
        version: 'v1',
        assignmentId: 'stage-grant',
      },
      {
        bundle: 'company_project_template_user',
        version: 'v1',
        assignmentId: 'template-grant',
      },
    ),
  },
};
const project = {
  id: projectId,
  companyId,
  clientAccountId: clientId,
  clientDisplayName: 'Independent Client',
  title: 'Independent preparation',
  status: 'preparatory',
  createdAt: '2026-10-16T12:00:00.000Z',
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/#projects');
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe.each(appInterfaces)('in the %s interface', (appInterface) => {
  it('returns from the final historical page to unselected newer Versions before and after exact Project creation', async () => {
    const catalogueReads: string[] = [];
    const writes: { body: unknown; key: string | null }[] = [];
    const createdProjects: (typeof project)[] = [];
    let finishFirstCreation: ((response: Response) => void) | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input.toString(), window.location.origin);
        const path = url.pathname;
        if (path === '/api/access/current-actor')
          return Response.json(templateActor);
        if (path === '/api/companies')
          return Response.json([
            { id: companyId, displayName: company.displayName },
          ]);
        if (path === '/api/activity-log') return Response.json({ events: [] });
        if (path === '/api/operational-home')
          return Response.json({
            companyId,
            today: '2026-10-18',
            summaries: [],
          });
        if (path === '/api/clients')
          return Response.json([
            { id: clientId, displayName: project.clientDisplayName },
          ]);
        if (path === '/api/projects') return Response.json(createdProjects);
        if (path === '/api/assigned-tasks') return Response.json({ tasks: [] });
        if (path === '/api/project-templates') {
          catalogueReads.push(url.search);
          const cursor = url.searchParams.get('beforeVersion');
          expect(cursor === null || cursor === '2').toBe(true);
          return Response.json({
            templates:
              cursor === '2'
                ? [templateFixture]
                : Array.from({ length: 20 }, (_, index) => ({
                    ...templateFixture,
                    version: 21 - index,
                  })),
            headVersion: 21,
            nextBeforeVersion: cursor === '2' ? null : 2,
          });
        }
        if (path === '/api/projects/from-template' && init?.method === 'POST') {
          const body: unknown = JSON.parse(
            typeof init.body === 'string' ? init.body : '{}',
          );
          writes.push({
            body,
            key: new Headers(init.headers).get('idempotency-key'),
          });
          if (writes.length === 1)
            return new Promise<Response>((resolve) => {
              finishFirstCreation = resolve;
            });
          const olderProject = {
            ...project,
            id: '30000000-0000-4000-8000-000000000002',
            title: 'Exact Version 1 Project',
          };
          createdProjects.push(olderProject);
          return Response.json(olderProject, { status: 201 });
        }
        if (path.endsWith('/template'))
          return Response.json({
            template: {
              ...copiedPlanFixture,
              version: path.includes(projectId) ? 20 : 1,
            },
          });
        if (path.endsWith('/tasks'))
          return Response.json({ mutable: true, tasks: [] });
        if (path.endsWith('/eligible-task-assignees'))
          return Response.json({ members: [] });
        if (isLifecycleRead(path)) return Response.json(preparatoryLifecycle);
        return new Response(null, { status: 404 });
      }),
    );
    renderInInterface(
      appInterface,
      <>
        <InterfaceLocaleSelect />
        <App identity={deterministicBrowserIdentity()} />
      </>,
    );
    const projects = await screen.findByRole('region', { name: 'Projects' });
    if (appInterface === 'clarity')
      await within(projects).findByRole('button', { name: 'New Project' });
    const form = () =>
      projectInterface.registrationForm(appInterface, projects, 'template');
    const selector = await within(form()).findByRole('combobox', {
      name: 'Project template',
    });
    changeValue(selector, 'CONSULTING_PREPARATION_ILLUSTRATIVE:21');
    fireEvent.click(
      within(form()).getByRole('button', {
        name: 'Load older Template Versions',
      }),
    );
    const olderSelector = await within(form()).findByRole('combobox', {
      name: 'Project template',
    });
    expect(selectOptionLabels(olderSelector)).toContain(
      'Préparation d’une mission de conseil — Version 1',
    );
    expect(selectOptionLabels(olderSelector)).toContain(
      'Préparation d’une mission de conseil — Version 21',
    );
    expect(
      within(form()).queryByRole('button', {
        name: 'Load older Template Versions',
      }),
    ).not.toBeInTheDocument();
    expect(catalogueReads).toContain('?beforeVersion=2');
    fireEvent.click(
      await within(form()).findByRole('button', {
        name: 'Return to latest Template Versions',
      }),
    );
    const newerSelector = await within(form()).findByRole('combobox', {
      name: 'Project template',
    });
    expect(newerSelector).toHaveAttribute(
      'data-value',
      'CONSULTING_PREPARATION_ILLUSTRATIVE:21',
    );
    expect(selectOptionLabels(newerSelector)).toContain(
      'Préparation d’une mission de conseil — Version 20',
    );
    changeValue(newerSelector, 'CONSULTING_PREPARATION_ILLUSTRATIVE:20');
    changeValue(
      within(form()).getByRole('textbox', { name: 'Project title' }),
      'Exact Version 20 Project',
    );
    changeValue(
      within(form()).getByRole('combobox', { name: 'Client' }),
      clientId,
    );
    fireEvent.click(
      within(form()).getByRole('button', {
        name: 'Create Project from template',
      }),
    );
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).toEqual({
      title: 'Exact Version 20 Project',
      clientAccountId: clientId,
      templateKey: 'CONSULTING_PREPARATION_ILLUSTRATIVE',
      templateVersion: 20,
    });
    expect(writes[0]?.key).toBeTruthy();
    const readsBeforeLocales = [...catalogueReads];
    // The open creation panel keeps its element while its title is translated.
    const creation = form();
    for (const [locale, label] of [
      ['ro', 'Model de Proiect'],
      ['ru', 'Шаблон Проекта'],
      ['fr', 'Modèle de Projet'],
      ['en', 'Project template'],
    ] as const) {
      projectInterface.chooseInterfaceLanguage(appInterface, locale);
      const captured = within(creation).getByRole('combobox', { name: label });
      expect(captured).toHaveAttribute(
        'data-value',
        'CONSULTING_PREPARATION_ILLUSTRATIVE:20',
      );
      expect(captured).toBeDisabled();
      expect(catalogueReads).toEqual(readsBeforeLocales);
      expect(writes).toHaveLength(1);
    }
    await act(async () => {
      if (!finishFirstCreation)
        throw new Error('Expected an observed pending creation.');
      const newerProject = { ...project, title: 'Exact Version 20 Project' };
      createdProjects.push(newerProject);
      finishFirstCreation(Response.json(newerProject, { status: 201 }));
    });
    await within(projects).findByRole('article', {
      name: 'Exact Version 20 Project',
    });
    // Clarity closes the creation panel; its next opening starts afresh.
    if (appInterface === 'current')
      expect(newerSelector).toHaveAttribute('data-value', '');
    else
      expect(
        await within(form()).findByRole('combobox', {
          name: 'Project template',
        }),
      ).toHaveAttribute('data-value', '');
    fireEvent.click(
      within(form()).getByRole('button', {
        name: 'Load older Template Versions',
      }),
    );
    const finalSelector = await within(form()).findByRole('combobox', {
      name: 'Project template',
    });
    changeValue(finalSelector, 'CONSULTING_PREPARATION_ILLUSTRATIVE:1');
    changeValue(
      within(form()).getByRole('textbox', { name: 'Project title' }),
      'Exact Version 1 Project',
    );
    changeValue(
      within(form()).getByRole('combobox', { name: 'Client' }),
      clientId,
    );
    fireEvent.click(
      within(form()).getByRole('button', {
        name: 'Create Project from template',
      }),
    );
    await within(projects).findByRole('article', {
      name: 'Exact Version 1 Project',
    });
    expect(writes[1]?.body).toEqual({
      title: 'Exact Version 1 Project',
      clientAccountId: clientId,
      templateKey: 'CONSULTING_PREPARATION_ILLUSTRATIVE',
      templateVersion: 1,
    });
    if (appInterface === 'current') {
      expect(finalSelector).toHaveAttribute('data-value', '');
      fireEvent.click(
        within(projects).getByRole('button', {
          name: 'Return to latest Template Versions',
        }),
      );
    }
    const afterCreationSelector = await within(form()).findByRole('combobox', {
      name: 'Project template',
    });
    if (appInterface === 'clarity')
      expect(afterCreationSelector).toHaveAttribute('data-value', '');
    changeValue(
      afterCreationSelector,
      'CONSULTING_PREPARATION_ILLUSTRATIVE:20',
    );
    const readsBeforeReload = [...catalogueReads];
    fireEvent.click(
      within(projects).getByRole('button', { name: 'Reload Projects' }),
    );
    await within(projects).findByRole('button', {
      name: 'Exact Version 1 Project Client: Independent Client',
    });
    const reloadedSelector = await within(form()).findByRole('combobox', {
      name: 'Project template',
    });
    expect(reloadedSelector).toHaveAttribute('data-value', '');
    changeValue(reloadedSelector, 'CONSULTING_PREPARATION_ILLUSTRATIVE:20');
    expect(reloadedSelector).toHaveAttribute(
      'data-value',
      'CONSULTING_PREPARATION_ILLUSTRATIVE:20',
    );
    expect(catalogueReads).toEqual([...readsBeforeReload, '']);
  });
});

describe.each(appInterfaces)(
  'authority revalidation in the %s interface',
  (appInterface) => {
    it.each(['Template', 'Stage', 'Configuration'] as const)(
      'preserves ordinary Project and Task work when a real App actor revalidation changes only dedicated %s authority',
      async (authority) => {
        const revalidatedActor: ActorContext =
          authority === 'Configuration'
            ? templateActor
            : authority === 'Template'
              ? ordinaryActor
              : {
                  ...templateActor,
                  activeCompany: {
                    ...company,
                    grants: withCompanyGrants(company.grants, {
                      bundle: 'company_project_template_user',
                      version: 'v1',
                      assignmentId: 'template-grant',
                    }),
                  },
                };
        const initialActor: ActorContext =
          authority === 'Configuration'
            ? {
                ...templateActor,
                activeCompany: {
                  ...templateActor.activeCompany,
                  id: companyId,
                  displayName: company.displayName,

                  grants: withoutCompanyGrants(
                    withCompanyGrants(templateActor.activeCompany?.grants, {
                      bundle: 'company_project_template_configuration',
                      version: 'v1',
                      assignmentId: 'configuration-grant',
                    }),
                    'company_director_client_access',
                  ),
                },
              }
            : templateActor;
        let currentActor = initialActor;
        let returnedUpdatedActor = false;
        vi.stubGlobal(
          'fetch',
          vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const path = new URL(input.toString(), window.location.origin)
              .pathname;
            if (path === '/api/access/current-actor') {
              if (currentActor === revalidatedActor)
                returnedUpdatedActor = true;
              return Response.json(currentActor);
            }
            if (
              authority === 'Configuration' &&
              path.endsWith(
                '/project-templates/CONSULTING_PREPARATION_ILLUSTRATIVE/versions',
              ) &&
              init?.method === 'POST'
            ) {
              currentActor = revalidatedActor;
              return new Response(null, { status: 403 });
            }
            if (path === '/api/companies' && init?.method === 'POST') {
              // A failed public operation revalidates the selected Company actor.
              // No administration mutation or Client-authority callback is involved.
              currentActor = revalidatedActor;
              return new Response(null, { status: 403 });
            }
            if (path === '/api/companies')
              return Response.json([
                { id: companyId, displayName: company.displayName },
              ]);
            if (path === '/api/activity-log')
              return Response.json({ events: [] });
            if (path === '/api/operational-home')
              return Response.json({
                companyId,
                today: '2026-10-16',
                summaries: [
                  { kind: 'active_clients', count: 1 },
                  { kind: 'open_projects', count: 1 },
                  { kind: 'overdue_tasks', count: 0 },
                ],
              });
            if (path === '/api/clients')
              return Response.json([
                { id: clientId, displayName: project.clientDisplayName },
              ]);
            if (path === '/api/projects') return Response.json([project]);
            if (path === `/api/projects/${projectId}`)
              return Response.json(project);
            if (path === '/api/project-templates')
              return Response.json({
                templates: [templateFixture],
                headVersion: 1,
                nextBeforeVersion: null,
              });
            if (path === `/api/projects/${projectId}/template`)
              return Response.json({ template: copiedPlanFixture });
            if (path === `/api/projects/${projectId}/stage-progress`)
              return Response.json({
                progress: {
                  currentStageKey: 'scoping',
                  currentStageTitle: 'Cadrage',
                  stageRevision: 0,
                  nextStage: { key: 'preparation', title: 'Préparation' },
                  requiredTasks: copiedPlanFixture.stages[0].tasks.map(
                    (task) => ({
                      ...task,
                      status: 'done',
                      version: 2,
                    }),
                  ),
                  gate:
                    currentActor === revalidatedActor
                      ? 'advance_authority_required'
                      : 'ready',
                  canAdvance: currentActor !== revalidatedActor,
                  transitions: [],
                },
              });
            if (path === `/api/projects/${projectId}/tasks`)
              return Response.json({ mutable: true, tasks: [] });
            if (path === `/api/projects/${projectId}/eligible-task-assignees`)
              return Response.json({ members: [] });
            if (path === '/api/assigned-tasks')
              return Response.json({ tasks: [] });
            if (isLifecycleRead(path))
              return Response.json(preparatoryLifecycle);
            return new Response(null, { status: 404 });
          }),
        );
        renderInInterface(
          appInterface,
          <App identity={deterministicBrowserIdentity()} />,
        );
        const projects = await screen.findByRole('region', {
          name: 'Projects',
        });
        if (appInterface === 'clarity')
          await within(projects).findByRole('button', { name: 'New Project' });
        const manualForm = projectInterface.registrationForm(
          appInterface,
          projects,
          'preparatory',
        );
        changeValue(
          within(manualForm).getByRole('textbox', {
            name: 'Project title',
          }),
          'Preserve this manual Project draft',
        );
        changeValue(
          within(manualForm).getByRole('combobox', { name: 'Client' }),
          clientId,
        );

        if (appInterface === 'clarity')
          fireEvent.click(
            within(manualForm).getByRole('button', { name: 'Close' }),
          );
        fireEvent.click(
          await within(projects).findByRole('button', {
            name: `${project.title} Client: ${project.clientDisplayName}`,
          }),
        );
        const planName =
          appInterface === 'clarity'
            ? /^Plan copied from .* version 1$/u
            : 'Plan copied from template';
        const opened = await within(projects).findByRole('article', {
          name: project.title,
        });
        projectInterface.showProjectView(appInterface, opened, 'Plan');
        await within(opened).findByRole('region', { name: planName });
        projectInterface.showProjectView(appInterface, opened, 'Tasks');
        const tasks = await within(projects).findByRole('region', {
          name: 'Tasks',
        });
        const taskTitle = await within(tasks).findByRole('textbox', {
          name: 'Task title',
        });
        changeValue(taskTitle, 'Preserve this independent Task draft');
        function openClaritySection(hash: string) {
          act(() => {
            window.history.pushState(null, '', '/#' + hash);
            window.dispatchEvent(new HashChangeEvent('hashchange'));
          });
        }
        const navigation = screen.getByRole('navigation', {
          name: 'Primary navigation',
        });
        if (authority === 'Configuration') {
          if (appInterface === 'clarity')
            openClaritySection('project-templates');
          let configuration = await screen.findByRole('region', {
            name: 'Template Versions',
          });
          if (appInterface === 'clarity') {
            fireEvent.click(
              await within(configuration).findByRole('button', {
                name: new RegExp(templateFixture.title, 'u'),
              }),
            );
            const detail = screen.getByRole('dialog', {
              name: templateFixture.title,
            });
            fireEvent.click(
              within(detail).getByRole('button', {
                name: 'Publish a Template successor',
              }),
            );
            configuration = screen.getByRole('dialog', {
              name: 'Publish a Template successor',
            });
          }
          changeValue(
            await within(configuration).findByRole('textbox', {
              name: 'Required Task 1 title',
            }),
            'Rejected dedicated publication',
          );
          fireEvent.click(
            within(configuration).getByRole('button', {
              name: 'Publish successor Version',
            }),
          );
          if (appInterface === 'current')
            await screen.findByText(
              'A separate Company Project Template Configuration grant is required to publish.',
            );
          else
            await waitFor(() => expect(configuration).not.toBeInTheDocument());
        } else {
          if (appInterface === 'clarity') openClaritySection('companies');
          else
            fireEvent.click(
              within(navigation).getByRole('link', { name: 'Companies' }),
            );
          const registration = await screen.findByRole('region', {
            name: 'Provider Company',
          });
          changeValue(
            within(registration).getByRole('textbox', {
              name: 'Company display name',
            }),
            'Attempted Company',
          );
          fireEvent.click(
            within(registration).getByRole('button', {
              name: 'Register Company',
            }),
          );
          await within(registration).findByText(
            'You do not have permission to register or view Companies in this Workspace.',
          );
        }
        await waitFor(() => expect(returnedUpdatedActor).toBe(true));

        if (appInterface === 'clarity') {
          openClaritySection('projects');
          const back = within(projects).queryByRole('button', {
            name: 'Return to ' + project.title,
          });
          if (back) fireEvent.click(back);
        } else
          fireEvent.click(
            within(navigation).getByRole('link', { name: 'Projects' }),
          );
        const retainedProjects = screen.getByRole('region', {
          name: 'Projects',
        });
        const retainedProject = within(retainedProjects).getByRole('article', {
          name: project.title,
        });
        expect(retainedProject).toBe(opened);
        expect(taskTitle).toBeInTheDocument();
        expect(taskTitle).toHaveValue('Preserve this independent Task draft');
        if (appInterface === 'clarity' && authority !== 'Template')
          projectInterface.showProjectView(
            appInterface,
            retainedProject,
            'Plan',
          );
        if (authority === 'Template') {
          if (appInterface === 'clarity')
            expect(
              within(retainedProject).queryByRole('tab', { name: 'Plan' }),
            ).not.toBeInTheDocument();
          expect(
            within(retainedProjects).queryByRole('combobox', {
              name: 'Project template',
            }),
          ).not.toBeInTheDocument();
          expect(
            within(retainedProjects).queryByRole('region', {
              name: planName,
            }),
          ).not.toBeInTheDocument();
        } else if (authority === 'Stage') {
          expect(
            within(retainedProjects).getByRole('region', {
              name: planName,
            }),
          ).toBeInTheDocument();
          projectInterface.showProjectView(
            appInterface,
            retainedProject,
            'Current work',
          );
          await within(retainedProjects).findByText(
            'Explicit stage-advance access is required.',
          );
          expect(
            within(retainedProjects).getByRole('button', {
              name: 'Advance to Préparation',
            }),
          ).toBeDisabled();
        }
        if (authority === 'Configuration') {
          expect(
            within(retainedProjects).getByRole('region', { name: planName }),
          ).toBeInTheDocument();
        }
        const retainedForm = projectInterface.registrationForm(
          appInterface,
          retainedProjects,
          'preparatory',
        );
        expect(
          within(retainedForm).getByRole('textbox', {
            name: 'Project title',
          }),
        ).toHaveValue('Preserve this manual Project draft');
        expect(
          within(retainedForm).getByRole('combobox', {
            name: 'Client',
          }),
        ).toHaveTextContent(project.clientDisplayName);
        if (appInterface === 'clarity') {
          fireEvent.click(
            within(retainedForm).getByRole('button', { name: 'Close' }),
          );
          if (authority === 'Template') {
            fireEvent.click(
              within(retainedProjects).getByRole('button', {
                name: 'New Project',
              }),
            );
            const chooser = screen.getByRole('dialog', { name: 'New Project' });
            expect(
              within(chooser).queryByRole('button', {
                name: 'From a template',
              }),
            ).not.toBeInTheDocument();
          }
        }
        if (authority === 'Configuration') {
          expect(
            await within(
              projectInterface.registrationForm(
                appInterface,
                retainedProjects,
                'template',
              ),
            ).findByRole('combobox', {
              name: 'Project template',
            }),
          ).toBeInTheDocument();
          expect(
            screen.queryByDisplayValue('Rejected dedicated publication'),
          ).not.toBeInTheDocument();
          if (appInterface === 'clarity') {
            openClaritySection('project-templates');
            const versions = await screen.findByRole('region', {
              name: 'Template Versions',
            });
            fireEvent.click(
              await within(versions).findByRole('button', {
                name: new RegExp(templateFixture.title, 'u'),
              }),
            );
          }
          expect(
            await screen.findByText(
              'A separate Company Project Template Configuration grant is required to publish.',
            ),
          ).toBeInTheDocument();
        }
      },
    );
  },
);

describe.each(appInterfaces)('in the %s interface', (appInterface) => {
  it('shows a blocked copied stage then explicitly advances with an unchanged retry and reloads immutable history', async () => {
    const actor: ActorContext = {
      ...templateActor,
      activeCompany: {
        ...templateActor.activeCompany,
        ...company,
        grants: withCompanyGrants(
          company.grants,
          {
            bundle: 'company_project_template_user',
            version: 'v1',
            assignmentId: 'template-grant',
          },
          {
            bundle: 'company_project_stage_advancer',
            version: 'v1',
            assignmentId: 'stage-grant',
          },
        ),
      },
    };
    let done = false;
    let advanced = false;
    const writes: {
      body: string | undefined;
      key: string | null;
      contentType: string | null;
    }[] = [];
    const requiredTasks = copiedPlanFixture.stages[0].tasks.map((task) => ({
      ...task,
      status: 'todo',
      version: 1,
    }));
    const transition = {
      projectId,
      transitionId: '40000000-0000-4000-8000-000000000001',
      stageRevision: 1,
      fromStageKey: 'scoping',
      fromStageTitle: 'Cadrage',
      toStageKey: 'preparation',
      toStageTitle: 'Préparation',
      occurredAt: '2026-10-18T12:00:00.000Z',
      actor: {
        internalUserId: 'owner',
        workspaceMembershipId: 'member',
        displayName: 'Owner',
      },
      requiredTasks: requiredTasks.map((task) => ({
        taskId: task.taskId,
        version: 2,
      })),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = new URL(input.toString(), window.location.origin).pathname;
        if (path === '/api/access/current-actor') return Response.json(actor);
        if (path === '/api/companies')
          return Response.json([
            { id: companyId, displayName: company.displayName },
          ]);
        if (path === '/api/activity-log') return Response.json({ events: [] });
        if (path === '/api/operational-home')
          return Response.json({
            companyId,
            today: '2026-10-18',
            summaries: [],
          });
        if (path === '/api/clients')
          return Response.json([
            { id: clientId, displayName: project.clientDisplayName },
          ]);
        if (path === '/api/projects') return Response.json([project]);
        if (path === `/api/projects/${projectId}`)
          return Response.json(project);
        if (path === '/api/project-templates')
          return Response.json({ templates: [templateFixture] });
        if (path === `/api/projects/${projectId}/template`)
          return Response.json({ template: copiedPlanFixture });
        if (path === `/api/projects/${projectId}/stage-progress`)
          return Response.json({
            progress: {
              currentStageKey: advanced ? 'preparation' : 'scoping',
              currentStageTitle: advanced ? 'Préparation' : 'Cadrage',
              stageRevision: advanced ? 1 : 0,
              nextStage: advanced
                ? null
                : { key: 'preparation', title: 'Préparation' },
              requiredTasks: advanced
                ? copiedPlanFixture.stages[1].tasks.map((task) => ({
                    ...task,
                    status: 'todo',
                    version: 1,
                  }))
                : requiredTasks.map((task) => ({
                    ...task,
                    status: done ? 'done' : 'todo',
                    version: done ? 2 : 1,
                  })),
              gate: advanced
                ? 'last_supported_stage'
                : done
                  ? 'ready'
                  : 'required_tasks_incomplete',
              canAdvance: done && !advanced,
              transitions: advanced ? [transition] : [],
            },
          });
        if (path === `/api/projects/${projectId}/stage-advance`) {
          writes.push({
            body: typeof init?.body === 'string' ? init.body : undefined,
            key: new Headers(init?.headers).get('idempotency-key'),
            contentType: new Headers(init?.headers).get('content-type'),
          });
          advanced = true;
          return writes.length === 1
            ? new Response(null, { status: 503 })
            : Response.json(
                {
                  projectId,
                  transitionId: transition.transitionId,
                  stageRevision: 1,
                  fromStageKey: 'scoping',
                  toStageKey: 'preparation',
                },
                { status: 201 },
              );
        }
        if (path === `/api/projects/${projectId}/tasks`)
          return Response.json({ mutable: true, tasks: [] });
        if (path === `/api/projects/${projectId}/eligible-task-assignees`)
          return Response.json({ members: [] });
        if (isLifecycleRead(path)) return Response.json(preparatoryLifecycle);
        return new Response(null, { status: 404 });
      }),
    );
    renderInInterface(
      appInterface,
      <App identity={deterministicBrowserIdentity()} />,
    );
    const projects = await screen.findByRole('region', { name: 'Projects' });
    fireEvent.click(
      await within(projects).findByRole('button', {
        name: `${project.title} Client: ${project.clientDisplayName}`,
      }),
    );
    // Clarity shows the copied stage in the mission space's current work.
    projectInterface.showProjectView(
      appInterface,
      await within(projects).findByRole('article', { name: project.title }),
      'Current work',
    );
    const stage = await within(projects).findByRole('region', {
      name: 'Project stage',
    });
    await within(stage).findByText(
      'Complete both required Tasks before advancing. Cancelled Tasks do not satisfy this gate.',
    );
    expect(
      within(stage).getByRole('button', { name: 'Advance to Préparation' }),
    ).toBeDisabled();
    done = true;
    fireEvent.click(
      within(stage).getByRole('button', { name: 'Reload stage progress' }),
    );
    const advance = await within(stage).findByRole('button', {
      name: 'Advance to Préparation',
    });
    await waitFor(() => expect(advance).toBeEnabled());
    fireEvent.click(advance);
    await within(stage).findByText(
      'The stage change could not be confirmed. Retry the exact same intent explicitly.',
    );
    fireEvent.click(
      within(stage).getByRole('button', { name: 'Retry stage advance' }),
    );
    await within(stage).findByText(
      'Last supported stage. No further transition is available.',
    );
    expect(writes).toHaveLength(2);
    expect(writes[0]?.contentType).toBe('application/json');
    expect(writes[1]).toEqual(writes[0]);
    expect(writes[0]?.body).toBe(
      JSON.stringify({
        expectedStageKey: 'scoping',
        expectedStageRevision: 0,
        targetStageKey: 'preparation',
      }),
    );
    expect(within(stage).getByText('Owner')).toBeInTheDocument();
    expect(
      within(stage).getByRole('heading', { name: 'Stage history' }),
    ).toBeInTheDocument();
  });
});
