import {
  contractInterfaces,
  type ContractInterface,
  openInInterface,
  selectContractLanguage,
  navigateContractSection,
} from './contract-navigation.fixture';
import { removeRoute } from './route-removal';
import { randomUUID } from 'node:crypto';
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
  type Route,
} from '@playwright/test';
import { selectOption } from './select-option';

// A Clarity side panel covers the page; dismiss it before the next action.
async function closeSidePanel(page: Page, mode: ContractInterface) {
  if (mode !== 'clarity') return;
  const layer = page.locator('.clarity-layer--side:visible');
  if (await layer.count()) {
    await layer
      .getByRole('button', { name: 'Close', exact: true })
      .first()
      .click();
    await expect(layer).toHaveCount(0);
  }
}

const apiOrigin = 'http://127.0.0.1:4174';
const owner = {
  'x-test-external-provider': 'local-demo',
  'x-test-external-subject': 'workspace-owner',
  'x-test-display-name': 'Workspace Owner',
  'x-test-email': 'owner@example.test',
};
const ada = {
  'x-test-external-provider': 'local-demo',
  'x-test-external-subject': 'local-demonstration-user',
  'x-test-display-name': 'Ada Ionescu',
  'x-test-email': 'ada@example.test',
};
const sourceTitles = [
  'Clarifier la demande',
  'Confirmer le périmètre',
  'Recueillir le questionnaire',
  'Préparer le plan',
];

// Real UI, API and disposable PostgreSQL. Only grant configuration uses the
// administrator API; the Client, Project, assignment and completion use UI.
for (const { mode, suffix: interfaceSuffix } of contractInterfaces) {
  test(`creates and reopens a copied illustrative Project plan and completes an explicitly assigned Task${interfaceSuffix}`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const narrow = testInfo.project.name.endsWith('narrow');
    const suffix =
      (narrow ? 'Narrow' : 'Desktop') + (mode === 'clarity' ? '-clarity' : '');
    const clientTitle = `Template acceptance Client ${suffix}`;
    const projectTitle = `Préparation {originale} — Демо ${suffix}`;
    const companyId = required('ACCEPTANCE_PRIMARY_COMPANY_ID');
    const membershipId = required('ACCEPTANCE_PRIMARY_MEMBERSHIP_ID');
    await grantTemplate(page.request, membershipId, companyId);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openInInterface(page, mode, '/');
    await expect(
      mode === 'clarity'
        ? page.getByText(/Hello, Ada Ionescu/u)
        : page.getByRole('heading', { name: 'Hello, Ada Ionescu.' }),
    ).toBeVisible();
    if (mode === 'current' && narrow)
      await page.getByRole('button', { name: 'Open navigation' }).click();
    await selectOption(
      page.getByRole('combobox', { name: 'Active Company', exact: true }),
      companyId,
    );
    if (mode === 'current' && narrow)
      await page.getByRole('button', { name: 'Close navigation' }).click();
    await navigateContractSection(page, mode, 'Clients', 'clients', narrow);
    const clients =
      mode === 'clarity'
        ? page.locator('main')
        : page.locator('.client-workspace');
    await clients
      .getByRole('button', { name: 'New Client', exact: true })
      .click();
    await clients
      .getByRole('textbox', { name: 'Client display name', exact: true })
      .fill(clientTitle);
    const clientWrite = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/clients',
    );
    await clients
      .getByRole('button', { name: 'Create Client', exact: true })
      .click();
    const clientResponse = await clientWrite;
    expect(clientResponse.status()).toBe(201);
    const clientValue: unknown = await clientResponse.json();
    const clientId = identifier(clientValue);
    if (mode === 'clarity')
      await expect(
        clients.getByText(clientTitle, { exact: true }),
      ).toBeVisible();
    else
      await expect(
        clients.getByRole('heading', { name: clientTitle, exact: true }),
      ).toBeVisible();
    await navigateContractSection(page, mode, 'Projects', 'projects', narrow);
    const projects =
      mode === 'clarity'
        ? page.locator('.clarity-missions')
        : page.locator('.project-workspace');
    await openTemplateCreation(page, mode);
    await expect(
      projects.getByRole('combobox', { name: 'Project template' }),
    ).toBeVisible();
    // The shell keeps the Project owner mounted while registering the Client.
    // Refresh its earlier Client choices through the existing public UI.
    const clientChoicesRead = page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname === '/api/clients' &&
        response.request().headers()['x-company-context-id'] === companyId,
    );
    await reloadProjects({ page, projects, companyId, mode });
    const clientChoicesResponse = await clientChoicesRead;
    expect(clientChoicesResponse.status()).toBe(200);
    const clientChoices: unknown = await clientChoicesResponse.json();
    expect(clientChoices).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: clientId,
          displayName: clientTitle,
          relatedToActiveCompany: true,
        }),
      ]),
    );
    await projects
      .getByRole('textbox', { name: 'Project title', exact: true })
      .fill(projectTitle);
    const clientChoice = projects.getByRole('combobox', {
      name: 'Client',
      exact: true,
    });
    await selectOption(clientChoice, { label: clientTitle });
    await expect(clientChoice).toHaveAttribute('data-value', clientId);
    await selectOption(
      projects.getByRole('combobox', { name: 'Project template', exact: true }),
      'CONSULTING_PREPARATION_ILLUSTRATIVE:1',
    );
    await expect(
      projects.getByText(
        'Illustrative template. Creates four unassigned Tasks without due dates. Does not authorize a real engagement to start.',
      ),
    ).toBeVisible();

    const writes: Array<{
      body: string | null;
      key: string | undefined;
      company: string | undefined;
    }> = [];
    let committedProjectId = '';
    await page.route('**/api/projects/from-template', async (route) => {
      const request = route.request();
      writes.push({
        body: request.postData(),
        key: request.headers()['idempotency-key'],
        company: request.headers()['x-company-context-id'],
      });
      if (writes.length === 1) {
        // Commit the real command, then lose only the transport confirmation.
        const committed = await route.fetch();
        expect(committed.status()).toBe(201);
        const value: unknown = await committed.json();
        committedProjectId = identifier(value);
        return route.fulfill({
          status: 503,
          body: 'Synthetic lost confirmation',
        });
      }
      return route.continue();
    });
    await projects
      .getByRole('button', {
        name: 'Create Project from template',
        exact: true,
      })
      .click();
    await expect(
      projects.getByText(
        'The Project creation could not be confirmed. Retry the same details safely.',
      ),
    ).toBeVisible();
    expect(writes).toHaveLength(1);
    const first = writes[0];
    if (!first) throw new Error('The creation command was not observed.');
    const input: unknown = JSON.parse(first.body ?? '{}');
    expect(input).toEqual({
      title: projectTitle,
      clientAccountId: clientId,
      templateKey: 'CONSULTING_PREPARATION_ILLUSTRATIVE',
      templateVersion: 1,
    });
    expect(first.key).toBeTruthy();
    expect(first.company).toBe(companyId);
    for (const [locale, titleLabel, createLabel] of [
      ['fr', 'Titre du Projet', 'Créer le Projet depuis le modèle'],
      ['ru', 'Название Проекта', 'Создать Проект из шаблона'],
      ['ro', 'Titlul Proiectului', 'Creați Proiectul din model'],
      ['en', 'Project title', 'Create Project from template'],
    ] as const) {
      if (!locale || !titleLabel || !createLabel)
        throw new Error('Incomplete locale expectation.');
      await selectContractLanguage(page, mode, locale);
      const registration = mode === 'clarity' ? page.locator('main') : projects;
      await expect(
        registration.getByRole('textbox', { name: titleLabel, exact: true }),
      ).toHaveValue(projectTitle);
      await expect(
        registration.getByRole('button', { name: createLabel, exact: true }),
      ).toBeEnabled();
      expect(writes).toHaveLength(1);
    }
    const replay = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/projects/from-template',
    );
    await projects
      .getByRole('button', {
        name: 'Create Project from template',
        exact: true,
      })
      .click();
    expect((await replay).status()).toBe(201);
    await expect(
      projects.getByRole('heading', { name: projectTitle, exact: true }),
    ).toBeVisible();
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(first);
    expect(committedProjectId).not.toBe('');
    await showProjectTab(projects, mode, 'Plan');
    const plan = projects.getByRole('region', {
      name:
        mode === 'clarity'
          ? /^Plan copied from /u
          : 'Plan copied from template',
    });
    await expect(
      planVersion(
        plan,
        mode,
        'Préparation d’une mission de conseil — Version 1',
      ),
    ).toBeVisible();
    await expect(
      mode === 'clarity'
        ? plan
            .locator('td, th')
            .filter({ hasText: /^Cadrage$/u })
            .first()
        : plan.getByRole('heading', { name: 'Cadrage', exact: true }),
    ).toBeVisible();
    await expect(
      mode === 'clarity'
        ? plan
            .locator('td, th')
            .filter({ hasText: /^Préparation$/u })
            .first()
        : plan.getByRole('heading', { name: 'Préparation', exact: true }),
    ).toBeVisible();
    for (const title of sourceTitles)
      await expect(requiredPlanTask(plan, mode, title)).toBeVisible();
    await showProjectTab(projects, mode, 'Tasks');
    const tasks = page.locator('.project-tasks');
    const taskNavigation = tasks.getByRole('navigation', {
      name: 'Tasks',
      exact: true,
    });
    const taskRows = taskNavigation.getByRole('list').getByRole('listitem');
    const responsibleChoice = tasks
      .locator('form')
      .getByRole('combobox', { name: 'Responsible member', exact: true });
    const taskFacts = tasks.locator('.task-facts, .clarity-task-panel-facts');
    const responsibleFact = taskFacts
      .locator('div')
      .filter({
        has: page.getByText('Responsible member', { exact: true }),
      })
      .getByRole('definition');
    await showProjectTab(projects, mode, 'Tasks');
    await expect(taskRows.getByRole('button')).toHaveCount(4);
    for (const title of sourceTitles)
      await expect(
        taskRows.getByRole('button', { name: title, exact: true }),
      ).toHaveCount(1);
    await closeSidePanel(page, mode);
    await tasks
      .getByRole('button', { name: 'Clarifier la demande', exact: true })
      .click();
    await expect(responsibleFact).toHaveText('Unassigned');
    await expect(
      taskFacts.getByText('No due date', { exact: true }),
    ).toBeVisible();
    if (mode === 'clarity')
      await tasks
        .getByRole('button', { name: 'Edit the Task', exact: true })
        .click();
    await expect(responsibleChoice).toBeEnabled();
    await selectOption(responsibleChoice, membershipId);
    await expect(responsibleChoice).toHaveAttribute('data-value', membershipId);
    const assignmentWrite = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        /^\/api\/tasks\/[^/]+$/u.test(new URL(response.url()).pathname),
    );
    await tasks.getByRole('button', { name: 'Save Task', exact: true }).click();
    const assignmentResponse = await assignmentWrite;
    expect(assignmentResponse.status()).toBe(200);
    const assignedTask: unknown = await assignmentResponse.json();
    const firstTaskId = identifier(assignedTask);
    expect(assignedTask).toMatchObject({
      status: 'todo',
      version: 2,
      assignee: { workspaceMembershipId: membershipId },
    });
    await expect(responsibleFact).toContainText('Ada Ionescu');
    await expect(
      tasks.getByRole('button', { name: 'Mark done', exact: true }),
    ).toBeEnabled();

    // A second real command makes the opened Task stale. The existing owner
    // must reject the old completion before an explicit reload and new command.
    const concurrentEdit = await page.request.patch(
      `${apiOrigin}/api/tasks/${firstTaskId}`,
      {
        headers: {
          ...ada,
          'x-company-context-id': companyId,
          'idempotency-key': randomUUID(),
        },
        data: { expectedVersion: 2, dueDate: '2026-12-01' },
      },
    );
    expect(concurrentEdit.status()).toBe(200);
    const concurrentTask: unknown = await concurrentEdit.json();
    expect(concurrentTask).toMatchObject({
      id: firstTaskId,
      status: 'todo',
      version: 3,
      dueDate: '2026-12-01',
    });
    const staleCompletion = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname ===
          `/api/tasks/${firstTaskId}/complete`,
    );
    await tasks.getByRole('button', { name: 'Mark done', exact: true }).click();
    expect((await staleCompletion).status()).toBe(409);
    await expect(
      tasks.getByText(
        'This Task or its permissions changed. Reload the Task before making another change.',
        { exact: true },
      ),
    ).toBeVisible();
    // Clarity's reload control sits on the Tasks view, behind the Task panel.
    await closeSidePanel(page, mode);
    await tasks
      .getByRole('button', { name: 'Reload Task', exact: true })
      .click();
    if (mode === 'clarity')
      await tasks
        .getByRole('button', { name: 'Clarifier la demande', exact: true })
        .click();
    await expect(
      tasks.getByRole('button', { name: 'Mark done', exact: true }),
    ).toBeEnabled();
    const currentCompletion = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname ===
          `/api/tasks/${firstTaskId}/complete`,
    );
    await tasks.getByRole('button', { name: 'Mark done', exact: true }).click();
    const completedResponse = await currentCompletion;
    expect(completedResponse.status()).toBe(201);
    const completedTask: unknown = await completedResponse.json();
    expect(completedTask).toMatchObject({
      id: firstTaskId,
      status: 'done',
      version: 4,
    });
    await expect(
      tasks.getByRole('button', { name: 'Reopen Task', exact: true }),
    ).toBeVisible();
    await expect(
      tasks.getByText('Completion declared by Ada Ionescu', { exact: false }),
    ).toBeVisible();
    await closeSidePanel(page, mode);
    await tasks
      .getByRole('button', { name: 'Confirmer le périmètre', exact: true })
      .click();
    if (mode === 'clarity')
      await tasks
        .getByRole('button', { name: 'Edit the Task', exact: true })
        .click();
    await expect(responsibleChoice).toBeEnabled();
    await selectOption(responsibleChoice, membershipId);
    await expect(responsibleChoice).toHaveAttribute('data-value', membershipId);
    await tasks.getByRole('button', { name: 'Save Task', exact: true }).click();
    await expect(responsibleFact).toContainText('Ada Ionescu');
    await tasks.getByRole('button', { name: 'Mark done', exact: true }).click();
    await expect(
      tasks.getByRole('button', { name: 'Reopen Task', exact: true }),
    ).toBeVisible();
    await expectPreparatory(page, projects, mode);
    await noOverflow(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath(
        `template-${suffix.toLowerCase()}-completed.png`,
      ),
      fullPage: true,
    });

    await page.reload();
    await projects
      .getByRole(mode === 'clarity' ? 'table' : 'list', {
        name: 'Projects',
        exact: true,
      })
      .getByRole('button')
      .filter({ hasText: projectTitle })
      .click();
    await showProjectTab(projects, mode, 'Plan');
    await expect(
      planVersion(
        plan,
        mode,
        'Préparation d’une mission de conseil — Version 1',
      ),
    ).toBeVisible();
    await showProjectTab(projects, mode, 'Tasks');
    await expect(taskRows.getByRole('button')).toHaveCount(4);
    await closeSidePanel(page, mode);
    await tasks
      .getByRole('button', { name: 'Clarifier la demande', exact: true })
      .click();
    await expect(
      tasks.getByRole('button', { name: 'Reopen Task', exact: true }),
    ).toBeVisible();
    if (mode === 'clarity')
      await tasks.getByRole('tab', { name: 'History', exact: true }).click();
    await expect(
      tasks
        .getByRole('region', { name: 'Task history' })
        .getByText('Completion declared', { exact: true }),
    ).toBeVisible();
    await expect(plan.getByRole('button')).toHaveCount(0);
    await noOverflow(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath(
        `template-${suffix.toLowerCase()}-reopened.png`,
      ),
      fullPage: true,
    });

    const visible = await page.request.get(`${apiOrigin}/api/projects`, {
      headers: { ...ada, 'x-company-context-id': companyId },
    });
    expect(visible.status()).toBe(200);
    const projectList: unknown = await visible.json();
    if (!Array.isArray(projectList))
      throw new Error('Expected a Project list.');
    const values: unknown[] = projectList;
    expect(
      values.filter(
        (value) => record(value) && value.id === committedProjectId,
      ),
    ).toHaveLength(1);
    // Keep the browser's old Template projection while the administrator revokes
    // the actual grant. Only the transport dispatch is held; the backend decides403.
    await removeRoute(page, '**/api/projects/from-template');
    let releaseCreation: (() => void) | undefined;
    const creationGate = new Promise<void>((resolve) => {
      releaseCreation = resolve;
    });
    await page.route('**/api/projects/from-template', async (route) => {
      await creationGate;
      const response = await route.fetch();
      expect(response.status()).toBe(403);
      await route.fulfill({ response });
    });
    await openTemplateCreation(page, mode);
    await projects
      .getByRole('textbox', { name: 'Project title', exact: true })
      .fill(`Denied ${suffix}`);
    await selectOption(
      projects.getByRole('combobox', { name: 'Client', exact: true }),
      {
        label: clientTitle,
      },
    );
    await selectOption(
      projects.getByRole('combobox', { name: 'Project template', exact: true }),
      'CONSULTING_PREPARATION_ILLUSTRATIVE:1',
    );
    const heldCreation = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        new URL(request.url()).pathname === '/api/projects/from-template',
    );
    await projects
      .getByRole('button', {
        name: 'Create Project from template',
        exact: true,
      })
      .click();
    await heldCreation;
    const revoked = await page.request.delete(
      `${apiOrigin}/api/company-project-template-user-assignments/${membershipId}/${companyId}`,
      { headers: { ...owner, 'idempotency-key': randomUUID() } },
    );
    expect(revoked.status()).toBe(200);
    const refusedCreation = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/projects/from-template',
    );
    const recoveredProjects = page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname === '/api/projects',
    );
    if (!releaseCreation)
      throw new Error('The Template creation was not held.');
    releaseCreation();
    expect((await refusedCreation).status()).toBe(403);
    expect((await recoveredProjects).status()).toBe(200);
    await expect(
      projects.getByText('Explicit Project template access is required.', {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      projects.getByRole('combobox', { name: 'Project template', exact: true }),
    ).toHaveCount(0);
    await openPreparatoryCreation(page, mode);
    await expect(
      projects.getByRole('button', {
        name:
          mode === 'clarity' ? 'Create preparatory Project' : 'Create Project',
        exact: true,
      }),
    ).toBeEnabled();
    if (mode === 'clarity')
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Close', exact: true })
        .click();
    await projects
      .getByRole(mode === 'clarity' ? 'table' : 'list', {
        name: 'Projects',
        exact: true,
      })
      .getByRole('button')
      .filter({ hasText: projectTitle })
      .click();
    await showProjectTab(projects, mode, 'Tasks');
    await expect(taskRows.getByRole('button')).toHaveCount(4);
    await noOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath(
        `template-${suffix.toLowerCase()}-denial-recovery.png`,
      ),
      fullPage: true,
    });
    const denied = await page.request.get(
      `${apiOrigin}/api/projects/${committedProjectId}/template`,
      { headers: { ...ada, 'x-company-context-id': companyId } },
    );
    expect(denied.status()).toBe(403);
    await page.reload();
    await expect(
      projects.getByRole('combobox', { name: 'Project template' }),
    ).toHaveCount(0);
    await projects
      .getByRole(mode === 'clarity' ? 'table' : 'list', {
        name: 'Projects',
        exact: true,
      })
      .getByRole('button')
      .filter({ hasText: projectTitle })
      .click();
    await showProjectTab(projects, mode, 'Tasks');
    await expect(taskRows.getByRole('button')).toHaveCount(4);
    await expect(
      projects.getByRole('region', {
        name:
          mode === 'clarity'
            ? /^Plan copied from /u
            : 'Plan copied from template',
      }),
    ).toHaveCount(0);
  });

  // #687: real App, API and disposable PostgreSQL. Only transport failure replies are injected.
  test(`advances the preserved first Project stage explicitly and retries its exact committed intent across locales${interfaceSuffix}`, async ({
    page,
  }, testInfo) => {
    const narrow = testInfo.project.name.endsWith('narrow');
    const suffix =
      (narrow ? 'narrow' : 'desktop') + (mode === 'clarity' ? '-clarity' : '');
    const companyId = required('ACCEPTANCE_PRIMARY_COMPANY_ID');
    const membershipId = required('ACCEPTANCE_PRIMARY_MEMBERSHIP_ID');
    await grantTemplate(page.request, membershipId, companyId);
    const stageGrant = await page.request.post(
      `${apiOrigin}/api/company-project-stage-advancer-assignments`,
      {
        headers: { ...owner, 'idempotency-key': randomUUID() },
        data: { workspaceMembershipId: membershipId, companyId },
      },
    );
    expect(stageGrant.status()).toBe(201);
    const headers = { ...ada, 'x-company-context-id': companyId };
    const clientResponse = await page.request.post(`${apiOrigin}/api/clients`, {
      headers: { ...headers, 'idempotency-key': randomUUID() },
      data: { displayName: `Stage Client ${suffix}` },
    });
    expect(clientResponse.status()).toBe(201);
    const clientValue: unknown = await clientResponse.json();
    const clientId = identifier(clientValue);
    const title = `Stage preparation ${suffix}`;
    const creation = await page.request.post(
      `${apiOrigin}/api/projects/from-template`,
      {
        headers: { ...headers, 'idempotency-key': randomUUID() },
        data: {
          title,
          clientAccountId: clientId,
          templateKey: 'CONSULTING_PREPARATION_ILLUSTRATIVE',
          templateVersion: 1,
        },
      },
    );
    expect(creation.status()).toBe(201);
    const created: unknown = await creation.json();
    const projectId = identifier(created);
    await openInInterface(page, mode, '/');
    if (mode === 'current' && narrow)
      await page.getByRole('button', { name: 'Open navigation' }).click();
    await selectOption(
      page.getByRole('combobox', { name: 'Active Company', exact: true }),
      companyId,
    );
    if (mode === 'current' && narrow)
      await page.getByRole('button', { name: 'Close navigation' }).click();
    await navigateContractSection(page, mode, 'Projects', 'projects', narrow);
    const projects =
      mode === 'clarity'
        ? page.locator('.clarity-missions')
        : page.locator('.project-workspace');
    if (mode === 'clarity') {
      await openPreparatoryCreation(page, mode);
      const form = page.getByRole('dialog', {
        name: 'New preparatory Project',
      });
      await form
        .getByRole('textbox', { name: 'Project title', exact: true })
        .fill('Retain entered work through stage retry');
      await form.getByRole('button', { name: 'Close', exact: true }).click();
    }
    await projects
      .getByRole(mode === 'clarity' ? 'table' : 'list', {
        name: 'Projects',
        exact: true,
      })
      .getByRole('button')
      .filter({ hasText: title })
      .click();
    await showProjectTab(projects, mode, 'Current work');
    const stage = projects.locator('.project-stage');
    const tasks = page.locator('.project-tasks');
    await expect(
      stage.getByText(
        'Complete both required Tasks before advancing. Cancelled Tasks do not satisfy this gate.',
      ),
    ).toBeVisible();
    await expect(
      stage.getByRole('button', { name: 'Advance to Préparation' }),
    ).toBeDisabled();
    await noOverflow(page);
    await stage.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath(`stage-${suffix}-blocked.png`),
    });
    await closeSidePanel(page, mode);
    await tasks
      .getByRole('button', { name: 'Clarifier la demande', exact: true })
      .click();
    await tasks.getByRole('button', { name: 'Mark done', exact: true }).click();
    await expect(
      tasks.getByRole('button', { name: 'Reopen Task', exact: true }),
    ).toBeVisible();
    await closeSidePanel(page, mode);
    await tasks
      .getByRole('button', { name: 'Confirmer le périmètre', exact: true })
      .click();
    await tasks
      .getByRole('button', { name: 'Cancel Task', exact: true })
      .click();
    await tasks
      .getByRole('textbox', { name: 'Cancellation reason', exact: true })
      .fill('Cancellation is not completion.');
    await tasks
      .getByRole('button', { name: 'Save cancellation', exact: true })
      .click();
    await expect(
      tasks.getByRole('button', { name: 'Reopen Task', exact: true }),
    ).toBeVisible();
    await closeSidePanel(page, mode);
    await stage.getByRole('button', { name: 'Reload stage progress' }).click();
    await expect(
      stage.getByText('Confirmer le périmètre — Cancelled'),
    ).toBeVisible();
    await expect(
      stage.getByRole('button', { name: 'Advance to Préparation' }),
    ).toBeDisabled();
    // Clarity closed the Task panel to reach the stage; open it again.
    if (mode === 'clarity')
      await tasks
        .getByRole('button', { name: 'Confirmer le périmètre', exact: true })
        .click();
    await tasks
      .getByRole('button', { name: 'Reopen Task', exact: true })
      .click();
    await expect(
      tasks.getByRole('button', { name: 'Mark done', exact: true }),
    ).toBeVisible();
    await tasks.getByRole('button', { name: 'Mark done', exact: true }).click();
    await expect(
      tasks.getByRole('button', { name: 'Reopen Task', exact: true }),
    ).toBeVisible();
    await closeSidePanel(page, mode);
    await stage.getByRole('button', { name: 'Reload stage progress' }).click();
    await expect(
      stage.getByRole('button', { name: 'Advance to Préparation' }),
    ).toBeEnabled();
    const writes: { body: string | null; key: string | undefined }[] = [];
    await page.route(
      `**/api/projects/${projectId}/stage-advance`,
      async (route) => {
        writes.push({
          body: route.request().postData(),
          key: route.request().headers()['idempotency-key'],
        });
        if (writes.length === 1)
          return route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({ code: 'project_stage_conflict' }),
          });
        if (writes.length === 2) {
          const committed = await route.fetch();
          expect(committed.status()).toBe(201);
          return route.fulfill({
            status: 503,
            body: 'Synthetic lost stage confirmation',
          });
        }
        return route.continue();
      },
    );
    await closeSidePanel(page, mode);
    await stage.getByRole('button', { name: 'Advance to Préparation' }).click();
    await expect(
      stage.getByText(
        'Stage progress changed or this intent conflicts. Reload before choosing another action.',
      ),
    ).toBeVisible();
    await closeSidePanel(page, mode);
    await stage.getByRole('button', { name: 'Reload stage progress' }).click();
    await expect(
      stage.getByRole('button', { name: 'Advance to Préparation' }),
    ).toBeEnabled();
    if (mode === 'current')
      await projects
        .getByRole('textbox', { name: 'Project title', exact: true })
        .fill('Retain entered work through stage retry');
    await closeSidePanel(page, mode);
    await stage.getByRole('button', { name: 'Advance to Préparation' }).click();
    await expect(
      stage.getByText(
        'The stage change could not be confirmed. Retry the exact same intent explicitly.',
      ),
    ).toBeVisible();
    await selectContractLanguage(page, mode, 'ru');
    await expect(
      stage.getByRole('button', { name: 'Повторить переход этапа' }),
    ).toBeVisible();
    await noOverflow(page);
    await stage.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: testInfo.outputPath(`stage-${suffix}-uncertain-ru.png`),
    });
    await selectContractLanguage(page, mode, 'fr');
    await expect(
      stage.getByRole('button', { name: 'Réessayer le changement d’étape' }),
    ).toBeVisible();
    await selectContractLanguage(page, mode, 'en');
    if (mode === 'current')
      await expect(
        projects.getByRole('textbox', { name: 'Project title', exact: true }),
      ).toHaveValue('Retain entered work through stage retry');
    await closeSidePanel(page, mode);
    await stage.getByRole('button', { name: 'Retry stage advance' }).click();
    await expect(
      stage.getByText(
        'Last supported stage. No further transition is available.',
      ),
    ).toBeVisible();
    expect(writes).toHaveLength(3);
    expect(writes[2]).toEqual(writes[1]);
    expect(writes[1]?.key).not.toBe(writes[0]?.key);
    await expect(stage.getByText('Cadrage → Préparation')).toBeVisible();
    await expect(stage.getByText('Ada Ionescu', { exact: true })).toBeVisible();
    await expectPreparatory(page, projects, mode);
    await closeSidePanel(page, mode);
    await tasks
      .getByRole('button', { name: 'Clarifier la demande', exact: true })
      .click();
    await tasks
      .getByRole('button', { name: 'Reopen Task', exact: true })
      .click();
    await expect(
      tasks.getByRole('button', { name: 'Mark done', exact: true }),
    ).toBeVisible();
    await closeSidePanel(page, mode);
    await stage.getByRole('button', { name: 'Reload stage progress' }).click();
    await expect(
      stage.getByText(
        'Last supported stage. No further transition is available.',
      ),
    ).toBeVisible();
    for (const locale of ['ro', 'ru', 'fr', 'en'] as const) {
      await selectContractLanguage(page, mode, locale);
      await expect(stage.getByText('Cadrage → Préparation')).toBeVisible();
      await noOverflow(page);
      await stage.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: testInfo.outputPath(`stage-${suffix}-reached-${locale}.png`),
      });
    }
    if (mode === 'clarity') {
      await returnToProjects(projects, mode);
      await openPreparatoryCreation(page, mode);
      await expect(
        page
          .getByRole('dialog', { name: 'New preparatory Project' })
          .getByRole('textbox', { name: 'Project title', exact: true }),
      ).toHaveValue('Retain entered work through stage retry');
    }
    await page.reload();
    await projects
      .getByRole(mode === 'clarity' ? 'table' : 'list', {
        name: 'Projects',
        exact: true,
      })
      .getByRole('button')
      .filter({ hasText: title })
      .click();
    await showProjectTab(projects, mode, 'Current work');
    await expect(stage.getByText('Cadrage → Préparation')).toBeVisible();
    await expect(
      stage.getByText(
        'Last supported stage. No further transition is available.',
      ),
    ).toBeVisible();
    await noOverflow(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath(`stage-${suffix}-history-reloaded.png`),
      fullPage: true,
    });
  });

  // #695: real App, REST and disposable PostgreSQL; transport acknowledgements alone are injected.
  test(`publishes immutable compatible successors and reopens independent exact-Version Projects across four locales${interfaceSuffix}`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const narrow = testInfo.project.name.endsWith('narrow');
    const suffix =
      (narrow ? 'narrow' : 'desktop') + (mode === 'clarity' ? '-clarity' : '');
    const membershipId = required('ACCEPTANCE_PRIMARY_MEMBERSHIP_ID');
    const companyTitle = `Successor Company ${suffix}`;
    const companyResponse = await page.request.post(
      `${apiOrigin}/api/companies`,
      {
        headers: { ...owner, 'idempotency-key': randomUUID() },
        data: { displayName: companyTitle },
      },
    );
    expect(companyResponse.status()).toBe(201);
    const companyValue: unknown = await companyResponse.json();
    const companyId = identifier(companyValue);
    for (const path of [
      'company-context-assignments',
      'company-director-client-assignments',
      'company-project-assignments',
      'company-task-manager-assignments',
      'company-project-template-user-assignments',
      'company-project-stage-advancer-assignments',
      'company-project-template-configuration-assignments',
    ]) {
      const response = await page.request.post(`${apiOrigin}/api/${path}`, {
        headers: { ...owner, 'idempotency-key': randomUUID() },
        data: { workspaceMembershipId: membershipId, companyId },
      });
      expect(response.status()).toBe(201);
    }
    const headers = { ...ada, 'x-company-context-id': companyId };
    async function read(path: string) {
      const response = await page.request.get(`${apiOrigin}/api${path}`, {
        headers,
      });
      expect(response.status()).toBe(200);
      const value: unknown = await response.json();
      if (!record(value)) throw new Error('Expected public facts.');
      return value;
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openInInterface(page, mode, '/');
    if (mode === 'current' && narrow)
      await page.getByRole('button', { name: 'Open navigation' }).click();
    await selectOption(
      page.getByRole('combobox', { name: 'Active Company', exact: true }),
      companyId,
    );
    if (mode === 'current' && narrow)
      await page.getByRole('button', { name: 'Close navigation' }).click();
    await navigateContractSection(page, mode, 'Clients', 'clients', narrow);
    const clients =
      mode === 'clarity'
        ? page.locator('main')
        : page.locator('.client-workspace');
    await clients
      .getByRole('button', { name: 'New Client', exact: true })
      .click();
    const clientTitle = `Successor Client ${suffix}`;
    await clients
      .getByRole('textbox', { name: 'Client display name', exact: true })
      .fill(clientTitle);
    const clientWrite = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/clients',
    );
    await clients
      .getByRole('button', { name: 'Create Client', exact: true })
      .click();
    expect((await clientWrite).status()).toBe(201);
    if (mode === 'clarity')
      await expect(
        clients.getByText(clientTitle, { exact: true }),
      ).toBeVisible();
    else
      await expect(
        clients.getByRole('heading', { name: clientTitle, exact: true }),
      ).toBeVisible();
    await navigateContractSection(page, mode, 'Projects', 'projects', narrow);
    const projects =
      mode === 'clarity'
        ? page.locator('.clarity-missions')
        : page.locator('.project-workspace');
    await openTemplateCreation(page, mode);
    await reloadProjects({ page, projects, companyId, mode });
    const selector = projects.getByRole('combobox', {
      name: 'Project template',
      exact: true,
    });
    async function createProject(title: string, version: number) {
      await openTemplateCreation(page, mode);
      await projects
        .getByRole('textbox', { name: 'Project title', exact: true })
        .fill(title);
      await selectOption(
        projects.getByRole('combobox', { name: 'Client', exact: true }),
        { label: clientTitle },
      );
      await selectOption(
        selector,
        `CONSULTING_PREPARATION_ILLUSTRATIVE:${version}`,
      );
      const pending = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === '/api/projects/from-template',
      );
      await projects
        .getByRole('button', {
          name: 'Create Project from template',
          exact: true,
        })
        .click();
      const response = await pending;
      expect(response.status()).toBe(201);
      const value: unknown = await response.json();
      await expect(
        projects.getByRole('heading', { name: title, exact: true }),
      ).toBeVisible();
      return identifier(value);
    }
    const titleA = `Original A {source} — Демо ${suffix}`;
    const projectA = await createProject(titleA, 1);
    await showProjectTab(projects, mode, 'Tasks');
    const tasks = page.locator('.project-tasks');
    await showProjectTab(projects, mode, 'Current work');
    const stage = projects.locator('.project-stage');
    async function complete(title: string) {
      await closeSidePanel(page, mode);
      await tasks.getByRole('button', { name: title, exact: true }).click();
      await tasks
        .getByRole('button', { name: 'Mark done', exact: true })
        .click();
      await expect(
        tasks.getByRole('button', { name: 'Reopen Task', exact: true }),
      ).toBeVisible();
    }
    await complete(sourceTitles[0] ?? '');
    await tasks
      .getByRole('button', { name: 'Reopen Task', exact: true })
      .click();
    await expect(
      tasks.getByRole('button', { name: 'Mark done', exact: true }),
    ).toBeVisible();
    await complete(sourceTitles[0] ?? '');
    await complete(sourceTitles[1] ?? '');
    await closeSidePanel(page, mode);
    await stage.getByRole('button', { name: 'Reload stage progress' }).click();
    await closeSidePanel(page, mode);
    await stage.getByRole('button', { name: 'Advance to Préparation' }).click();
    await expect(stage.getByText('Cadrage → Préparation')).toBeVisible();
    await closeSidePanel(page, mode);
    await tasks
      .getByRole('button', { name: sourceTitles[0], exact: true })
      .click();
    await tasks
      .getByRole('button', { name: 'Reopen Task', exact: true })
      .click();
    await expect(
      tasks.getByRole('button', { name: 'Mark done', exact: true }),
    ).toBeVisible();
    const beforeA = {
      source: await read(`/projects/${projectA}/template`),
      tasks: await read(`/projects/${projectA}/tasks`),
      progress: await read(`/projects/${projectA}/stage-progress`),
    };
    if (!Array.isArray(beforeA.tasks.tasks))
      throw new Error('Expected copied Tasks.');
    const taskValues: unknown[] = beforeA.tasks.tasks;
    const historiesA = await Promise.all(
      taskValues.map((task) => read(`/tasks/${identifier(task)}/history`)),
    );
    expect(beforeA.progress).toMatchObject({
      progress: {
        stageRevision: 1,
        currentStageKey: 'preparation',
        transitions: [expect.objectContaining({ stageRevision: 1 })],
      },
    });
    await openTemplateCreation(page, mode);
    await selectOption(selector, 'CONSULTING_PREPARATION_ILLUSTRATIVE:1');
    await openTemplateConfiguration(page, mode);
    const configuration =
      mode === 'clarity'
        ? page.getByRole('dialog')
        : page.locator('.project-template-configuration');
    const changedTitle = `Clarifier {successeur} — Демо ${suffix}`;
    const field = configuration.getByRole('textbox', {
      name: 'Required Task 1 title',
      exact: true,
    });
    await expect(
      configuration.getByRole('button', { name: 'Publish successor Version' }),
    ).toBeDisabled();
    await field.fill('   ');
    await expect(
      configuration.getByRole('button', { name: 'Publish successor Version' }),
    ).toBeDisabled();
    await field.fill(changedTitle);
    await expect(
      configuration.getByRole('list', { name: 'Successor preview' }),
    ).toContainText(changedTitle);
    const writes: Array<{ body: string | null; key: string | undefined }> = [];
    const versionPath =
      '/api/project-templates/CONSULTING_PREPARATION_ILLUSTRATIVE/versions';
    await page.route(`**${versionPath}`, async (route) => {
      writes.push({
        body: route.request().postData(),
        key: route.request().headers()['idempotency-key'],
      });
      if (writes.length === 1) {
        const committed = await route.fetch();
        expect(committed.status()).toBe(201);
        return route.fulfill({
          status: 503,
          body: 'Synthetic lost publication acknowledgement',
        });
      }
      return route.continue();
    });
    await configuration
      .getByRole('button', { name: 'Publish successor Version' })
      .click();
    await expect(
      configuration.getByRole('button', { name: 'Retry exact publication' }),
    ).toBeVisible();
    await expect(
      configuration.getByRole('button', {
        name: mode === 'clarity' ? 'Close' : 'Reload current Template head',
      }),
    ).toBeDisabled();
    const localeReads: string[] = [];
    const observe = (request: import('@playwright/test').Request) => {
      if (
        request.method() === 'GET' &&
        new URL(request.url()).pathname.startsWith('/api/')
      )
        localeReads.push(request.url());
    };
    page.on('request', observe);
    for (const [locale, fieldName, retryName] of [
      ['ro', 'Titlul Sarcinii obligatorii 1', 'Reîncercați publicarea exactă'],
      ['ru', 'Название обязательной Задачи 1', 'Повторить точную публикацию'],
      ['fr', 'Titre de la Tâche requise 1', 'Réessayer la publication exacte'],
      ['en', 'Required Task 1 title', 'Retry exact publication'],
    ] as const) {
      if (!locale || !fieldName || !retryName)
        throw new Error('Incomplete locale expectation.');
      await selectContractLanguage(page, mode, locale);
      await expect(
        configuration.getByRole('textbox', { name: fieldName, exact: true }),
      ).toHaveValue(changedTitle);
      await expect(
        configuration.getByRole('textbox', { name: fieldName, exact: true }),
      ).toBeDisabled();
      await expect(
        configuration.getByRole('button', { name: retryName, exact: true }),
      ).toBeEnabled();
      expect(writes).toHaveLength(1);
      expect(localeReads).toEqual([]);
      await noOverflow(page);
      await configuration.scrollIntoViewIfNeeded();
      await configuration.screenshot({
        path: testInfo.outputPath(
          `successor-${suffix}-uncertain-${locale}.png`,
        ),
      });
    }
    page.off('request', observe);
    await configuration
      .getByRole('button', { name: 'Retry exact publication' })
      .click();
    await expect(
      (mode === 'clarity'
        ? page.getByRole('region', { name: 'Template Versions' })
        : configuration
      ).getByText('Successor Version 2 published.', {
        exact: true,
      }),
    ).toBeVisible();
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
    expect(writes[0]?.key).toBeTruthy();
    if (mode === 'clarity') await page.goto('/#projects');
    await openTemplateCreation(page, mode);
    await expect(selector).toHaveAttribute(
      'data-value',
      'CONSULTING_PREPARATION_ILLUSTRATIVE:1',
    );
    const titleB = `Successor B ${suffix}`;
    const projectB = await createProject(titleB, 2);
    await showProjectTab(projects, mode, 'Plan');
    const plan = projects.getByRole('region', {
      name:
        mode === 'clarity'
          ? /^Plan copied from /u
          : 'Plan copied from template',
    });
    await expect(
      planVersion(
        plan,
        mode,
        'Préparation d’une mission de conseil — Version 2',
      ),
    ).toBeVisible();
    await expect(requiredPlanTask(plan, mode, changedTitle)).toBeVisible();
    await showProjectTab(projects, mode, 'Current work');
    await expect(
      stage.getByRole('button', { name: 'Advance to Préparation' }),
    ).toBeDisabled();
    await complete(changedTitle);
    await complete(sourceTitles[1] ?? '');
    await closeSidePanel(page, mode);
    await stage.getByRole('button', { name: 'Reload stage progress' }).click();
    await closeSidePanel(page, mode);
    await stage.getByRole('button', { name: 'Advance to Préparation' }).click();
    await expect(stage.getByText('Cadrage → Préparation')).toBeVisible();
    await closeSidePanel(page, mode);
    await tasks
      .getByRole('button', { name: changedTitle, exact: true })
      .click();
    await tasks
      .getByRole('button', { name: 'Reopen Task', exact: true })
      .click();
    await expect(
      tasks.getByRole('button', { name: 'Mark done', exact: true }),
    ).toBeVisible();
    await closeSidePanel(page, mode);
    await stage.getByRole('button', { name: 'Reload stage progress' }).click();
    await expect(stage.getByText('Cadrage → Préparation')).toBeVisible();
    expect(await read(`/projects/${projectA}/template`)).toEqual(
      beforeA.source,
    );
    expect(await read(`/projects/${projectA}/tasks`)).toEqual(beforeA.tasks);
    expect(await read(`/projects/${projectA}/stage-progress`)).toEqual(
      beforeA.progress,
    );
    expect(
      await Promise.all(
        taskValues.map((task) => read(`/tasks/${identifier(task)}/history`)),
      ),
    ).toEqual(historiesA);
    const tasksB = await read(`/projects/${projectB}/tasks`);
    if (!Array.isArray(tasksB.tasks))
      throw new Error('Expected successor Tasks.');
    const copiedB: unknown[] = tasksB.tasks;
    expect(copiedB).toHaveLength(4);
    for (const copied of copiedB)
      expect(taskValues.map(identifier)).not.toContain(identifier(copied));
    await page.reload();
    for (const [title, version, literal] of [
      [titleA, 1, sourceTitles[0]],
      [titleB, 2, changedTitle],
    ]) {
      if (
        typeof title !== 'string' ||
        typeof version !== 'number' ||
        typeof literal !== 'string'
      )
        throw new Error('Incomplete Project expectation.');
      await returnToProjects(projects, mode);
      await projects
        .getByRole(mode === 'clarity' ? 'table' : 'list', {
          name: 'Projects',
          exact: true,
        })
        .getByRole('button')
        .filter({ hasText: title })
        .click();
      await showProjectTab(projects, mode, 'Plan');
      await expect(
        planVersion(
          plan,
          mode,
          `Préparation d’une mission de conseil — Version ${version}`,
        ),
      ).toBeVisible();
      await expect(requiredPlanTask(plan, mode, literal)).toBeVisible();
      await showProjectTab(projects, mode, 'Current work');
      await expect(stage.getByText('Cadrage → Préparation')).toBeVisible();
      await noOverflow(page);
      await page.screenshot({
        path: testInfo.outputPath(
          `successor-${suffix}-reopened-v${version}.png`,
        ),
        fullPage: true,
      });
    }
    await openTemplateConfiguration(page, mode);
    await field.fill('My stale intention');
    const third = await page.request.post(`${apiOrigin}${versionPath}`, {
      headers: { ...headers, 'idempotency-key': randomUUID() },
      data: {
        sourceVersion: 2,
        expectedHeadVersion: 2,
        taskTitles: {
          clarify_request: 'Concurrent later literal',
          confirm_scope: sourceTitles[1],
          collect_questionnaire: sourceTitles[2],
          prepare_plan: sourceTitles[3],
        },
      },
    });
    expect(third.status()).toBe(201);
    await configuration
      .getByRole('button', { name: 'Publish successor Version' })
      .click();
    await expect(
      configuration.getByText(
        'The Template head changed. Explicitly reload before publishing again.',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(field).toHaveValue('My stale intention');
    await expect(field).toBeDisabled();
    await reloadTemplateHead(page, mode, configuration);
    await expect(field).toHaveValue('Concurrent later literal');
    const beforePaginationB = {
      source: await read(`/projects/${projectB}/template`),
      tasks: await read(`/projects/${projectB}/tasks`),
      progress: await read(`/projects/${projectB}/stage-progress`),
      histories: await Promise.all(
        copiedB.map((task) => read(`/tasks/${identifier(task)}/history`)),
      ),
    };
    for (let version = 4; version <= 21; version += 1) {
      const published = await page.request.post(`${apiOrigin}${versionPath}`, {
        headers: { ...headers, 'idempotency-key': randomUUID() },
        data: {
          sourceVersion: version - 1,
          expectedHeadVersion: version - 1,
          taskTitles: {
            clarify_request: `Pagination literal Version ${version} ${suffix}`,
            confirm_scope: sourceTitles[1],
            collect_questionnaire: sourceTitles[2],
            prepare_plan: sourceTitles[3],
          },
        },
      });
      expect(published.status()).toBe(201);
    }
    if (mode === 'clarity') {
      await page.goto('/#projects');
      await openTemplateCreation(page, mode);
    }
    const paginationProjectReload = page.waitForResponse(
      (response) =>
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname === '/api/projects',
    );
    await reloadProjects({ page, projects, companyId, mode });
    expect((await paginationProjectReload).status()).toBe(200);
    if (mode === 'clarity')
      await page
        .getByRole('dialog', { name: 'Create a Project from a template' })
        .getByRole('button', { name: 'Close', exact: true })
        .click();
    await projects
      .getByRole(mode === 'clarity' ? 'table' : 'list', {
        name: 'Projects',
        exact: true,
      })
      .getByRole('button')
      .filter({ hasText: titleB })
      .click();
    await showProjectTab(projects, mode, 'Plan');
    await expect(
      planVersion(
        plan,
        mode,
        'Préparation d’une mission de conseil — Version 2',
      ),
    ).toBeVisible();
    await showProjectTab(projects, mode, 'Current work');
    await expect(stage.getByText('Cadrage → Préparation')).toBeVisible();
    expect(await read(`/projects/${projectB}/template`)).toEqual(
      beforePaginationB.source,
    );
    expect(await read(`/projects/${projectB}/tasks`)).toEqual(
      beforePaginationB.tasks,
    );
    expect(await read(`/projects/${projectB}/stage-progress`)).toEqual(
      beforePaginationB.progress,
    );
    expect(
      await Promise.all(
        copiedB.map((task) => read(`/tasks/${identifier(task)}/history`)),
      ),
    ).toEqual(beforePaginationB.histories);
    await openTemplateConfiguration(page, mode);
    await reloadTemplateHead(page, mode, configuration);
    await expect(field).toHaveValue(`Pagination literal Version 21 ${suffix}`);
    if (mode === 'clarity') await page.goto('/#projects');
    await openTemplateCreation(page, mode);
    await expect(
      projects.getByRole('button', {
        name: 'Load older Template Versions',
        exact: true,
      }),
    ).toBeVisible();
    await selectOption(selector, 'CONSULTING_PREPARATION_ILLUSTRATIVE:21');
    for (const [locale, olderName, latestName, templateName, version] of [
      [
        'ro',
        'Încărcați versiunile anterioare ale modelului',
        'Reveniți la cele mai recente Versiuni ale modelului',
        'Model de Proiect',
        20,
      ],
      [
        'ru',
        'Загрузить предыдущие версии шаблона',
        'Вернуться к последним Версиям шаблона',
        'Шаблон Проекта',
        19,
      ],
      [
        'fr',
        'Charger les anciennes versions du modèle',
        'Revenir aux Versions récentes du modèle',
        'Modèle de Projet',
        18,
      ],
      [
        'en',
        'Load older Template Versions',
        'Return to latest Template Versions',
        'Project template',
        17,
      ],
    ] as const) {
      await selectContractLanguage(page, mode, locale);
      const localizedSelector = projects.getByRole('combobox', {
        name: templateName,
        exact: true,
      });
      await projects
        .getByRole('button', { name: olderName, exact: true })
        .click();
      const latest = projects.getByRole('button', {
        name: latestName,
        exact: true,
      });
      await expect(latest).toBeVisible();
      await expect(
        projects.getByRole('button', { name: olderName, exact: true }),
      ).toHaveCount(0);
      await selectOption(
        localizedSelector,
        'CONSULTING_PREPARATION_ILLUSTRATIVE:1',
      );
      await noOverflow(page);
      await projects.locator('.project-template-choice').screenshot({
        path: testInfo.outputPath(
          `successor-${suffix}-pagination-${locale}.png`,
        ),
      });
      await latest.click();
      await expect(
        projects.getByRole('button', { name: olderName, exact: true }),
      ).toBeVisible();
      await expect(localizedSelector).toHaveAttribute(
        'data-value',
        'CONSULTING_PREPARATION_ILLUSTRATIVE:1',
      );
      await selectOption(
        localizedSelector,
        `CONSULTING_PREPARATION_ILLUSTRATIVE:${version}`,
      );
      await expect(localizedSelector).toHaveAttribute(
        'data-value',
        `CONSULTING_PREPARATION_ILLUSTRATIVE:${version}`,
      );
      await noOverflow(page);
    }
    if (mode === 'clarity') {
      await page
        .getByRole('dialog', { name: 'Create a Project from a template' })
        .getByRole('button', { name: 'Close', exact: true })
        .click();
      await projects
        .getByRole('table', { name: 'Projects', exact: true })
        .getByRole('button')
        .filter({ hasText: titleB })
        .click();
      await showProjectTab(projects, mode, 'Tasks');
      await openTemplateConfiguration(page, mode);
      await page.goto('/#projects');
    }
    await tasks
      .getByRole('textbox', { name: 'Task title', exact: true })
      .fill('Independent Task draft survives Configuration denial');
    const revoked = await page.request.delete(
      `${apiOrigin}/api/company-project-template-configuration-assignments/${membershipId}/${companyId}`,
      { headers: { ...owner, 'idempotency-key': randomUUID() } },
    );
    expect(revoked.status()).toBe(200);
    await openTemplateConfiguration(page, mode);
    await field.fill('Denied successor literal');
    await configuration
      .getByRole('button', { name: 'Publish successor Version' })
      .click();
    if (mode === 'clarity') {
      await expect(field).toHaveCount(0);
      const source = page
        .getByRole('region', { name: 'Template Versions' })
        .getByRole('button', { name: /Source Version 21/u });
      await source.click();
      await expect(
        page
          .getByRole('dialog')
          .getByText(
            'A separate Company Project Template Configuration grant is required to publish.',
          ),
      ).toBeVisible();
      await page.goto('/#projects');
    } else {
      await expect(
        configuration.getByText(
          'A separate Company Project Template Configuration grant is required to publish.',
          { exact: true },
        ),
      ).toBeVisible();
    }
    await expect(
      tasks.getByRole('textbox', { name: 'Task title', exact: true }),
    ).toHaveValue('Independent Task draft survives Configuration denial');
    await expect(
      projects.getByRole('heading', { name: titleB, exact: true }),
    ).toBeVisible();
    await showProjectTab(projects, mode, 'Plan');
    await expect(
      planVersion(
        plan,
        mode,
        'Préparation d’une mission de conseil — Version 2',
      ),
    ).toBeVisible();
    await noOverflow(page);
    await page.screenshot({
      path: testInfo.outputPath(
        `successor-${suffix}-configuration-read-only.png`,
      ),
      fullPage: true,
    });
  });

  function planVersion(plan: Locator, mode: ContractInterface, legacy: string) {
    return mode === 'current'
      ? plan.getByText(legacy, { exact: true })
      : plan.getByRole('heading', {
          name: 'Plan copied from ' + legacy.replace('Version ', 'version '),
          exact: true,
        });
  }

  function exactText(value: string) {
    const special = '.*+?^${}()|[]\\';
    const escaped = Array.from(value, (character) =>
      special.includes(character) ? '\\' + character : character,
    ).join('');
    return new RegExp('^' + escaped + '$', 'u');
  }

  function requiredPlanTask(
    plan: Locator,
    mode: ContractInterface,
    title: string,
  ) {
    if (mode === 'current')
      return plan.getByText(title + ' \u2014 Required', { exact: true });
    // The narrow Clarity table drops its table roles, so match its elements.
    return plan
      .locator('tr')
      .filter({
        has: plan
          .page()
          .locator('td, th')
          .filter({ hasText: exactText(title) }),
      })
      .getByText('Required', { exact: true });
  }

  async function expectPreparatory(
    page: Page,
    projects: Locator,
    mode: ContractInterface,
  ) {
    if (mode === 'current') {
      await expect(
        projects
          .getByRole('region', { name: 'Lifecycle' })
          .getByText('Preparatory', { exact: true }),
      ).toBeVisible();
      return;
    }
    await closeSidePanel(page, mode);
    await projects
      .getByRole('button', { name: 'Lifecycle', exact: true })
      .click();
    const lifecycle = page.getByRole('dialog', { name: 'Project lifecycle' });
    await expect(
      lifecycle.getByText('Preparatory', { exact: true }),
    ).toBeVisible();
    await lifecycle.getByRole('button', { name: 'Close', exact: true }).click();
  }

  async function openPreparatoryCreation(page: Page, mode: ContractInterface) {
    if (mode === 'current') return;
    await closeSidePanel(page, mode);
    await page
      .getByRole('button', { name: 'New Project', exact: true })
      .click();
    await page
      .getByRole('dialog', { name: 'New Project', exact: true })
      .getByRole('button', { name: 'Preparatory Project', exact: true })
      .click();
  }

  async function returnToProjects(projects: Locator, mode: ContractInterface) {
    if (mode === 'current') return;
    const back = projects.getByRole('button', {
      name: 'Back to Projects',
      exact: true,
    });
    if (await back.isVisible()) await back.click();
  }

  async function openTemplateConfiguration(
    page: Page,
    mode: ContractInterface,
  ) {
    if (mode === 'current') return;
    if (!page.url().endsWith('#project-templates')) {
      const creation = page.getByRole('dialog', {
        name: 'Create a Project from a template',
      });
      if (await creation.isVisible())
        await creation
          .getByRole('button', { name: 'Close', exact: true })
          .click();
      await page.goto('/#project-templates');
    }
    const title = 'Publish a Template successor';
    if (
      await page.getByRole('dialog', { name: title, exact: true }).isVisible()
    )
      return;
    const detail = page.getByRole('dialog');
    if (!(await detail.isVisible())) {
      await closeSidePanel(page, mode);
      await page
        .getByRole('region', { name: 'Template Versions' })
        .getByRole('button', { name: /Source Version \d+/u })
        .first()
        .click();
    }
    await detail.getByRole('button', { name: title, exact: true }).click();
  }

  async function reloadTemplateHead(
    page: Page,
    mode: ContractInterface,
    configuration: Locator,
  ) {
    const reload = configuration.getByRole('button', {
      name: 'Reload current Template head',
    });
    if (mode === 'current') {
      await reload.click();
      return;
    }
    await configuration
      .getByRole('button', { name: 'Close', exact: true })
      .click();
    // Clarity hides the detail panel before this read starts and shows it again
    // over the list once the read is done. Looking for the panel in between
    // finds none, and the list button is then covered.
    const head = page.waitForRequest((request) => {
      const { pathname, search } = new URL(request.url());
      return (
        request.method() === 'GET' &&
        pathname === '/api/project-templates' &&
        search === ''
      );
    });
    await reload.click();
    const response = await (await head).response();
    expect(response?.status()).toBe(200);
    await expect(
      configuration.getByRole('button', {
        name: 'Publish a Template successor',
        exact: true,
      }),
    ).toBeVisible();
    await openTemplateConfiguration(page, mode);
  }

  async function openTemplateCreation(page: Page, mode: ContractInterface) {
    if (mode === 'current') return;
    const creation = page.getByRole('dialog', {
      name: 'Create a Project from a template',
      exact: true,
    });
    if (await creation.isVisible()) return;
    await closeSidePanel(page, mode);
    const back = page.getByRole('button', {
      name: 'Back to Projects',
      exact: true,
    });
    if (await back.isVisible()) await back.click();
    await page
      .getByRole('button', { name: 'New Project', exact: true })
      .click();
    await page
      .getByRole('dialog', { name: 'New Project', exact: true })
      .getByRole('button', { name: 'From a template', exact: true })
      .click();
    await expect(creation).toBeVisible();
  }

  async function showProjectTab(
    projects: Locator,
    mode: ContractInterface,
    view: 'Plan' | 'Tasks' | 'Current work',
  ) {
    if (mode === 'clarity')
      await projects.getByRole('tab', { name: view, exact: true }).click();
  }

  async function reloadProjects({
    page,
    projects,
    companyId,
    mode,
  }: {
    page: Page;
    projects: Locator;
    companyId: string;
    mode: ContractInterface;
  }) {
    const title = projects.getByRole('textbox', {
      name: 'Project title',
      exact: true,
    });
    await expect(title).toBeVisible();
    if (mode === 'clarity')
      await page
        .getByRole('dialog', { name: 'Create a Project from a template' })
        .getByRole('button', { name: 'Close', exact: true })
        .click();
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Keep the real reload pending until its old form has visibly retired.
    // Otherwise an action can fill the old input before the reload clears it.
    const pattern = '**/api/projects';
    const holdReload = async (route: Route) => {
      const request = route.request();
      if (
        request.method() === 'GET' &&
        request.headers()['x-company-context-id'] === companyId
      )
        await held;
      await route.continue();
    };
    await page.route(pattern, holdReload);
    try {
      await projects.getByRole('button', { name: 'Reload Projects' }).click();
      await expect(
        projects.getByRole('status').filter({ hasText: /^Loading Projects…$/ }),
      ).toBeVisible();
      await expect(title).toHaveCount(0);
      release();
      await openTemplateCreation(page, mode);
      await expect(title).toBeVisible();
    } finally {
      release();
      await removeRoute(page, pattern, holdReload);
    }
  }

  async function grantTemplate(
    request: APIRequestContext,
    membershipId: string,
    companyId: string,
  ) {
    const response = await request.post(
      `${apiOrigin}/api/company-project-template-user-assignments`,
      {
        headers: { ...owner, 'idempotency-key': randomUUID() },
        data: { workspaceMembershipId: membershipId, companyId },
      },
    );
    expect(response.status()).toBe(201);
    const value: unknown = await response.json();
    expect(value).toMatchObject({
      bundle: 'Company Project Template User',
      permissionSetVersion: 'v2',
      active: true,
    });
  }

  async function noOverflow(page: Page) {
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  function required(name: string) {
    const value = process.env[name];
    if (!value)
      throw new Error(`${name} is required from the acceptance fixture.`);
    return value;
  }
  function record(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }
  function identifier(value: unknown) {
    if (
      !record(value) ||
      typeof value.id !== 'string' ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
        value.id,
      )
    )
      throw new Error('Expected a persisted identifier.');
    return value.id;
  }

  test(`creates and reopens the thirteen-activity pilot, preserves expected outcomes and independent Task edits${interfaceSuffix}`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const narrow = testInfo.project.name.endsWith('narrow'),
      suffix =
        (narrow ? 'Narrow' : 'Desktop') +
        (mode === 'clarity' ? '-clarity' : '');
    const companyId = required('ACCEPTANCE_PRIMARY_COMPANY_ID'),
      membershipId = required('ACCEPTANCE_PRIMARY_MEMBERSHIP_ID');
    await grantTemplate(page.request, membershipId, companyId);
    const client = await page.request.post(`${apiOrigin}/api/clients`, {
      headers: {
        ...ada,
        'x-company-context-id': companyId,
        'idempotency-key': randomUUID(),
      },
      data: { displayName: `Pilot Client DEMO ${suffix}` },
    });
    expect(client.status()).toBe(201);
    const clientId = identifier(await client.json());
    await openInInterface(page, mode, '/');
    await expect(
      mode === 'clarity'
        ? page.getByText(/Hello, Ada Ionescu/u)
        : page.getByRole('heading', { name: 'Hello, Ada Ionescu.' }),
    ).toBeVisible();
    if (mode === 'current' && narrow)
      await page.getByRole('button', { name: 'Open navigation' }).click();
    await selectOption(
      page.getByRole('combobox', { name: 'Active Company', exact: true }),
      companyId,
    );
    if (mode === 'current' && narrow)
      await page.getByRole('button', { name: 'Close navigation' }).click();
    await navigateContractSection(page, mode, 'Projects', 'projects', narrow);
    await openTemplateCreation(page, mode);
    const projects =
        mode === 'clarity'
          ? page.locator('.clarity-missions')
          : page.locator('.project-workspace'),
      title = `Pilot misiune SMI DEMO ${suffix}`,
      model = 'CONSULTING_MISSION_PILOT_ILLUSTRATIVE';
    await projects
      .getByRole('textbox', { name: 'Project title', exact: true })
      .fill(title);
    await selectOption(
      projects.getByRole('combobox', { name: 'Client', exact: true }),
      clientId,
    );
    await selectOption(
      projects.getByRole('combobox', { name: 'Project template', exact: true }),
      `${model}:1`,
    );
    await expect(
      projects.getByText(
        'Illustrative pilot plan. Creates thirteen unassigned Tasks without due dates. Does not authorize a real engagement to start.',
        { exact: true },
      ),
    ).toBeVisible();
    const writes: Array<{ body: string | null; key: string | undefined }> = [];
    await page.route('**/api/projects/from-template', async (route) => {
      writes.push({
        body: route.request().postData(),
        key: route.request().headers()['idempotency-key'],
      });
      if (writes.length === 1) {
        const committed = await route.fetch();
        expect(committed.status()).toBe(201);
        await route.fulfill({
          status: 503,
          body: 'Synthetic lost confirmation',
        });
        return;
      }
      await route.continue();
    });
    await projects
      .getByRole('button', {
        name: 'Create Project from template',
        exact: true,
      })
      .click();
    await expect(
      projects.getByText(
        'The Project creation could not be confirmed. Retry the same details safely.',
        { exact: true },
      ),
    ).toBeVisible();
    await projects
      .getByRole('button', {
        name: 'Create Project from template',
        exact: true,
      })
      .click();
    await expect(
      projects.getByRole('heading', { name: title, exact: true }),
    ).toBeVisible();
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
    expect(JSON.parse(writes[0]?.body ?? '{}')).toMatchObject({
      templateKey: model,
      templateVersion: 1,
      title,
      clientAccountId: clientId,
    });
    await showProjectTab(projects, mode, 'Plan');
    const plan = projects.getByRole('region', {
      name:
        mode === 'clarity'
          ? /^Plan copied from /u
          : 'Plan copied from template',
      exact: true,
    });
    if (mode === 'clarity') await expect(plan.getByRole('row')).toHaveCount(14);
    else await expect(plan.getByRole('listitem')).toHaveCount(13);
    await expect(
      plan.getByText('Plan de implementare (PDCA)', { exact: true }),
    ).toBeVisible();
    await expect(
      plan.getByText('Asistență la audit extern', { exact: true }),
    ).toBeVisible();
    await expect(
      plan.getByText('Certificare obținută', { exact: true }),
    ).toBeVisible();
    await expect(
      plan.getByText(
        mode === 'clarity' ? 'Intended result' : 'Intended result:',
        { exact: true },
      ),
    ).toHaveCount(mode === 'clarity' ? 1 : 13);
    await expect(plan.getByText(/— Required$/u)).toHaveCount(0);
    await expect(
      projects
        .locator('.project-stage')
        .getByRole('button', { name: 'Advance stage' }),
    ).toHaveCount(0);
    const tasks = projects.locator('.project-tasks'),
      first = 'Analiza organizației și audit diagnosticare';
    await plan
      .getByRole('button', { name: 'Open linked Task — CT_AN01', exact: true })
      .click();
    await expect(
      tasks
        .getByRole('navigation', { name: 'Tasks', exact: true })
        .getByRole('listitem'),
    ).toHaveCount(13);
    await expect(
      tasks.locator('.task-facts').getByText('Unassigned', { exact: true }),
    ).toBeVisible();
    await expect(
      tasks.locator('.task-facts').getByText('No due date', { exact: true }),
    ).toBeVisible();
    await tasks
      .getByRole('textbox', { name: 'Task title', exact: true })
      .fill(`Independent execution DEMO ${suffix}`);
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        /^\/api\/tasks\/[^/]+$/u.test(new URL(response.url()).pathname),
    );
    await tasks.getByRole('button', { name: 'Save Task', exact: true }).click();
    expect((await saved).status()).toBe(200);
    await showProjectTab(projects, mode, 'Plan');
    await expect(
      mode === 'clarity'
        ? plan.getByText(`CT_AN01 — ${first}`, { exact: true })
        : plan.getByRole('heading', {
            name: `CT_AN01 — ${first}`,
            exact: true,
          }),
    ).toBeVisible();
    await noOverflow(page);
    await plan.screenshot({
      path: testInfo.outputPath(`pilot-${suffix.toLowerCase()}-plan.png`),
    });
    await page.reload();
    await projects
      .getByRole(mode === 'clarity' ? 'table' : 'list', {
        name: 'Projects',
        exact: true,
      })
      .getByRole('button')
      .filter({ hasText: title })
      .click();
    await showProjectTab(projects, mode, 'Plan');
    if (mode === 'clarity') await expect(plan.getByRole('row')).toHaveCount(14);
    else await expect(plan.getByRole('listitem')).toHaveCount(13);
    await showProjectTab(projects, mode, 'Tasks');
    await expect(
      tasks.getByRole('button', {
        name: `Independent execution DEMO ${suffix}`,
        exact: true,
      }),
    ).toBeVisible();
    await showProjectTab(projects, mode, 'Plan');
    await expect(
      mode === 'clarity'
        ? plan.getByText(`CT_AN01 — ${first}`, { exact: true })
        : plan.getByRole('heading', {
            name: `CT_AN01 — ${first}`,
            exact: true,
          }),
    ).toBeVisible();
    await expect(
      plan.getByText('Personal instruit și testat', { exact: true }),
    ).toBeVisible();
    await noOverflow(page);
    await plan.screenshot({
      path: testInfo.outputPath(`pilot-${suffix.toLowerCase()}-reopened.png`),
    });
  });
}
