import { afterEach, expect, it, vi } from 'vitest';
import { deterministicBrowserIdentity } from '../../access-composition';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '../../test/render-with-interface-locale';
import { changeValue } from '../../test/select-option';
import { ClarityDocumentWorkspace } from './ClarityDocuments';
import {
  clarityDocumentsActor,
  clarityDocumentsProject,
  createClarityDocumentsApi,
  seededDocumentIds,
} from './clarity-documents.test-fixture';

afterEach(() => vi.unstubAllGlobals());

it('retires the Project panel and its Project names when Project read is revoked', async () => {
  const api = createClarityDocumentsApi();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const reply = api.reply({
        method: init?.method ?? 'GET',
        url: new URL(input.toString(), window.location.origin),
        body:
          typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      return Response.json(reply.json, { status: reply.status });
    }),
  );
  const identity = deterministicBrowserIdentity();
  const view = render(
    <ClarityDocumentWorkspace
      actor={clarityDocumentsActor()}
      identity={identity}
    />,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Documents of a Project' }),
  );
  const panel = screen.getByRole('dialog', { name: 'Documents of a Project' });
  changeValue(
    await within(panel).findByLabelText('Project'),
    clarityDocumentsProject.id,
  );
  expect(
    within(panel).getByText(new RegExp(clarityDocumentsProject.title, 'u')),
  ).toBeInTheDocument();

  view.rerender(
    <ClarityDocumentWorkspace
      actor={clarityDocumentsActor(['company_project_access'])}
      identity={identity}
    />,
  );

  await waitFor(() =>
    expect(
      screen.queryByRole('dialog', { name: 'Documents of a Project' }),
    ).toBeNull(),
  );
  expect(
    screen.queryByText(new RegExp(clarityDocumentsProject.title, 'u')),
  ).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Documents of a Project' }),
  ).toBeNull();
});

it('withdraws the Project panel and its Project names when the register refresh is denied', async () => {
  const api = createClarityDocumentsApi();
  let denied = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input.toString(), window.location.origin);
      if (
        denied &&
        (init?.method ?? 'GET') === 'GET' &&
        url.pathname === '/api/documents'
      )
        return Response.json({}, { status: 403 });
      const reply = api.reply({
        method: init?.method ?? 'GET',
        url,
        body:
          typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      return Response.json(reply.json, { status: reply.status });
    }),
  );
  const identity = deterministicBrowserIdentity();
  const view = render(
    <ClarityDocumentWorkspace
      actor={clarityDocumentsActor()}
      identity={identity}
    />,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Documents of a Project' }),
  );
  const panel = screen.getByRole('dialog', { name: 'Documents of a Project' });
  changeValue(
    await within(panel).findByLabelText('Project'),
    clarityDocumentsProject.id,
  );
  expect(
    within(panel).getByText(new RegExp(clarityDocumentsProject.title, 'u')),
  ).toBeInTheDocument();

  denied = true;
  view.rerender(
    <ClarityDocumentWorkspace
      actor={clarityDocumentsActor()}
      identity={identity}
      clientIdentityRevision={1}
    />,
  );

  await screen.findByText(
    'You do not have access to working Documents in this Company.',
  );
  expect(
    screen.queryByRole('dialog', { name: 'Documents of a Project' }),
  ).toBeNull();
  expect(
    screen.queryByText(new RegExp(clarityDocumentsProject.title, 'u')),
  ).toBeNull();
});

it('withdraws the open Document when its refresh after a Version command is denied', async () => {
  const api = createClarityDocumentsApi();
  let denied = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input.toString(), window.location.origin);
      if (
        denied &&
        (init?.method ?? 'GET') === 'GET' &&
        url.pathname === `/api/documents/${seededDocumentIds.questionnaire}`
      )
        return Response.json({}, { status: 403 });
      const reply = api.reply({
        method: init?.method ?? 'GET',
        url,
        body:
          typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      return Response.json(reply.json, { status: reply.status });
    }),
  );
  render(
    <ClarityDocumentWorkspace
      actor={clarityDocumentsActor()}
      identity={deterministicBrowserIdentity()}
    />,
  );
  const title = 'Fictional initial assessment questionnaire';
  fireEvent.click(await screen.findByRole('button', { name: title }));
  const panel = await screen.findByRole('dialog', { name: title });
  fireEvent.click(
    within(panel).getByRole('button', { name: 'Show version details' }),
  );
  const start = await within(panel).findByRole('button', {
    name: 'Start new draft',
  });
  denied = true;
  fireEvent.click(start);

  await screen.findByText(
    'You do not have access to working Documents in this Company.',
  );
  expect(screen.queryByRole('dialog', { name: title })).toBeNull();
  expect(screen.queryByText('Prepare the fictional stage 1 audit')).toBeNull();
});
