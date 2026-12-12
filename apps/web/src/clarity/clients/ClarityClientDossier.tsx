import { ArrowLeft, ArrowRight, PencilLine } from 'lucide-react';
import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { ClientContactDescription } from '../../client/ClientContactEditor';
import { ClientCorrectionHistory } from '../../client/ClientCorrectionHistory';
import { ClientLegalEntities } from '../../client/ClientLegalEntities';
import { ClientUnionPanel } from '../../client/ClientUnionPanel';
import type { ClientDossierView } from '../../client/client-dossier-response';
import { useClientDirectoryCopy } from '../../client/client-directory.copy';
import { useClientDossierCopy } from '../../client/client-dossier.copy';
import { useClientLegalEntitiesCopy } from '../../client/client-legal-entities.copy';
import type { ClientLegalEntity } from '../../client/client-legal-entities-response';
import { useClientUnionConfirmationCopy } from '../../client/client-union-confirmation.copy';
import { useClientDossier } from '../../client/use-client-dossier';
import type {
  ClientLinkTarget,
  ClientWorkspaceOwner,
  ClientWorkspaceProps,
} from '../../client/use-client-workspace';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import {
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import {
  ClarityClientCorrection,
  CorrectionFeedback,
} from './ClarityClientCorrection';
import { ClarityNotice } from './ClarityNotice';
import { clientInitials } from './client-initials';
import { useClarityClientCopy } from './clarity-clients.copy';

/** The views of a dossier, in the order its tab list offers them. */
const dossierViews = [
  'overview',
  'contacts',
  'legal-entities',
  'deals',
  'missions',
  'documents',
  'history',
] as const;
type DossierView = (typeof dossierViews)[number];

/** Each part of the dossier is mounted once and shown in the views listing it. */
type DossierPart =
  | 'record'
  | 'contacts'
  | 'legal-entities'
  | 'commercial'
  | 'missions'
  | 'documents'
  | 'corrections'
  | 'merges';

const viewParts: Readonly<Record<DossierView, readonly DossierPart[]>> = {
  overview: ['record', 'commercial', 'missions', 'documents'],
  contacts: ['contacts'],
  'legal-entities': ['legal-entities'],
  deals: ['commercial'],
  missions: ['missions'],
  documents: ['documents'],
  history: ['corrections', 'merges'],
};

/**
 * A union outcome rereads the dossier under the new revision and remounts
 * the views read from it. The union panel keeps its state as long as this
 * Client stays selected.
 */
export function ClarityClientDossier({
  clientId,
  owner,
  props,
  companyContextId,
  shown,
  opening,
}: Readonly<{
  clientId: string;
  owner: Pick<
    ClientWorkspaceOwner,
    'captureRecovery' | 'reloadClients' | 'union'
  > & {
    access: Pick<
      ClientWorkspaceOwner['access'],
      'canUpdateClients' | 'canResolveDuplicateClients'
    >;
    dossier: Pick<ClientWorkspaceOwner['dossier'], 'close' | 'receiveHeading'>;
    duplicateReview: Pick<ClientWorkspaceOwner['duplicateReview'], 'request'>;
  };
  props: ClientWorkspaceProps;
  companyContextId: string;
  /** False while the member is back in the directory; the page stays mounted. */
  shown: boolean;
  /** Counts each time the member opens a dossier page. */
  opening: number;
}>) {
  const copy = useClientDossierCopy();
  const legalCopy = useClientLegalEntitiesCopy();
  const { message } = useClarityClientCopy();
  const unionConfirmationCopy = useClientUnionConfirmationCopy();
  const revision = owner.union.revision;
  const canUpdate = owner.access.canUpdateClients;
  const dossier = useClientDossier({
    clientAccountId: clientId,
    companyContextId,
    canUpdate,
    identity: props.identity,
    captureRecovery: owner.captureRecovery,
    onCompanyContextRejected: props.onCompanyContextRejected,
    onActorRevalidated: props.onActorRevalidated,
    onWorkspaceAccessRejected: props.onWorkspaceAccessRejected,
    onActivityRecorded: props.onActivityRecorded,
    onClientsChanged: () => owner.reloadClients(companyContextId),
    onDuplicateReviewRequired: owner.duplicateReview.request,
    revision,
  });
  const tabsId = useId();
  const heading = useRef<HTMLHeadingElement | null>(null);
  const [chosenView, setView] = useState<DossierView>('overview');
  const [correctionOpen, setCorrectionOpen] = useState(false);
  const [legalEntities, setLegalEntities] = useState<
    readonly ClientLegalEntity[] | undefined
  >(undefined);
  const state = dossier.state;
  const record = state.status === 'ready' ? state.dossier : undefined;
  // Each opening moves focus to the dossier's name once it is read, so a
  // keyboard or screen reader user starts there; a reread after a union
  // outcome keeps focus where it is.
  const focusedOpening = useRef<number | undefined>(undefined);
  const ready = record !== undefined;
  useEffect(() => {
    if (!ready || !shown || focusedOpening.current === opening) return;
    focusedOpening.current = opening;
    heading.current?.focus();
  }, [ready, shown, opening]);
  // A union outcome rereads the dossier; its legal entities follow.
  useEffect(() => {
    setLegalEntities(undefined);
    setCorrectionOpen(false);
  }, [revision]);
  const leave = () => {
    owner.dossier.close();
    // The directory shows again; focus returns to the Client's card.
    window.requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(
          `[data-client-card="${CSS.escape(clientId)}"] button`,
        )
        ?.focus(),
    );
  };
  const commercial = record && props.renderCommercialWork?.(record.id);
  const missions = record && props.renderMissionWork?.(record.id);
  const documents = record && props.renderDocumentWork?.(record.id);
  const offered = dossierViews.filter((candidate) => {
    if (candidate === 'deals')
      return commercial !== undefined || props.onOpenRequests !== undefined;
    if (candidate === 'missions')
      return missions !== undefined || props.onOpenProjects !== undefined;
    if (candidate === 'documents')
      return documents !== undefined || props.onOpenDocuments !== undefined;
    return true;
  });
  // A view whose parts are no longer offered, after a change of grant, falls
  // back to the overview.
  const view = offered.includes(chosenView) ? chosenView : 'overview';
  const shows = (part: DossierPart) => viewParts[view].includes(part);
  const correctionFeedback = <CorrectionFeedback dossier={dossier} />;
  const openCorrection = () => {
    if (!record || correctionOpen) return;
    dossier.correction.prepare(record);
    setCorrectionOpen(true);
  };
  const viewLabel: Record<DossierView, string> = {
    overview: message('viewOverview'),
    contacts: copy.contactsLabel,
    'legal-entities': legalCopy.title,
    deals: message('viewDeals'),
    missions: message('viewMissions'),
    documents: message('viewDocuments'),
    history: message('viewHistory'),
  };
  const tabId = (candidate: DossierView) => `${tabsId}-${candidate}`;
  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = offered.indexOf(view);
    const next =
      event.key === 'ArrowRight'
        ? offered[(index + 1) % offered.length]
        : event.key === 'ArrowLeft'
          ? offered[(index - 1 + offered.length) % offered.length]
          : event.key === 'Home'
            ? offered[0]
            : event.key === 'End'
              ? offered[offered.length - 1]
              : undefined;
    if (!next) return;
    event.preventDefault();
    setView(next);
    document.getElementById(tabId(next))?.focus();
  };
  // The union panel stays reachable when the dossier cannot be read.
  const mergesShown = record
    ? shows('merges')
    : state.status !== 'idle' && state.status !== 'loading';
  return (
    <section
      className="clarity-client-dossier"
      aria-labelledby={record ? `${tabsId}-title` : undefined}
    >
      <div className="clarity-client-back">
        <ClarityButton variant="quiet" size="small" onClick={leave}>
          <ArrowLeft aria-hidden="true" />
          {message('backToClients')}
        </ClarityButton>
      </div>
      {owner.union.confirmedClientId === clientId && (
        <ClarityNotice tone="success" role="status">
          {unionConfirmationCopy.saved}
        </ClarityNotice>
      )}
      {!record ? (
        state.status === 'notFound' ? (
          <ClarityErrorState title={copy.dossierNotFound} />
        ) : state.status === 'forbidden' ? (
          <ClarityErrorState title={copy.permissionDenied} />
        ) : state.status === 'error' ? (
          <ClarityErrorState
            title={copy.dossierLoadError}
            action={
              <ClarityButton onClick={() => void dossier.reload(clientId)}>
                {message('retry')}
              </ClarityButton>
            }
          />
        ) : (
          <ClarityLoadingState label={copy.loadingDossier} />
        )
      ) : (
        <>
          <DossierHeader
            record={record}
            titleId={`${tabsId}-title`}
            version={dossier.displayedVersion(record)}
            legalEntities={legalEntities}
            companyName={props.actor.activeCompany?.displayName}
            correctionOpen={correctionOpen}
            onCorrect={canUpdate ? openCorrection : undefined}
            headingRef={(element) => {
              heading.current = element;
              owner.dossier.receiveHeading(element);
            }}
          />
          {!correctionOpen && correctionFeedback}
          <div
            className="clarity-client-views"
            role="tablist"
            aria-label={message('dossierSections')}
          >
            {offered.map((candidate) => (
              <button
                key={candidate}
                id={tabId(candidate)}
                type="button"
                role="tab"
                aria-selected={candidate === view}
                aria-controls={`${tabsId}-panel`}
                tabIndex={candidate === view ? 0 : -1}
                onClick={() => setView(candidate)}
                onKeyDown={moveFocus}
              >
                {viewLabel[candidate]}
              </button>
            ))}
          </div>
        </>
      )}
      <div
        id={`${tabsId}-panel`}
        role={record ? 'tabpanel' : undefined}
        aria-labelledby={record ? tabId(view) : undefined}
        className="clarity-client-panel"
      >
        {record && (
          <Fragment key={revision}>
            <div className="clarity-client-part" hidden={!shows('record')}>
              <RecordCard record={record} />
            </div>
            <div className="clarity-client-part" hidden={!shows('contacts')}>
              <ContactsCard
                record={record}
                onEdit={canUpdate ? openCorrection : undefined}
              />
            </div>
            <div
              className="clarity-client-part"
              hidden={!shows('legal-entities')}
            >
              <ClientLegalEntities
                clientAccountId={record.id}
                dossierVersion={record.version}
                companyContextId={companyContextId}
                canUpdate={canUpdate}
                identity={props.identity}
                captureRecovery={owner.captureRecovery}
                onCompanyContextRejected={props.onCompanyContextRejected}
                onActorRevalidated={
                  props.onActorRevalidated ?? (() => undefined)
                }
                onWorkspaceAccessRejected={
                  props.onWorkspaceAccessRejected ?? (() => undefined)
                }
                onClientVersionChanged={dossier.confirmVersion}
                onActivityRecorded={props.onActivityRecorded}
                onLegalEntitiesRead={setLegalEntities}
              />
            </div>
            <WorkPart
              hidden={!shows('commercial')}
              intro={view === 'deals' ? message('dealsIntro') : undefined}
              work={commercial}
              label={copy.openRequests}
              target={record}
              onOpen={props.onOpenRequests}
            />
            <WorkPart
              hidden={!shows('missions')}
              intro={view === 'missions' ? message('missionsIntro') : undefined}
              work={missions}
              label={copy.openProjects}
              target={record}
              onOpen={props.onOpenProjects}
            />
            <WorkPart
              hidden={!shows('documents')}
              intro={
                view === 'documents' ? message('documentsIntro') : undefined
              }
              work={documents}
              label={copy.openDocuments}
              target={record}
              onOpen={props.onOpenDocuments}
            />
            {view === 'history' && (
              <p className="clarity-clients-intro">{message('historyIntro')}</p>
            )}
            <div className="clarity-client-part" hidden={!shows('corrections')}>
              <ClientCorrectionHistory
                clientAccountId={record.id}
                dossierVersion={record.version}
                companyContextId={companyContextId}
                identity={props.identity}
                captureRecovery={owner.captureRecovery}
                onCompanyContextRejected={props.onCompanyContextRejected}
                onActorRevalidated={
                  props.onActorRevalidated ?? (() => undefined)
                }
                onWorkspaceAccessRejected={
                  props.onWorkspaceAccessRejected ?? (() => undefined)
                }
              />
            </div>
          </Fragment>
        )}
        <div className="clarity-client-part" hidden={!mergesShown}>
          <ClientUnionPanel
            clientId={clientId}
            companyContextId={companyContextId}
            identity={props.identity}
            captureRecovery={owner.captureRecovery}
            canResolve={owner.access.canResolveDuplicateClients}
            onConfirmed={owner.union.confirm}
            onCompanyContextRejected={props.onCompanyContextRejected}
            onWorkspaceAccessRejected={
              props.onWorkspaceAccessRejected ?? (() => undefined)
            }
            onActorRevalidated={props.onActorRevalidated ?? (() => undefined)}
            onOpenCanonical={(canonicalClientId) => {
              // Opening the canonical record shows it from its overview.
              setView('overview');
              void owner.union.showOutcome(companyContextId, canonicalClientId);
            }}
            onChanged={(canonicalClientId) =>
              owner.union.changed(companyContextId, canonicalClientId)
            }
          />
        </div>
      </div>
      {canUpdate && correctionOpen && record && (
        <ClarityClientCorrection
          dossier={dossier}
          feedback={correctionFeedback}
          onClose={() => setCorrectionOpen(false)}
        />
      )}
    </section>
  );
}

function DossierHeader({
  record,
  titleId,
  version,
  legalEntities,
  companyName,
  correctionOpen,
  onCorrect,
  headingRef,
}: Readonly<{
  record: ClientDossierView;
  titleId: string;
  version: number;
  legalEntities: readonly ClientLegalEntity[] | undefined;
  companyName: string | undefined;
  correctionOpen: boolean;
  onCorrect: (() => void) | undefined;
  headingRef: (element: HTMLHeadingElement | null) => void;
}>) {
  const copy = useClientDossierCopy();
  const directoryCopy = useClientDirectoryCopy();
  const clarityCopy = useClarityClientCopy();
  return (
    <header className="clarity-client-head">
      <span
        className="clarity-client-initials clarity-client-initials--large"
        aria-hidden="true"
      >
        {clientInitials(record.displayName)}
      </span>
      <div className="clarity-client-identity">
        <p className="clarity-client-eyebrow">{copy.dossierEyebrow}</p>
        <h2 id={titleId} tabIndex={-1} ref={headingRef}>
          {record.displayName}
        </h2>
        <DossierFacts record={record} />
        <div className="clarity-client-badges">
          {companyName !== undefined && (
            <ClarityBadge tone="success">
              {directoryCopy.availableInCompany(companyName)}
            </ClarityBadge>
          )}
          {legalEntities !== undefined && (
            <ClarityBadge tone="info">
              {clarityCopy.legalEntities(legalEntities.length)}
            </ClarityBadge>
          )}
          <ClarityBadge>{copy.version(version)}</ClarityBadge>
        </div>
      </div>
      {onCorrect && (
        <div className="clarity-client-head-actions">
          <ClarityButton
            aria-expanded={correctionOpen}
            aria-haspopup="dialog"
            onClick={onCorrect}
          >
            <PencilLine aria-hidden="true" />
            {copy.correctionFormLabel}
          </ClarityButton>
        </div>
      )}
    </header>
  );
}

/** The identity facts the dossier holds, each labelled, beside its name. */
function DossierFacts({ record }: Readonly<{ record: ClientDossierView }>) {
  const copy = useClientDossierCopy();
  const facts = [
    record.taxId && `${copy.taxIdLabel} ${record.taxId}`,
    record.businessActivity,
    record.involvedCompanyDisplayNames.length > 0 &&
      `${copy.involvedCompaniesLabel}: ${record.involvedCompanyDisplayNames.join(', ')}`,
  ].filter((fact): fact is string => typeof fact === 'string' && fact !== '');
  if (facts.length === 0) return null;
  return (
    <ul className="clarity-client-facts">
      {facts.map((fact) => (
        <li key={fact}>{fact}</li>
      ))}
    </ul>
  );
}

function RecordCard({ record }: Readonly<{ record: ClientDossierView }>) {
  const copy = useClientDossierCopy();
  const titleId = useId();
  const fields: readonly (readonly [string, string | null])[] = [
    [copy.taxIdLabel, record.taxId],
    [copy.addressLabel, record.address],
    [copy.telephoneLabel, record.telephone],
    [copy.generalEmailLabel, record.generalEmail],
    [copy.businessActivityLabel, record.businessActivity],
    [
      copy.involvedCompaniesLabel,
      record.involvedCompanyDisplayNames.join(', '),
    ],
  ];
  return (
    <section className="clarity-client-card-section" aria-labelledby={titleId}>
      <h3 id={titleId}>{copy.sharedDetails}</h3>
      <dl className="clarity-client-record">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value || copy.notProvided}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function ContactsCard({
  record,
  onEdit,
}: Readonly<{ record: ClientDossierView; onEdit: (() => void) | undefined }>) {
  const copy = useClientDossierCopy();
  const { message } = useClarityClientCopy();
  const titleId = useId();
  return (
    <section className="clarity-client-card-section" aria-labelledby={titleId}>
      <div className="clarity-client-section-head">
        <div>
          <h3 id={titleId}>{copy.contactsLabel}</h3>
          <p className="clarity-clients-intro">{message('contactsIntro')}</p>
        </div>
        {onEdit && (
          <ClarityButton size="small" onClick={onEdit}>
            <PencilLine aria-hidden="true" />
            {message('editContacts')}
          </ClarityButton>
        )}
      </div>
      {record.contacts.length === 0 ? (
        <p className="clarity-clients-empty-line">{copy.noContacts}</p>
      ) : (
        <ul className="clarity-client-contacts">
          {record.contacts.map((contact, index) => (
            <li key={`${contact.name}-${index}`}>
              <span
                className="clarity-client-initials clarity-client-initials--small"
                aria-hidden="true"
              >
                {clientInitials(contact.name)}
              </span>
              <div>
                <strong>{contact.name}</strong>
                <span className="clarity-client-contact-lines">
                  {contact.telephone && <span>{contact.telephone}</span>}
                  {contact.email && <span>{contact.email}</span>}
                  <ClientContactDescription contact={contact} />
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** One other owner's overview of this Client, with its way to the full list. */
function WorkPart({
  hidden,
  intro,
  work,
  label,
  target,
  onOpen,
}: Readonly<{
  hidden: boolean;
  intro: string | undefined;
  work: ReactNode;
  label: string;
  target: ClientDossierView;
  onOpen: ((client: ClientLinkTarget) => void) | undefined;
}>) {
  if (work === undefined && !onOpen) return null;
  return (
    <div className="clarity-client-part clarity-client-work" hidden={hidden}>
      {intro && <p className="clarity-clients-intro">{intro}</p>}
      {work}
      {onOpen && (
        <div className="clarity-client-work-actions">
          <ClarityButton
            size="small"
            onClick={() =>
              onOpen({ id: target.id, displayName: target.displayName })
            }
          >
            {label}
            <ArrowRight aria-hidden="true" />
          </ClarityButton>
        </div>
      )}
    </div>
  );
}
