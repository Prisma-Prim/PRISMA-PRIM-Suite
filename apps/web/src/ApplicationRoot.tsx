import { lazy, Suspense, type ReactNode } from 'react';
import { App } from './App';
import { WorkspaceInvitationEntry } from './access/WorkspaceInvitationEntry';
import {
  ClerkAccessComposition,
  deterministicBrowserIdentity,
  type BrowserIdentity,
} from './access-composition';
import { InterfaceLocaleProvider } from './localization/interface-locale';
import { ChatGptCallback } from './dossier-analysis/ChatGptCallback';
import { ClarityPublicWelcome } from './clarity/entry/ClarityPublicWelcome';
import { DesktopAccessComposition } from './desktop/DesktopAccessComposition';

const PrismaCertUiBaseline = lazy(async () => {
  const module = await import('./ui-baseline/PrismaCertUiBaseline');
  return { default: module.PrismaCertUiBaseline };
});

interface ApplicationRootProps {
  pathname: string;
  identity?: BrowserIdentity;
}

function getPublicSignedOutView(pathname: string): ReactNode | undefined {
  return pathname === '/' ? <ClarityPublicWelcome /> : undefined;
}

function withPublicWelcome(
  identity: BrowserIdentity,
  pathname: string,
): BrowserIdentity {
  const signedOutView = getPublicSignedOutView(pathname);
  if (!signedOutView) return identity;
  return { ...identity, signedOutView };
}

export function ApplicationRoot({ pathname, identity }: ApplicationRootProps) {
  const isUiBaseline =
    pathname === '/ui-baseline' || pathname.startsWith('/ui-baseline/');
  if (isUiBaseline)
    return (
      <Suspense fallback={<p role="status">Loading UI baseline…</p>}>
        <PrismaCertUiBaseline />
      </Suspense>
    );
  return (
    <InterfaceLocaleProvider>
      {pathname === '/chatgpt/callback' ? (
        <ChatGptCallback />
      ) : (
        <ProductionApplicationRoot pathname={pathname} identity={identity} />
      )}
    </InterfaceLocaleProvider>
  );
}

function ProductionApplicationRoot({
  pathname,
  identity,
}: ApplicationRootProps) {
  if (identity)
    return pathname === '/accept-invitation' ? (
      <WorkspaceInvitationEntry identity={identity} />
    ) : (
      <App identity={withPublicWelcome(identity, pathname)} />
    );

  if (import.meta.env.MODE === 'desktop') {
    return (
      <DesktopAccessComposition>
        {(desktopIdentity) => <App identity={desktopIdentity} />}
      </DesktopAccessComposition>
    );
  }

  const localDemoValues =
    import.meta.env.MODE === 'local-demo'
      ? {
          'x-test-external-provider': import.meta.env
            .VITE_DEMO_EXTERNAL_PROVIDER,
          'x-test-external-subject': import.meta.env.VITE_DEMO_EXTERNAL_SUBJECT,
          'x-test-display-name': import.meta.env.VITE_DEMO_DISPLAY_NAME,
          'x-test-email': import.meta.env.VITE_DEMO_EMAIL,
        }
      : undefined;
  if (
    localDemoValues &&
    import.meta.env.VITE_ACCESS_IDENTITY_MODE === 'local-demo'
  ) {
    if (Object.values(localDemoValues).some((value) => !value?.trim()))
      throw new Error('Local demonstration identity is incomplete.');
    const deterministicIdentity = deterministicBrowserIdentity(localDemoValues);
    // The registered real-App harness may hold token acquisition in this
    // explicitly synthetic build. The production provider and default demo
    // identity are unchanged; the API still establishes every authority.
    const tokenGate: unknown = Reflect.get(
      window,
      '__prismaLocalDemoTokenGate',
    );
    const localIdentity: BrowserIdentity =
      typeof tokenGate === 'function'
        ? {
            ...deterministicIdentity,
            requestHeaders: undefined,
            getToken: async () => {
              const pending: unknown = Reflect.apply(tokenGate, undefined, []);
              await pending;
              return null;
            },
          }
        : deterministicIdentity;
    return pathname === '/accept-invitation' ? (
      <WorkspaceInvitationEntry identity={localIdentity} />
    ) : (
      <App identity={withPublicWelcome(localIdentity, pathname)} />
    );
  }
  if (pathname === '/accept-invitation') return <WorkspaceInvitationEntry />;
  return (
    <ClerkAccessComposition signedOutView={getPublicSignedOutView(pathname)}>
      {(clerkIdentity) => <App identity={clerkIdentity} />}
    </ClerkAccessComposition>
  );
}
