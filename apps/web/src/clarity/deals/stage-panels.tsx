import { useState, type ReactNode } from 'react';
import type { BrowserIdentity } from '../../access-composition';
import type { ActorContext } from '../../access-types';
import type { LinkedContractTarget } from '../../contract/contract-projects-response';
import {
  CommercialIntakeWorkspace,
  type RequestedVersion,
  type RequestStagePresentation,
} from '../../commercial-intake/CommercialIntakeWorkspace';
import { ClarityBadge, type ClarityTone } from '../components/ClarityBadge';
import { ClarityCard } from '../components/ClarityCard';
import { ClarityEmptyState } from '../components/ClarityState';
import type {
  DealDetail,
  DealStage,
  DealStageView,
  CertificationCaseFact,
} from './deal-response';
import { useDealCopy, type DealMessageKey } from './deals.copy';
import { CostingStagePanel } from './CostingStage';
import { OfferStagePanel } from './OfferStage';
import { AgreementStagePanel } from './AgreementStage';
import type { OfferPanelWork } from '../../offer/OfferPanel';
import type { VersionOpening } from '../../presentation/version-opening';

/** How the Next step card opens the exact version it names in its stage. */
export type DealDecisionNavigation = Readonly<{
  offerOpening: VersionOpening | undefined;
  estimateOpening: VersionOpening | undefined;
  /** A Next step request replaced the Activity Log's Offer pin. */
  offerPinReplaced: boolean;
  /** A write is pending or uncertain: no other version opens. */
  onBlockedChange: (blocked: boolean) => void;
  onOfferWorkChange: (work: OfferPanelWork) => void;
}>;

/**
 * What App composed for the deal page, handed to every stage panel with
 * the same gates, keys and callbacks as the current interface.
 */
export type DealStagePanelContext = {
  actor: ActorContext;
  identity: BrowserIdentity;
  onCompanyContextRejected: (companyContextId: string) => void;
  onActorRevalidated: (actor: ActorContext) => Promise<void> | void;
  onWorkspaceAccessRejected: () => Promise<void> | void;
  onActivityRecorded: () => Promise<void> | void;
  clientIdentityRevision: number;
  clientAuthorityRevision: number;
  onOpenClientDossier?: (clientDossierId: string) => void;
  onOpenProject?: (projectId: string) => void;
  /** The authorized Finance section, when App offers one. */
  financeDestination?: 'invoice-records' | 'payments';
  /** Rereads the deal after a confirmed change made in a panel. */
  onDealChanged: () => void;
  /** Holds leaving the deal while the Request stage protects its work. */
  onRequestProtectedChange: RequestStagePresentation['onProtectedChange'];
  /** The Next step card's latest request for a Request stage editor. */
  requestCommand?: RequestStagePresentation['command'];
  openingHeld?: boolean;
  /** The exact version this page was opened for, if any. */
  requestedVersion?: DealRequestedVersion;
  decisions?: DealDecisionNavigation;
  requestedAgreement?: LinkedContractTarget;
  /** Protects the shared Contract and Delivery command owner. */
  onAgreementProtectedChange?: (active: boolean) => void;
};

/**
 * The exact version a navigation, such as an Activity Log event, asked the
 * deal page to open, numbered by its request. Only the stage that owns it,
 * in `requestedVersionStages`, opens it.
 */
export type DealRequestedVersion = Readonly<{
  version: RequestedVersion;
  requestId: number;
}>;

/**
 * The stage whose panel opens each kind of exact version on the deal page.
 * The panel reads and validates that version through its existing owner.
 */
export const requestedVersionStages: Readonly<
  Partial<Record<RequestedVersion['type'], DealStage>>
> = { offer_version: 'offer', contract_version: 'contract' };

export type DealStagePanelProps = Readonly<{
  deal: DealDetail;
  /** The stage's facts, or an unavailable head when opening an exact Contract. */
  view: DealStageView;
  context: DealStagePanelContext;
}>;

export type DealStagePanel = (props: DealStagePanelProps) => ReactNode;

/**
 * The stage-panel registry of the deal page. Each slice replaces its own
 * entry: Request (#1533), Costing and Offer (#1534), Contract and Delivery
 * (#1535). Each panel narrows `view` to its own stage and reuses the owner's
 * existing transports; see README.md.
 */
export const dealStagePanels: Readonly<Record<DealStage, DealStagePanel>> = {
  request: RequestStagePanel,
  costing: CostingStagePanel,
  offer: OfferStagePanel,
  contract: AgreementStagePanel,
  delivery: AgreementStagePanel,
  closure: ClosureSummary,
  collection: CollectionSummary,
};

/**
 * The Request stage reuses Commercial Intake's own detail and Opportunity
 * commands (EX-056 to EX-066): drafts, retries, receipts and permission
 * states stay exactly those of the existing workspace.
 */
function RequestStagePanel({ deal, context }: DealStagePanelProps) {
  const copy = useDealCopy();
  // One requested Request per mounted page; it never reopens on rerender.
  const [requested] = useState(() => ({
    clientRequestId: deal.clientRequestId,
    requestId: 1,
  }));
  return (
    <div className="clarity-request-stage">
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
        requestedRequest={requested}
        requestStage={{
          loadingLabel: copy('requestLoading'),
          command: context.requestCommand,
          openingHeld: context.openingHeld,
          onChanged: context.onDealChanged,
          onProtectedChange: context.onRequestProtectedChange,
        }}
      />
    </div>
  );
}

function ClosureSummary({ view }: DealStagePanelProps) {
  const copy = useDealCopy();
  if (view.stage !== 'closure' || view.marker === 'not_available') return null;
  if (view.certificationCases.length === 0) return <EmptyStage />;
  return (
    <ClarityCard title={copy('casesTitle')}>
      <ul className="clarity-list">
        {view.certificationCases.map((item: CertificationCaseFact) => (
          <li key={item.id} className="clarity-fact-line">
            <strong>{item.orderReference}</strong>
            <ClarityBadge tone={caseTone(item.status)}>
              {copy(caseLabel(item.status))}
            </ClarityBadge>
          </li>
        ))}
      </ul>
    </ClarityCard>
  );
}

function CollectionSummary({ context }: DealStagePanelProps) {
  const copy = useDealCopy();
  return (
    <ClarityEmptyState
      title={copy('collectionNotLinked')}
      action={
        context.financeDestination ? (
          <a
            className="clarity-button clarity-button--secondary"
            href={`#${context.financeDestination}`}
          >
            {copy('openFinance')}
          </a>
        ) : undefined
      }
    >
      <p>{copy('collectionHelp')}</p>
    </ClarityEmptyState>
  );
}

function EmptyStage() {
  const copy = useDealCopy();
  return <ClarityEmptyState title={copy('panelEmpty')} />;
}

function caseLabel(status: CertificationCaseFact['status']) {
  const labels = {
    open: 'caseOpen',
    rejected: 'caseRejected',
    refused: 'caseRefused',
    certified: 'caseCertified',
  } as const satisfies Record<CertificationCaseFact['status'], DealMessageKey>;
  return labels[status];
}

function caseTone(status: CertificationCaseFact['status']): ClarityTone {
  return status === 'certified'
    ? 'success'
    : status === 'open'
      ? 'info'
      : 'danger';
}
