import {
  chooseMissionCompany,
  missionInterfaces,
  missionProjectRows,
  missionProjects,
  openMissionInterface,
  openPreparatoryProjectForm,
  showMissionList,
} from './clarity.fixture';
import { expectValue, selectOption } from './select-option';
import { expect, test } from '@playwright/test';
import {
  actorContextFixture,
  preparatoryLifecycle,
  operationalHomeFixture,
  unassignedResponsibility,
} from './actor-context.fixture';
import { companyGrants } from '../src/access/company-grants.test-fixture';
import { projectDocumentGrants } from '../src/project/project-document-grants.test-fixture';

for (const mode of missionInterfaces) {
  test.describe(mode, () => {
    test(`filters loaded Projects without losing detail or exact retry`, async ({
      page,
    }, testInfo) => {
      const company = { id: 'company-filter', displayName: 'PRISMA-PRIM' };
      const clients = [
        {
          id: 'client-alpha',
          displayName: 'Alpha Advisory',
          relatedToActiveCompany: true,
        },
        {
          id: 'client-beta',
          displayName: 'Beta Certification',
          relatedToActiveCompany: true,
        },
      ];
      const firstProject = {
        id: 'project-beta',
        companyId: company.id,
        clientAccountId: clients[1].id,
        clientDisplayName: clients[1].displayName,
        title: 'ISO preparation',
        status: 'preparatory',
        createdAt: '2026-09-19T08:00:00.000Z',
      };
      const secondProject = {
        id: 'project-alpha',
        companyId: company.id,
        clientAccountId: clients[0].id,
        clientDisplayName: clients[0].displayName,
        title: 'ISO preparation',
        status: 'preparatory',
        createdAt: '2026-09-19T09:00:00.000Z',
      };
      const reopenedProject = {
        ...secondProject,
        title: 'ISO 9001 preparation',
      };
      const createdProject = {
        ...secondProject,
        id: 'project-created',
        title: 'New audit preparation',
      };
      const projects = [firstProject, secondProject];
      const createKeys: string[] = [];
      let projectReads = 0;

      await page.route('**/api/**', (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        const companyContext = request.headers()['x-company-context-id'];
        if (path === '/api/access/current-actor')
          return route.fulfill({
            json: {
              ...actorContextFixture,
              workspacePermissions: ['client.manage'],
              ...(companyContext
                ? {
                    activeCompany: {
                      ...company,

                      grants: companyGrants(
                        ...projectDocumentGrants([
                          'document.read',
                          'document.project.manage',
                        ]),
                        {
                          bundle: 'company_task_manager',
                          version: 'v1',
                          assignmentId: 'task-grant',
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
        if (path === '/api/companies')
          return route.fulfill({ json: [company] });
        if (path === '/api/activity-log')
          return route.fulfill({ json: { events: [] } });
        if (path === '/api/operational-home')
          return route.fulfill({
            json: operationalHomeFixture(company.id, {
              active_clients: clients.length,
              open_projects: projects.length,
              overdue_tasks: 0,
            }),
          });
        if (path === '/api/clients') return route.fulfill({ json: clients });
        if (path === '/api/projects' && request.method() === 'POST') {
          const key = request.headers()['idempotency-key'];
          if (key) createKeys.push(key);
          if (createKeys.length === 1) return route.fulfill({ status: 500 });
          projects.push(createdProject);
          return route.fulfill({ status: 201, json: createdProject });
        }
        if (path === '/api/projects') {
          projectReads += 1;
          return route.fulfill({ json: projects });
        }
        if (path === `/api/projects/${secondProject.id}`)
          return route.fulfill({ json: reopenedProject });
        if (path.endsWith('/eligible-task-assignees'))
          return route.fulfill({ json: { members: [] } });
        if (path.endsWith('/responsible'))
          return route.fulfill({ json: unassignedResponsibility });
        if (path.endsWith('/lifecycle'))
          return route.fulfill({ json: preparatoryLifecycle });
        if (path.endsWith('/tasks'))
          return route.fulfill({ json: { mutable: true, tasks: [] } });
        if (path === '/api/assigned-tasks')
          return route.fulfill({ json: { tasks: [] } });
        if (path === '/api/documents') return route.fulfill({ json: [] });
        if (path.endsWith('/documents'))
          return route.fulfill({ json: { mutable: true, documents: [] } });
        return route.fulfill({ status: 404 });
      });

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openMissionInterface(page, mode, '/#projects');
      await chooseMissionCompany(page, mode, company.id);
      await openMissionInterface(page, mode, '/#projects');

      const projectsRegion = missionProjects(page, mode);
      const list = missionProjectRows(projectsRegion, mode);
      await expect(list.getByRole('button')).toHaveCount(2);
      expect(await list.getByRole('button').allTextContents()).toEqual([
        `${firstProject.title} Client: ${firstProject.clientDisplayName}`,
        `${secondProject.title} Client: ${secondProject.clientDisplayName}`,
      ]);
      const readsAfterLoad = projectReads;
      await expect(list.getByText(/Alpha Advisory/).last()).toBeVisible();
      await expect(list.getByText(/Beta Certification/).last()).toBeVisible();

      const search = page.getByRole('searchbox', { name: 'Find Projects' });
      await search.fill('aLpHa');
      await expect(
        list.getByRole('button', {
          name: `${secondProject.title} Client: ${secondProject.clientDisplayName}`,
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        list.getByRole('button', {
          name: `${firstProject.title} Client: ${firstProject.clientDisplayName}`,
          exact: true,
        }),
      ).toHaveCount(0);
      // The current interface reads the Projects once; Clarity may read them
      // again while it settles, and a search must add no read either way.
      expect(projectReads).toBe(mode === 'current' ? 1 : readsAfterLoad);

      await list
        .getByRole('button', {
          name: `${secondProject.title} Client: ${secondProject.clientDisplayName}`,
          exact: true,
        })
        .click();
      await expect(
        page.getByRole('heading', { name: reopenedProject.title }),
      ).toBeVisible();
      if (mode === 'current')
        await expect(
          list.getByRole('button', {
            name: `${reopenedProject.title} Client: ${reopenedProject.clientDisplayName}`,
            exact: true,
          }),
        ).toBeVisible();
      const taskDraft = 'Keep this draft while its Project row is hidden';
      await page.getByLabel('Task title').fill(taskDraft);
      if (mode === 'current') {
        await search.fill('beta');
        await expect(
          page.getByRole('heading', { name: reopenedProject.title }),
        ).toBeVisible();
        await expectValue(page.getByLabel('Task title'), taskDraft);
      } else {
        await showMissionList(projectsRegion, mode);
        await expect(search).toHaveValue('aLpHa');
        await search.fill('alpha');
        await list
          .getByRole('button', { name: new RegExp(reopenedProject.title, 'u') })
          .click();
        await expect(
          page.getByRole('heading', { name: reopenedProject.title }),
        ).toBeVisible();
        await expectValue(page.getByLabel('Task title'), taskDraft);
        await showMissionList(projectsRegion, mode);
      }

      await search.fill('no matching project');
      await expect(
        page.getByText('No Project matches this search.'),
      ).toBeVisible();
      await expect(
        page.getByText('No Projects for this Company yet.'),
      ).toHaveCount(0);

      await search.fill('new');
      await openPreparatoryProjectForm(projectsRegion, mode);
      const create = page.getByRole('button', {
        name:
          mode === 'current' ? 'Create Project' : 'Create preparatory Project',
        exact: true,
      });
      await page.getByLabel('Project title').fill(createdProject.title);
      await selectOption(
        page.getByLabel('Client', { exact: true }),
        createdProject.clientAccountId,
      );
      await create.click();
      await expect(page.getByRole('alert')).toHaveText(
        'The Project could not be loaded or saved. Please try again.',
      );
      if (mode === 'current') await search.fill('new audit');
      await create.click();
      await expect(
        page.getByRole('heading', { name: createdProject.title }),
      ).toBeVisible();
      await showMissionList(projectsRegion, mode);
      await expect(
        list.getByRole('button', {
          name: `${createdProject.title} Client: ${createdProject.clientDisplayName}`,
          exact: true,
        }),
      ).toBeVisible();
      expect(createKeys).toHaveLength(2);
      expect(createKeys[0]).toBe(createKeys[1]);

      await search.focus();
      await expect(search).toBeFocused();
      // Clarity's inputs show their focus as a shadow, not an outline.
      expect(
        await search.evaluate((element, clarity) => {
          const style = getComputedStyle(element);
          return clarity ? style.boxShadow : style.outlineStyle;
        }, mode === 'clarity'),
      ).not.toBe('none');
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      for (const id of [
        company.id,
        ...clients.map((client) => client.id),
        ...projects.map((project) => project.id),
      ])
        await expect(page.getByText(id, { exact: true })).toHaveCount(0);
      await page.screenshot({
        path: testInfo.outputPath('project-filtering.png'),
        fullPage: true,
      });
    });
  });
}
