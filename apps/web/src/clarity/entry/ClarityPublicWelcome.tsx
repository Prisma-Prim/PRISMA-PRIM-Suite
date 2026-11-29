import { Lock } from 'lucide-react';
import { usePublicWelcomeCopy } from '../../welcome/public-welcome.copy';
import { ClarityPage } from './ClarityPage';

/**
 * The signed-out welcome: the product promise, invitation-only access and the
 * one way on, the existing sign-in route. No sign-up is offered.
 */
export function ClarityPublicWelcome() {
  const copy = usePublicWelcomeCopy();
  return (
    <ClarityPage kind="welcome">
      <h1>{copy.product}</h1>
      <p className="clarity-page-lead">{copy.title}</p>
      <div className="clarity-page-actions">
        <a className="clarity-button clarity-button--primary" href="/sign-in">
          {copy.signIn}
        </a>
      </div>
      <p className="clarity-page-note">
        <Lock aria-hidden="true" />
        {copy.invitationOnly}
      </p>
    </ClarityPage>
  );
}
