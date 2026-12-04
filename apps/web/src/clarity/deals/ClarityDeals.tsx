import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { SectionVisibility } from '../../production-shell/section-visibility';
import type { LinkedContractTarget } from '../../contract/contract-projects-response';
import {
  CommercialIntakeWorkspace,
  type RequestedVersion,
  type RequestStageProtection,
} from '../../commercial-intake/CommercialIntakeWorkspace';
import { ClarityButton } from '../components/ClarityButton';
import { DealList, rowTarget, type ClientRestriction } from './DealList';
import { DealPage, type DealTarget, type DealUpdate } from './DealPage';
import { useDealCopy } from './deals.copy';
import {
  requestedVersionStages,
  type DealRequestedVersion,
  type DealStagePanelContext,
} from './stage-panels';
import './clarity-deals.css';

type OpenedDeal = {
  target: DealTarget;
  sourceSignal?: AbortSignal;
  /** The exact version its owning stage opens. */
  requestedVersion?: DealRequestedVersion;
  agreement?: LinkedContractTarget;
  /** Numbers each opening, so reopening the same deal remounts its page. */
  opening: number;
};

export type RequestedDealRequest = {
  clientRequestId: string;
  sourceSignal?: AbortSignal;
  requestId: number;
} & (
  | { version?: RequestedVersion; agreement?: never }
  | { version?: never; agreement: LinkedContractTarget }
);

/**
 * The Clarity Deals screen (#1533): the list and board of deals and one
 * deal page. App composes it with the gates, keys and callbacks of the
 * current Requests section; it replaces only the Deals tab renderer.
 */
export function ClarityDeals({
  clientRestriction,
  requestedRequest,
  ...context
}: Omit<
  DealStagePanelContext,
  | 'onDealChanged'
  | 'onRequestProtectedChange'
  | 'requestCommand'
  | 'openingHeld'
  | 'requestedVersion'
  | 'decisions'
> &
  Readonly<{
    /** A new object restricts the loaded rows to one dossier; none clears it. */
    clientRestriction?: ClientRestriction;
    /**
     * A new object opens that Request's deal. One naming an exact version
     * opens the deal at the stage that owns it (`requestedVersionStages`).
     * A linked agreement opens its current version in the Contract stage.
     */
    requestedRequest?: RequestedDealRequest;
  }>) {
  const company = context.actor.activeCompany;
  const copy = useDealCopy();
  const [opened, setOpened] = useState<OpenedDeal>();
  // The current Request screens stay mounted once used, hidden while the
  // list or a deal shows, so leaving them never discards their work.
  const [versioned, setVersioned] = useState<RequestedDealRequest>();
  const [versionShown, setVersionShown] = useState(false);
  // The frame keeps every section mounted; the list reads only once the
  // Deals list is first shown, then keeps its rows.
  const visible = useContext(SectionVisibility);
  const listShown = visible && opened === undefined && !versionShown;
  const [entered, setEntered] = useState(listShown);
  useEffect(() => {
    if (listShown) setEntered(true);
  }, [listShown]);
  const [restriction, setRestriction] = useState(clientRestriction);
  const [updated, setUpdated] = useState<DealUpdate>();
  // While the Request stage protects a pending or uncertain command, the
  // page stays: a requested deal waits, as in the current workspace.
  const [pageProtection, setPageProtection] =
    useState<RequestStageProtection>('clear');
  const pageProtected = pageProtection === 'pending';
  const [held, setHeld] = useState<Omit<OpenedDeal, 'opening'>>();

  const protection = useRef(pageProtected);
  useLayoutEffect(() => {
    protection.current = pageProtected;
  });
  // Only a new restriction closes the page, never over protected work.
  useEffect(() => {
    setRestriction(clientRestriction);
    if (clientRestriction && !protection.current) {
      setPageProtection('clear');
      setOpened(undefined);
    }
  }, [clientRestriction]);

  useEffect(() => {
    if (!requestedRequest || requestedRequest.sourceSignal?.aborted) return;
    const version = requestedRequest.version;
    if (version && !requestedVersionStages[version.type]) {
      // The current screens open the exact version and hold it themselves.
      setVersioned(requestedRequest);
      setVersionShown(true);
      return;
    }
    setVersionShown(false);
    setHeld({
      target: {
        kind: 'request',
        clientRequestId: requestedRequest.clientRequestId,
      },
      agreement: requestedRequest.agreement,
      sourceSignal: requestedRequest.sourceSignal,
      ...(version
        ? {
            requestedVersion: {
              version,
              requestId: requestedRequest.requestId,
            },
          }
        : {}),
    });
  }, [requestedRequest]);

  // Retire a held opening when its source cancels it so the Request stage
  // stops announcing an opening that can no longer happen.
  useEffect(() => {
    const source = held?.sourceSignal;
    if (!source) return;
    const retire = () =>
      setHeld((current) => (current === held ? undefined : current));
    if (source.aborted) {
      retire();
      return;
    }
    source.addEventListener('abort', retire, { once: true });
    return () => source.removeEventListener('abort', retire);
  }, [held]);

  useEffect(() => {
    if (!held || pageProtection !== 'clear') return;
    setHeld(undefined);
    if (held.sourceSignal?.aborted) return;
    setOpened((current) => ({
      ...held,
      opening: (current?.opening ?? 0) + 1,
    }));
  }, [held, pageProtection]);

  if (!company) return null;
  // Loaded names and stage facts belong to the authority they were read
  // under: any change of grant, capture, Client authority or identity
  // withdraws them at once and rereads, as the current workspaces do.
  const readAuthority = JSON.stringify([
    context.clientAuthorityRevision,
    context.clientIdentityRevision,
    context.actor.workspacePermissions,
    company,
  ]);
  const open = (target: DealTarget) =>
    setOpened((current) => ({
      target,
      opening: (current?.opening ?? 0) + 1,
    }));
  const close = () => {
    if (pageProtected) return;
    const target = opened?.target;
    // The closed page can no longer report: a draft it left behind would
    // hold every later opening forever.
    setPageProtection('clear');
    setOpened(undefined);
    if (target?.kind === 'opportunity')
      window.requestAnimationFrame(() =>
        document.getElementById(rowTarget(target.opportunityId))?.focus(),
      );
  };
  return (
    <div
      id="requests"
      tabIndex={-1}
      className="clarity-deals"
      data-page-header={opened && !versionShown ? 'owned' : undefined}
      data-page-description={listShown ? 'owned' : undefined}
    >
      <div hidden={opened !== undefined || versionShown}>
        {entered ? (
          <DealList
            showPageActions={listShown}
            companyId={company.id}
            context={context}
            readAuthority={readAuthority}
            restriction={restriction}
            onClearRestriction={() => setRestriction(undefined)}
            updated={updated}
            onOpen={(deal) =>
              open({
                kind: 'opportunity',
                opportunityId: deal.opportunityId,
              })
            }
            onOpenRequest={(clientRequestId) =>
              open({ kind: 'request', clientRequestId })
            }
          />
        ) : null}
      </div>
      {opened ? (
        <div hidden={versionShown}>
          <DealPage
            key={opened.opening}
            target={opened.target}
            sourceSignal={opened.sourceSignal}
            requestedVersion={opened.requestedVersion}
            agreement={opened.agreement}
            companyId={company.id}
            context={context}
            readAuthority={readAuthority}
            leaveHeld={pageProtected}
            openingHeld={held !== undefined}
            onBack={close}
            onProtectedChange={setPageProtection}
            onSummary={setUpdated}
          />
        </div>
      ) : null}
      {versioned ? (
        <div hidden={!versionShown}>
          <ClarityButton
            variant="quiet"
            size="small"
            onClick={() => setVersionShown(false)}
          >
            {copy('backToList')}
          </ClarityButton>
          <CommercialIntakeWorkspace
            actor={context.actor}
            identity={context.identity}
            onCompanyContextRejected={context.onCompanyContextRejected}
            onActorRevalidated={context.onActorRevalidated}
            onWorkspaceAccessRejected={context.onWorkspaceAccessRejected}
            onActivityRecorded={context.onActivityRecorded}
            clientIdentityRevision={context.clientIdentityRevision}
            clientAuthorityRevision={context.clientAuthorityRevision}
            onOpenClientDossier={context.onOpenClientDossier}
            onOpenProject={context.onOpenProject}
            requestedRequest={versioned}
          />
        </div>
      ) : null}
    </div>
  );
}
