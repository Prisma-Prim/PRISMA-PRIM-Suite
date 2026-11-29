import { CalendarClock, FolderKanban, Users } from 'lucide-react';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { BrowserIdentity } from '../access-composition';
import { runLatestAuthenticatedRequest } from '../api/latest-authenticated-request';
import { useRequestLifetime } from '../api/use-actor-requests';
import { useScopedOperation } from '../api/use-scoped-operation';
import { useInterfaceLocale } from '../localization/interface-locale';
import {
  readOperationalHome,
  type CompanySummary,
  type CompanySummaryKind,
  type OperationalHomeView,
} from './operational-home-response';
import { useOperationalHomeCopy } from './operational-home-localized.copy';
import { MyAttention } from './MyAttention';
import { OverdueTasksPanel } from './OverdueTasksPanel';
import { UpcomingDeadlines } from './UpcomingDeadlines';
import { RecentChanges, type RecentChangesProps } from './RecentChanges';
import './operational-home.css';
import './upcoming-deadlines.css';

export type OperationalHomeCompany = { id: string; displayName: string };

export type OperationalHomeProps = {
  /** The active Company; App remounts the region for any other Company or authority. */
  company: OperationalHomeCompany;
  workspaceMembershipId: string;
  identity: BrowserIdentity;
  /** Destinations currently offered by App's captured authority. */
  availableSummaries: Record<CompanySummaryKind, boolean>;
  /** App's existing Company selection owns actor refresh and remounting. */
  onRevalidateAuthority: () => Promise<void>;
  onOpenClients: () => void;
  onOpenProjects: () => void;
  onOpenMyTasks: () => void;
  /** Opens a Task through the existing Project intent when supplied. */
  onOpenTask?: (task: { projectId: string; taskId: string }) => void;
  /** Optional final Task-focus intent for the Company overdue disclosure only. */
  onOpenOverdueTask?: (task: { projectId: string; taskId: string }) => void;
  /** An exact selected-Company continuation, consumed once by this native panel. */
  overdueOpenIntent?: { requestId: number; onConsumed: () => void };
};
type Props = OperationalHomeProps;

export type OperationalHomeLoad =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'denied' }
  | { kind: 'ready'; view: OperationalHomeView };
type Load = OperationalHomeLoad;

const icons = {
  active_clients: Users,
  open_projects: FolderKanban,
  overdue_tasks: CalendarClock,
} satisfies Record<CompanySummaryKind, unknown>;

/**
 * The active-Company summary of Operational Dashboard PRD §17.2. It owns its
 * one read, Refresh/Retry and late-reply suppression, and the on-demand
 * overdue panel. It never shows zeros for a failed or refused read.
 */
export function OperationalHome(
  props: Props & { activity: RecentChangesProps },
) {
  return (
    <div className="operational-home-stack">
      <CompanySummary {...props} />
      <RecentChanges {...props.activity} />
    </div>
  );
}

/**
 * The one owner of the Company summary read, its overdue panel and the
 * selected-Company overdue continuation. The current overview and the Clarity
 * Today screen render the same owner, so its read, Refresh/Retry, late-reply
 * suppression and authority revalidation exist once.
 */
export function useCompanySummary({
  company,
  workspaceMembershipId,
  identity,
  availableSummaries,
  onRevalidateAuthority,
  onOpenClients,
  onOpenProjects,
  overdueOpenIntent,
}: Props) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [panelOpen, setPanelOpen] = useState(false);
  const ownerScope = String(
    useRequestLifetime(
      identity,
      JSON.stringify([company.id, workspaceMembershipId]),
    ),
  );
  const latest = useScopedOperation(ownerScope);
  const overdueCard = useRef<HTMLButtonElement>(null);
  const panelHeading = useRef<HTMLHeadingElement>(null);
  const focusPanel = useRef(false);
  const consumedOverdueIntent = useRef<number | undefined>(undefined);

  // The latest read supersedes any earlier read still in flight.
  function read() {
    const requestSignal = latest.begin();
    if (!requestSignal) return;
    setLoad({ kind: 'loading' });
    void runLatestAuthenticatedRequest({
      signal: requestSignal,
      identity,
      execute: (api, signal) =>
        api.request('/operational-home', {
          companyContextId: company.id,
          signal,
        }),
      onResult: async (result, signal) => {
        if (result.status === 'unauthorized') {
          await identity.rejectSession();
          if (!signal.aborted) setLoad({ kind: 'denied' });
        } else if (result.status === 'forbidden') setLoad({ kind: 'denied' });
        else if (result.status !== 'ok') setLoad({ kind: 'error' });
        else {
          const view = readOperationalHome(result.value, {
            companyId: company.id,
            workspaceMembershipId,
          });
          if (
            view.summaries.some(({ kind }) => !availableSummaries[kind]) ||
            (view.attention !== undefined && !availableSummaries.overdue_tasks)
          ) {
            // A newly granted read must mount its destination before a card
            // can expose it. Changed authority remounts this region and reads
            // again; an unchanged or failed refresh exposes no stale links.
            await onRevalidateAuthority();
            if (!signal.aborted) setLoad({ kind: 'error' });
            return;
          }
          setLoad({ kind: 'ready', view });
        }
      },
      onError: () => setLoad({ kind: 'error' }),
    });
  }
  useEffect(() => {
    read();
  }, [ownerScope]);

  const overdueShown =
    load.kind === 'ready' &&
    load.view.summaries.some((summary) => summary.kind === 'overdue_tasks');
  // A read that no longer returns the overdue count closes its panel.
  const overdueWithdrawn = load.kind === 'ready' && !overdueShown;
  useEffect(() => {
    if (
      !overdueOpenIntent ||
      consumedOverdueIntent.current === overdueOpenIntent.requestId ||
      load.kind === 'loading'
    )
      return;
    consumedOverdueIntent.current = overdueOpenIntent.requestId;
    overdueOpenIntent.onConsumed();
    // A terminal refusal/error consumes the intent too; later refresh never
    // replays a destination that was not readable when this request completed.
    if (!overdueShown || !availableSummaries.overdue_tasks) return;
    focusPanel.current = true;
    setPanelOpen(true);
  }, [
    overdueOpenIntent,
    load.kind,
    overdueShown,
    availableSummaries.overdue_tasks,
  ]);
  useEffect(() => {
    if (overdueWithdrawn) setPanelOpen(false);
  }, [overdueWithdrawn]);
  // Focus moves into the panel only when the card opened it.
  useEffect(() => {
    if (!focusPanel.current || !panelOpen || !overdueShown) return;
    focusPanel.current = false;
    panelHeading.current?.focus();
  }, [panelOpen, overdueShown]);

  function open(kind: CompanySummaryKind) {
    switch (kind) {
      case 'active_clients':
        onOpenClients();
        return;
      case 'open_projects':
        onOpenProjects();
        return;
      case 'overdue_tasks':
        if (panelOpen) panelHeading.current?.focus();
        else {
          focusPanel.current = true;
          setPanelOpen(true);
        }
        return;
      default: {
        const exhaustive: never = kind;
        return exhaustive;
      }
    }
  }

  return {
    load,
    read,
    overdueShown,
    panelOpen,
    open,
    /** Closes the overdue panel; the renderer returns focus to its card. */
    closePanel: () => setPanelOpen(false),
    overdueCard,
    panelHeading,
  };
}

function CompanySummary(props: Props) {
  const {
    company,
    workspaceMembershipId,
    identity,
    availableSummaries,
    onOpenMyTasks,
    onOpenTask,
    onOpenOverdueTask,
  } = props;
  const copy = useOperationalHomeCopy();
  const { formatDate } = useInterfaceLocale();
  const titleId = useId();
  const {
    load,
    read,
    overdueShown,
    panelOpen,
    open,
    closePanel,
    overdueCard,
    panelHeading,
  } = useCompanySummary(props);

  if (
    load.kind === 'ready' &&
    load.view.summaries.length === 0 &&
    load.view.attention === undefined
  )
    return null;
  return (
    <section className="operational-home" aria-labelledby={titleId}>
      {load.kind === 'ready' && load.view.attention !== undefined && (
        <MyAttention
          attention={load.view.attention}
          identity={identity}
          workspaceMembershipId={workspaceMembershipId}
          company={company}
          today={load.view.today}
          onOpenTask={onOpenTask}
          onOpenMyTasks={onOpenMyTasks}
        />
      )}
      {overdueShown && availableSummaries.overdue_tasks && (
        <UpcomingDeadlines
          company={company}
          workspaceMembershipId={workspaceMembershipId}
          identity={identity}
          onOpenTask={onOpenTask}
        />
      )}
      <header className="operational-home-heading">
        <div>
          <h2 id={titleId}>{copy.title}</h2>
          {load.kind === 'ready' && (
            <p>
              {copy.note({
                company: company.displayName,
                today: formatDate(load.view.today),
              })}
            </p>
          )}
        </div>
        <button type="button" onClick={read}>
          {copy.refresh}
        </button>
      </header>
      <Body
        load={load}
        company={company}
        onRetry={read}
        onOpen={open}
        overdueCard={overdueCard}
      />
      {panelOpen && overdueShown && (
        <OverdueTasksPanel
          company={company}
          identity={identity}
          headingRef={panelHeading}
          onOpenTask={onOpenOverdueTask ?? onOpenTask}
          onClose={() => {
            closePanel();
            overdueCard.current?.focus();
          }}
        />
      )}
    </section>
  );
}

function Body({
  load,
  company,
  onRetry,
  onOpen,
  overdueCard,
}: {
  load: Load;
  company: OperationalHomeCompany;
  onRetry: () => void;
  onOpen: (kind: CompanySummaryKind) => void;
  overdueCard: RefObject<HTMLButtonElement | null>;
}) {
  const copy = useOperationalHomeCopy();
  const { formatDate } = useInterfaceLocale();
  switch (load.kind) {
    case 'loading':
      return (
        <p className="operational-home-state" aria-live="polite">
          {copy.loading}
        </p>
      );
    case 'denied':
      return <p className="operational-home-state">{copy.denied}</p>;
    case 'error':
      return (
        <div className="operational-home-state operational-home-state--alert">
          <p role="alert">{copy.error}</p>
          <button type="button" onClick={onRetry}>
            {copy.retry}
          </button>
        </div>
      );
    case 'ready':
      return (
        <ul className="operational-home-cards">
          {load.view.summaries.map((summary) => (
            <li key={summary.kind}>
              <SummaryCard
                summary={summary}
                context={{
                  company: company.displayName,
                  today: formatDate(load.view.today),
                }}
                onOpen={onOpen}
                cardRef={
                  summary.kind === 'overdue_tasks' ? overdueCard : undefined
                }
              />
            </li>
          ))}
        </ul>
      );
    default: {
      const exhaustive: never = load;
      return exhaustive;
    }
  }
}

function SummaryCard({
  summary,
  context,
  onOpen,
  cardRef,
}: {
  summary: CompanySummary;
  context: { company: string; today: string };
  onOpen: (kind: CompanySummaryKind) => void;
  cardRef: RefObject<HTMLButtonElement | null> | undefined;
}) {
  const copy = useOperationalHomeCopy();
  const { formatNumber } = useInterfaceLocale();
  const definitionId = useId();
  const entry = copy.summaries[summary.kind];
  const Icon = icons[summary.kind];
  const count = formatNumber(summary.count);
  return (
    <button
      ref={cardRef}
      type="button"
      className="operational-home-card"
      aria-label={copy.cardName({
        label: entry.label,
        count,
        destination: entry.destination,
      })}
      aria-describedby={definitionId}
      onClick={() => onOpen(summary.kind)}
    >
      <span className="operational-home-card-icon" aria-hidden="true">
        <Icon />
      </span>
      <span className="operational-home-card-text">
        <small>{entry.label}</small>
        <strong>{count}</strong>
        <span id={definitionId}>{entry.definition(context)}</span>
      </span>
    </button>
  );
}
