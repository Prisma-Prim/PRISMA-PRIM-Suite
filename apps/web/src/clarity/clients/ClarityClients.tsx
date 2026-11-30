import { Plus, Search } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ClientUnionPanel } from '../../client/ClientUnionPanel';
import { ClientDuplicateReviewPanel } from '../../client/ClientDuplicateReviewPanel';
import { useClientDirectoryCopy } from '../../client/client-directory.copy';
import { useClientRegistrationCopy } from '../../client/client-registration.copy';
import {
  useClientWorkspace,
  type ClientWorkspaceOwner,
  type ClientWorkspaceProps,
} from '../../client/use-client-workspace';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityField } from '../components/ClarityField';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { ClarityClientDossier } from './ClarityClientDossier';
import { ClarityClientList } from './ClarityClientList';
import { ClarityClientRegistration } from './ClarityClientRegistration';
import { ClarityNotice } from './ClarityNotice';
import { formatMessage } from '../../localization/messages';
import { useClarityClientCopy } from './clarity-clients.copy';
import './clarity-clients.css';

/**
 * The Clarity Clients screen (#1536): the active Company's directory with the
 * Workspace search, registration in a side panel and the possible
 * duplicates, then one dossier page per Client. App composes it with the
 * gates, key and callbacks of the current Clients section; the directory
 * and dossier owners are the ones the current interface uses.
 */
export function ClarityClients(props: ClientWorkspaceProps) {
  const workspace = useClientWorkspace(props);
  const directoryCopy = useClientDirectoryCopy();
  // One dossier page shows at a time. Leaving it only hides it, so a union
  // command or correction already sent still completes, as it does in the
  // current interface while the directory is used; opening another Client
  // replaces it.
  const [opening, setOpening] = useState(0);
  const [pageShown, setPageShown] = useState(false);
  const selectedClientId = workspace.dossier.selectedClientId;
  const showPage = () => {
    setPageShown(true);
    setOpening((current) => current + 1);
  };
  useEffect(() => {
    if (selectedClientId !== undefined) showPage();
  }, [selectedClientId]);
  useEffect(() => {
    if (props.requestedClientDossierRequest) showPage();
  }, [props.requestedClientDossierRequest]);
  const owner: ClientWorkspaceOwner = {
    ...workspace,
    dossier: {
      ...workspace.dossier,
      open: (clientId: string) => {
        showPage();
        workspace.dossier.open(clientId);
      },
      close: () => setPageShown(false),
    },
  };
  const { activeCompany, access, dossier } = owner;
  if (!access.canReadClients)
    return (
      <div id="clients" tabIndex={-1} className="clarity-clients">
        <ClarityErrorState title={directoryCopy.permissionDenied} />
      </div>
    );
  if (!activeCompany)
    return (
      <div id="clients" tabIndex={-1} className="clarity-clients">
        <ClarityEmptyState title={directoryCopy.missingCompany} />
      </div>
    );
  const dossierShown =
    access.canReadClientDossiers &&
    dossier.selectedClientId !== undefined &&
    pageShown;
  return (
    <div id="clients" tabIndex={-1} className="clarity-clients">
      {/* The directory stays mounted under an open dossier, so its search,
          duplicate review and drafts are still there on the way back. */}
      <div hidden={dossierShown}>
        <ClientDirectoryScreen
          owner={owner}
          props={props}
          company={activeCompany}
        />
      </div>
      {access.canReadClientDossiers &&
        dossier.selectedClientId !== undefined && (
          <div hidden={!dossierShown}>
            <ClarityClientDossier
              key={`${props.actor.workspaceMembershipId}:${activeCompany.id}:${dossier.selectedClientId}:${owner.clientAuthority}`}
              clientId={dossier.selectedClientId}
              owner={owner}
              props={props}
              companyContextId={activeCompany.id}
              shown={dossierShown}
              opening={opening}
            />
          </div>
        )}
    </div>
  );
}

function ClientDirectoryScreen({
  owner,
  props,
  company,
}: Readonly<{
  owner: ClientWorkspaceOwner;
  props: ClientWorkspaceProps;
  company: { id: string; displayName: string };
}>) {
  const directoryCopy = useClientDirectoryCopy();
  const registrationCopy = useClientRegistrationCopy();
  const { message } = useClarityClientCopy();
  const { access, search, attachment, registration } = owner;
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const registrationTrigger = useRef<HTMLButtonElement>(null);
  const registrationState = registration.state.status;
  // A confirmed registration closes the panel; the new Client is in the list.
  useEffect(() => {
    if (registrationState === 'success') setRegistrationOpen(false);
  }, [registrationState]);
  const searching = search.state.status !== 'idle';
  const registrationFeedback = (
    <RegistrationFeedback owner={owner} copy={registrationCopy} />
  );
  // The outcome shows once: in the open panel, or on the page once it
  // closed; a confirmed registration closes the panel, so it shows there.
  const feedbackInPanel = registrationOpen && registrationState !== 'success';
  return (
    <section
      className="clarity-clients-directory"
      aria-labelledby="clarity-clients-directory-title"
    >
      <div className="clarity-clients-toolbar">
        {/* The frame names the Company; the heading names the region. */}
        <h2
          id="clarity-clients-directory-title"
          className="clarity-visually-hidden"
        >
          {directoryCopy.directoryCompany(company.displayName)}
        </h2>
        <p className="clarity-clients-heading-count">
          {!searching && owner.list.status === 'ready'
            ? directoryCopy.resultsShown(
                filteredClients(owner.list.clients, search.query).length,
              )
            : null}
        </p>
        {access.canCreateClients && (
          <ClarityButton
            ref={registrationTrigger}
            variant="primary"
            aria-expanded={registrationOpen}
            aria-haspopup="dialog"
            onClick={() => setRegistrationOpen(true)}
          >
            <Plus aria-hidden="true" />
            {directoryCopy.newClient}
          </ClarityButton>
        )}
      </div>
      <form
        className="clarity-clients-search"
        role="search"
        onSubmit={(event) => void search.submit(event)}
        noValidate
      >
        <ClarityField
          label={directoryCopy.searchLabel}
          labelHidden
          hint={`${
            access.canAttachClients
              ? directoryCopy.workspaceSearchHint
              : directoryCopy.companySearchHint
          } ${directoryCopy.searchLimitHint}`}
          error={
            search.state.status === 'validation'
              ? directoryCopy.searchRequired
              : undefined
          }
        >
          {(control) => (
            <span className="clarity-clients-searchbox">
              <Search aria-hidden="true" />
              <input
                {...control}
                className="clarity-input"
                type="search"
                placeholder={message('searchPlaceholder')}
                value={search.query}
                onChange={(event) => search.setQuery(event.target.value)}
              />
            </span>
          )}
        </ClarityField>
        <div className="clarity-clients-search-actions">
          <ClarityButton
            type="submit"
            disabled={
              search.state.status === 'submitting' ||
              attachment.attachingClientId !== undefined
            }
          >
            {search.state.status === 'submitting'
              ? directoryCopy.searching
              : directoryCopy.search}
          </ClarityButton>
          {searching && (
            <ClarityButton
              variant="quiet"
              disabled={attachment.attachingClientId !== undefined}
              onClick={search.clear}
            >
              {directoryCopy.showCompanyClients}
            </ClarityButton>
          )}
        </div>
      </form>
      {!feedbackInPanel && registrationFeedback}
      {searching ? (
        <SearchResults owner={owner} company={company} />
      ) : (
        <CompanyClients owner={owner} company={company} />
      )}
      {access.canResolveDuplicateClients && (
        <div className="clarity-clients-duplicates">
          <p className="clarity-clients-intro">
            {message('possibleDuplicatesIntro')}
          </p>
          <ClientDuplicateReviewPanel
            key={`${props.actor.internalUserId}:${props.actor.workspaceId}:${props.actor.workspaceMembershipId}`}
            companyContextId={company.id}
            identity={props.identity}
            captureRecovery={owner.captureRecovery}
            canAttach={access.canAttachClients}
            refreshKey={owner.duplicateReview.refreshKey}
            authorityGeneration={owner.clientAuthority}
            onCompanyContextRejected={props.onCompanyContextRejected}
            onWorkspaceAccessRejected={props.onWorkspaceAccessRejected}
            onActorRevalidated={props.onActorRevalidated}
            onActivityRecorded={props.onActivityRecorded}
            onClientsChanged={() => owner.reloadClients(company.id)}
          />
        </div>
      )}
      {access.canReadClientDossiers && (
        <ClientUnionPanel
          key={JSON.stringify([
            props.actor.workspaceMembershipId,
            company.id,
            owner.clientAuthority,
          ])}
          clientId={undefined}
          companyContextId={company.id}
          identity={props.identity}
          captureRecovery={owner.captureRecovery}
          canResolve={access.canResolveDuplicateClients}
          onConfirmed={owner.union.confirm}
          onCompanyContextRejected={props.onCompanyContextRejected}
          onActorRevalidated={props.onActorRevalidated ?? (() => undefined)}
          onWorkspaceAccessRejected={
            props.onWorkspaceAccessRejected ?? (() => undefined)
          }
          onOpenCanonical={(clientId) =>
            void owner.union.showOutcome(company.id, clientId)
          }
          onChanged={(clientId) => owner.union.changed(company.id, clientId)}
        />
      )}
      {access.canCreateClients && registrationOpen && (
        <ClarityClientRegistration
          owner={owner}
          feedback={feedbackInPanel ? registrationFeedback : null}
          onClose={() => {
            setRegistrationOpen(false);
          }}
        />
      )}
    </section>
  );
}

function CompanyClients({
  owner,
  company,
}: Readonly<{
  owner: ClientWorkspaceOwner;
  company: { id: string; displayName: string };
}>) {
  const directoryCopy = useClientDirectoryCopy();
  const { message } = useClarityClientCopy();
  const { list, access, dossier, attachment } = owner;
  if (list.status === 'loading')
    return <ClarityLoadingState label={directoryCopy.loading} />;
  if (list.status !== 'ready')
    return list.status === 'forbidden' ? (
      <ClarityErrorState title={directoryCopy.permissionDenied} />
    ) : (
      <ClarityErrorState
        title={directoryCopy.retryableError}
        action={
          <ClarityButton onClick={() => void owner.reloadClients(company.id)}>
            {message('retry')}
          </ClarityButton>
        }
      />
    );
  if (list.clients.length === 0)
    return (
      <ClarityEmptyState title={directoryCopy.empty(company.displayName)} />
    );
  // Typing filters the Company's loaded Clients at once; Search Clients
  // still sends the search to the server.
  const shown = filteredClients(list.clients, owner.search.query);
  if (shown.length === 0)
    return (
      <ClarityEmptyState
        title={formatMessage(message('noFilterMatch'), {
          company: company.displayName,
          query: owner.search.query.trim(),
        })}
      />
    );
  return (
    <ClarityClientList
      clients={shown}
      companyName={company.displayName}
      onOpenDossier={access.canReadClientDossiers ? dossier.open : undefined}
      attachingClientId={attachment.attachingClientId}
      showCount={false}
    />
  );
}

/** The loaded Clients whose name contains the typed text, accents ignored. */
function filteredClients<Client extends { displayName: string }>(
  clients: readonly Client[],
  query: string,
): readonly Client[] {
  const typed = comparable(query.trim());
  if (!typed) return clients;
  return clients.filter((client) =>
    comparable(client.displayName).includes(typed),
  );
}

function comparable(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase();
}

function SearchResults({
  owner,
  company,
}: Readonly<{
  owner: ClientWorkspaceOwner;
  company: { id: string; displayName: string };
}>) {
  const directoryCopy = useClientDirectoryCopy();
  const { search, access, dossier, attachment } = owner;
  const state = search.state;
  if (state.status === 'submitting')
    return <ClarityLoadingState label={directoryCopy.searching} />;
  if (state.status !== 'ready')
    return state.status === 'forbidden' ? (
      <ClarityErrorState title={directoryCopy.permissionDenied} />
    ) : state.status === 'error' ? (
      <ClarityErrorState title={directoryCopy.retryableError} />
    ) : null;
  if (state.clients.length === 0)
    return <ClarityEmptyState title={directoryCopy.noSearchResults} />;
  return (
    <section
      className="clarity-clients-results"
      aria-labelledby="clarity-clients-results-title"
    >
      <h3 id="clarity-clients-results-title">
        {directoryCopy.searchResultsTitle}
      </h3>
      <ClarityClientList
        clients={state.clients}
        companyName={company.displayName}
        onOpenDossier={access.canReadClientDossiers ? dossier.open : undefined}
        onAttach={
          access.canAttachClients
            ? (id) => void attachment.attach(id)
            : undefined
        }
        attachingClientId={attachment.attachingClientId}
      />
    </section>
  );
}

/** The registration outcome, shown once: in the panel while it is open. */
function RegistrationFeedback({
  owner,
  copy,
}: Readonly<{
  owner: ClientWorkspaceOwner;
  copy: ReturnType<typeof useClientRegistrationCopy>;
}>): ReactNode {
  const state = owner.registration.state;
  switch (state.status) {
    case 'idle':
      return null;
    case 'submitting':
      return (
        <ClarityNotice tone="pending" role="status">
          {copy.creating}
        </ClarityNotice>
      );
    case 'success':
      return (
        <ClarityNotice tone="success" role="status">
          {copy.created}
        </ClarityNotice>
      );
    case 'validation':
      return (
        <ClarityNotice id="client-create-validation" tone="danger" role="alert">
          {copy.validation(state.issue)}
        </ClarityNotice>
      );
    case 'forbidden':
      return (
        <ClarityNotice tone="danger" role="alert">
          {copy.permissionDenied}
        </ClarityNotice>
      );
    case 'error':
      return (
        <ClarityNotice tone="danger" role="alert">
          {copy.createRetry}
        </ClarityNotice>
      );
    case 'possibleDuplicate':
      return (
        <ClarityNotice tone="danger" role="alert">
          {copy.possibleDuplicate}
        </ClarityNotice>
      );
    default: {
      const unhandled: never = state;
      return unhandled;
    }
  }
}
