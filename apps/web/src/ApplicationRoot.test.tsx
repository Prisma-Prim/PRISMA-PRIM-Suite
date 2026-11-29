import type { ActorContext } from './access-types';
import { baseActor } from './production-shell/production-shell-context.test-fixtures';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deterministicBrowserIdentity } from './access-composition';
import { ApplicationRoot } from './ApplicationRoot';
import { interfaceLocaleStorageKey } from './localization/interface-locale';
import { appInterfaces } from './test/app-interface';
import {
  chooseEntryLanguage,
  expectEntryInterface,
} from './test/entry-interface';

describe('ApplicationRoot', () => {
  beforeEach(() => {
    localStorage.setItem(interfaceLocaleStorageKey, 'en');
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
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL) =>
        Promise.resolve(
          new Response(
            JSON.stringify(
              input.toString().endsWith('/companies')
                ? []
                : input.toString().endsWith('/activity-log')
                  ? { events: [] }
                  : ({
                      ...baseActor,
                      displayName: 'Ada Ionescu',
                      email: 'ada@example.test',
                      workspaceName: 'PRISMA Workspace',
                      workspacePermissions: ['company.manage'],
                    } satisfies ActorContext),
            ),
            { status: 200 },
          ),
        ),
      ),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.lang = '';
    window.history.replaceState(null, '', '/');
  });

  describe.each(appInterfaces)(
    'public welcome language in the %s interface',
    (appInterface) => {
      it('starts the public journey in Romanian without using the browser language', () => {
        localStorage.removeItem(interfaceLocaleStorageKey);
        sessionStorage.setItem('deterministic-auth-state', 'signed-out');
        vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('en-US');

        render(
          <ApplicationRoot
            pathname="/"
            identity={deterministicBrowserIdentity()}
          />,
        );

        expectWelcomePromise(appInterface, 'Faceți fiecare decizie trasabilă.');
        expect(document.documentElement).toHaveAttribute('lang', 'ro');
        expectEntryInterface();
      });

      it.each([
        [
          'ro',
          'Faceți fiecare decizie trasabilă.',
          'Limba interfeței',
          'Română',
        ],
        [
          'ru',
          'Сделайте каждое решение отслеживаемым.',
          'Язык интерфейса',
          'Русский',
        ],
        [
          'fr',
          'Rendez chaque décision traçable.',
          'Langue de l’interface',
          'Français',
        ],
        [
          'en',
          'Make every decision traceable.',
          'Interface language',
          'English',
        ],
      ] as const)(
        'uses the saved %s interface locale',
        (locale, promise, label, language) => {
          localStorage.setItem(interfaceLocaleStorageKey, locale);
          sessionStorage.setItem('deterministic-auth-state', 'signed-out');

          render(
            <ApplicationRoot
              pathname="/"
              identity={deterministicBrowserIdentity()}
            />,
          );

          expectWelcomePromise(appInterface, promise);
          if (appInterface === 'clarity')
            expect(
              within(screen.getByRole('group', { name: label })).getByRole(
                'radio',
                { name: language },
              ),
            ).toBeChecked();
          else
            expect(
              screen.getByRole('combobox', { name: label }),
            ).toHaveAttribute('data-value', locale);
          expect(document.documentElement).toHaveAttribute('lang', locale);
        },
      );

      it('translates the public welcome when the visitor chooses another language', () => {
        localStorage.setItem(interfaceLocaleStorageKey, 'en');
        sessionStorage.setItem('deterministic-auth-state', 'signed-out');
        render(
          <ApplicationRoot
            pathname="/"
            identity={deterministicBrowserIdentity()}
          />,
        );

        for (const [language, promise, signIn, invitationOnly] of [
          [
            'Română',
            'Faceți fiecare decizie trasabilă.',
            'Continuați pentru autentificare',
            'Accesul se face numai pe bază de invitație.',
          ],
          [
            'Русский',
            'Сделайте каждое решение отслеживаемым.',
            'Перейти ко входу',
            'Доступ предоставляется только по приглашению.',
          ],
          [
            'Français',
            'Rendez chaque décision traçable.',
            'Continuer vers la connexion',
            'L’accès se fait uniquement sur invitation.',
          ],
          [
            'English',
            'Make every decision traceable.',
            'Continue to sign in',
            'Access is invitation-only.',
          ],
        ] as const) {
          chooseEntryLanguage(appInterface, language);
          expectWelcomePromise(appInterface, promise);
          expect(screen.getByRole('link', { name: signIn })).toHaveAttribute(
            'href',
            '/sign-in',
          );
          expect(screen.getByText(invitationOnly)).toBeInTheDocument();
        }
        expect(localStorage.getItem(interfaceLocaleStorageKey)).toBe('en');
      });

      it.each(['de', '{not-json'])(
        'falls back to Romanian for the invalid preference %s',
        (preference) => {
          localStorage.setItem(interfaceLocaleStorageKey, preference);
          sessionStorage.setItem('deterministic-auth-state', 'signed-out');
          render(
            <ApplicationRoot
              pathname="/"
              identity={deterministicBrowserIdentity()}
            />,
          );
          expectWelcomePromise(
            appInterface,
            'Faceți fiecare decizie trasabilă.',
          );
        },
      );
    },
  );

  it('falls back to Romanian when the preference is unreadable', () => {
    sessionStorage.setItem('deterministic-auth-state', 'signed-out');
    const originalGetItem = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (
      this: Storage,
      key,
    ) {
      if (key === interfaceLocaleStorageKey)
        throw new DOMException('Storage unavailable', 'SecurityError');
      return originalGetItem.call(this, key);
    });
    render(
      <ApplicationRoot
        pathname="/"
        identity={deterministicBrowserIdentity()}
      />,
    );
    expect(document.documentElement).toHaveAttribute('lang', 'ro');
  });

  it('selects all four languages and keeps the explicit choice', () => {
    localStorage.removeItem(interfaceLocaleStorageKey);
    sessionStorage.setItem('deterministic-auth-state', 'signed-out');
    const view = render(
      <ApplicationRoot
        pathname="/"
        identity={deterministicBrowserIdentity()}
      />,
    );

    for (const locale of ['ru', 'fr', 'en', 'ro', 'ru']) {
      chooseNextLocale();
      expect(document.documentElement).toHaveAttribute('lang', locale);
      expect(localStorage.getItem(interfaceLocaleStorageKey)).toBe(locale);
    }
    view.unmount();
    render(
      <ApplicationRoot
        pathname="/"
        identity={deterministicBrowserIdentity()}
      />,
    );
    expect(document.documentElement).toHaveAttribute('lang', 'ru');
  });

  it('keeps the in-memory language when preference storage rejects writes', () => {
    localStorage.removeItem(interfaceLocaleStorageKey);
    sessionStorage.setItem('deterministic-auth-state', 'signed-out');
    render(
      <ApplicationRoot
        pathname="/"
        identity={deterministicBrowserIdentity()}
      />,
    );
    const originalSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key,
      value,
    ) {
      if (key === interfaceLocaleStorageKey)
        throw new DOMException('Storage unavailable', 'SecurityError');
      originalSetItem.call(this, key, value);
    });

    chooseNextLocale();

    expect(document.documentElement).toHaveAttribute('lang', 'ru');
    expect(
      screen.getByText('Сделайте каждое решение отслеживаемым.'),
    ).toBeInTheDocument();
  });

  it('preserves the Company draft and exact retry command across locale changes', async () => {
    localStorage.setItem(interfaceLocaleStorageKey, 'en');
    window.history.replaceState(null, '', '/#companies');
    const commands: Array<{ body: string | undefined; key: string | null }> =
      [];
    const company = {
      id: 'company-new',
      workspaceId: 'workspace-1',
      displayName: 'Societate Test',
      status: 'active',
      createdAt: '2026-09-19T17:00:00.000Z',
      createdByInternalUserId: 'user-1',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        if (url.endsWith('/access/current-actor'))
          return jsonResponse({
            internalUserId: 'user-1',
            workspaceMembershipId: 'membership-1',
            workspaceId: 'workspace-1',
            workspaceName: 'Spațiu Client',
            displayName: 'Ada Ionescu',
            email: 'ada@example.test',
            active: true,
            workspacePermissions: ['company.manage'],
          });
        if (url.endsWith('/activity-log')) return jsonResponse({ events: [] });
        if (url.endsWith('/companies') && init?.method === 'POST') {
          commands.push({
            body: init.body?.toString(),
            key: new Headers(init.headers).get('idempotency-key'),
          });
          return commands.length === 1
            ? new Response(null, { status: 503 })
            : jsonResponse(company);
        }
        if (url.endsWith(`/companies/${company.id}`))
          return jsonResponse(company);
        if (url.endsWith('/companies')) return jsonResponse([]);
        return new Response(null, { status: 404 });
      }),
    );

    render(
      <ApplicationRoot
        pathname="/"
        identity={deterministicBrowserIdentity()}
      />,
    );
    const name = await screen.findByLabelText('Company display name');
    fireEvent.change(name, { target: { value: '  Societate Test  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Register Company' }));
    await screen.findByText(/retried safely/u);

    chooseLocaleWithPointer('Français');
    expect(name).toHaveValue('  Societate Test  ');
    fireEvent.click(
      screen.getByRole('button', { name: 'Enregistrer l’Entreprise' }),
    );
    await screen.findByRole('heading', { name: company.displayName });

    expect(commands).toHaveLength(2);
    expect(commands[0]).toEqual(commands[1]);
    expect(commands[0]?.body).toBe(
      JSON.stringify({ displayName: company.displayName }),
    );
    expect(commands[0]?.key).not.toBeNull();
    expect(screen.getByText(company.displayName)).toBeInTheDocument();
  });

  it('preserves the selected Company context while switching locale', async () => {
    localStorage.setItem(interfaceLocaleStorageKey, 'en');
    const company = { id: 'company-active', displayName: 'Client Company' };
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url.endsWith('/access/current-actor'))
        return jsonResponse({
          internalUserId: 'user-1',
          workspaceMembershipId: 'membership-1',
          workspaceId: 'workspace-1',
          workspaceName: 'Client Workspace',
          displayName: 'Ada Ionescu',
          email: 'ada@example.test',
          active: true,
          workspacePermissions: ['company.manage'],
          activeCompany: { grants: [], ...company },
        });
      if (url.endsWith('/activity-log')) return jsonResponse({ events: [] });
      if (url.endsWith('/companies')) return jsonResponse([company]);
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal('fetch', fetch);

    render(
      <ApplicationRoot
        pathname="/"
        identity={deterministicBrowserIdentity()}
      />,
    );
    expect(
      await screen.findByRole('combobox', { name: 'Active Company' }),
    ).toHaveAttribute('data-value', company.id);
    const actorRequestsBeforeLocaleChange = fetch.mock.calls.filter(([input]) =>
      input.toString().endsWith('/access/current-actor'),
    ).length;

    chooseLocaleWithPointer('Français');

    expect(
      screen.getByRole('combobox', { name: 'Entreprise active' }),
    ).toHaveAttribute('data-value', company.id);
    expect(screen.getAllByText(company.displayName).length).toBeGreaterThan(0);
    await waitFor(() =>
      expect(
        fetch.mock.calls.filter(([input]) =>
          input.toString().endsWith('/access/current-actor'),
        ),
      ).toHaveLength(actorRequestsBeforeLocaleChange),
    );
  });

  describe.each(appInterfaces)(
    'public welcome in the %s interface',
    (appInterface) => {
      it('shows the public welcome at the root without requesting protected data', () => {
        sessionStorage.setItem('deterministic-auth-state', 'signed-out');
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);

        render(
          <ApplicationRoot
            pathname="/"
            identity={deterministicBrowserIdentity()}
          />,
        );

        expectWelcomePromise(appInterface, 'Make every decision traceable.');
        expect(
          screen.getByRole('link', { name: 'Continue to sign in' }),
        ).toHaveAttribute('href', '/sign-in');
        expect(screen.getByText('Access is invitation-only.')).toBeVisible();
        expect(screen.getAllByRole('link')).toHaveLength(1);
        expect(
          screen.queryByRole('link', { name: /sign up/iu }),
        ).not.toBeInTheDocument();
        expect(fetch).not.toHaveBeenCalled();
        expectEntryInterface();
      });

      it('returns a server-rejected root session to the public welcome', async () => {
        vi.stubGlobal(
          'fetch',
          vi.fn(async () => new Response(null, { status: 401 })),
        );

        render(
          <ApplicationRoot
            pathname="/"
            identity={deterministicBrowserIdentity()}
          />,
        );

        await waitFor(() =>
          expectWelcomePromise(appInterface, 'Make every decision traceable.'),
        );
        expectEntryInterface();
      });

      it('shows the sign-in requirement outside the root without the welcome', () => {
        sessionStorage.setItem('deterministic-auth-state', 'signed-out');
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);

        render(
          <ApplicationRoot
            pathname="/sign-in"
            identity={deterministicBrowserIdentity()}
          />,
        );

        expect(screen.getByRole('alert')).toHaveTextContent(
          'Sign in is required to access this workspace.',
        );
        expect(
          screen.queryByText('Make every decision traceable.'),
        ).not.toBeInTheDocument();
        expect(fetch).not.toHaveBeenCalled();
        expectEntryInterface();
      });
    },
  );

  it('renders the protected Clarity frame with local identity', async () => {
    render(
      <ApplicationRoot
        pathname="/"
        identity={deterministicBrowserIdentity()}
      />,
    );

    expect(
      await screen.findByRole('button', { name: 'Go to a screen' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Hello, Ada Ionescu.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'User menu' }));
    const menu = screen.getByRole('group', { name: 'User menu' });
    expect(within(menu).getByText('Ada Ionescu')).toBeInTheDocument();
    expect(within(menu).getByText('ada@example.test')).toBeInTheDocument();
  });
});

function expectWelcomePromise(
  appInterface: (typeof appInterfaces)[number],
  promise: string,
): void {
  if (appInterface === 'clarity') {
    const title = screen.getByRole('heading', {
      level: 1,
      name: 'PRISMA-PRIM Suite',
    });
    expect(title.nextElementSibling).toBe(screen.getByText(promise));
    return;
  }
  expect(
    screen.getByRole('heading', { level: 1, name: promise }),
  ).toBeVisible();
}

const languageGroupName =
  /^(Limba interfeței|Язык интерфейса|Langue de l’interface|Interface language)$/u;
const userMenuName =
  /^(Meniul utilizatorului|Меню пользователя|Menu de l’utilisateur|User menu)$/u;

/** The four languages, in the order Clarity offers them. */
const languageOrder = ['Română', 'Русский', 'Français', 'English'];

/**
 * Clarity's language choice: on an entry page, or in the frame's user menu,
 * which this opens when the choice is not on screen.
 */
function languageChoice(): HTMLElement {
  const shown = screen.queryByRole('group', { name: languageGroupName });
  if (shown) return shown;
  fireEvent.click(screen.getByRole('button', { name: userMenuName }));
  return screen.getByRole('group', { name: languageGroupName });
}

function chooseNextLocale(): void {
  const choice = languageChoice();
  const radios = within(choice).getAllByRole('radio');
  const checked = radios.findIndex(
    (radio) => radio instanceof HTMLInputElement && radio.checked,
  );
  const next = languageOrder[(checked + 1) % languageOrder.length];
  if (next === undefined) throw new Error('Expected a next language.');
  fireEvent.click(within(choice).getByRole('radio', { name: next }));
}

function chooseLocaleWithPointer(label: string): void {
  fireEvent.click(within(languageChoice()).getByRole('radio', { name: label }));
}

function jsonResponse(value: unknown): Response {
  return new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}
