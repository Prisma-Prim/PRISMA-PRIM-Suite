import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { ClerkNativeValidation } from '../../access/ClerkNativeValidation';
import { useInvitationAcceptanceCopy } from '../../access/invitation-acceptance.copy';
import { ClarityButton } from '../components/ClarityButton';
import {
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { ClarityPage } from './ClarityPage';

/** An invitation link without a usable invitation: the existing refusal. */
export function ClarityInvitationRefusal() {
  const copy = useInvitationAcceptanceCopy();
  return (
    <ClarityPage kind="invitation">
      <h1>{copy.title}</h1>
      <ClarityErrorState title={copy.denied} />
    </ClarityPage>
  );
}

/**
 * The signed-out invitation step. Without a chosen mode it offers signing in,
 * and creating the invited account when the link carries a ticket; with a
 * mode it shows the identity provider's own form, which the invitation owner
 * composes with the exact continuation.
 */
export function ClarityInvitationAuthentication({
  provider,
  signInUrl,
  signUpUrl,
}: Readonly<{
  provider: ReactNode | undefined;
  signInUrl: string;
  signUpUrl: string | undefined;
}>) {
  const copy = useInvitationAcceptanceCopy();
  return (
    <ClarityPage kind="invitation">
      <h1>{copy.title}</h1>
      <p className="clarity-page-lead">{copy.authentication}</p>
      <ClerkNativeValidation>
        {provider ? (
          <div className="clarity-page-provider">{provider}</div>
        ) : (
          <div className="clarity-page-actions">
            <a
              className="clarity-button clarity-button--primary"
              href={signInUrl}
            >
              {copy.signIn}
            </a>
            {signUpUrl && (
              <a
                className="clarity-button clarity-button--secondary"
                href={signUpUrl}
              >
                {copy.signUp}
              </a>
            )}
          </div>
        )}
      </ClerkNativeValidation>
    </ClarityPage>
  );
}

/** The identity provider has not reported the session yet. */
export function ClarityInvitationIdentityCheck() {
  const copy = useInvitationAcceptanceCopy();
  return (
    <ClarityPage kind="invitation">
      <ClarityLoadingState label={copy.checking} />
    </ClarityPage>
  );
}

/** What a signed-in recipient sees before the Workspace opens. */
export type ClarityInvitationStep = 'ready' | 'loading' | 'error' | 'denied';

/**
 * Accepting the invitation once signed in. The owner sends the command and
 * decides the step; a refusal removes the accept action, as today.
 */
export function ClarityInvitationAcceptance({
  step,
  onAccept,
  onUseAnotherAccount,
}: Readonly<{
  step: ClarityInvitationStep;
  onAccept: () => void;
  onUseAnotherAccount: () => void;
}>) {
  const copy = useInvitationAcceptanceCopy();
  return (
    <ClarityPage kind="invitation">
      <h1>{copy.title}</h1>
      <p className="clarity-page-lead">{copy.description}</p>
      {step === 'loading' && (
        <p className="clarity-page-callout" role="status">
          <span className="clarity-spinner" aria-hidden="true" />
          {copy.loading}
        </p>
      )}
      {(step === 'error' || step === 'denied') && (
        <p
          className="clarity-page-callout clarity-page-callout--danger"
          role="alert"
        >
          <CircleAlert aria-hidden="true" />
          {step === 'error' ? copy.error : copy.denied}
        </p>
      )}
      <div className="clarity-page-actions">
        {step !== 'denied' && (
          <ClarityButton
            variant="primary"
            disabled={step === 'loading'}
            onClick={onAccept}
          >
            {step === 'error' ? copy.retry : copy.accept}
          </ClarityButton>
        )}
        <ClarityButton
          variant="secondary"
          disabled={step === 'loading'}
          onClick={onUseAnotherAccount}
        >
          {copy.signOut}
        </ClarityButton>
      </div>
    </ClarityPage>
  );
}
