import type { RequestStageProtection } from '../../commercial-intake/CommercialIntakeWorkspace';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import { holds } from '../../access/company-grants';
import type { LinkedContractTarget } from '../../contract/contract-projects-response';
import { useActorRequests } from '../../api/use-actor-requests';
import { useCommercialRequestCopy } from '../../commercial-intake/commercial-request.copy';
import { useSalesStageCopy } from '../../commercial-intake/sales-stage.copy';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import type { OfferPanelWork } from '../../offer/OfferPanel';
import type { VersionOpening } from '../../presentation/version-opening';
import { displayDecimal } from '../../profitability-estimate/profitability-contract';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { markerLabelKeys, stageLabelKeys, stageNumber } from './deal-labels';
import {
  parseDealDetail,
  type DealDetail,
  type DealStage,
  type DealStageView,
  type DealSummary,
} from './deal-response';
import { useDealCopy } from './deals.copy';
import { showsLostStage } from './lost-stage';
import { ContractNextStep } from './AgreementStage';
import { useCommercialStageCopy } from './commercial-stages.copy';
import { pendingDecision, type PendingDecision } from './pending-decision';
import {
  dealStagePanels,
  requestedVersionStages,
  type DealRequestedVersion,
  type DealStagePanelContext,
} from './stage-panels';

/** One deal, by its Opportunity or, from another screen, by its Request. */
export type DealTarget =
  | { kind: 'opportunity'; opportunityId: string }
  | { kind: 'request'; clientRequestId: string };

type PageState =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      deal: DealDetail;
      projection: string;
      /** The authority the latest failed reread ran under. */
      failedUnder?: string;
    }
  | { kind: 'unavailable' | 'denied' | 'error' };

/** A reread deal and the Client projection it was read under. */
export type DealUpdate = { summary: DealSummary; projection: string };

type PageContext = Omit<
  DealStagePanelContext,
  | 'onDealChanged'
  | 'onRequestProtectedChange'
  | 'requestCommand'
  | 'requestedVersion'
  | 'decisions'
>;

/**
 * The deal page: header, the seven-stage thread, one Next step card and
 * the selected stage's panel. Every fact comes from `GET /deals/:id`;
 * after a confirmed change the page rereads it, so the thread and the Next
 * step card follow without a reload.
 */
export function DealPage({
  target,
  sourceSignal,
  requestedVersion,
  agreement,
  companyId,
  context,
  readAuthority,
  leaveHeld,
  openingHeld,
  onBack,
  onProtectedChange,
  onSummary,
}: Readonly<{
  target: DealTarget;
  sourceSignal?: AbortSignal;
  /** Opens its owning stage at this exact version. */
  requestedVersion?: DealRequestedVersion;
  /** Opens this linked agreement's current version in the Contract stage. */
  agreement?: LinkedContractTarget;
  companyId: string;
  context: PageContext;
  /**
   * The grants, captures and Client authority and identity the shown facts
   * belong to. A change withdraws the Client name and every stage fact at
   * once and rereads the deal.
   */
  readAuthority: string;
  /** The Request stage protects pending or uncertain work: Back waits. */
  leaveHeld: boolean;
  openingHeld: boolean;
  onBack: () => void;
  onProtectedChange: (protection: RequestStageProtection) => void;
  onSummary: (update: DealUpdate) => void;
}>) {
  const copy = useDealCopy();
  const requests = useActorRequests({
    actor: context.actor,
    identity: context.identity,
    onCompanyContextRejected: context.onCompanyContextRejected,
    onActorRevalidated: context.onActorRevalidated,
    onWorkspaceAccessRejected: context.onWorkspaceAccessRejected,
    companyId,
    scope: 'clarity-deal',
  });
  const [state, setState] = useState<PageState>({ kind: 'loading' });
  const [selected, setSelected] = useState<DealStage | undefined>(() =>
    agreement
      ? 'contract'
      : requestedVersion &&
        requestedVersionStages[requestedVersion.version.type],
  );
  const [requestProtection, setRequestProtection] =
    useState<RequestStageProtection>('clear');
  const [agreementProtected, setAgreementProtected] = useState(false);
  useEffect(() => {
    onProtectedChange(agreementProtected ? 'pending' : requestProtection);
  }, [requestProtection, agreementProtected, onProtectedChange]);
  const [command, setCommand] =
    useState<DealStagePanelContext['requestCommand']>();
  const [offerOpening, setOfferOpening] = useState<VersionOpening>();
  const [estimateOpening, setEstimateOpening] = useState<VersionOpening>();
  const [decisionBlocked, setDecisionBlocked] = useState(false);
  const [offerWork, setOfferWork] = useState<OfferPanelWork>();
  // `used`: the pinned version is the named one, so the panel stays mounted
  // and the pin is only replaced once the panel reloads or closes.
  const [offerPin, setOfferPin] = useState<'active' | 'used' | 'replaced'>(
    'active',
  );
  const offerOnScreen = offerWork?.versionId;
  useEffect(() => {
    if (offerOnScreen === undefined)
      setOfferPin((pin) => (pin === 'used' ? 'replaced' : pin));
  }, [offerOnScreen]);
  const opportunity = useRef(
    target.kind === 'opportunity' ? target.opportunityId : undefined,
  );
  const sequence = useRef(0);
  const summary = useRef(onSummary);
  const latestRequest = useRef(requests.request);
  const projection = useRef(readAuthority);
  const access = useRef({ actor: context.actor, recover: requests.recover });
  useLayoutEffect(() => {
    summary.current = onSummary;
    latestRequest.current = requests.request;
    projection.current = readAuthority;
    access.current = { actor: context.actor, recover: requests.recover };
  });

  const load = useCallback(async () => {
    const request = latestRequest.current;
    const readUnder = projection.current;
    const readAs = access.current;
    const attempt = ++sequence.current;
    const current = () => attempt === sequence.current;
    if (!opportunity.current && target.kind === 'request') {
      const found = await request(
        `/commercial-intake/requests/${encodeURIComponent(target.clientRequestId)}`,
      );
      if (found.status === 'retired' || !current()) return;
      const opportunityId =
        found.status === 'ok' ? initialOpportunityId(found.value) : undefined;
      if (!opportunityId) {
        setState(failure(found.status));
        return;
      }
      opportunity.current = opportunityId;
    }
    const opportunityId = opportunity.current;
    if (!opportunityId) return;
    const result = await request(`/deals/${encodeURIComponent(opportunityId)}`);
    if (result.status === 'retired' || !current()) return;
    if (result.status !== 'ok') {
      // A failed reread keeps the shown deal and its drafts; a refusal never
      // does.
      setState((shown) =>
        shown.kind === 'ready' && result.status === 'error'
          ? { ...shown, failedUnder: readUnder }
          : failure(result.status),
      );
      return;
    }
    try {
      const deal = parseDealDetail(result.value, opportunityId);
      setState({ kind: 'ready', deal, projection: readUnder });
      summary.current({ summary: deal, projection: readUnder });
      // A grant lost after the actor was read: read the actor again, as a
      // refused owner read does, so the owners it gates follow.
      if (showsLostStage(deal, readAs.actor))
        readAs.recover({ status: 'forbidden' });
    } catch {
      setState({ kind: 'error' });
    }
  }, [target]);

  // Inline navigation belongs to the dossier until its exact deal is read.
  useLayoutEffect(() => {
    if (!sourceSignal || state.kind !== 'loading') return;
    const retire = () => {
      requests.retire();
      onBack();
    };
    if (sourceSignal.aborted) retire();
    else sourceSignal.addEventListener('abort', retire, { once: true });
    return () => sourceSignal.removeEventListener('abort', retire);
  }, [sourceSignal, state.kind, requests.retire, onBack]);

  useEffect(() => {
    void load();
  }, [load]);

  // A Client authority or identity change rereads; until then no name shows.
  const readProjection = useRef(readAuthority);
  useEffect(() => {
    if (readProjection.current === readAuthority) return;
    readProjection.current = readAuthority;
    void load();
  }, [readAuthority, load]);

  const onDealChanged = useCallback(() => void load(), [load]);
  const heading = useRef<HTMLHeadingElement>(null);
  const panel = useRef<HTMLElement>(null);
  const focused = useRef(false);
  useEffect(() => {
    if (state.kind !== 'ready' || focused.current) return;
    focused.current = true;
    heading.current?.focus();
  }, [state.kind]);

  const back = (
    <ClarityButton
      variant="quiet"
      size="small"
      disabled={leaveHeld}
      onClick={onBack}
    >
      <ArrowLeft aria-hidden="true" />
      {copy('backToList')}
    </ClarityButton>
  );
  const retry = (
    <ClarityButton onClick={() => void load()}>{copy('retry')}</ClarityButton>
  );
  if (state.kind === 'loading')
    return (
      <div className="clarity-deal">
        {back}
        <ClarityLoadingState label={copy('loadingDeal')} />
      </div>
    );
  if (state.kind !== 'ready')
    return (
      <div className="clarity-deal">
        {back}
        <ClarityErrorState
          title={
            state.kind === 'unavailable'
              ? copy('dealUnavailable')
              : state.kind === 'denied'
                ? copy('dealDenied')
                : copy('dealError')
          }
          action={state.kind === 'error' ? retry : undefined}
        />
      </div>
    );

  const refreshingAuthority = state.projection !== readAuthority;
  const deal = refreshingAuthority ? withdrawn(state.deal) : state.deal;
  // A failed read never withdraws stages: the shown deal predates the current
  // authority and its reread failed, so the read error and its retry show,
  // while the hidden stage panels keep their drafts.
  const rereadFailed =
    refreshingAuthority && state.failedUnder === readAuthority;
  const current =
    deal.thread.kind === 'in_progress' ? deal.thread.currentStage : undefined;
  const shown: DealStage = selected ?? current ?? 'request';
  const previousStage =
    state.deal.thread.kind === 'in_progress'
      ? state.deal.thread.currentStage
      : undefined;
  const panelContext: DealStagePanelContext = {
    ...context,
    onDealChanged,
    onRequestProtectedChange: setRequestProtection,
    onAgreementProtectedChange: setAgreementProtected,
    requestCommand: command,
    openingHeld,
    requestedVersion,
    decisions: {
      offerOpening,
      estimateOpening,
      offerPinReplaced: offerPin === 'replaced',
      onBlockedChange: setDecisionBlocked,
      onOfferWorkChange: setOfferWork,
    },
    requestedAgreement: agreement,
  };
  const selectStage = (stage: DealStage | undefined) => {
    setSelected(stage);
    if (stage !== 'costing') setEstimateOpening(undefined);
    if (stage !== 'offer') setOfferOpening(undefined);
  };
  const decide = ({ stage, versionId }: PendingDecision) => {
    selectStage(stage);
    if (stage === 'costing')
      setEstimateOpening(versionOpening(versionId, setEstimateOpening));
    else if (offerOnScreen === versionId)
      setOfferPin((pin) => (pin === 'active' ? 'used' : pin));
    else {
      setOfferPin('replaced');
      setOfferOpening(versionOpening(versionId, setOfferOpening));
    }
    window.requestAnimationFrame(() =>
      panel.current?.scrollIntoView?.({ block: 'start' }),
    );
  };
  // As in the panel's own history, no other version opens over a draft.
  const decisionHeld = ({ stage, versionId }: PendingDecision) =>
    agreementProtected ||
    decisionBlocked ||
    (stage === 'offer' &&
      offerWork?.draftOpen === true &&
      offerOnScreen !== versionId);
  const openCommand = (kind: 'next-action' | 'outcome') => {
    selectStage('request');
    setCommand((previous) => ({
      kind,
      requestId: (previous?.requestId ?? 0) + 1,
    }));
  };
  return (
    <div className="clarity-deal">
      {back}
      {rereadFailed ? (
        <ClarityErrorState title={copy('dealError')} action={retry} />
      ) : (
        <>
          <DealHeader deal={deal} heading={heading} context={context} />
          <DealThread
            deal={deal}
            shown={shown}
            onSelect={selectStage}
            selectionHeld={agreementProtected}
          />
        </>
      )}
      <div className="clarity-deal-layout" hidden={rereadFailed}>
        <aside className="clarity-deal-side">
          <NextStepCard
            deal={deal}
            context={context}
            onCommand={openCommand}
            selectionHeld={agreementProtected}
            decisionHeld={decisionHeld}
            onDecide={decide}
          />
        </aside>
        <StagePanel
          panelRef={panel}
          deal={deal}
          shown={shown}
          current={current}
          context={panelContext}
          onReturn={() => selectStage(current)}
          selectionHeld={agreementProtected}
          holdOffer={
            refreshingAuthority && (selected ?? previousStage) === 'offer'
          }
        />
      </div>
    </div>
  );
}

function DealHeader({
  deal,
  heading,
  context,
}: Readonly<{
  deal: DealDetail;
  heading: RefObject<HTMLHeadingElement | null>;
  context: PageContext;
}>) {
  const copy = useDealCopy();
  const request = useCommercialRequestCopy();
  const stageCopy = useSalesStageCopy();
  const { locale } = useInterfaceLocale();
  const stage =
    deal.thread.kind === 'in_progress' ? deal.thread.currentStage : undefined;
  const dossier = deal.client?.clientDossierId;
  const company = context.actor.activeCompany;
  const pricing = deal.stages.find(
    (view) => view.stage === 'costing' && view.marker !== 'not_available',
  )?.pricingSnapshot;
  const price = pricing?.readable
    ? pricing.value
      ? formatMessage(copy('pricingValue'), {
          total: /^-?\d+(\.\d+)?$/u.test(pricing.value.total)
            ? displayDecimal(pricing.value.total, locale)
            : pricing.value.total,
          currency: pricing.value.currency,
        })
      : copy('pricingNone')
    : copy('notAvailable');
  return (
    <header className="clarity-deal-head">
      <p className="clarity-deal-kicker">
        {stage ? (
          <span className="clarity-stage-chip" data-stage={stageNumber(stage)}>
            {copy(stageLabelKeys[stage])}
          </span>
        ) : null}
        <ClarityBadge tone={statusTone(deal.status)}>
          {request.opportunityStatusLabels[deal.status]}
        </ClarityBadge>
        {deal.salesStage ? (
          <ClarityBadge tone="neutral">
            {stageCopy('salesStage')}: {deal.salesStage.label}
          </ClarityBadge>
        ) : null}
      </p>
      <h2 ref={heading} tabIndex={-1}>
        {deal.title}
      </h2>
      {deal.subject ? (
        <p className="clarity-deal-subject">{deal.subject}</p>
      ) : null}
      <dl className="clarity-deal-meta">
        <div>
          <dt>{copy('headerClient')}</dt>
          <dd>
            {deal.client ? (
              dossier && context.onOpenClientDossier ? (
                <button
                  type="button"
                  className="clarity-link"
                  onClick={() => context.onOpenClientDossier?.(dossier)}
                >
                  {deal.client.displayName}
                </button>
              ) : (
                deal.client.displayName
              )
            ) : (
              copy('noClient')
            )}
          </dd>
        </div>
        {company && (
          <div>
            <dt>{copy('headerCompany')}</dt>
            <dd>{company.displayName}</dd>
          </div>
        )}
        <div>
          <dt>{copy('headerPrice')}</dt>
          <dd>{price}</dd>
        </div>
        <div>
          <dt>{copy('headerOwner')}</dt>
          <dd>{deal.owner.displayName}</dd>
        </div>
      </dl>
    </header>
  );
}

function DealThread({
  deal,
  shown,
  onSelect,
  selectionHeld,
}: Readonly<{
  selectionHeld: boolean;
  deal: DealDetail;
  shown: DealStage;
  onSelect: (stage: DealStage) => void;
}>) {
  const copy = useDealCopy();
  const request = useCommercialRequestCopy();
  const list = useRef<HTMLOListElement>(null);
  // Keep the stage whose panel is open in view without moving the page.
  useLayoutEffect(() => {
    const element = list.current;
    const selected = element?.querySelector('button[aria-pressed="true"]');
    if (element && selected && element.scrollWidth > element.clientWidth)
      element.scrollLeft +=
        selected.getBoundingClientRect().left -
        element.getBoundingClientRect().left -
        10;
  }, [shown]);
  return (
    <div className="clarity-thread-wrap">
      <ol
        ref={list}
        className="clarity-thread"
        aria-label={copy('threadLabel')}
      >
        {deal.stages.map((view) => (
          <li
            key={view.stage}
            data-stage={stageNumber(view.stage)}
            data-marker={view.marker}
          >
            <button
              type="button"
              aria-pressed={shown === view.stage}
              disabled={selectionHeld && shown !== view.stage}
              aria-current={view.marker === 'current' ? 'step' : undefined}
              onClick={() => onSelect(view.stage)}
            >
              <span className="clarity-thread-number" aria-hidden="true">
                {stageNumber(view.stage)}
              </span>
              <span className="clarity-thread-label">
                {copy(stageLabelKeys[view.stage])}
              </span>
              <span className="clarity-thread-marker">
                {copy(markerLabelKeys[view.marker])}
              </span>
            </button>
          </li>
        ))}
      </ol>
      {deal.thread.kind === 'closed' ? (
        <p className="clarity-thread-closed" role="status">
          {formatMessage(copy('threadClosed'), {
            status: request.opportunityStatusLabels[deal.thread.status],
          })}
        </p>
      ) : null}
    </div>
  );
}

function NextStepCard({
  deal,
  context,
  onCommand,
  onDecide,
  selectionHeld,
  decisionHeld,
}: Readonly<{
  selectionHeld: boolean;
  decisionHeld: (decision: PendingDecision) => boolean;
  deal: DealDetail;
  context: PageContext;
  onCommand: (kind: 'next-action' | 'outcome') => void;
  /** Leads to the stage whose exact version awaits the actor's decision. */
  onDecide: (decision: PendingDecision) => void;
}>) {
  const copy = useDealCopy();
  const stageCopy = useCommercialStageCopy();
  const decision = pendingDecision(deal, context.actor);
  const request = useCommercialRequestCopy();
  const { formatDate } = useInterfaceLocale();
  const company = context.actor.activeCompany;
  const intakeReads =
    holds(company, 'company_commercial_intake', 'commercial.request.read') &&
    holds(company, 'company_commercial_intake', 'commercial.opportunity.read');
  // The same gates as the Request stage's own buttons; the server decides.
  const canEditNextAction = holds(
    company,
    'company_commercial_intake',
    'commercial.opportunity.next_action.update',
  );
  const canChangeOutcome =
    holds(
      company,
      'company_opportunity_manager',
      'commercial.opportunity.outcome.change',
    ) && intakeReads;
  const closed = deal.thread.kind === 'closed';
  const followUpOn = deal.followUpOn.readable ? deal.followUpOn.value : null;
  return (
    <ClarityCard title={copy('nextStepTitle')}>
      <div className="clarity-next-step">
        <p className="clarity-next-step-action">{deal.nextAction}</p>
        <p className="clarity-next-step-stage">
          {deal.thread.kind === 'in_progress'
            ? formatMessage(copy('nextStepCurrent'), {
                stage: copy(stageLabelKeys[deal.thread.currentStage]),
              })
            : formatMessage(copy('nextStepClosed'), {
                status: request.opportunityStatusLabels[deal.thread.status],
              })}
        </p>
        {deal.thread.kind === 'in_progress' &&
          deal.thread.currentStage === 'contract' && (
            <ContractNextStep
              view={deal.stages.find(({ stage }) => stage === 'contract')}
            />
          )}
        <p className="clarity-next-step-meta">
          <span>{deal.owner.displayName}</span>
          {followUpOn ? (
            <ClarityBadge tone="warning">
              {formatMessage(copy('nextStepFollowUp'), {
                date: formatDate(followUpOn),
              })}
            </ClarityBadge>
          ) : null}
        </p>
        {closed ? (
          canChangeOutcome ? (
            <ClarityButton
              variant="primary"
              disabled={selectionHeld}
              onClick={() => onCommand('outcome')}
            >
              {copy('commandStatus')}
              <ArrowRight aria-hidden="true" />
            </ClarityButton>
          ) : null
        ) : (
          <>
            {decision ? (
              <ClarityButton
                variant="primary"
                disabled={decisionHeld(decision)}
                onClick={() => onDecide(decision)}
              >
                {formatMessage(
                  stageCopy(
                    decision.stage === 'costing'
                      ? 'decideEstimate'
                      : 'decideOffer',
                  ),
                  { version: decision.versionNumber },
                )}
                <ArrowRight aria-hidden="true" />
              </ClarityButton>
            ) : null}
            {canEditNextAction ? (
              <ClarityButton
                variant={decision ? 'secondary' : 'primary'}
                disabled={selectionHeld}
                onClick={() => onCommand('next-action')}
              >
                {copy('commandNextAction')}
                <ArrowRight aria-hidden="true" />
              </ClarityButton>
            ) : null}
          </>
        )}
      </div>
    </ClarityCard>
  );
}

function StagePanel({
  deal,
  shown,
  current,
  context,
  onReturn,
  panelRef,
  selectionHeld,
  holdOffer,
}: Readonly<{
  selectionHeld: boolean;
  holdOffer: boolean;
  deal: DealDetail;
  shown: DealStage;
  current: DealStage | undefined;
  context: DealStagePanelContext;
  onReturn: () => void;
  panelRef: RefObject<HTMLElement | null>;
}>) {
  const copy = useDealCopy();
  const titleId = useId();
  const Panel = dealStagePanels[shown];
  const view = deal.stages.find((stage) => stage.stage === shown);
  const OfferPanel = dealStagePanels.offer;
  const offer =
    view?.stage === 'offer' && view.marker !== 'not_available'
      ? view
      : undefined;
  // Keep the independent PDF owner through authority revalidation. Stage facts
  // are withdrawn, and the owner still reevaluates access with the new actor.
  const offerView: DealStageView | undefined =
    offer ??
    (holdOffer
      ? { stage: 'offer', marker: 'upcoming', offer: null }
      : undefined);
  const requestView = deal.stages.find((stage) => stage.stage === 'request');
  const RequestPanel = dealStagePanels.request;
  // The agreement owner keeps its drafts when a read under changed
  // authority withdraws the stage facts: it rechecks its own authority.
  const [lastAgreement, setLastAgreement] = useState<{
    stage: 'contract' | 'delivery';
    view: DealStageView;
  }>();
  // Refusing the current head does not decide access to a historical
  // version named by the Activity Log. Its exact read decides that access.
  const exactContract =
    context.requestedVersion?.version.type === 'contract_version';
  const available = (stage: DealStageView) =>
    stage.marker !== 'not_available' ||
    (stage.stage === 'contract' && exactContract);
  const showingAgreement = shown === 'contract' || shown === 'delivery';
  const shownAgreement =
    (shown === 'contract' || shown === 'delivery') &&
    view !== undefined &&
    available(view)
      ? { stage: shown, view }
      : undefined;
  const canShowAgreement = shownAgreement !== undefined;
  if (
    shownAgreement &&
    (lastAgreement?.stage !== shownAgreement.stage ||
      lastAgreement.view !== shownAgreement.view)
  )
    setLastAgreement(shownAgreement);
  const retainedAgreement = shownAgreement ?? lastAgreement;
  const AgreementPanel = retainedAgreement
    ? dealStagePanels[retainedAgreement.stage]
    : undefined;
  return (
    <section
      ref={panelRef}
      className="clarity-stage-panel"
      aria-labelledby={titleId}
    >
      <h3 id={titleId} data-stage={stageNumber(shown)}>
        {copy(stageLabelKeys[shown])}
      </h3>
      {current && shown !== current ? (
        <p className="clarity-stage-viewing">
          {formatMessage(copy('viewingStage'), {
            stage: copy(stageLabelKeys[shown]),
          })}{' '}
          <button
            type="button"
            className="clarity-link"
            disabled={selectionHeld}
            onClick={onReturn}
          >
            {copy('returnToCurrent')}
          </button>
        </p>
      ) : null}
      {/* The Request stage stays mounted so its drafts and retries survive. */}
      {requestView ? (
        <div hidden={shown !== 'request'}>
          <RequestPanel deal={deal} view={requestView} context={context} />
        </div>
      ) : null}
      {retainedAgreement && AgreementPanel ? (
        <div hidden={!canShowAgreement}>
          <AgreementPanel
            deal={deal}
            view={retainedAgreement.view}
            context={context}
          />
        </div>
      ) : null}
      {offerView ? (
        <div hidden={!offer}>
          <OfferPanel deal={deal} view={offerView} context={context} />
        </div>
      ) : null}
      {shown === 'request' || !view ? null : !available(view) ? (
        <ClarityEmptyState title={copy('panelNotAvailable')}>
          <p>{copy('panelNotAvailableHelp')}</p>
        </ClarityEmptyState>
      ) : showingAgreement || shown === 'offer' ? null : (
        <Panel deal={deal} view={view} context={context} />
      )}
    </section>
  );
}

function statusTone(status: DealDetail['status']) {
  switch (status) {
    case 'OPEN':
      return 'info' as const;
    case 'ON_HOLD':
      return 'warning' as const;
    case 'WON':
      return 'success' as const;
    case 'LOST':
    case 'DISQUALIFIED':
      return 'danger' as const;
    case 'ARCHIVED':
      return 'neutral' as const;
    default: {
      const exhaustive: never = status;
      return exhaustive;
    }
  }
}

/**
 * What may stay shown while a reread under a changed authority is pending:
 * the Commercial Intake summary, never a Client name, follow-up date or any
 * later stage's facts or presence.
 */
function withdrawn(deal: DealDetail): DealDetail {
  const closed = deal.thread.kind === 'closed';
  return {
    ...deal,
    client: null,
    followUpOn: { readable: false },
    thread: closed
      ? deal.thread
      : { kind: 'in_progress', currentStage: 'request' },
    stages: deal.stages.map((view): DealStageView => {
      switch (view.stage) {
        case 'request':
          return { ...view, marker: closed ? 'done' : 'current' };
        case 'collection':
          return view;
        case 'costing':
        case 'offer':
        case 'contract':
        case 'delivery':
        case 'closure':
          return { stage: view.stage, marker: 'not_available' };
        default: {
          const exhaustive: never = view;
          return exhaustive;
        }
      }
    }),
  };
}

/** A request to open `versionId` that ends itself, never a newer one. */
function versionOpening(
  versionId: string,
  set: Dispatch<SetStateAction<VersionOpening | undefined>>,
): VersionOpening {
  const opening: VersionOpening = {
    versionId,
    end: () => set((latest) => (latest === opening ? undefined : latest)),
  };
  return opening;
}

function failure(
  status: string,
): Extract<PageState, { kind: 'unavailable' | 'denied' | 'error' }> {
  if (status === 'notFound') return { kind: 'unavailable' };
  if (status === 'forbidden' || status === 'unauthorized')
    return { kind: 'denied' };
  return { kind: 'error' };
}

function initialOpportunityId(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const opportunity: unknown = Reflect.get(value, 'initialOpportunity');
  if (typeof opportunity !== 'object' || opportunity === null) return undefined;
  const id: unknown = Reflect.get(opportunity, 'id');
  return typeof id === 'string' && id ? id : undefined;
}
