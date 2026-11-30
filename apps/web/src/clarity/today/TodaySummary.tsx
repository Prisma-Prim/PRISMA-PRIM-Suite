import { RefreshCw } from 'lucide-react';
import { useId, type ReactNode, type RefObject } from 'react';
import { useInterfaceLocale } from '../../localization/interface-locale';
import type { OperationalHomeLoad } from '../../operational-home/OperationalHome';
import type {
  CompanySummary,
  CompanySummaryKind,
} from '../../operational-home/operational-home-response';
import { useOperationalHomeCopy } from '../../operational-home/operational-home-localized.copy';
import { ClarityButton } from '../components/ClarityButton';
import {
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';

/**
 * The Company summary (#1532, EX-003) of the one Company summary owner:
 * active Clients, open Projects and overdue Tasks with their counting date
 * and Refresh. Each counter opens its destination; overdue Tasks open their
 * full list. A failed or refused read never shows zeros.
 */
export function TodaySummary({
  company,
  load,
  onRefresh,
  onOpen,
  overdueCard,
  companies,
}: Readonly<{
  company: { id: string; displayName: string };
  load: OperationalHomeLoad;
  onRefresh: () => void;
  onOpen: (kind: CompanySummaryKind) => void;
  overdueCard: RefObject<HTMLButtonElement | null>;
  companies?: ReactNode;
}>) {
  const copy = useOperationalHomeCopy();
  const { formatDate } = useInterfaceLocale();
  const titleId = useId();
  const isEmpty = load.kind === 'ready' && load.view.summaries.length === 0;
  if (isEmpty && !companies) return null;
  return (
    <section
      className="clarity-today-card clarity-today-summary clarity-today-companies"
      aria-labelledby={isEmpty ? undefined : titleId}
    >
      <div className="clarity-today-summary-head">
        {!isEmpty && (
          <div className="clarity-today-card-head">
            <h2 id={titleId} className="clarity-today-card-title">
              {copy.title}
            </h2>
            <ClarityButton
              size="small"
              variant="quiet"
              aria-label={copy.refresh}
              onClick={onRefresh}
            >
              <RefreshCw aria-hidden="true" />
            </ClarityButton>
          </div>
        )}
        {companies}
      </div>
      {load.kind === 'ready' && !isEmpty && (
        <p className="clarity-today-card-note">
          {copy.note({
            company: company.displayName,
            today: formatDate(load.view.today),
          })}
        </p>
      )}
      {load.kind === 'loading' && <ClarityLoadingState label={copy.loading} />}
      {load.kind === 'denied' && (
        <p className="clarity-today-card-note">{copy.denied}</p>
      )}
      {load.kind === 'error' && (
        <ClarityErrorState
          title={copy.error}
          action={
            <ClarityButton size="small" onClick={onRefresh}>
              {copy.retry}
            </ClarityButton>
          }
        />
      )}
      {load.kind === 'ready' && !isEmpty && (
        <ul className="clarity-today-counters">
          {load.view.summaries.map((summary) => (
            <li key={summary.kind}>
              <Counter
                summary={summary}
                definition={copy.summaries[summary.kind].definition({
                  company: company.displayName,
                  today: formatDate(load.view.today),
                })}
                onOpen={onOpen}
                counterRef={
                  summary.kind === 'overdue_tasks' ? overdueCard : undefined
                }
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Counter({
  summary,
  definition,
  onOpen,
  counterRef,
}: Readonly<{
  summary: CompanySummary;
  definition: string;
  onOpen: (kind: CompanySummaryKind) => void;
  counterRef: RefObject<HTMLButtonElement | null> | undefined;
}>) {
  const copy = useOperationalHomeCopy();
  const { formatNumber } = useInterfaceLocale();
  const entry = copy.summaries[summary.kind];
  const count = formatNumber(summary.count);
  const definitionId = useId();
  return (
    <button
      ref={counterRef}
      type="button"
      className="clarity-today-counter"
      aria-label={copy.cardName({
        label: entry.label,
        count,
        destination: entry.destination,
      })}
      aria-describedby={definitionId}
      onClick={() => onOpen(summary.kind)}
    >
      <span>{entry.label}</span>
      <strong>{count}</strong>
      <span id={definitionId} className="clarity-visually-hidden">
        {definition}
      </span>
    </button>
  );
}
