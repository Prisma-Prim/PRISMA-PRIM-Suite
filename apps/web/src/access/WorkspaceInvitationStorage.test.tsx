import { appInterfaces } from '../test/app-interface';
import { storeInterfacePreference } from '../test/entry-interface';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, beforeEach, expect, it, vi } from 'vitest';
import { ApplicationRoot } from '../ApplicationRoot';
import type { BrowserIdentity } from '../access-composition';
import { interfaceLocaleStorageKey } from '../localization/interface-locale';

const invitationId = 'aaaaaaaa-0000-4000-8000-000000000163';
const workspaceId = '00000000-0000-4000-8000-000000001630';
const actor = {
  internalUserId: '00000000-0000-4000-8000-000000001631',
  workspaceMembershipId: '00000000-0000-4000-8000-000000001632',
  workspaceId,
  workspaceName: 'Invited Workspace',
  displayName: 'Recipient',
  email: 'recipient@example.test',
  active: true,
  workspacePermissions: [],
};
const identity: BrowserIdentity = {
  loaded: true,
  signedIn: true,
  getToken: async () => 'verified-token',
  signOut: async () => {},
  rejectSession: async () => {},
  signedOutView: null,
};
describe.each(appInterfaces)('Application entry (%s)', (appInterface) => {
  beforeEach(() => {
    storeInterfacePreference(appInterface);
  });
  beforeEach(() => {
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
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('enters the intended server-authorized shell when storage fills after admission commits', async () => {
    window.history.replaceState(
      null,
      '',
      '/accept-invitation?invitation=' +
        invitationId +
        '&__clerk_ticket=opaque_ticket',
    );
    const requestedWorkspaces: Array<string | null> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, options: RequestInit) => {
        if (url.endsWith('/invitations/accept')) {
          vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('Full', 'QuotaExceededError');
          });
          return Response.json({
            ...actor,
            invitationId,
            acceptedAt: '2026-09-18T12:00:00.000Z',
          });
        }
        requestedWorkspaces.push(
          new Headers(options.headers).get('x-workspace-context-id'),
        );
        if (url.endsWith('/current-actor')) return Response.json(actor);
        if (url.endsWith('/companies')) return Response.json([]);
        return Response.json({ events: [] });
      }),
    );
    render(
      <ApplicationRoot pathname="/accept-invitation" identity={identity} />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Acceptați invitația' }),
    );
    expect(
      await (appInterface === 'clarity'
        ? screen.findByText('Bună ziua, Recipient.')
        : screen.findByRole('heading', { name: 'Bună, Recipient.' })),
    ).toBeVisible();
    expect(requestedWorkspaces.length).toBeGreaterThanOrEqual(3);
    expect(requestedWorkspaces.every((value) => value === workspaceId)).toBe(
      true,
    );
    expect(
      screen.getByText('Nu vă este atribuită nicio Companie.', {
        exact: false,
      }),
    ).toBeVisible();
    expect(
      screen.queryByRole('link', { name: 'Clienți' }),
    ).not.toBeInTheDocument();
  });

  it('replays the captured intent after storage becomes unreadable and the page is restored', async () => {
    localStorage.setItem(interfaceLocaleStorageKey, 'en');
    window.history.replaceState(
      null,
      '',
      '/accept-invitation?invitation=' +
        invitationId +
        '&__clerk_ticket=opaque_ticket',
    );
    const keys: Array<string | null> = [];
    const tickets: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, options: RequestInit) => {
        if (url.endsWith('/invitations/accept')) {
          keys.push(new Headers(options.headers).get('Idempotency-Key'));
          tickets.push(String(options.body));
          return new Response(null, { status: 503 });
        }
        throw new Error('Unexpected request');
      }),
    );
    const first = render(
      <ApplicationRoot pathname="/accept-invitation" identity={identity} />,
    );
    expect(
      document.querySelector('main.clarity-page--invitation') !== null,
    ).toBe(appInterface === 'clarity');
    fireEvent.click(screen.getByRole('button', { name: 'Accept invitation' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be confirmed',
    );
    first.unmount();
    localStorage.setItem(interfaceLocaleStorageKey, 'fr');
    const originalGetItem = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (
      this: Storage,
      key,
    ) {
      if (this === sessionStorage)
        throw new DOMException('Unavailable', 'SecurityError');
      return originalGetItem.call(this, key);
    });
    const originalSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key,
      value,
    ) {
      if (this === sessionStorage)
        throw new DOMException('Unavailable', 'SecurityError');
      originalSetItem.call(this, key, value);
    });
    render(
      <ApplicationRoot pathname="/accept-invitation" identity={identity} />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Réessayer l’acceptation' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'n’a pas pu être confirmée',
    );
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(tickets[1]).toBe(tickets[0]);
    expect(tickets[0]).toContain('opaque_ticket');
  });
});
