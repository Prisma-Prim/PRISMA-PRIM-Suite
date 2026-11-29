import { SignIn, SignUp } from '@clerk/react';
import { useState } from 'react';
import {
  ClerkAccessComposition,
  type BrowserIdentity,
} from '../access-composition';
import {
  captureAcceptanceIntent,
  acceptanceContinuationUrl,
  type AcceptanceIntent,
} from './invitation-acceptance-intent';
import { WorkspaceInvitationAcceptance } from './WorkspaceInvitationAcceptance';
import {
  ClarteInvitationAuthentication,
  ClarteInvitationRefusal,
} from '../clarte/entry/ClarteInvitation';
import '../presentation/shared-panels.css';

export function WorkspaceInvitationEntry({
  identity,
}: {
  identity?: BrowserIdentity;
}) {
  // Capture before mounting Clerk, including on a fresh invitation redirect.
  const [intent] = useState(captureAcceptanceIntent);
  if (!intent) return <ClarteInvitationRefusal />;
  if (identity)
    return (
      <WorkspaceInvitationAcceptance identity={identity} intent={intent} />
    );
  return (
    <ClerkAccessComposition
      signedOutView={<InvitationAuthentication intent={intent} />}
    >
      {(clerkIdentity) => (
        <WorkspaceInvitationAcceptance
          identity={clerkIdentity}
          intent={intent}
        />
      )}
    </ClerkAccessComposition>
  );
}

function InvitationAuthentication({ intent }: { intent: AcceptanceIntent }) {
  const returnUrl = acceptanceContinuationUrl(intent);
  const signInUrl = acceptanceContinuationUrl(intent, 'signin');
  const signUpUrl = intent.ticket
    ? acceptanceContinuationUrl(intent, 'signup')
    : undefined;
  const mode = new URL(window.location.href).searchParams.get('mode');
  // The identity provider's own form for a chosen mode; otherwise the choice.
  const provider =
    mode === 'signup' && signUpUrl ? (
      <SignUp
        routing="hash"
        forceRedirectUrl={returnUrl}
        signInUrl={signInUrl}
        signInForceRedirectUrl={returnUrl}
      />
    ) : mode === 'signin' ? (
      <SignIn
        routing="hash"
        forceRedirectUrl={returnUrl}
        signUpUrl={signUpUrl ?? returnUrl}
        signUpForceRedirectUrl={returnUrl}
      />
    ) : undefined;
  return (
    <ClarteInvitationAuthentication
      provider={provider}
      signInUrl={signInUrl}
      signUpUrl={signUpUrl}
    />
  );
}
