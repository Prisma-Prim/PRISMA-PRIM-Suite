import { useEffect, useState, type ReactNode } from 'react';
import type { BrowserIdentity } from '../access-composition';
import { clearWorkspaceSelection } from '../access/workspace-selection';
import { ClarityAccessState } from '../clarity/entry/ClarityAccessState';

const tokenStorageKey = 'prisma-desktop-session';
const endpoint = '/api/desktop-session';
let opening: Promise<string | null> | undefined;

async function openSession() {
  const key = new URLSearchParams(location.hash.slice(1)).get('open');
  if (!key) return sessionStorage.getItem(tokenStorageKey);

  history.replaceState(null, '', `${location.pathname}${location.search}`);
  sessionStorage.removeItem(tokenStorageKey);
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key }),
  });
  if (!response.ok) return null;

  const body: unknown = await response.json();
  if (
    typeof body !== 'object' ||
    body === null ||
    !('token' in body) ||
    typeof body.token !== 'string'
  )
    return null;
  sessionStorage.setItem(tokenStorageKey, body.token);
  return body.token;
}

export function DesktopAccessComposition({
  children,
}: {
  children(identity: BrowserIdentity): ReactNode;
}) {
  const [session, setSession] = useState<string | null | undefined>();
  useEffect(() => {
    opening ??= openSession().catch(() => null);
    void opening.then(setSession);
  }, []);

  function clearSession() {
    sessionStorage.removeItem(tokenStorageKey);
    clearWorkspaceSelection();
    opening = Promise.resolve(null);
    setSession(null);
  }

  return children({
    loaded: session !== undefined,
    signedIn: Boolean(session),
    getToken: async () => session ?? null,
    rejectSession: async () => clearSession(),
    signOut: async () => {
      try {
        if (session)
          await fetch(endpoint, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${session}` },
          });
      } finally {
        clearSession();
      }
    },
    signedOutView: <ClarityAccessState state="signed-out" />,
  });
}
