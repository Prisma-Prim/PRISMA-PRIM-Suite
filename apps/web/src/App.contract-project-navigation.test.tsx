import { afterEach, expect, it, vi } from 'vitest';
import { App } from './App';
import { deterministicBrowserIdentity } from './access-composition';
import { withCompanyGrants } from './access/company-grants.test-fixture';
import { preparatoryLifecycle } from './project/project-lifecycle.test-fixtures';
import { renderInInterface } from './test/app-interface';
import {
  contractLocaleActor,
  contractLocaleIds,
  contractLocalePath,
  contractLocaleRecord,
  contractLocaleRequest,
  readContractLocaleFixture,
} from './test/contract-localization-fixture';
import { dealDetailFor } from './test/deal-responses';
import {
  fireEvent,
  screen,
  waitFor,
  within,
} from './test/render-with-interface-locale';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

it('EX-111 opens the Project-linked Precontract on the Contract stage instead of substituting the main Contract', async () => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/#projects');
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: true,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => true,
  }));
  const originalActor = contractLocaleActor();
  if (!originalActor.activeCompany)
    throw new Error('Expected a fixture Company.');
  const actor = {
    ...originalActor,
    activeCompany: {
      ...originalActor.activeCompany,
      grants: withCompanyGrants(originalActor.activeCompany.grants, {
        bundle: 'company_project_access',
        version: 'v1',
        assignmentId: 'project-reader-1535',
      }),
    },
  };
  const project = {
    id: 'project-1535',
    companyId: contractLocaleIds.company,
    clientAccountId: contractLocaleIds.client,
    clientDisplayName: 'Synthetic Client',
    title: 'Linked preparation',
    status: 'preparatory',
    createdAt: '2026-10-17T12:00:00.000Z',
  };
  const base = contractLocaleRecord();
  const precontract = {
    ...base,
    id: 'precontract-1535',
    kind: 'PRECONTRACT',
    illustrativeReference: 8,
    version: {
      ...base.version,
      id: 'precontract-version-1535',
      preliminaryWork: {
        scope: 'Exact linked preliminary work',
        financialConditions: 'Synthetic advance',
        limits: 'Only preliminary work',
      },
    },
  };
  const headReads: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), 'http://application.test').pathname;
      if (path === '/api/access/current-actor') return Response.json(actor);
      if (path === '/api/projects') return Response.json([project]);
      if (path === `/api/projects/${project.id}`) return Response.json(project);
      if (path === `/api/projects/${project.id}/lifecycle`)
        return Response.json(preparatoryLifecycle);
      if (path === `/api/projects/${project.id}/tasks`)
        return Response.json({ mutable: true, tasks: [] });
      if (path === `/api/projects/${project.id}/eligible-task-assignees`)
        return Response.json({ members: [] });
      if (path === `/api/projects/${project.id}/template`)
        return Response.json({ template: null });
      if (path === `/api/contracts/projects/${project.id}`)
        return Response.json({
          items: [
            {
              id: precontract.id,
              opportunityId: contractLocaleIds.opportunity,
              clientRequestId: contractLocaleIds.request,
              illustrativeReference: 8,
              kind: 'PRECONTRACT',
              provisional: true,
              linkedAt: project.createdAt,
            },
          ],
        });
      if (path === `/api/deals/${contractLocaleIds.opportunity}`)
        return Response.json(dealDetailFor(contractLocaleRequest));
      if (path === `${contractLocalePath}/agreements/${precontract.id}`) {
        headReads.push(path);
        return Response.json({ contract: precontract });
      }
      if (
        path === `${contractLocalePath}/agreements/${precontract.id}/versions`
      )
        return Response.json({
          items: [precontract.version],
          nextCursor: null,
        });
      if (path === contractLocalePath) {
        headReads.push(path);
        return Response.json({ contract: base, precontract: null });
      }
      try {
        return Response.json(
          readContractLocaleFixture({ path, hasCompany: true, recorded: true }),
        );
      } catch {
        return Response.json({}, { status: 404 });
      }
    }),
  );
  renderInInterface(
    'clarity',
    <App identity={deterministicBrowserIdentity()} />,
  );
  fireEvent.click(
    await screen.findByRole('button', {
      name: `${project.title} Client: ${project.clientDisplayName}`,
    }),
  );
  fireEvent.click(await screen.findByRole('tab', { name: 'Contracts' }));
  const links = await screen.findByRole('region', { name: 'Linked Contracts' });
  expect(links).toHaveTextContent('Illustrative Precontract 8');
  fireEvent.click(within(links).getByRole('button', { name: 'Open Contract' }));
  expect(
    await screen.findByRole('heading', { name: 'Contract', level: 3 }),
  ).toBeVisible();
  expect(
    await screen.findByText('Exact linked preliminary work', {
      selector: 'dd',
    }),
  ).toBeVisible();
  await waitFor(() =>
    expect(headReads).toEqual([
      `${contractLocalePath}/agreements/${precontract.id}`,
    ]),
  );
});
