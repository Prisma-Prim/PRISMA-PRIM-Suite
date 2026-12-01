import { FilePlus2, FileText, FolderKanban, Search } from 'lucide-react';
import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { holds } from '../../access/company-grants';
import { DocumentCorrectionHistory } from '../../documents/DocumentCorrectionHistory';
import { DocumentVersions } from '../../documents/DocumentVersions';
import {
  documentSessionKey,
  useDocumentSession,
  type DocumentWorkspaceProps,
} from '../../documents/DocumentWorkspace';
import type { DocumentProjectAssociation } from '../../documents/document-response';
import { documentNativeAuthority } from '../../documents/document-native-authority';
import {
  WORKSPACE_FAMILIES,
  documentHas,
  familyScreen,
  isWorkspaceFamily,
  type WorkspaceFamily,
} from '../../documents/document-family-registry';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatApplicationDateTime } from '../../presentation/date-time';
import { Select } from '../../presentation/Select';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityPageActions } from '../components/ClarityPageActions';
import { ClarityPanelSections } from '../components/ClarityPanelSections';
import { ClarityCard } from '../components/ClarityCard';
import { ClarityField } from '../components/ClarityField';
import { ClaritySidePanel } from '../components/ClaritySidePanel';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { ClarityProjectDocuments } from './ClarityProjectDocuments';
import { useClarityDocumentsCopy } from './clarity-documents.copy';
import './clarity-documents.css';

type Session = ReturnType<typeof useDocumentSession>;

/**
 * The Clarity Documents register (#1543): working Documents listed and
 * filtered, one side panel per Document with its details, Versions, PDFs,
 * received relations and corrections, a registration panel and a Project
 * panel. It renders the same Document session as the current interface, so
 * every read, draft, hold and command keeps its single owner.
 */
export function ClarityDocumentWorkspace(props: DocumentWorkspaceProps) {
  return <ClarityDocumentSession key={documentSessionKey(props)} {...props} />;
}

function ClarityDocumentSession(props: DocumentWorkspaceProps) {
  const { actor, identity, onSelectPaymentEvidence, onActivityRecorded } =
    props;
  const session = useDocumentSession(props);
  const {
    copy,
    familyCopies,
    paymentCopy,
    state,
    filter,
    setFilter,
    detail,
    setDetail,
    mutation,
    receivedBusy,
    hostProtected,
    canRegister,
    visibleDocuments,
    filteredDocuments,
    restrictionAwaitsRead,
    restrictionReadFailed,
    open,
    retryListRead,
  } = session;
  const clarity = useClarityDocumentsCopy();
  const { locale } = useInterfaceLocale();
  const relativeTime = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const now = Date.now();
  const [registering, setRegistering] = useState(false);
  const [organizing, setOrganizing] = useState(false);
  const [typeFilter, setTypeFilter] = useState<WorkspaceFamily>();
  // A Document opened by a confirmed registration or a request replaces the form.
  useEffect(() => {
    if (detail) setRegistering(false);
  }, [detail]);
  const company = actor.activeCompany;
  const canOrganizeByProject =
    holds(company, 'company_project_access', 'project.read') &&
    holds(company, 'company_document_registrar', 'document.read');
  // A revoked Project read retires the panel with its reads and Project names.
  useEffect(() => {
    if (!canOrganizeByProject) setOrganizing(false);
  }, [canOrganizeByProject]);
  const rowsBusy = mutation === 'pending' || receivedBusy;
  const familiesPresent = WORKSPACE_FAMILIES.filter((type) =>
    visibleDocuments.some((document) => document.type === type),
  );
  const shownType =
    typeFilter && familiesPresent.includes(typeFilter) ? typeFilter : undefined;
  const rows = shownType
    ? filteredDocuments.filter((document) => document.type === shownType)
    : filteredDocuments;
  const showRegistration = registering && !detail && state.status === 'ready';
  const feedback = (
    <>
      {(mutation === 'error' || restrictionReadFailed) && (
        <p className="clarity-documents-feedback" role="alert">
          {copy.error}
        </p>
      )}
      {mutation === 'registered' && (
        <p className="clarity-documents-feedback" role="status">
          {copy.registered}
        </p>
      )}
    </>
  );

  return (
    <section
      id="documents"
      tabIndex={-1}
      className="clarity-documents"
      aria-label={copy.title}
    >
      <ClarityPageActions>
        {canRegister && state.status === 'ready' && (
          <ClarityButton
            variant="primary"
            disabled={rowsBusy}
            onClick={() => setRegistering(true)}
          >
            <FilePlus2 aria-hidden="true" />
            {clarity.registerAction}
          </ClarityButton>
        )}
      </ClarityPageActions>
      <div className="clarity-documents-toolbar">
        <div className="clarity-documents-actions">
          {onSelectPaymentEvidence && (
            <ClarityButton
              disabled={hostProtected}
              onClick={() => onSelectPaymentEvidence()}
            >
              {paymentCopy('title')}
            </ClarityButton>
          )}
          {canOrganizeByProject && state.status === 'ready' && (
            <ClarityButton
              disabled={rowsBusy}
              onClick={() => setOrganizing(true)}
            >
              <FolderKanban aria-hidden="true" />
              {clarity.projectsAction}
            </ClarityButton>
          )}
        </div>
      </div>
      {state.status === 'loading' && (
        <ClarityLoadingState label={copy.loading} />
      )}
      {state.status === 'denied' && <ClarityErrorState title={copy.denied} />}
      {state.status === 'error' && (
        <ClarityErrorState
          title={copy.error}
          action={
            <ClarityButton onClick={retryListRead}>{copy.retry}</ClarityButton>
          }
        />
      )}
      {state.status === 'ready' && (
        <div className="clarity-documents-layout">
          {familiesPresent.length > 1 && (
            <nav
              className="clarity-documents-facets"
              aria-label={clarity.typeFilter}
            >
              <p className="clarity-documents-facets-title" aria-hidden="true">
                {clarity.typeFilter}
              </p>
              <ul>
                <TypeFacet
                  label={clarity.allTypes}
                  count={visibleDocuments.length}
                  pressed={shownType === undefined}
                  onChoose={() => setTypeFilter(undefined)}
                />
                {familiesPresent.map((type) => (
                  <TypeFacet
                    key={type}
                    label={familyScreen(type).label(familyCopies)}
                    count={
                      visibleDocuments.filter(
                        (document) => document.type === type,
                      ).length
                    }
                    pressed={shownType === type}
                    onChoose={() => setTypeFilter(type)}
                  />
                ))}
              </ul>
            </nav>
          )}
          <ClarityCard>
            {visibleDocuments.length > 0 && (
              <div className="clarity-documents-search">
                <Search aria-hidden="true" />
                <ClarityField label={copy.filterLabel} labelHidden>
                  {(control) => (
                    <input
                      {...control}
                      className="clarity-input"
                      type="search"
                      disabled={receivedBusy}
                      value={
                        filter.kind === 'client'
                          ? filter.displayName
                          : filter.query
                      }
                      placeholder={copy.filterPlaceholder}
                      onChange={(event) =>
                        setFilter({ kind: 'text', query: event.target.value })
                      }
                    />
                  )}
                </ClarityField>
              </div>
            )}
            {restrictionReadFailed ? (
              <ClarityButton onClick={retryListRead}>
                {copy.retry}
              </ClarityButton>
            ) : restrictionAwaitsRead ? (
              <ClarityLoadingState label={copy.loading} />
            ) : (
              visibleDocuments.length > 0 &&
              rows.length === 0 && (
                <p className="clarity-documents-note" role="status">
                  {copy.noMatches}
                </p>
              )
            )}
            {visibleDocuments.length === 0 && !restrictionAwaitsRead && (
              <ClarityEmptyState title={copy.empty} />
            )}
            {rows.length > 0 && (
              <ul className="clarity-document-rows" aria-label={copy.title}>
                {rows.map((document) => (
                  <li key={document.id}>
                    <span className="clarity-document-icon" aria-hidden="true">
                      <FileText />
                    </span>
                    <div className="clarity-document-row-main">
                      <button
                        type="button"
                        className="clarity-document-open"
                        disabled={rowsBusy}
                        onClick={() => void open(document.id)}
                      >
                        {document.title}
                      </button>
                      <p className="clarity-document-row-meta">
                        <span>
                          {familyScreen(document.type).label(familyCopies)}
                        </span>
                        <span>{document.clientDisplayName}</span>
                        {documentHas(document, 'showsRegistrationTime') && (
                          <time
                            dateTime={document.createdAt}
                            title={formatApplicationDateTime(
                              document.createdAt,
                            )}
                          >
                            {formatRecordedAge(
                              document.createdAt,
                              now,
                              relativeTime,
                            )}
                          </time>
                        )}
                      </p>
                    </div>
                    <ClarityBadge
                      tone={
                        document.version.status === 'official'
                          ? 'success'
                          : 'neutral'
                      }
                    >
                      {clarity.versionStatus(document.version.status)}
                    </ClarityBadge>
                  </li>
                ))}
              </ul>
            )}
          </ClarityCard>
        </div>
      )}
      {!showRegistration && feedback}
      {showRegistration && (
        <RegistrationPanel
          actor={actor}
          session={session}
          feedback={feedback}
          onClose={() => setRegistering(false)}
        />
      )}
      {organizing &&
        canOrganizeByProject &&
        state.status === 'ready' &&
        !detail && (
          <ClarityProjectDocuments
            actor={actor}
            identity={identity}
            onActivityRecorded={onActivityRecorded}
            onOpenDocument={(documentId) => {
              setOrganizing(false);
              void open(documentId);
            }}
            onClose={() => setOrganizing(false)}
          />
        )}
      {/* A denied or failed refresh withdraws the Document with the rows. */}
      {detail && state.status === 'ready' && (
        <DocumentPanel
          key={detail.id}
          props={props}
          session={session}
          onClose={() => setDetail(undefined)}
        />
      )}
    </section>
  );
}

function formatRecordedAge(
  createdAt: string,
  now: number,
  format: Intl.RelativeTimeFormat,
) {
  const minutes = Math.trunc((Date.parse(createdAt) - now) / 60_000);
  if (minutes === 0) return format.format(0, 'second');
  if (Math.abs(minutes) < 60) return format.format(minutes, 'minute');
  const hours = Math.trunc(minutes / 60);
  if (Math.abs(hours) < 24) return format.format(hours, 'hour');
  return format.format(Math.trunc(hours / 24), 'day');
}

function TypeFacet({
  label,
  count,
  pressed,
  onChoose,
}: Readonly<{
  label: string;
  count: number;
  pressed: boolean;
  onChoose: () => void;
}>) {
  const clarity = useClarityDocumentsCopy();
  return (
    <li>
      <button
        type="button"
        aria-pressed={pressed}
        aria-label={clarity.typeCount(label, count)}
        onClick={onChoose}
      >
        <span>{label}</span>
        <em>{count}</em>
      </button>
    </li>
  );
}

/** The registration form of the chosen family, in its own side panel. */
function RegistrationPanel({
  actor,
  session,
  feedback,
  onClose,
}: Readonly<{
  actor: DocumentWorkspaceProps['actor'];
  session: Session;
  feedback: ReactNode;
  onClose: () => void;
}>) {
  const {
    copy,
    familyCopies,
    state,
    family,
    setFamily,
    clientId,
    setClientId,
    title,
    setTitle,
    purpose,
    setPurpose,
    url,
    setUrl,
    mutation,
    receivedBusy,
    companyId,
    familyAuthority,
    familyCaptures,
    registrationSource,
    submit,
    sourceRegistration,
  } = session;
  const clarity = useClarityDocumentsCopy();
  const busy = mutation === 'pending' || receivedBusy;
  return (
    <ClaritySidePanel
      title={clarity.registerAction}
      icon={<FilePlus2 />}
      description={familyScreen(family).warning(familyCopies) ?? copy.warning}
      dismissible={!busy}
      onClose={onClose}
    >
      <div className="clarity-document-stack">
        {familyAuthority.offersFamilyChoice && (
          <ClarityField label={familyCopies.mission.t('family')}>
            {(control) => (
              <Select
                id={control.id}
                describedBy={control['aria-describedby']}
                value={family}
                disabled={busy}
                options={WORKSPACE_FAMILIES.filter((type) =>
                  familyAuthority.selectable(type),
                ).map((type) => ({
                  value: type,
                  label: familyScreen(type).label(familyCopies),
                }))}
                onValueChange={(value) => {
                  if (!receivedBusy && isWorkspaceFamily(value))
                    setFamily(value);
                }}
              />
            )}
          </ClarityField>
        )}
        {registrationSource ? (
          familyAuthority.sourceSelectable(family) && companyId ? (
            <div className="clarity-document-legacy">
              <Fragment
                key={JSON.stringify([
                  familyCaptures[family],
                  registrationSource.authority(actor),
                ])}
              >
                {registrationSource.render(sourceRegistration(companyId))}
              </Fragment>
            </div>
          ) : (
            <p>{registrationSource.denied(familyCopies)}</p>
          )
        ) : (
          <form
            className="clarity-document-stack"
            onSubmit={(event) => void submit(event)}
          >
            <ClarityField label={copy.client}>
              {(control) => (
                <Select
                  id={control.id}
                  describedBy={control['aria-describedby']}
                  required
                  value={clientId}
                  placeholder={copy.selectClient}
                  options={
                    state.status === 'ready'
                      ? state.clients.map((client) => ({
                          value: client.id,
                          label: client.displayName,
                        }))
                      : []
                  }
                  onValueChange={setClientId}
                />
              )}
            </ClarityField>
            <ClarityField label={copy.titleLabel}>
              {(control) => (
                <input
                  {...control}
                  className="clarity-input"
                  required
                  maxLength={200}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              )}
            </ClarityField>
            <ClarityField label={copy.purpose}>
              {(control) => (
                <textarea
                  {...control}
                  className="clarity-input"
                  required
                  maxLength={2000}
                  value={purpose}
                  onChange={(event) => setPurpose(event.target.value)}
                />
              )}
            </ClarityField>
            {familyScreen(family).referenceUrl && (
              <ClarityField label={copy.url}>
                {(control) => (
                  <input
                    {...control}
                    className="clarity-input"
                    required
                    type="url"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                  />
                )}
              </ClarityField>
            )}
            <div className="clarity-document-actions">
              <ClarityButton type="submit" variant="primary" disabled={busy}>
                {copy.register}
              </ClarityButton>
            </div>
          </form>
        )}
        {feedback}
      </div>
    </ClaritySidePanel>
  );
}

/** One Document's side panel: details, correction, Versions and history. */
function DocumentPanel({
  props,
  session,
  onClose,
}: Readonly<{
  props: DocumentWorkspaceProps;
  session: Session;
  onClose: () => void;
}>) {
  const {
    actor,
    identity,
    onOpenClientDossier,
    onOpenProject,
    onCompanyContextRejected,
    onActorRevalidated,
    onWorkspaceAccessRejected,
  } = props;
  const {
    copy,
    familyCopies,
    detail,
    detailHeading,
    editing,
    correction,
    title,
    setTitle,
    purpose,
    setPurpose,
    url,
    setUrl,
    staleDossier,
    heldRequest,
    protectedWorkActive,
    versionWorkProtected,
    setVersionWorkProtected,
    canCorrect,
    canReadProjects,
    familyAuthority,
    DetailRelation,
    open,
    submitCorrection,
    beginCorrection,
    cancelCorrection,
    refreshAfterVersionWork,
  } = session;
  const clarity = useClarityDocumentsCopy();
  const versionListId = useId();
  const [versionView, setVersionView] = useState<
    'summary' | 'details' | 'references'
  >('summary');
  const [choosingProject, setChoosingProject] = useState(false);
  const detailsPart = useRef<HTMLDivElement>(null);
  const versionsPart = useRef<HTMLDivElement>(null);
  const correctionsPart = useRef<HTMLDivElement>(null);
  const canManageProjectAssociation =
    canReadProjects &&
    holds(
      actor.activeCompany,
      'company_document_project_organizer',
      'document.project.manage',
    );
  useEffect(() => {
    if (!canManageProjectAssociation) setChoosingProject(false);
  }, [canManageProjectAssociation]);
  if (!detail) return null;
  const screen = familyScreen(detail.type);
  const correctionLocked =
    correction === 'pending' || correction === 'uncertain';
  const reference = detail.version.representation;
  const showProjectPicker = choosingProject && canManageProjectAssociation;
  const hasVersions = Boolean(documentNativeAuthority(actor, detail.type));
  const hasVersionReferences = hasVersions && detail.type === 'questionnaire';
  const frozenReferenceStyle: CSSProperties & { '--frozen-reference': string } =
    {
      '--frozen-reference': JSON.stringify(clarity.frozenReference),
    };
  const documentPanel = (
    <ClaritySidePanel
      title={detail.title}
      description={screen.status(familyCopies, detail.version.status)}
      titleRef={detailHeading}
      icon={<FileText />}
      open={!showProjectPicker}
      width="wide"
      navigation={
        <ClarityPanelSections
          key={detail.id}
          label={clarity.sections}
          sections={[
            { id: 'details', target: detailsPart, label: clarity.details },
            {
              id: 'versions',
              target: versionsPart,
              label: clarity.versions,
              onSelect: () => {
                if (!versionWorkProtected && versionView === 'references')
                  setVersionView('summary');
              },
            },
            ...(hasVersionReferences
              ? [
                  {
                    id: 'references',
                    target: versionsPart,
                    label: clarity.references,
                    disabled:
                      versionWorkProtected && versionView !== 'references',
                    onSelect: () => setVersionView('references'),
                  } as const,
                ]
              : []),
            {
              id: 'corrections',
              target: correctionsPart,
              label: clarity.corrections,
            },
          ]}
        />
      }
      dismissible={!protectedWorkActive}
      onClose={onClose}
    >
      <div className="clarity-document-stack" ref={detailsPart} tabIndex={-1}>
        <p className="clarity-documents-note">
          {screen.warning(familyCopies) ??
            (detail.version.status === 'official'
              ? copy.officialWarning
              : copy.warning)}
        </p>
        {editing ? (
          <form
            className="clarity-document-stack"
            aria-label={copy.edit}
            onSubmit={(event) => void submitCorrection(event)}
          >
            <ClarityField label={copy.titleLabel}>
              {(control) => (
                <input
                  {...control}
                  className="clarity-input"
                  required
                  maxLength={200}
                  disabled={correctionLocked}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              )}
            </ClarityField>
            <ClarityField label={copy.purpose}>
              {(control) => (
                <textarea
                  {...control}
                  className="clarity-input"
                  required
                  maxLength={2000}
                  disabled={correctionLocked}
                  value={purpose}
                  onChange={(event) => setPurpose(event.target.value)}
                />
              )}
            </ClarityField>
            {screen.referenceUrl && (
              <ClarityField label={copy.url}>
                {(control) => (
                  <input
                    {...control}
                    className="clarity-input"
                    required
                    type="url"
                    disabled={correctionLocked}
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                  />
                )}
              </ClarityField>
            )}
            <div className="clarity-document-actions">
              <ClarityButton
                type="submit"
                variant="primary"
                disabled={correctionLocked}
              >
                {copy.save}
              </ClarityButton>
              <ClarityButton
                disabled={correction === 'pending'}
                onClick={cancelCorrection}
              >
                {copy.cancel}
              </ClarityButton>
            </div>
          </form>
        ) : (
          <section
            className="clarity-document-facts"
            aria-label={clarity.details}
          >
            <dl>
              <Fact term={clarity.type}>{screen.label(familyCopies)}</Fact>
              <Fact term={copy.client}>
                <span>{detail.clientDisplayName}</span>
                {detail.clientDossierId &&
                  onOpenClientDossier &&
                  staleDossier?.documentId !== detail.id && (
                    <ClarityButton
                      size="small"
                      variant="quiet"
                      onClick={() => {
                        if (detail.clientDossierId)
                          onOpenClientDossier(detail.clientDossierId);
                      }}
                    >
                      {copy.openDossier}
                    </ClarityButton>
                  )}
              </Fact>
              <Fact term={copy.purpose}>{detail.purpose}</Fact>
              {documentHas(detail, 'showsRegistrationTime') && (
                <Fact term={copy.registrationTime}>
                  <time dateTime={detail.createdAt}>
                    {formatApplicationDateTime(detail.createdAt)}
                  </time>
                </Fact>
              )}
              {documentHas(detail, 'projectLinkable') &&
                canReadProjects &&
                detail.projectAssociation && (
                  <Fact term={copy.project}>
                    <span>
                      {projectAssociationLabel(
                        detail.projectAssociation,
                        copy.notLinkedToProject,
                      )}
                    </span>
                    {detail.projectAssociation.state === 'unlinked' &&
                      detail.type !== 'project-source' &&
                      canManageProjectAssociation && (
                        <ClarityButton
                          size="small"
                          variant="quiet"
                          disabled={protectedWorkActive}
                          onClick={() => setChoosingProject(true)}
                        >
                          {clarity.associateProject}
                        </ClarityButton>
                      )}
                    {detail.projectAssociation.state === 'linked' &&
                      onOpenProject && (
                        <ClarityButton
                          size="small"
                          variant="quiet"
                          onClick={() => {
                            if (detail.projectAssociation?.state === 'linked')
                              onOpenProject(
                                detail.projectAssociation.project.id,
                              );
                          }}
                        >
                          {copy.openProject}
                        </ClarityButton>
                      )}
                  </Fact>
                )}
              {reference?.access === 'granted' ? (
                <Fact term={clarity.externalReference}>
                  <a
                    href={reference.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {copy.open}
                  </a>
                </Fact>
              ) : screen.referenceUrl ? (
                <Fact term={clarity.externalReference}>
                  {copy.referenceDenied}
                </Fact>
              ) : null}
            </dl>
            {canCorrect &&
              familyAuthority.manageable(detail.type) &&
              correction !== 'conflict' &&
              detail.correction === 'allowed' &&
              (!documentHas(detail, 'referenceUrl') ||
                detail.version.representation.access === 'granted') && (
                <div className="clarity-document-actions">
                  <ClarityButton onClick={beginCorrection}>
                    {copy.edit}
                  </ClarityButton>
                </div>
              )}
          </section>
        )}
        {correction === 'pending' && <p role="status">{copy.saving}</p>}
        {(correction === 'saved' || correction === 'saved-refresh-failed') && (
          <p role="status">{copy.saved}</p>
        )}
        {(correction === 'unchanged' ||
          correction === 'unchanged-refresh-failed') && (
          <p role="status">{copy.unchanged}</p>
        )}
        {(correction === 'saved-refresh-failed' ||
          correction === 'unchanged-refresh-failed') && (
          <ClarityErrorState
            title={copy.confirmedRefreshFailed}
            action={
              <ClarityButton onClick={() => void open(detail.id)}>
                {copy.reload}
              </ClarityButton>
            }
          />
        )}
        {correction === 'denied' && (
          <ClarityErrorState title={copy.correctionDenied} />
        )}
        {correction === 'conflict' && (
          <ClarityErrorState
            title={copy.conflict}
            action={
              <ClarityButton onClick={() => void open(detail.id)}>
                {copy.reload}
              </ClarityButton>
            }
          />
        )}
        {correction === 'uncertain' && (
          <ClarityErrorState
            title={copy.uncertain}
            action={
              <ClarityButton
                onClick={(event) => void submitCorrection(event, true)}
              >
                {copy.retryCorrection}
              </ClarityButton>
            }
          />
        )}
        {heldRequest && protectedWorkActive && (
          <p role="status">
            {versionWorkProtected
              ? copy.requestedDocumentWorkHeld
              : copy.requestedDocumentHeld}
          </p>
        )}
        <div className="clarity-document-legacy">
          {DetailRelation && (
            <DetailRelation
              key={familyAuthority.ownerKey('relation', detail.type)}
              actor={actor}
              identity={identity}
              documentId={detail.id}
              onActorRevalidated={onActorRevalidated}
              onCompanyContextRejected={onCompanyContextRejected}
              onWorkspaceAccessRejected={onWorkspaceAccessRejected}
            />
          )}
          <div
            ref={versionsPart}
            tabIndex={-1}
            className="clarity-document-version-panel"
            data-view={versionView}
            style={frozenReferenceStyle}
          >
            {hasVersions &&
              (versionView === 'references' ? (
                <h3>{clarity.references}</h3>
              ) : (
                <ClarityButton
                  variant="quiet"
                  size="small"
                  aria-expanded={versionView === 'details'}
                  aria-controls={versionListId}
                  disabled={versionWorkProtected}
                  onClick={() =>
                    setVersionView(
                      versionView === 'details' ? 'summary' : 'details',
                    )
                  }
                >
                  {versionView === 'details'
                    ? clarity.hideVersionDetails
                    : clarity.showVersionDetails}
                </ClarityButton>
              ))}
            <div id={versionListId}>
              <DocumentVersions
                key={familyAuthority.ownerKey('versions', detail.type)}
                actor={actor}
                identity={identity}
                documentId={detail.id}
                documentType={detail.type}
                workingRevision={detail.workingRevision}
                onProtectedWorkChange={setVersionWorkProtected}
                onRefresh={() => refreshAfterVersionWork(detail.id)}
                onCompanyContextRejected={onCompanyContextRejected}
                onActorRevalidated={onActorRevalidated}
                onWorkspaceAccessRejected={onWorkspaceAccessRejected}
              />
            </div>
          </div>
          <div
            ref={correctionsPart}
            className="clarity-document-corrections"
            tabIndex={-1}
          >
            <DocumentCorrectionHistory
              key={familyAuthority.ownerKey('corrections', detail.type)}
              actor={actor}
              identity={identity}
              documentId={detail.id}
              documentType={detail.type}
              workingRevision={detail.workingRevision}
            />
          </div>
        </div>
      </div>
    </ClaritySidePanel>
  );
  return (
    <>
      {documentPanel}
      {showProjectPicker && (
        <ClarityProjectDocuments
          actor={actor}
          identity={identity}
          fromDocument
          onActivityRecorded={() => refreshAfterVersionWork(detail.id)}
          onOpenDocument={(documentId) => {
            setChoosingProject(false);
            void open(documentId);
          }}
          onClose={() => setChoosingProject(false)}
        />
      )}
    </>
  );
}

function Fact({
  term,
  children,
}: Readonly<{ term: string; children: ReactNode }>) {
  return (
    <div>
      <dt>{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function projectAssociationLabel(
  association: DocumentProjectAssociation,
  notLinkedToProject: string,
): string {
  switch (association.state) {
    case 'linked':
      return association.project.title;
    case 'unlinked':
      return notLinkedToProject;
    default: {
      const exhaustive: never = association;
      return exhaustive;
    }
  }
}
