import {
  chooseMissionCompany,
  missionInterfaces,
  missionProjectRows,
  missionProjects,
  openMissionDetailSection,
  openMissionInterface,
  openPreparatoryProjectForm,
  showMissionList,
} from './clarity.fixture';
import { withoutCompanyGrants } from '../src/access/company-grants.test-fixture';
import { selectOption } from './select-option';
import { expect, test } from '@playwright/test';
import {
  actorContextFixture,
  preparatoryLifecycle,
  unassignedResponsibility,
} from './actor-context.fixture';
import { companyGrants } from '../src/access/company-grants.test-fixture';

for (const mode of missionInterfaces) {
  test.describe(mode, () => {
    test('registers and reopens a Company preparatory Project after reload', async ({
      page,
    }, testInfo) => {
      const company = { id: 'company-projects', displayName: 'PRISMA-PRIM' };
      const client = {
        id: 'client-projects',
        displayName: 'Synthetic Client',
        relatedToActiveCompany: true,
      };
      const project = {
        id: 'project-238',
        companyId: company.id,
        clientAccountId: client.id,
        clientDisplayName: client.displayName,
        title: 'ISO 9001 consulting preparation',
        status: 'preparatory',
        createdAt: '2026-09-19T00:00:00.000Z',
      };
      let registered = false;
      let denied = false;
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

                      grants: withoutCompanyGrants(
                        companyGrants({
                          bundle: 'company_project_access',
                          version: 'v1',
                          assignmentId: 'project-grant',
                        }),
                        'company_director_client_access',
                      ),
                    },
                  }
                : {}),
            },
          });
        if (path === '/api/companies')
          return route.fulfill({ json: [company] });
        if (path === '/api/activity-log')
          return route.fulfill({
            json: {
              events:
                registered && !denied
                  ? [
                      {
                        id: 'project-event',
                        action: 'project.created',
                        occurredAt: project.createdAt,
                        actor: {
                          internalUserId: actorContextFixture.internalUserId,
                          displayName: actorContextFixture.displayName,
                        },
                        target: {
                          type: 'project',
                          projectId: project.id,
                          projectTitle: project.title,
                          companyId: company.id,
                        },
                        metadata: {},
                      },
                    ]
                  : [],
            },
          });
        if (path === '/api/clients') return route.fulfill({ json: [client] });
        if (path.startsWith('/api/projects')) {
          if (denied) return route.fulfill({ status: 403 });
          expect(request.headers()['x-company-context-id']).toBe(company.id);
          if (path.endsWith('/responsible'))
            return route.fulfill({ json: unassignedResponsibility });
          if (path.endsWith('/lifecycle'))
            return route.fulfill({ json: preparatoryLifecycle });
          if (request.method() === 'POST') {
            expect(request.postDataJSON()).toEqual({
              title: project.title,
              clientAccountId: client.id,
            });
            expect(request.headers()['idempotency-key']).toBeTruthy();
            registered = true;
            return route.fulfill({ status: 201, json: project });
          }
          return route.fulfill({
            json:
              path === '/api/projects'
                ? registered
                  ? [project]
                  : []
                : project,
          });
        }
        return route.fulfill({ status: 404 });
      });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openMissionInterface(page, mode, '/#projects');
      await chooseMissionCompany(page, mode, company.id);
      await openMissionInterface(page, mode, '/#projects');
      await expect(
        page.getByText('No Projects for this Company yet.'),
      ).toBeVisible();
      await openPreparatoryProjectForm(missionProjects(page, mode), mode);
      const create = page.getByRole('button', {
        name:
          mode === 'current' ? 'Create Project' : 'Create preparatory Project',
        exact: true,
      });
      const clientLabel =
        mode === 'current'
          ? page.locator('label[for="project-client"]')
          : page
              .getByRole('dialog')
              .locator('label')
              .filter({ hasText: /^Client$/u });
      const clientSelect = page.getByLabel('Client', { exact: true });
      const [clientLabelBounds, clientSelectBounds] = await Promise.all([
        clientLabel.boundingBox(),
        clientSelect.boundingBox(),
      ]);
      if (!clientLabelBounds || !clientSelectBounds)
        throw new Error('The Project Client field must be visible');
      expect(Math.abs(clientLabelBounds.x - clientSelectBounds.x)).toBeLessThan(
        2,
      );
      expect(clientSelectBounds.y).toBeGreaterThanOrEqual(
        clientLabelBounds.y + clientLabelBounds.height,
      );
      await page.screenshot({
        path: testInfo.outputPath('projects-empty.png'),
        fullPage: true,
      });
      await create.click();
      await expect(page.getByRole('alert')).toHaveText(
        'Enter a title of 1–200 characters and select a Client.',
      );
      await page.getByLabel('Project title').fill(project.title);
      await selectOption(page.getByLabel('Client', { exact: true }), client.id);
      await create.click();
      await expect(
        page.getByRole('heading', { name: project.title }),
      ).toBeVisible();
      await page.reload();
      const projectRow = missionProjectRows(missionProjects(page, mode), mode)
        .getByRole(mode === 'current' ? 'listitem' : 'row')
        .filter({ hasText: project.title });
      const rowRegistration =
        mode === 'current'
          ? projectRow.getByText('Registered:')
          : projectRow.getByRole('time');
      await expect(rowRegistration).toBeVisible();
      await expect(
        mode === 'current'
          ? rowRegistration.getByRole('time')
          : rowRegistration,
      ).toHaveAttribute('datetime', project.createdAt);
      await expect(projectRow).not.toContainText(project.createdAt);
      if (mode === 'current') {
        const [rowButtonBounds, rowRegistrationBounds] = await Promise.all([
          projectRow.getByRole('button').boundingBox(),
          rowRegistration.boundingBox(),
        ]);
        if (!rowButtonBounds || !rowRegistrationBounds)
          throw new Error(
            'The Project row and its registration time must be visible',
          );
        expect(rowRegistrationBounds.y).toBeGreaterThanOrEqual(
          rowButtonBounds.y + rowButtonBounds.height,
        );
      }
      await projectRow.getByRole('button').click();
      await expect(
        page.getByRole('heading', { name: project.title }),
      ).toBeVisible();
      const projectDetail = page.getByRole('article', { name: project.title });
      await expect(
        projectDetail.getByText(`Client: ${client.displayName}`),
      ).toBeVisible();
      const detailRegistration = projectDetail.getByText('Registered:');
      await expect(detailRegistration).toBeVisible();
      await expect(detailRegistration.getByRole('time')).toHaveAttribute(
        'datetime',
        project.createdAt,
      );
      await expect(
        projectDetail.getByText(
          'Preparation only. This record does not authorize work to start.',
        ),
      ).toBeVisible();
      const lifecycle = await openMissionDetailSection(
        projectDetail,
        mode,
        'lifecycle',
        'Lifecycle',
      );
      await expect(
        lifecycle.getByText('Preparatory', { exact: true }),
      ).toBeVisible();
      if (mode === 'clarity') await page.keyboard.press('Escape');
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: testInfo.outputPath('projects-reopened.png'),
        fullPage: true,
      });
      await page.goto('/#activity');
      const activity = page.getByRole('region', {
        name: 'Activity Log',
        exact: true,
      });
      await expect(
        activity.getByText(
          `${actorContextFixture.displayName} created a preparatory Project`,
        ),
      ).toBeVisible();
      await expect(
        activity.getByText(`Target: Project: ${project.title}`),
      ).toBeVisible();
      await openMissionInterface(page, mode, '/#projects');
      await page
        .getByRole('button', {
          name: `${project.title} Client: ${project.clientDisplayName}`,
        })
        .click();
      // The list is only left once the opened Project has replaced it.
      await expect(
        page.getByRole('heading', { name: project.title }),
      ).toBeVisible();
      denied = true;
      await showMissionList(missionProjects(page, mode), mode);
      await page.getByRole('button', { name: 'Reload Projects' }).click();
      await expect(
        page.getByRole('alert').filter({
          hasText:
            /^Project access and Client read access are required for this Company\.$/,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { name: project.title }),
      ).toHaveCount(0);
      await page.screenshot({
        path: testInfo.outputPath('projects-denied.png'),
        fullPage: true,
      });
    });
  });
}
