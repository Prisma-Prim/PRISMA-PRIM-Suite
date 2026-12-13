import { afterEach, expect, it, vi } from 'vitest';
import {
  clearWorkspaceSelection,
  selectWorkspace,
  selectedWorkspaceId,
} from '../access/workspace-selection';
import { deferred } from '../production-shell/production-shell-context.test-fixtures';
import {
  fireEvent,
  render,
  screen,
} from '../test/render-with-interface-locale';
import { DesktopAccessComposition } from './DesktopAccessComposition';

const sessionKey = 'prisma-desktop-session';
const workspace = '34b69887-cadd-48d0-b69f-b4fcbdd93020';

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.removeItem(sessionKey);
  clearWorkspaceSelection();
});

function openSession() {
  sessionStorage.setItem(sessionKey, 'fictional-session');
  selectWorkspace(workspace);
  render(
    <DesktopAccessComposition>
      {(identity) =>
        identity.signedIn ? (
          <button onClick={() => void identity.signOut()}>Sign out</button>
        ) : (
          identity.signedOutView
        )
      }
    </DesktopAccessComposition>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
}

it.each(['refused', 'offline', 'unexpected response'])(
  'explains an unconfirmed desktop sign-out (%s) and retries without losing the session',
  async (failure) => {
    const request = vi.fn<typeof fetch>();
    if (failure === 'offline') request.mockRejectedValueOnce(new TypeError());
    else
      request.mockResolvedValueOnce(
        new Response(null, { status: failure === 'refused' ? 403 : 200 }),
      );
    request.mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', request);
    openSession();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'PRISMA could not confirm sign-out.',
    );
    expect(sessionStorage.getItem(sessionKey)).toBe('fictional-session');
    expect(selectedWorkspaceId()).toBe(workspace);
    fireEvent.click(screen.getByRole('radio', { name: 'Français' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'PRISMA n’a pas pu confirmer la déconnexion.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText(/Vous devez vous connecter/)).toBeVisible();
    expect(request).toHaveBeenCalledTimes(2);
    for (const [path, options] of request.mock.calls) {
      expect(path).toBe('/api/desktop-session');
      expect(options).toMatchObject({
        method: 'DELETE',
        headers: { Authorization: 'Bearer fictional-session' },
      });
    }
    expect(sessionStorage.getItem(sessionKey)).toBeNull();
    expect(selectedWorkspaceId()).toBeUndefined();
  },
);

it('waits for the desktop server to confirm sign-out before clearing the session', async () => {
  const pending = deferred<Response>();
  vi.stubGlobal('fetch', () => pending.promise);
  openSession();
  expect(screen.getByRole('status')).toHaveTextContent('Signing out');
  expect(sessionStorage.getItem(sessionKey)).toBe('fictional-session');
  pending.resolve(new Response(null, { status: 204 }));
  expect(await screen.findByText(/Sign in is required/)).toBeVisible();
  expect(sessionStorage.getItem(sessionKey)).toBeNull();
  expect(selectedWorkspaceId()).toBeUndefined();
});
