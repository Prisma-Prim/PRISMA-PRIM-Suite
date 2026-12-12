import { Building2 } from 'lucide-react';
import type { BrowserIdentity } from '../../access-composition';
import type { ActorContext } from '../../access-types';
import { useCompanyRegistrationCopy } from '../../company/company-registration.copy';
import {
  useCompanyRegistration,
  type RegisteredCompany,
} from '../../company/use-company-registration';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import { ClarityField } from '../components/ClarityField';
import { ClarityErrorState } from '../components/ClarityState';

/**
 * Companies in the Settings console (EX-020): registers a provider Company in
 * the Workspace through the existing idempotent command and shows the
 * registered record as the server returned it.
 */
export function ClarityCompanies(
  props: Readonly<{
    actor: ActorContext;
    identity: BrowserIdentity;
    onCompanyContextRejected: (companyContextId: string) => void;
    onActorRevalidated?: (actor: ActorContext) => Promise<void> | void;
    onWorkspaceAccessRejected?: () => Promise<void> | void;
    onCompanyRegistered: (company: RegisteredCompany) => void;
  }>,
) {
  const copy = useCompanyRegistrationCopy();
  const { formatDateTime } = useInterfaceLocale();
  const { actor } = props;
  const { allowed, displayName, setDisplayName, state, submit } =
    useCompanyRegistration(props);
  if (!allowed) return <ClarityErrorState title={copy.permissionDenied} />;
  return (
    <>
      <ClarityCard title={copy.title}>
        <form
          className="clarity-settings-form clarity-settings-form--inline"
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          <ClarityField
            announceError
            label={copy.displayNameLabel}
            hint={copy.description}
            error={
              state.status === 'validation'
                ? copy.displayNameRequired
                : undefined
            }
          >
            {(control) => (
              <input
                {...control}
                className="clarity-input"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
              />
            )}
          </ClarityField>
          <ClarityButton
            type="submit"
            variant="primary"
            disabled={state.status === 'submitting'}
          >
            {state.status === 'submitting' ? copy.submitting : copy.submit}
          </ClarityButton>
        </form>
        {state.status === 'forbidden' && (
          <p className="clarity-settings-alert" role="alert">
            {copy.permissionDenied}
          </p>
        )}
        {state.status === 'error' && (
          <p className="clarity-settings-alert" role="alert">
            {copy.retryableError}
          </p>
        )}
      </ClarityCard>
      {state.status === 'ready' && (
        <article
          className="clarity-card clarity-company-record"
          aria-live="polite"
        >
          <div className="clarity-company-record-head">
            <Building2 aria-hidden="true" />
            <h3>{state.company.displayName}</h3>
            <ClarityBadge tone="success">{copy.active}</ClarityBadge>
          </div>
          <dl>
            <div>
              <dt>{copy.workspace}</dt>
              <dd>{actor.workspaceName}</dd>
            </div>
            <div>
              <dt>{copy.created}</dt>
              <dd>{formatDateTime(state.company.createdAt)}</dd>
            </div>
          </dl>
          <p className="clarity-settings-hint">
            {copy.registeredBy(
              state.company.createdByInternalUserId === actor.internalUserId
                ? actor.displayName
                : copy.authorizedUser,
            )}
          </p>
        </article>
      )}
    </>
  );
}
