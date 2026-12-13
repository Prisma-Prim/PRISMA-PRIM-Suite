import { useState, type ReactNode } from 'react';
import type { BrowserIdentity } from '../access-composition';
import { clearWorkspaceSelection } from '../access/workspace-selection';
import { ClarityButton } from '../clarity/components/ClarityButton';
import {
  ClarityErrorState,
  ClarityLoadingState,
} from '../clarity/components/ClarityState';
import { ClarityAccessState } from '../clarity/entry/ClarityAccessState';
import { ClarityPage } from '../clarity/entry/ClarityPage';
import { useMessages } from '../localization/messages';
import { desktopAccessMessages } from './desktop-access.copy';

const tokenStorageKey = 'prisma-desktop-session';
const endpoint = '/api/desktop-session';

export function DesktopAccessComposition({
  children,
}: {
  children(identity: BrowserIdentity): ReactNode;
}) {
  const [session, setSession] = useState<{
    token: string;
    state: 'active' | 'stopping' | 'unconfirmed';
  } | null>(() => {
    const token = sessionStorage.getItem(tokenStorageKey);
    return token ? { token, state: 'active' } : null;
  });

  function clearSession() {
    sessionStorage.removeItem(tokenStorageKey);
    clearWorkspaceSelection();
    setSession(null);
  }

  async function signOut() {
    if (!session || session.state === 'stopping') return;
    setSession({ ...session, state: 'stopping' });
    const response = await fetch(endpoint, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
    if (response?.status === 204) clearSession();
    else
      setSession((current) => current && { ...current, state: 'unconfirmed' });
  }

  if (session && session.state !== 'active')
    return <DesktopSignOut state={session.state} retry={signOut} />;

  return children({
    loaded: true,
    signedIn: Boolean(session),
    getToken: async () => session?.token ?? null,
    rejectSession: async () => clearSession(),
    signOut,
    signedOutView: <ClarityAccessState state="signed-out" />,
  });
}

function DesktopSignOut({
  state,
  retry,
}: {
  state: 'stopping' | 'unconfirmed';
  retry(): Promise<void>;
}) {
  const message = useMessages(desktopAccessMessages);
  return (
    <ClarityPage>
      {state === 'stopping' ? (
        <ClarityLoadingState label={message('signingOut')} />
      ) : (
        <ClarityErrorState
          title={message('unconfirmed')}
          action={
            <ClarityButton variant="primary" onClick={() => void retry()}>
              {message('retry')}
            </ClarityButton>
          }
        />
      )}
    </ClarityPage>
  );
}
