import { useState, type ReactNode } from 'react';
import type { BrowserIdentity } from '../access-composition';
import { clearWorkspaceSelection } from '../access/workspace-selection';
import { ClarityAccessState } from '../clarity/entry/ClarityAccessState';

const tokenStorageKey = 'prisma-desktop-session';
const endpoint = '/api/desktop-session';

export function DesktopAccessComposition({
  children,
}: {
  children(identity: BrowserIdentity): ReactNode;
}) {
  const [session, setSession] = useState(() =>
    sessionStorage.getItem(tokenStorageKey),
  );

  function clearSession() {
    sessionStorage.removeItem(tokenStorageKey);
    clearWorkspaceSelection();
    setSession(null);
  }

  return children({
    loaded: true,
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
