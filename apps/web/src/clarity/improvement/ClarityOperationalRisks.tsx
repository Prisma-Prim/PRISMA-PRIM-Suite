import { Plus, RotateCw, TriangleAlert } from 'lucide-react';
import { useRef, useState, type Ref } from 'react';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { useOperationalRiskCopy } from '../../operational-risk/operational-risk.copy';
import { factFields } from '../../operational-risk/operational-risk.editor';
import type {
  OperationalRiskEntry,
  OperationalRiskFacts,
  OperationalRiskJournalCorrection,
  OperationalRiskJournalOriginal,
} from '../../operational-risk/operational-risk.types';
import {
  useOperationalRiskOwner,
  type OperationalRiskOwner,
  type OperationalRiskWorkspaceProps,
} from '../../operational-risk/use-operational-risk-owner';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import { ClaritySidePanel } from '../components/ClaritySidePanel';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { ClarityPanelParts } from './ClarityPanelParts';
import { ClarityRiskEditor } from './ClarityRiskEditor';
import { ClarityRiskNotePicker } from './ClarityRiskNotePicker';
import { ClarityRiskStatement } from './ClarityRiskStatement';
import { RowChevron, RowChevronHead, openRowButton } from './ClarityRow';
import { useClarityImprovementCopy } from './clarity-improvement.copy';
import { useFactLabel } from './risk-fact-label';
import './clarity-improvement.css';

/**
 * Improvement › Operational risks in Clarity (#1545): the Company's register
 * as a table and one side panel per Risk with its current and original
 * facts, its log statements and the immutable history; recording, fact
 * corrections, log notes and statement corrections open in the same panel.
 * The Risk owner keeps every read, draft, frozen command, exact retry,
 * conflict review and access recovery.
 */
export function ClarityOperationalRisks(props: OperationalRiskWorkspaceProps) {
  const copy = useOperationalRiskCopy();
  const { formatDateTime } = useInterfaceLocale();
  const owner = useOperationalRiskOwner(props);
  const { list, selectedId, editor, pending, busy, denied, canRecord } = owner;
  if (!owner.companyId || !owner.canRead) return null;
  const panelOpen =
    selectedId !== undefined || editor !== undefined || pending !== undefined;
  return (
    <section
      id="operational-risks"
      tabIndex={-1}
      className="clarity-improvement"
      aria-label={copy('title')}
    >
      <p className="clarity-improvement-banner">{copy('limits')}</p>
      {denied ? (
        <ClarityErrorState title={copy('denied')} />
      ) : (
        <>
          {!canRecord && (
            <p className="clarity-improvement-quiet">{copy('readOnly')}</p>
          )}
          {!panelOpen && <CommandNotices owner={owner} />}
          <ClarityCard
            title={copy('list')}
            actions={
              <>
                <ClarityButton
                  disabled={busy}
                  onClick={() => {
                    void owner.reload();
                  }}
                >
                  <RotateCw aria-hidden="true" />
                  {copy('retryRead')}
                </ClarityButton>
                {canRecord && (
                  <ClarityButton
                    variant="primary"
                    disabled={busy}
                    onClick={owner.startRecord}
                  >
                    <Plus aria-hidden="true" />
                    {copy('newIntake')}
                  </ClarityButton>
                )}
              </>
            }
          >
            {list.kind === 'loading' ? (
              <ClarityLoadingState label={copy('loading')} />
            ) : list.kind === 'error' ? (
              <ClarityErrorState title={copy('loadError')} />
            ) : (
              <>
                {list.value.items.length === 0 ? (
                  <ClarityEmptyState title={copy('empty')} />
                ) : (
                  <div className="clarity-table-wrap">
                    <table className="clarity-table clarity-improvement-table">
                      <thead>
                        <tr>
                          <th scope="col">{copy('process')}</th>
                          <th scope="col">{copy('recordedAt')}</th>
                          <RowChevronHead />
                        </tr>
                      </thead>
                      <tbody>
                        {list.value.items.map((item) => (
                          <tr
                            key={item.id}
                            className="clarity-improvement-row"
                            onClick={openRowButton}
                          >
                            <td data-label={copy('process')}>
                              <button
                                type="button"
                                className="clarity-improvement-row-open"
                                aria-pressed={selectedId === item.id}
                                disabled={busy || editor !== undefined}
                                onClick={() => owner.selectRisk(item.id)}
                              >
                                {item.process}
                              </button>
                            </td>
                            <td data-label={copy('recordedAt')}>
                              {formatDateTime(item.createdAt)}
                            </td>
                            <RowChevron />
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {list.more === 'error' && (
                  <ClarityErrorState title={copy('loadError')} />
                )}
                {list.value.next_cursor && (
                  <div className="clarity-improvement-foot">
                    <ClarityButton
                      size="small"
                      disabled={busy || list.more === 'loading'}
                      onClick={owner.moreRisks}
                    >
                      {list.more === 'loading' ? copy('loading') : copy('more')}
                    </ClarityButton>
                  </div>
                )}
              </>
            )}
          </ClarityCard>
          {panelOpen && <RiskPanel owner={owner} />}
        </>
      )}
    </section>
  );
}

/** A command's outcome and its exact retry, where the person is looking. */
function CommandNotices({ owner }: Readonly<{ owner: OperationalRiskOwner }>) {
  const copy = useOperationalRiskCopy();
  const { notice, pending, editor } = owner;
  return (
    <>
      {/* An open editor states a refused draft beside its fields. */}
      {notice && !(notice === 'invalid' && editor) && (
        <p
          role={notice === 'recorded' ? 'status' : 'alert'}
          className={
            notice === 'recorded'
              ? 'clarity-improvement-notice'
              : 'clarity-improvement-notice clarity-improvement-notice--danger'
          }
        >
          {copy(notice)}
        </p>
      )}
      {pending && (
        <div
          role="status"
          className="clarity-improvement-notice clarity-improvement-notice--warning"
        >
          <p>
            {pending.kind === 'submitting'
              ? copy('loading')
              : copy('uncertain')}
          </p>
          {pending.kind === 'uncertain' && (
            <ClarityButton
              variant="primary"
              size="small"
              onClick={owner.retryCommand}
            >
              {copy(
                pending.command.kind === 'journal-correct'
                  ? 'retryCorrection'
                  : 'retryExact',
              )}
            </ClarityButton>
          )}
        </div>
      )}
    </>
  );
}

function RiskPanel({ owner }: Readonly<{ owner: OperationalRiskOwner }>) {
  const copy = useOperationalRiskCopy();
  const text = useClarityImprovementCopy();
  const { formatDateTime } = useInterfaceLocale();
  const {
    list,
    selectedId,
    detail,
    risk,
    editor,
    busy,
    notice,
    statement,
    confirmedJournal,
    knownRevision,
    canRecord,
  } = owner;
  const listed =
    list.kind === 'ready'
      ? list.value.items.find((item) => item.id === selectedId)
      : undefined;
  const title = risk
    ? risk.currentIntake.facts.process
    : editor?.kind === 'record'
      ? copy('newIntake')
      : (listed?.process ?? copy('title'));
  const historical = risk !== undefined && risk.revision < knownRevision;
  const factsHeading = useRef<HTMLHeadingElement>(null);
  const historyHeading = useRef<HTMLHeadingElement>(null);
  const [activePart, setActivePart] = useState<'facts' | 'log' | 'history'>(
    'facts',
  );
  return (
    <ClaritySidePanel
      title={title}
      description={
        risk
          ? `${copy('revision')} ${risk.revision} · ${formatDateTime(risk.createdAt)}`
          : undefined
      }
      icon={<TriangleAlert />}
      dismissible={!busy}
      onClose={owner.close}
    >
      <div className="clarity-improvement-panel">
        {(selectedId !== undefined || owner.conflict) && (
          <div className="clarity-improvement-toolbar">
            {risk && (
              <ClarityPanelParts
                parts={[
                  {
                    label: text('factsPart'),
                    heading: factsHeading,
                    selected: activePart === 'facts',
                    onSelect: () => setActivePart('facts'),
                  },
                  {
                    label: text('logPart'),
                    heading: historyHeading,
                    selected: activePart === 'log',
                    onSelect: () => setActivePart('log'),
                  },
                  {
                    label: text('historyPart'),
                    heading: historyHeading,
                    selected: activePart === 'history',
                    onSelect: () => setActivePart('history'),
                  },
                ]}
              />
            )}
            <ClarityButton
              size="small"
              disabled={busy}
              onClick={() => {
                void owner.reload();
              }}
            >
              <RotateCw aria-hidden="true" />
              {copy('retryRead')}
            </ClarityButton>
          </div>
        )}
        <CommandNotices owner={owner} />
        {editor && (
          <ClarityRiskEditor
            editor={editor}
            companyName={owner.companyName}
            busy={busy}
            status={
              notice === 'invalid'
                ? 'invalid'
                : owner.conflict
                  ? owner.reviewed
                    ? 'reviewed'
                    : 'conflict'
                  : 'editable'
            }
            onChange={owner.changeEditor}
            onSubmit={owner.submit}
            onContinue={owner.continueReviewed}
            onCancel={owner.cancelEditor}
          />
        )}
        {statement.kind === 'ready' && (
          <ClarityRiskStatement
            value={statement.value}
            revision={Math.max(knownRevision, risk?.revision ?? 0)}
            canCorrect={canRecord && !editor && notice !== 'savedRefreshError'}
            disabled={busy}
            editing={editor !== undefined}
            onCorrect={() => {
              void owner.startJournalCorrection();
            }}
          />
        )}
        {(statement.kind === 'loading' ||
          statement.kind === 'error' ||
          statement.kind === 'unavailable') && (
          <section
            aria-label={copy('currentStatement')}
            className="clarity-improvement-section"
          >
            {statement.kind === 'loading' ? (
              <ClarityLoadingState label={copy('loading')} />
            ) : (
              <ClarityErrorState
                title={copy(
                  statement.kind === 'unavailable'
                    ? 'journalUnavailable'
                    : 'loadError',
                )}
                action={
                  <ClarityButton
                    size="small"
                    disabled={busy}
                    onClick={owner.retryStatement}
                  >
                    {copy('retryRead')}
                  </ClarityButton>
                }
              />
            )}
          </section>
        )}
        {confirmedJournal && notice === 'savedRefreshError' && (
          <section
            aria-label={copy('savedCorrection')}
            className="clarity-improvement-section"
          >
            <h3>{copy('savedCorrection')}</h3>
            <p className="clarity-improvement-literal">
              {confirmedJournal.narrative}
            </p>
            <p className="clarity-improvement-literal">
              {copy('reason')}: {confirmedJournal.reason}
            </p>
          </section>
        )}
        {selectedId !== undefined &&
          (detail.kind === 'loading' ? (
            <ClarityLoadingState label={copy('loading')} />
          ) : !risk ? (
            <ClarityErrorState title={copy('loadError')} />
          ) : (
            <>
              {historical && (
                <p role="status" className="clarity-improvement-notice">
                  {copy('historicalStatement')}
                </p>
              )}
              <div className="clarity-improvement-status">
                <ClarityBadge>{copy('notAssessed')}</ClarityBadge>
                <p>{copy('notResponsible')}</p>
              </div>
              <section
                aria-label={copy('current')}
                className="clarity-improvement-section"
              >
                <h3 ref={factsHeading} tabIndex={-1}>
                  {copy('current')}
                </h3>
                <RiskFacts facts={risk.currentIntake.facts} />
                {risk.currentIntake.kind === 'intake-corrected' && (
                  <p className="clarity-improvement-literal">
                    <strong>{copy('reason')}: </strong>
                    {risk.currentIntake.reason}
                  </p>
                )}
                {canRecord && !editor && (
                  <div className="clarity-improvement-actions">
                    <ClarityButton
                      disabled={busy || historical}
                      onClick={() => owner.startCorrection(risk)}
                    >
                      {copy('correct')}
                    </ClarityButton>
                    <ClarityButton
                      variant="primary"
                      disabled={busy || historical}
                      onClick={() => owner.startJournalNote(risk)}
                    >
                      <Plus aria-hidden="true" />
                      {text('addNote')}
                    </ClarityButton>
                  </div>
                )}
              </section>
              <details className="clarity-improvement-details">
                <summary>{copy('original')}</summary>
                <RiskFacts facts={risk.originalIntake.facts} />
              </details>
              <RiskHistory
                owner={owner}
                showLog={activePart === 'log'}
                canPickNote={
                  canRecord &&
                  !editor &&
                  !historical &&
                  notice !== 'savedRefreshError'
                }
                headingRef={historyHeading}
              />
            </>
          ))}
      </div>
    </ClaritySidePanel>
  );
}

/** The seven intake facts, absent optional ones stated as such. */
function RiskFacts({ facts }: Readonly<{ facts: OperationalRiskFacts }>) {
  const copy = useOperationalRiskCopy();
  const label = useFactLabel();
  const { formatDate } = useInterfaceLocale();
  // Existing measures read before the planned one; every other field keeps
  // its editor position, so no fact can drop out of the display.
  const displayedFactFields = factFields
    .filter((name) => name !== 'plannedMeasure')
    .flatMap((name) =>
      name === 'existingMeasures' ? [name, 'plannedMeasure' as const] : [name],
    );
  return (
    <dl className="clarity-improvement-facts">
      {displayedFactFields.map((name) => {
        const value = facts[name];
        return (
          <div key={name}>
            <dt>{label(name)}</dt>
            <dd className="clarity-improvement-literal">
              {value === null
                ? copy(
                    name === 'existingMeasures' || name === 'sourceDescription'
                      ? 'notRecorded'
                      : 'unknown',
                  )
                : name === 'plannedDate'
                  ? formatDate(`${value}T00:00:00.000Z`)
                  : value}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

type JournalEntry =
  OperationalRiskJournalOriginal | OperationalRiskJournalCorrection;

function isJournalEntry(entry: OperationalRiskEntry): entry is JournalEntry {
  return entry.kind !== 'intake-recorded' && entry.kind !== 'intake-corrected';
}

function journalRoot(entry: JournalEntry) {
  return entry.kind === 'journal-corrected' ? entry.originalEntryId : entry.id;
}

function RiskHistory({
  owner,
  showLog,
  canPickNote,
  headingRef,
}: Readonly<{
  owner: OperationalRiskOwner;
  showLog: boolean;
  canPickNote: boolean;
  headingRef: Ref<HTMLHeadingElement>;
}>) {
  const copy = useOperationalRiskCopy();
  const text = useClarityImprovementCopy();
  const { history, busy, editor, statement } = owner;
  const [picking, setPicking] = useState(false);
  const label = showLog ? text('riskLog') : copy('history');
  const allEntries = history.kind === 'ready' ? history.value.items : [];
  const journalEntries = showLog
    ? allEntries.filter(isJournalEntry)
    : undefined;
  const displayedEntries = journalEntries ?? allEntries;
  const choices = new Map<string, string>();
  if (journalEntries && canPickNote) {
    for (const entry of journalEntries) {
      const root = journalRoot(entry);
      if (choices.has(root)) continue;
      choices.set(
        root,
        `${copy(entry.kind)} · ${copy('revision')} ${entry.revision} · ${entry.narrative.slice(0, 120)}`,
      );
    }
  }
  const currentEntryId =
    statement.kind === 'ready' ? statement.value.currentEntry.id : undefined;
  return (
    <section aria-label={label} className="clarity-improvement-section">
      <h3 ref={headingRef} tabIndex={-1}>
        {label}
      </h3>
      {history.kind === 'loading' ? (
        <ClarityLoadingState label={copy('loading')} />
      ) : history.kind === 'error' ? (
        <ClarityErrorState title={copy('loadError')} />
      ) : (
        <>
          {displayedEntries.length > 0 ? (
            <ol className="clarity-improvement-timeline">
              {displayedEntries.map((entry) => (
                <HistoryEntry
                  key={entry.id}
                  entry={entry}
                  current={currentEntryId === entry.id}
                  disabled={busy || editor !== undefined}
                  onView={owner.viewStatement}
                />
              ))}
            </ol>
          ) : (
            showLog && (
              <p className="clarity-improvement-quiet">{text('emptyLog')}</p>
            )
          )}
          {choices.size > 0 && (
            <div>
              <ClarityButton
                size="small"
                disabled={busy}
                onClick={() => setPicking(true)}
              >
                {text('pickNote')}
              </ClarityButton>
              {picking && (
                <ClarityRiskNotePicker
                  choices={choices}
                  onClose={() => setPicking(false)}
                  onView={(root) => {
                    setPicking(false);
                    owner.viewStatement(root);
                  }}
                />
              )}
            </div>
          )}
          {history.more === 'error' && (
            <ClarityErrorState title={copy('loadError')} />
          )}
          {history.value.next_cursor && (
            <ClarityButton
              size="small"
              disabled={busy || history.more === 'loading'}
              onClick={() => {
                void owner.loadOlder();
              }}
            >
              {copy(history.more === 'loading' ? 'loading' : 'more')}
            </ClarityButton>
          )}
        </>
      )}
    </section>
  );
}

function HistoryEntry({
  entry,
  current,
  disabled,
  onView,
}: Readonly<{
  entry: OperationalRiskEntry;
  current: boolean;
  disabled: boolean;
  onView: (root: string) => void;
}>) {
  const copy = useOperationalRiskCopy();
  const label = useFactLabel();
  const { formatDate, formatDateTime } = useInterfaceLocale();
  return (
    <li>
      <div className="clarity-improvement-entry-head">
        <strong>{copy(entry.kind)}</strong>
        <span>
          {copy('revision')} {entry.revision}
        </span>
      </div>
      <p className="clarity-improvement-meta">
        {copy('author')}: <strong>{entry.actor.displayName}</strong> ·{' '}
        {formatDateTime(entry.recordedAt)}
      </p>
      {!isJournalEntry(entry) ? (
        <>
          <RiskFacts facts={entry.facts} />
          {entry.kind === 'intake-corrected' && (
            <>
              <p className="clarity-improvement-literal">
                {copy('reason')}: {entry.reason}
              </p>
              <p className="clarity-improvement-meta">
                {copy('predecessor')}: <code>{entry.predecessorId}</code>
              </p>
            </>
          )}
        </>
      ) : (
        <>
          <p className="clarity-improvement-literal">{entry.narrative}</p>
          <p className="clarity-improvement-meta">
            {label('occurredOn')}:{' '}
            {entry.occurredOn === null
              ? copy('unknown')
              : formatDate(`${entry.occurredOn}T00:00:00.000Z`)}
          </p>
          {entry.kind === 'journal-corrected' && (
            <>
              <p className="clarity-improvement-literal">
                {copy('reason')}: {entry.reason}
              </p>
              <p className="clarity-improvement-meta">
                {copy('journalPredecessor')}: <code>{entry.predecessorId}</code>
              </p>
              <p className="clarity-improvement-meta">
                {copy(current ? 'currentStatement' : 'historicalStatement')}
              </p>
            </>
          )}
          <div>
            <ClarityButton
              size="small"
              disabled={disabled}
              onClick={() => onView(journalRoot(entry))}
            >
              {copy('viewStatement')}
            </ClarityButton>
          </div>
        </>
      )}
    </li>
  );
}
