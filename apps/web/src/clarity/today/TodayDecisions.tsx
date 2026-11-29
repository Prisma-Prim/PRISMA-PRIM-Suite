import { ArrowRight, RefreshCw } from 'lucide-react';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from 'react';
import type {
  DecisionQueueState,
  PendingDecisionContext,
} from '../../commercial-decision-queue/PendingDecisionQueue';
import { ContractDecisionQueue } from '../../contract/ContractDecisionQueue';
import type { ContractDecisionQueueItem } from '../../contract/contract-decision-queue-response';
import { useContractDecisionQueueCopy } from '../../contract/contract-decision-queue.copy';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { OfferDecisionQueue } from '../../offer/OfferDecisionQueue';
import type { OfferDecisionQueueItem } from '../../offer/offer-decision-queue-response';
import { useOfferDecisionQueueCopy } from '../../offer/offer-decision-queue.copy';
import { ProfitabilityDecisionQueue } from '../../profitability-estimate/ProfitabilityDecisionQueue';
import type { DecisionQueueItem } from '../../profitability-estimate/profitability-decision-queue-response';
import { useDecisionQueueCopy } from '../../profitability-estimate/profitability-decision-queue.copy';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import {
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { useClarityTodayCopy } from './clarity-today.copy';
import type { DecisionQueueKind, DecisionWork } from './work-order';

/** One mounted queue owner as Today sees it; `owner` changes when it remounts. */
export type ReportedQueue<Item> = Readonly<{
  owner: object;
  state: DecisionQueueState<Item>;
}>;
export type ReportedQueues = Readonly<{
  profitability?: ReportedQueue<DecisionQueueItem>;
  offer?: ReportedQueue<OfferDecisionQueueItem>;
  contract?: ReportedQueue<ContractDecisionQueueItem>;
}>;
/** One queue owner's latest state, or its departure. */
export type QueueReport =
  | {
      kind: 'profitability';
      queue: ReportedQueue<DecisionQueueItem> | undefined;
    }
  | { kind: 'offer'; queue: ReportedQueue<OfferDecisionQueueItem> | undefined }
  | {
      kind: 'contract';
      queue: ReportedQueue<ContractDecisionQueueItem> | undefined;
    };

/** What the Clarity card of one decision shows, from its queue's own copy. */
type CardFacts = Readonly<{
  action: string;
  kind: string;
  title: string;
  facts: readonly (readonly [string, string])[];
  variant?: string;
  actionLabel: string;
}>;

/**
 * "To decide" (#1532): the Profitability Estimate, Offer and Contract
 * decision queues, each its existing owner with its gates, keys, reads,
 * paging and recovery, presented as Clarity cards. A card opens the existing
 * review through `onReview`; every queue reports its state to Today for
 * work in order.
 */
export function TodayDecisions({
  hidden,
  context,
  sessionGeneration,
  queues,
  onReport,
  onReview,
}: Readonly<{
  hidden: boolean;
  context: PendingDecisionContext;
  sessionGeneration: number;
  queues: ReportedQueues;
  onReport: (report: QueueReport) => void;
  onReview: (work: DecisionWork) => void;
}>) {
  const copy = useClarityTodayCopy();
  const titleId = useId();
  const { formatDateTime } = useInterfaceLocale();
  const profitabilityCopy = useDecisionQueueCopy();
  const offerCopy = useOfferDecisionQueueCopy();
  const contractCopy = useContractDecisionQueueCopy();
  const contractKinds = {
    CONTRACT: contractCopy.contract,
    PRECONTRACT: contractCopy.precontract,
    ADDENDUM: contractCopy.addendum,
  };
  const contractActions = {
    CONTRACT: 'decideContract',
    PRECONTRACT: 'decidePrecontract',
    ADDENDUM: 'decideAddendum',
  } as const;
  // The block exists once an authorized queue owner is mounted.
  const reported = [queues.profitability, queues.offer, queues.contract].filter(
    (queue) => queue !== undefined,
  );
  const cardRows = Math.max(
    1,
    ...reported.map(({ state: { view } }) =>
      view.kind === 'ready' ? view.page.items.length : 0,
    ),
  );
  return (
    <section
      className="clarity-today-section"
      aria-labelledby={titleId}
      hidden={hidden || reported.length === 0}
    >
      <header className="clarity-today-section-head">
        <h2 id={titleId}>{copy.message('decideTitle')}</h2>
        <p>{copy.message('decideLead')}</p>
      </header>
      <div className="clarity-today-queues">
        <ProfitabilityDecisionQueue
          key={`profitability-queue:${sessionGeneration}`}
          {...context}
          present={(state) => (
            <QueueCards
              kind="profitability"
              cardRows={cardRows}
              focusHeading={!hidden}
              state={state}
              copy={profitabilityCopy}
              onReport={(queue) => onReport({ kind: 'profitability', queue })}
              onReview={(item) => onReview({ queue: 'profitability', item })}
              facts={(item) => ({
                action: copy.message('decideProfitability'),
                kind: copy.message('kindProfitability'),
                title: item.opportunityTitle,
                facts: [
                  [profitabilityCopy.version, String(item.versionNumber)],
                  [profitabilityCopy.submitted, formatDateTime(item.createdAt)],
                ],
                variant:
                  item.versionNumber === item.latestVersionNumber
                    ? profitabilityCopy.latest
                    : profitabilityCopy.earlier,
                actionLabel: `${profitabilityCopy.open} ${item.versionNumber}`,
              })}
            />
          )}
        />
        <OfferDecisionQueue
          key={`offer-queue:${sessionGeneration}`}
          {...context}
          present={(state) => (
            <QueueCards
              kind="offer"
              cardRows={cardRows}
              focusHeading={!hidden}
              state={state}
              copy={offerCopy}
              onReport={(queue) => onReport({ kind: 'offer', queue })}
              onReview={(item) => onReview({ queue: 'offer', item })}
              facts={(item) => ({
                action: copy.message('decideOffer'),
                kind: copy.message('kindOffer'),
                title: item.opportunityTitle,
                facts: [
                  [offerCopy.reference, String(item.illustrativeReference)],
                  [offerCopy.version, String(item.versionNumber)],
                  [offerCopy.submitted, formatDateTime(item.createdAt)],
                ],
                variant:
                  item.provenance === 'ILLUSTRATIVE'
                    ? offerCopy.illustrative
                    : offerCopy.model,
                actionLabel: `${offerCopy.open} ${item.illustrativeReference}, ${offerCopy.version.toLowerCase()} ${item.versionNumber}`,
              })}
            />
          )}
        />
        <ContractDecisionQueue
          key={`contract-queue:${sessionGeneration}`}
          {...context}
          present={(state) => (
            <QueueCards
              kind="contract"
              cardRows={cardRows}
              focusHeading={!hidden}
              state={state}
              copy={contractCopy}
              onReport={(queue) => onReport({ kind: 'contract', queue })}
              onReview={(item) => onReview({ queue: 'contract', item })}
              facts={(item) => ({
                action: copy.message(contractActions[item.kind]),
                kind: contractKinds[item.kind],
                title: item.opportunityTitle,
                facts: [
                  [contractCopy.reference, String(item.illustrativeReference)],
                  [contractCopy.version, String(item.versionNumber)],
                  [contractCopy.submitted, formatDateTime(item.createdAt)],
                ],
                variant:
                  item.provenance === 'ILLUSTRATIVE'
                    ? contractCopy.illustrative
                    : contractCopy.model,
                actionLabel: `${contractCopy.open} ${contractKinds[item.kind]} ${item.illustrativeReference}, ${contractCopy.version.toLowerCase()} ${item.versionNumber}`,
              })}
            />
          )}
        />
      </div>
    </section>
  );
}

type QueueCopy = Readonly<{
  title: string;
  empty: string;
  loading: string;
  error: string;
  denied: string;
  refresh: string;
  retry: string;
  next: string;
  previous: string;
}> &
  Readonly<{ laterEmpty?: string }>;

function QueueCards<Item extends { versionId: string }>({
  kind,
  cardRows,
  focusHeading,
  state,
  copy,
  facts,
  onReport,
  onReview,
}: Readonly<{
  kind: DecisionQueueKind;
  cardRows: number;
  focusHeading: boolean;
  state: DecisionQueueState<Item>;
  copy: QueueCopy;
  facts: (item: Item) => CardFacts;
  onReport: (queue: ReportedQueue<Item> | undefined) => void;
  onReview: (item: Item) => void;
}>) {
  const today = useClarityTodayCopy();
  const titleId = useId();
  const owner = useRef({});
  const report = useRef(onReport);
  useLayoutEffect(() => {
    report.current = onReport;
  });
  const { view, page } = state;
  const latest = useRef(state);
  useLayoutEffect(() => {
    latest.current = state;
  });
  // The owner's state reaches Today whenever its page changes, and leaves
  // with the owner, so work in order never lists an item it cannot open.
  useEffect(() => {
    report.current({ owner: owner.current, state: latest.current });
  }, [view, page]);
  useEffect(() => () => report.current(undefined), []);

  const items = view.kind === 'ready' ? view.page.items : [];
  const nextCursor = view.kind === 'ready' ? view.page.nextCursor : undefined;
  let body: ReactNode;
  switch (view.kind) {
    case 'loading':
      body = <ClarityLoadingState label={copy.loading} />;
      break;
    case 'error':
    case 'denied':
      body = (
        <ClarityErrorState
          title={view.kind === 'error' ? copy.error : copy.denied}
          action={
            <ClarityButton size="small" onClick={state.retry}>
              {copy.retry}
            </ClarityButton>
          }
        />
      );
      break;
    case 'ready':
      body =
        items.length === 0 ? (
          <p className="clarity-today-queue-empty">
            {page > 1 ? (copy.laterEmpty ?? copy.empty) : copy.empty}
          </p>
        ) : (
          <ul className="clarity-today-decisions">
            {items.map((item) => {
              const card = facts(item);
              return (
                <li key={item.versionId} className="clarity-today-decision">
                  <div className="clarity-today-decision-top">
                    <ClarityBadge tone="accent">{card.kind}</ClarityBadge>
                    {card.variant && <small>{card.variant}</small>}
                  </div>
                  <div className="clarity-today-decision-title">
                    <h4>{card.action}</h4>
                    <p>{card.title}</p>
                  </div>
                  <dl className="clarity-today-facts">
                    {card.facts.map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <ClarityButton
                    variant="primary"
                    aria-label={card.actionLabel}
                    onClick={() => onReview(item)}
                  >
                    {today.message('reviewAction')}
                    <ArrowRight aria-hidden="true" />
                  </ClarityButton>
                </li>
              );
            })}
          </ul>
        );
      break;
    default: {
      const exhaustive: never = view;
      return exhaustive;
    }
  }
  return (
    <section
      className="clarity-today-queue"
      aria-labelledby={titleId}
      style={{ gridRowEnd: `span ${cardRows + 2}` }}
      data-queue={kind}
      data-empty={items.length === 0 || undefined}
    >
      <header className="clarity-today-queue-head">
        <h3
          id={titleId}
          ref={focusHeading ? state.heading : undefined}
          tabIndex={-1}
        >
          {copy.title}
        </h3>
        {page > 1 && <small>{today.reviewPage({ page })}</small>}
        <ClarityButton
          size="small"
          variant="quiet"
          aria-label={copy.refresh}
          title={copy.refresh}
          disabled={view.kind === 'loading'}
          onClick={state.refresh}
        >
          <RefreshCw aria-hidden="true" />
        </ClarityButton>
      </header>
      {body}
      {(page > 1 || nextCursor) && (
        <div className="clarity-today-pager">
          <ClarityButton
            size="small"
            disabled={page < 2}
            onClick={state.previous}
          >
            {copy.previous}
          </ClarityButton>
          <ClarityButton
            size="small"
            disabled={!nextCursor}
            onClick={state.next}
          >
            {copy.next}
          </ClarityButton>
        </div>
      )}
    </section>
  );
}
