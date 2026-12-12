import { useAuthorityLifetime } from '../access/use-authority-lifetime';
import { ClarityClientDossier } from '../clarity/clients/ClarityClientDossier';
import { baseActor } from '../production-shell/production-shell-context.test-fixtures';
import type { ClientDossierOwnerProps } from './use-client-dossier';
import type { ClientWorkspaceProps } from './use-client-workspace';

/** Mount a single Clarity dossier without loading the surrounding directory. */
export function TestClientDossier({
  clientAccountId,
  companyContextId,
  canUpdate,
  onClientsChanged,
  onDuplicateReviewRequired = () => undefined,
  ...props
}: Omit<
  ClientDossierOwnerProps,
  'clientAccountId' | 'captureRecovery' | 'revision'
> & {
  clientAccountId: string;
} & Pick<
    ClientWorkspaceProps,
    'onOpenDocuments' | 'onOpenProjects' | 'onOpenRequests'
  >) {
  const captureRecovery = useAuthorityLifetime(
    companyContextId,
    props.identity,
  );
  return (
    <ClarityClientDossier
      clientId={clientAccountId}
      companyContextId={companyContextId}
      shown
      opening={1}
      props={{ ...props, actor: baseActor }}
      owner={{
        captureRecovery,
        access: {
          canUpdateClients: canUpdate,
          canResolveDuplicateClients: false,
        },
        reloadClients: onClientsChanged,
        dossier: { close: () => undefined, receiveHeading: () => undefined },
        duplicateReview: { request: onDuplicateReviewRequired },
        union: {
          revision: 0,
          confirmedClientId: undefined,
          confirm: () => undefined,
          showOutcome: async () => undefined,
          changed: async () => undefined,
        },
      }}
    />
  );
}
