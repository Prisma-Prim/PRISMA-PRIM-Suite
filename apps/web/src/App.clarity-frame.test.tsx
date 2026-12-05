import { render as renderWithoutLocale } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { ApplicationRoot } from './ApplicationRoot';
import {
  deterministicBrowserIdentity,
  type BrowserIdentity,
} from './access-composition';
import type { ActorContext } from './access-types';
import { companyGrants } from './access/company-grants.test-fixture';
import { interfaceLocaleStorageKey } from './localization/interface-locale';
import {
  paymentEvidenceActor,
  paymentEvidenceDocument,
  paymentEvidenceIds as ids,
} from './payment-evidence/payment-evidence.test-fixture';
import { appInterfaces, renderInInterface } from './test/app-interface';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from './test/render-with-interface-locale';
import { changeValue, selectOption } from './test/select-option';

type Company = Readonly<{ id: string; displayName: string }>;
type Request = Readonly<{
  method: string;
  path: string;
  companyId: string | null;
}>;

const prismaPrim: Company = { id: 'company-a', displayName: 'PRISMA-PRIM' };
const bic: Company = { id: 'company-b', displayName: 'BIC' };
const recordName = 'Lumen Dairy SRL';
const datedEvents = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
].map((label, index) => ({
  id: `event-${label}`,
  action: 'company.registered',
  occurredAt: `2026-11-27T10:0${9 - index}:00.000Z`,
  actor: { internalUserId: 'ada', displayName: 'Ada Ionescu' },
  target: {
    type: 'company',
    companyId: `registered-${label}`,
    displayName: `Company ${label}`,
  },
}));

function actor(
  company: Company | undefined,
  workspacePermissions: ActorContext['workspacePermissions'],
  grants: ReturnType<typeof companyGrants>,
): ActorContext {
  return {
    internalUserId: 'ada',
    workspaceMembershipId: 'membership-ada',
    workspaceId: 'workspace-a',
    workspaceName: 'PRISMA Workspace',
    displayName: 'Ada Ionescu',
    email: 'ada@example.test',
    active: true,
    workspacePermissions,
    ...(company ? { activeCompany: { ...company, grants } } : {}),
  };
}

/** A Company director: Client access only. */
function directorIn(company: Company | undefined): ActorContext {
  return actor(
    company,
    [],
    companyGrants({
      bundle: 'company_director_client_access',
      version: 'v1',
      assignmentId: 'client-access',
    }),
  );
}

/** A Workspace administrator who also works on Clients, Projects, Tasks and improvement. */
function administratorIn(company: Company): ActorContext {
  return actor(
    company,
    ['company.manage', 'company.assignment.manage', 'member.invite'],
    companyGrants(
      {
        bundle: 'company_director_client_access',
        version: 'v1',
        assignmentId: 'client-access',
      },
      {
        bundle: 'company_project_access',
        version: 'v1',
        assignmentId: 'project-access',
      },
      {
        bundle: 'company_task_manager',
        version: 'v1',
        assignmentId: 'task-manager',
      },
      {
        bundle: 'company_ideas_reader',
        version: 'v1',
        assignmentId: 'ideas-reader',
      },
      {
        bundle: 'company_operational_risk_reader',
        version: 'v1',
        assignmentId: 'risk-reader',
      },
    ),
  );
}

function installServer({
  actorFor,
  activity = () => Response.json({ events: [] }),
}: Readonly<{
  actorFor: (companyId: string | null) => ActorContext;
  activity?: () => Response;
}>) {
  const requests: Request[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input.toString(), window.location.origin);
      const method = init?.method ?? 'GET';
      const companyId = new Headers(init?.headers).get('x-company-context-id');
      requests.push({ method, path: url.pathname + url.search, companyId });
      if (url.pathname === '/api/access/current-actor')
        return Response.json(actorFor(companyId));
      if (url.pathname === '/api/companies')
        return Response.json([prismaPrim, bic]);
      if (url.pathname === '/api/activity-log') return activity();
      if (url.pathname === '/api/operational-home')
        return Response.json({
          companyId: companyId ?? prismaPrim.id,
          today: '2026-11-27',
          summaries: [{ kind: 'active_clients', count: 1 }],
        });
      if (url.pathname === '/api/clients')
        return Response.json([
          {
            id: 'client-1',
            displayName: recordName,
            relatedToActiveCompany: true,
          },
        ]);
      if (url.pathname === '/api/client-duplicate-reviews')
        return Response.json({ items: [], next_cursor: null });
      return new Response(null, { status: 404 });
    }),
  );
  return { requests };
}

function companyActor(companyId: string | null) {
  return directorIn(companyId === bic.id ? bic : prismaPrim);
}

/**
 * The top bar selector on one exact Company: its identifier and title come
 * from the actor's active Company, its text from the loaded Company list.
 */
function expectActiveCompany(company: Company) {
  const selector = screen.getByRole('combobox', { name: 'Active Company' });
  expect(selector).toHaveAttribute('data-value', company.id);
  expect(selector).toHaveAttribute('title', company.displayName);
  expect(selector.textContent).toBe(company.displayName);
}

async function clarityShown() {
  return screen.findByRole('button', { name: 'Go to a screen' });
}

function primaryNavigation() {
  return screen.getByRole('navigation', { name: 'Primary navigation' });
}

function names(container: HTMLElement, role: 'link' | 'option'): string[] {
  return within(container)
    .getAllByRole(role)
    .map((item) => item.textContent ?? '');
}

function openJumpList() {
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  return screen.getByRole('dialog', { name: 'Go to a screen' });
}

function openEntry(name: string) {
  fireEvent.click(within(primaryNavigation()).getByRole('link', { name }));
}

const nativeScrollIntoView = Element.prototype.scrollIntoView;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    'matchMedia',
    vi.fn(
      (query: string) =>
        ({
          matches: true,
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(() => false),
        }) satisfies MediaQueryList,
    ),
  );
});

afterEach(() => {
  Element.prototype.scrollIntoView = nativeScrollIntoView;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('one interface', () => {
  it('shows Clarity to an admitted user without any opt-in', async () => {
    installServer({ actorFor: companyActor });
    localStorage.setItem(interfaceLocaleStorageKey, 'en');
    window.history.replaceState(
      { recovery: 'kept' },
      '',
      '/?source=kept#clients',
    );
    const view = renderWithoutLocale(
      <ApplicationRoot
        pathname="/"
        identity={deterministicBrowserIdentity()}
      />,
    );

    await clarityShown();
    expect(window.location.search).toBe('?source=kept');
    expect(window.location.hash).toBe('#clients');
    expect(window.history.state).toEqual({ recovery: 'kept' });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Clients' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Open navigation' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('combobox', { name: 'Interface language' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'User menu' }));
    // Sign out is the user menu's only action: there is no interface to leave.
    expect(
      within(screen.getByRole('group', { name: 'User menu' })).getAllByRole(
        'button',
      ),
    ).toHaveLength(1);

    // A new sign-in renders App for a new identity under the same page.
    view.rerender(
      <ApplicationRoot
        pathname="/"
        identity={deterministicBrowserIdentity()}
      />,
    );
    await clarityShown();
    openEntry('Documents');
    expect(await clarityShown()).toBeInTheDocument();
  });

  it.each([
    [
      'a leftover current opt-in parameter',
      '/?interface=current&source=kept#clients',
      null,
    ],
    [
      'a leftover Clarity opt-in parameter',
      '/?interface=clarity&source=kept#clients',
      null,
    ],
    ['a stored interface choice', '/?source=kept#clients', 'clarity'],
  ])('ignores %s without error', async (_case, url, stored) => {
    installServer({ actorFor: companyActor });
    localStorage.setItem(interfaceLocaleStorageKey, 'en');
    if (stored) localStorage.setItem('prisma-prim.interface', stored);
    window.history.replaceState(null, '', url);
    renderWithoutLocale(
      <ApplicationRoot
        pathname="/"
        identity={deterministicBrowserIdentity()}
      />,
    );

    await clarityShown();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Clients' }),
    ).toBeInTheDocument();
    // Nothing reads, rewrites or clears the leftover.
    const { pathname, search, hash } = window.location;
    expect(`${pathname}${search}${hash}`).toBe(url);
    expect(localStorage.getItem('prisma-prim.interface')).toBe(stored);
  });

  it('shows Clarity when browser storage is unavailable', async () => {
    installServer({ actorFor: companyActor });
    const identity = deterministicBrowserIdentity();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    window.history.replaceState(null, '', '/?interface=current');
    renderWithoutLocale(<ApplicationRoot pathname="/" identity={identity} />);

    // Unavailable storage also keeps the Romanian default locale.
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Astăzi' }),
    ).toBeInTheDocument();
    expect(document.querySelector('.clarity-frame')).not.toBeNull();
  });
});

describe('Clarity entries for actors with different grants', () => {
  it('offers a Workspace administrator only the entries, tabs and jump destinations granted', async () => {
    installServer({ actorFor: () => administratorIn(prismaPrim) });
    window.history.replaceState(null, '', '/#clients');
    renderInInterface(
      'clarity',
      <App identity={deterministicBrowserIdentity()} />,
    );
    await clarityShown();

    expect(names(primaryNavigation(), 'link')).toEqual([
      'Today',
      'Clients',
      'Missions and audits',
      'Tasks',
      'Documents',
      'Improvement',
      'Settings',
    ]);
    const views: ReadonlyArray<readonly [string, readonly string[]]> = [
      [
        'Tasks',
        ['My Tasks', 'Unassigned Tasks', 'Blocked Tasks', 'Team Tasks'],
      ],
      ['Improvement', ['Ideas', 'Operational risks']],
    ];
    for (const [entry, tabs] of views) {
      openEntry(entry);
      expect(
        names(
          screen.getByRole('navigation', { name: `${entry} views` }),
          'link',
        ),
      ).toEqual(tabs);
    }
    openEntry('Settings');
    expect(
      screen.queryByRole('navigation', { name: 'Settings views' }),
    ).not.toBeInTheDocument();
    expect(
      names(
        screen.getByRole('navigation', { name: 'Settings sections' }),
        'link',
      ),
    ).toEqual([
      'Language and region',
      'Companies',
      'Team & access',
      'Invitations',
      'Procedure deadlines',
      'Agent improvement',
      'Activity Log',
    ]);
    for (const single of ['Clients', 'Missions and audits', 'Documents']) {
      openEntry(single);
      expect(
        screen.queryByRole('navigation', { name: `${single} views` }),
      ).not.toBeInTheDocument();
    }

    const jump = openJumpList();
    expect(names(jump, 'option')).toEqual([
      'Today',
      'Clients',
      'ProjectsMissions and audits',
      'My TasksTasks',
      'Unassigned TasksTasks',
      'Blocked TasksTasks',
      'Team TasksTasks',
      'RegisterDocuments',
      'IdeasImprovement',
      'Operational risksImprovement',
      'All settingsSettings',
      'Language and regionSettings',
      'CompaniesSettings',
      'Team & accessSettings',
      'InvitationsSettings',
      'Procedure deadlinesSettings',
      'Agent improvementSettings',
      'Activity LogSettings',
    ]);
  });

  it('offers a Company director only Clients, Documents and the Activity Log, and searches no record', async () => {
    installServer({ actorFor: companyActor });
    window.history.replaceState(null, '', '/#clients');
    renderInInterface(
      'clarity',
      <App identity={deterministicBrowserIdentity()} />,
    );
    await clarityShown();
    expect(await screen.findByText(recordName)).toBeVisible();

    expect(names(primaryNavigation(), 'link')).toEqual([
      'Today',
      'Clients',
      'Documents',
      'Settings',
    ]);
    openEntry('Settings');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Settings' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'All settings' })).toBeVisible();
    expect(
      screen.queryByRole('navigation', { name: 'Settings views' }),
    ).not.toBeInTheDocument();
    expect(
      names(
        screen.getByRole('navigation', { name: 'Settings sections' }),
        'link',
      ),
    ).toEqual(['Language and region', 'Activity Log']);
    const phone = screen.getByRole('navigation', { name: 'Quick navigation' });
    expect(names(phone, 'link')).toEqual(['Today', 'Documents']);
    fireEvent.click(within(phone).getByRole('button', { name: 'More' }));
    expect(
      names(screen.getByRole('group', { name: 'More screens' }), 'link'),
    ).toEqual(['Clients', 'Settings']);

    const jump = openJumpList();
    expect(names(jump, 'option')).toEqual([
      'Today',
      'Clients',
      'RegisterDocuments',
      'All settingsSettings',
      'Language and regionSettings',
      'Activity LogSettings',
    ]);
    const field = within(jump).getByRole('combobox', { name: 'Screen name' });
    fireEvent.change(field, { target: { value: 'Lumen' } });
    expect(within(jump).queryAllByRole('option')).toHaveLength(0);
    fireEvent.change(field, { target: { value: 'regist' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(window.location.hash).toBe('#documents');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Documents' }),
    ).toBeInTheDocument();
  });
});

describe('Clarity top bar', () => {
  it('shows the five latest Activity Log changes from the bell and opens the full log', async () => {
    installServer({
      actorFor: companyActor,
      activity: () => Response.json({ events: datedEvents }),
    });
    renderInInterface(
      'clarity',
      <App identity={deterministicBrowserIdentity()} />,
    );
    await clarityShown();

    fireEvent.click(screen.getByRole('button', { name: 'Recent changes' }));
    const panel = await waitFor(() => {
      const element = document.getElementById('clarity-recent-changes');
      if (!element) throw new Error('Expected the recent changes panel.');
      return element;
    });
    const recent = within(panel).getByRole('region', {
      name: 'Recent changes',
    });
    await waitFor(() =>
      expect(within(recent).getAllByRole('listitem')).toHaveLength(5),
    );
    expect(recent).toHaveTextContent('Target: Company first');
    expect(recent).not.toHaveTextContent('Company sixth');

    fireEvent.click(
      within(recent).getByRole('button', { name: 'Open full Activity Log' }),
    );
    expect(window.location.hash).toBe('#activity');
    expect(document.getElementById('clarity-recent-changes')).toBeNull();
    expect(
      within(primaryNavigation()).getByRole('link', { name: 'Settings' }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it.each([
    [
      'empty',
      () => Response.json({ events: [] }),
      'No dated events to show in the current Activity context.',
    ],
    [
      'error',
      () => new Response(null, { status: 500 }),
      'Recent changes are unavailable. No events are shown.',
    ],
  ])(
    'shows the %s state of recent changes as the current overview does',
    async (_state, activity, message) => {
      installServer({ actorFor: companyActor, activity });
      renderInInterface(
        'clarity',
        <App identity={deterministicBrowserIdentity()} />,
      );
      await clarityShown();

      fireEvent.click(screen.getByRole('button', { name: 'Recent changes' }));

      const panel = document.getElementById('clarity-recent-changes');
      if (!panel) throw new Error('Expected the recent changes panel.');
      expect(await within(panel).findByText(message)).toBeInTheDocument();
    },
  );

  it.each(appInterfaces)(
    'offers no recent changes without a Client, Project or Task read in the %s interface',
    async (appInterface) => {
      installServer({
        actorFor: () => actor(prismaPrim, ['company.manage'], companyGrants()),
        activity: () => Response.json({ events: datedEvents }),
      });
      renderInInterface(
        appInterface,
        <App identity={deterministicBrowserIdentity()} />,
      );
      await screen.findByRole('heading', { level: 1 });
      await screen.findByRole('region', { name: 'Activity Log', hidden: true });

      expect(
        screen.queryByRole('button', { name: 'Recent changes' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('region', { name: 'Recent changes' }),
      ).not.toBeInTheDocument();
    },
  );

  it('signs out and changes the interface language from the user menu', async () => {
    installServer({ actorFor: companyActor });
    const signOut = vi.fn(async () => undefined);
    const identity: BrowserIdentity = {
      ...deterministicBrowserIdentity(),
      signOut,
    };
    renderInInterface('clarity', <App identity={identity} />);
    await clarityShown();

    fireEvent.click(screen.getByRole('button', { name: 'User menu' }));
    const menu = screen.getByRole('group', { name: 'User menu' });
    expect(within(menu).getByText('ada@example.test')).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('radio', { name: 'Русский' }));
    expect(
      within(
        screen.getByRole('navigation', { name: 'Основная навигация' }),
      ).getByRole('link', { name: 'Сегодня' }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      within(menu).getByRole('group', { name: 'Язык интерфейса' }),
    ).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('radio', { name: 'English' }));
    fireEvent.click(within(menu).getByRole('button', { name: 'Sign out' }));

    expect(signOut).toHaveBeenCalledOnce();
  });

  it('offers Romanian by default in the user menu and hides the floating language selector', async () => {
    installServer({ actorFor: companyActor });
    renderWithoutLocale(
      <ApplicationRoot
        pathname="/"
        identity={deterministicBrowserIdentity()}
      />,
    );

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Astăzi' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('combobox', { name: 'Limba interfeței' }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Meniul utilizatorului' }),
    );
    const languages = screen.getByRole('group', { name: 'Limba interfeței' });
    expect(
      within(languages).getByRole('radio', { name: 'Română' }),
    ).toBeChecked();
    expect(
      within(languages)
        .getAllByRole('radio')
        .map((radio) => radio.closest('label')?.textContent),
    ).toEqual(['Français', 'Română', 'Русский', 'English']);
    fireEvent.click(within(languages).getByRole('radio', { name: 'Français' }));
    expect(
      screen.getByRole('heading', { level: 1, name: 'Aujourd’hui' }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('group', { name: 'Langue de l’interface' }),
    ).toHaveLength(1);
    expect(
      screen.queryByRole('combobox', { name: 'Langue de l’interface' }),
    ).not.toBeInTheDocument();
  });

  it('changes the active Company with the same remount and draft rules', async () => {
    installServer({ actorFor: companyActor });
    window.history.replaceState(null, '', '/#clients');
    renderInInterface(
      'clarity',
      <App identity={deterministicBrowserIdentity()} />,
    );
    await clarityShown();
    fireEvent.click(await screen.findByRole('button', { name: 'New Client' }));
    changeValue(screen.getByLabelText('Client display name'), 'Draft Client');
    expectActiveCompany(prismaPrim);

    selectOption(
      screen.getByRole('combobox', { name: 'Active Company' }),
      bic.id,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('combobox', { name: 'Active Company' }),
      ).toHaveTextContent('BIC');
      expectActiveCompany(bic);
    });
    fireEvent.click(await screen.findByRole('button', { name: 'New Client' }));
    expect(screen.getByLabelText('Client display name')).toHaveValue('');
    expect(window.location.hash).toBe('#clients');
  });

  it('shows the no-active-Company state', async () => {
    installServer({ actorFor: () => directorIn(undefined) });
    renderInInterface(
      'clarity',
      <App identity={deterministicBrowserIdentity()} />,
    );
    await clarityShown();

    expect(document.querySelector('.clarity-eyebrow')).toHaveTextContent(
      'No active Company',
    );
    expect(
      await screen.findByRole('combobox', { name: 'Active Company' }),
    ).toHaveTextContent('Select a Company');

    // Without a Company, the frame greets once, in every language.
    fireEvent.click(screen.getByRole('button', { name: 'User menu' }));
    for (const [language, greeting] of [
      ['English', 'Hello, Ada Ionescu.'],
      ['Français', 'Bonjour, Ada Ionescu.'],
      ['Русский', 'Здравствуйте, Ada Ionescu.'],
      ['Română', 'Bună ziua, Ada Ionescu.'],
    ] as const) {
      fireEvent.click(screen.getByRole('radio', { name: language }));
      expect(screen.getByText(greeting)).toHaveClass(
        'clarity-screen-description',
      );
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    }
  });
});

describe('Clarity navigation during a protected source write', () => {
  function installPaymentEvidence() {
    const recorder = paymentEvidenceActor();
    const writes: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const path = new URL(input.toString(), 'http://localhost').pathname;
        if ((init?.method ?? 'GET') !== 'GET') {
          writes.push(path);
          // The write stays in flight for the whole test.
          return new Promise<Response>(() => undefined);
        }
        if (path === '/api/access/current-actor')
          return Response.json(recorder);
        if (path === '/api/companies')
          return Response.json([recorder.activeCompany, bic]);
        if (path === '/api/activity-log') return Response.json({ events: [] });
        if (path === '/api/client-duplicate-reviews')
          return Response.json({ items: [], next_cursor: null });
        if (path === '/api/clients')
          return Response.json([
            {
              id: ids.client,
              displayName: 'Fictional original Client',
              relatedToActiveCompany: true,
            },
          ]);
        if (path === `/api/clients/${ids.client}`)
          return Response.json({
            id: ids.client,
            displayName: 'Fictional original Client',
            taxId: null,
            address: null,
            version: 1,
            relatedToActiveCompany: true,
          });
        if (path === `/api/clients/${ids.client}/legal-entities`)
          return Response.json({ clientVersion: 1, legalEntities: [] });
        if (path === '/api/documents')
          return Response.json([paymentEvidenceDocument()]);
        return new Response(null, { status: 404 });
      }),
    );
    return { writes };
  }

  it('holds the menu, tabs, phone bar, jump list, history and Company until the write settles', async () => {
    const api = installPaymentEvidence();
    window.history.replaceState(null, '', '/#documents');
    renderInInterface(
      'clarity',
      <App identity={deterministicBrowserIdentity()} />,
    );
    await clarityShown();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Payment evidence' }),
    );
    const form = await screen.findByRole('form', {
      name: 'Register payment evidence',
    });
    const client = within(form).getByLabelText('Original Client');
    await waitFor(() => expect(client).not.toBeDisabled());
    changeValue(client, ids.client);
    const payer = within(form).getByLabelText('Exact payer');
    await waitFor(() => expect(payer).not.toBeDisabled());
    changeValue(payer, 'PRIMARY');
    const title = within(form).getByLabelText('Title');
    fireEvent.change(title, { target: { value: 'Held notice' } });
    fireEvent.change(within(form).getByLabelText('Purpose'), {
      target: { value: 'Preserve original source' },
    });
    fireEvent.change(within(form).getByLabelText('Declared source'), {
      target: { value: 'Fictional manual notice' },
    });
    fireEvent.click(
      within(form).getByRole('button', { name: 'Preserve evidence source' }),
    );
    await waitFor(() => expect(api.writes).toHaveLength(1));
    await waitFor(() => expect(title).toBeDisabled());
    const held = async () => {
      await waitFor(() => expect(window.location.hash).toBe('#documents'));
      expect(title.isConnected).toBe(true);
    };

    openEntry('Clients');
    await held();
    openEntry('Settings');
    await held();
    fireEvent.click(
      within(
        screen.getByRole('navigation', { name: 'Quick navigation' }),
      ).getByRole('link', { name: 'Today' }),
    );
    await held();
    const field = within(openJumpList()).getByRole('combobox', {
      name: 'Screen name',
    });
    fireEvent.change(field, { target: { value: 'clients' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await held();
    act(() => {
      window.history.pushState(window.history.state, '', '/#clients');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await held();
    expect(
      screen.getByRole('combobox', { name: 'Active Company' }),
    ).toBeDisabled();
    expect(await clarityShown()).toBeInTheDocument();
    expect(title.isConnected).toBe(true);
    expect(api.writes).toHaveLength(1);
  });
});
