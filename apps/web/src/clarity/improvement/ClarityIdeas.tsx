import { Lightbulb, Plus, RotateCw } from 'lucide-react';
import { useId, useRef, useState, type ReactNode, type Ref } from 'react';
import type { History, Idea } from '../../ideas/ideas-contract';
import { useIdeasCopy } from '../../ideas/ideas.copy';
import {
  ideaExcerpt,
  useIdeasLifetime,
  useIdeasRegistry,
  type IdeasRegistry,
  type IdeasWorkspaceProps,
} from '../../ideas/use-ideas-registry';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { ClarityBadge, type ClarityTone } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import { ClarityField } from '../components/ClarityField';
import { ClaritySidePanel } from '../components/ClaritySidePanel';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { useClarityComponentCopy } from '../components/clarity-components.copy';
import { ClarityPageActions } from '../components/ClarityPageActions';
import { ClarityPanelSections } from '../components/ClarityPanelSections';
import { RowChevron, RowChevronHead, openRowButton } from './ClarityRow';
import { useClarityImprovementCopy } from './clarity-improvement.copy';
import './clarity-improvement.css';

const dispositionTone = {
  new: 'info',
  deferred: 'neutral',
  rejected: 'danger',
} as const satisfies Record<Idea['disposition'], ClarityTone>;

/**
 * Improvement › Ideas in Clarity (#1545): the Company's Ideas as a table, a
 * side panel to propose one, and one side panel per Idea with its original
 * submission, its decision and the decision history. The Ideas owner keeps
 * every read, draft, command, exact retry and access recovery.
 */
export function ClarityIdeas(props: IdeasWorkspaceProps) {
  const lifetime = useIdeasLifetime(props);
  if (lifetime === undefined) return null;
  return <ClarityIdeasRegistry key={lifetime} {...props} />;
}

function ClarityIdeasRegistry(props: IdeasWorkspaceProps) {
  const copy = useIdeasCopy();
  const text = useClarityImprovementCopy();
  const { formatNumber } = useInterfaceLocale();
  const registry = useIdeasRegistry(props);
  const { authority, page, selectedId, busy, save, reviewSave } = registry;
  // The proposal panel is a view of the owner's draft: closing it keeps the
  // draft, as the current interface keeps it beside the list.
  const [proposing, setProposing] = useState(false);
  const recordNotices = <RecordNotices registry={registry} />;
  // A confirmed recording is stated beside the Idea it recorded, until that
  // Idea's own decision has an outcome; another open Idea does not show it.
  const recordedHere =
    save.status !== 'saved' ||
    (save.ideaId === selectedId && reviewSave.status === 'idle');
  return (
    <section
      ref={registry.workspace}
      id="ideas"
      tabIndex={-1}
      className="clarity-improvement"
      aria-label={copy('label')}
    >
      {authority.record && (
        <ClarityPageActions>
          <ClarityButton variant="primary" onClick={() => setProposing(true)}>
            <Plus aria-hidden="true" />
            {text('proposeIdea')}
          </ClarityButton>
        </ClarityPageActions>
      )}
      {!selectedId && !proposing && recordNotices}
      <ClarityCard
        title={text('ideasHeading')}
        actions={
          <ClarityButton disabled={busy} onClick={registry.refresh}>
            <RotateCw aria-hidden="true" />
            {copy('refresh')}
          </ClarityButton>
        }
      >
        {page.status === 'loading' && (
          <ClarityLoadingState label={copy('loading')} />
        )}
        {(page.status === 'error' ||
          page.status === 'denied' ||
          page.status === 'unavailable') && (
          <ClarityErrorState title={copy(page.status)} />
        )}
        {page.status === 'ready' && (
          <>
            {page.value.ideas.length === 0 ? (
              <ClarityEmptyState title={copy('empty')} />
            ) : (
              <IdeasTable registry={registry} ideas={page.value.ideas} />
            )}
            <div className="clarity-improvement-foot">
              <p>
                {copy('label')}: {formatNumber(page.value.total)}
              </p>
              {page.value.nextCursor && (
                <ClarityButton
                  size="small"
                  disabled={busy}
                  onClick={registry.nextPage}
                >
                  {copy('next')}
                </ClarityButton>
              )}
            </div>
          </>
        )}
      </ClarityCard>
      {selectedId ? (
        <IdeaPanel
          registry={registry}
          notices={recordedHere && recordNotices}
          onClose={() => {
            setProposing(false);
            registry.close();
          }}
        />
      ) : (
        proposing &&
        authority.record && (
          <ProposalPanel
            registry={registry}
            notices={recordNotices}
            onClose={() => setProposing(false)}
          />
        )
      )}
    </section>
  );
}

function IdeasTable({
  registry,
  ideas,
}: Readonly<{ registry: IdeasRegistry; ideas: readonly Idea[] }>) {
  const copy = useIdeasCopy();
  const text = useClarityImprovementCopy();
  return (
    <div className="clarity-table-wrap">
      <table className="clarity-table clarity-improvement-table clarity-improvement-ideas-table">
        <thead>
          <tr>
            <th scope="col">{text('ideaColumn')}</th>
            <th scope="col">{copy('origin')}</th>
            <th scope="col">{copy('kind')}</th>
            <RowChevronHead />
          </tr>
        </thead>
        <tbody>
          {ideas.map((idea) => (
            <tr
              key={idea.id}
              className="clarity-improvement-row"
              onClick={openRowButton}
            >
              <td data-label={text('ideaColumn')}>
                <button
                  type="button"
                  className="clarity-improvement-row-open"
                  disabled={registry.busy}
                  onClick={(event) =>
                    registry.openFromRow(idea.id, event.currentTarget)
                  }
                >
                  {ideaExcerpt(idea.description)}
                </button>
              </td>
              <td
                data-label={copy('origin')}
                className="clarity-improvement-literal"
              >
                {idea.origin}
              </td>
              <td data-label={copy('kind')}>
                <ClarityBadge tone={dispositionTone[idea.disposition]}>
                  {copy(idea.disposition)}
                </ClarityBadge>
              </td>
              <RowChevron />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The outcome of a recording, where the person is looking: one place only. */
function RecordNotices({ registry }: Readonly<{ registry: IdeasRegistry }>) {
  const copy = useIdeasCopy();
  const { save, busy } = registry;
  if (save.status === 'saved')
    return (
      <p role="status" className="clarity-improvement-notice">
        {copy('saveConfirmed')}
      </p>
    );
  if (save.status === 'uncertain')
    return (
      <div
        role="alert"
        className="clarity-improvement-notice clarity-improvement-notice--warning"
      >
        <p>{copy('uncertain')}</p>
        <ClarityButton
          variant="primary"
          size="small"
          disabled={busy}
          onClick={registry.retryRecord}
        >
          {copy('retry')}
        </ClarityButton>
      </div>
    );
  if (
    save.status === 'validation' ||
    save.status === 'denied' ||
    save.status === 'conflict'
  )
    return (
      <p
        id="clarity-idea-validation"
        role="alert"
        className="clarity-improvement-notice clarity-improvement-notice--danger"
      >
        {copy(save.status)}
      </p>
    );
  return null;
}

function ProposalPanel({
  registry,
  notices,
  onClose,
}: Readonly<{
  registry: IdeasRegistry;
  notices: ReactNode;
  onClose: () => void;
}>) {
  const copy = useIdeasCopy();
  const text = useClarityImprovementCopy();
  const components = useClarityComponentCopy();
  const { save, busy } = registry;
  const invalid = save.status === 'validation';
  const describedBy = (control: string | undefined) =>
    [control, invalid ? 'clarity-idea-validation' : undefined]
      .filter(Boolean)
      .join(' ') || undefined;
  return (
    <ClaritySidePanel
      title={text('proposeIdea')}
      icon={<Lightbulb />}
      dismissible={!busy}
      onClose={onClose}
    >
      <div className="clarity-improvement-panel">
        {notices}
        <form
          className="clarity-improvement-form"
          onSubmit={registry.record}
          noValidate
        >
          <ClarityField label={copy('description')}>
            {(control) => (
              <textarea
                {...control}
                className="clarity-input"
                rows={5}
                required
                value={registry.description}
                disabled={busy}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy(control['aria-describedby'])}
                onChange={(event) =>
                  registry.changeDescription(event.target.value)
                }
              />
            )}
          </ClarityField>
          <ClarityField label={copy('origin')}>
            {(control) => (
              <textarea
                {...control}
                className="clarity-input"
                rows={2}
                required
                value={registry.origin}
                disabled={busy}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy(control['aria-describedby'])}
                onChange={(event) => registry.changeOrigin(event.target.value)}
              />
            )}
          </ClarityField>
          <div className="clarity-improvement-actions">
            <ClarityButton disabled={busy} onClick={onClose}>
              {components.cancel}
            </ClarityButton>
            <ClarityButton type="submit" variant="primary" disabled={busy}>
              {copy(save.status === 'saving' ? 'recording' : 'record')}
            </ClarityButton>
          </div>
        </form>
      </div>
    </ClaritySidePanel>
  );
}

function IdeaPanel({
  registry,
  notices,
  onClose,
}: Readonly<{
  registry: IdeasRegistry;
  notices: ReactNode;
  onClose: () => void;
}>) {
  const copy = useIdeasCopy();
  const text = useClarityImprovementCopy();
  const { formatNumber } = useInterfaceLocale();
  const { detail, page, selectedId, busy } = registry;
  const historyHeading = useRef<HTMLHeadingElement>(null);
  const ready = detail?.status === 'ready' ? detail.value : undefined;
  const listed =
    page.status === 'ready'
      ? page.value.ideas.find((idea) => idea.id === selectedId)
      : undefined;
  const shown = ready?.idea ?? listed;
  const title = shown ? ideaExcerpt(shown.description) : copy('label');
  return (
    <ClaritySidePanel
      title={title}
      description={shown ? `${copy('origin')}: ${shown.origin}` : undefined}
      icon={<Lightbulb />}
      navigation={
        ready && (
          <ClarityPanelSections
            key={selectedId}
            label={text('panelParts')}
            sections={[
              {
                id: 'decision',
                label: text('decisionPart'),
                target: registry.heading,
              },
              {
                id: 'history',
                label: text('historyPart'),
                target: historyHeading,
              },
            ]}
          />
        )
      }
      dismissible={!busy}
      onClose={onClose}
    >
      <div className="clarity-improvement-panel">
        <div className="clarity-improvement-toolbar">
          <ClarityButton
            size="small"
            disabled={busy}
            onClick={registry.reloadIdea}
          >
            <RotateCw aria-hidden="true" />
            {copy('reload')}
          </ClarityButton>
        </div>
        <ReviewNotices registry={registry} />
        {ready ? (
          <article
            aria-label={copy('original')}
            className="clarity-improvement-record"
          >
            <h3 ref={registry.heading} tabIndex={-1}>
              {text('currentDecision')}
            </h3>
            <p className="clarity-improvement-meta">
              <ClarityBadge tone={dispositionTone[ready.idea.disposition]}>
                {copy(ready.idea.disposition)}
              </ClarityBadge>{' '}
              · {copy('revision')} {formatNumber(ready.idea.revision)}
            </p>
            {notices}
            {ready.idea.description.trim() !== title && (
              <p className="clarity-improvement-literal clarity-improvement-lead">
                {ready.idea.description}
              </p>
            )}
            {registry.authority.review && <DecisionForm registry={registry} />}
            <DecisionHistory
              registry={registry}
              history={ready.history}
              idea={ready.idea}
              headingRef={historyHeading}
            />
          </article>
        ) : (
          <>
            {notices}
            {detail?.status === 'loading' && (
              <ClarityLoadingState label={copy('loading')} />
            )}
            {(detail?.status === 'error' ||
              detail?.status === 'denied' ||
              detail?.status === 'unavailable') && (
              <ClarityErrorState title={copy(detail.status)} />
            )}
          </>
        )}
      </div>
    </ClaritySidePanel>
  );
}

/** The panel's one review outcome notice, which the reason field cites. */
const reviewNoticeId = 'clarity-idea-review-notice';

/**
 * A decision's outcome, stated at the top of the Idea's panel: it stays
 * visible while the Idea reloads after a confirmed decision and when that
 * reload fails, so a committed decision never looks lost.
 */
function ReviewNotices({ registry }: Readonly<{ registry: IdeasRegistry }>) {
  const copy = useIdeasCopy();
  const { reviewSave, busy } = registry;
  if (reviewSave.status === 'saved')
    return (
      <p role="status" className="clarity-improvement-notice">
        {copy('saveConfirmed')}
      </p>
    );
  if (reviewSave.status === 'uncertain')
    return (
      <div
        role="alert"
        className="clarity-improvement-notice clarity-improvement-notice--warning"
      >
        <p>{copy('uncertain')}</p>
        <ClarityButton
          variant="primary"
          size="small"
          disabled={busy}
          onClick={registry.retryReview}
        >
          {copy('retry')}
        </ClarityButton>
      </div>
    );
  if (
    reviewSave.status === 'stale' ||
    reviewSave.status === 'conflict' ||
    reviewSave.status === 'validation' ||
    reviewSave.status === 'denied'
  )
    return (
      <p
        id={reviewNoticeId}
        role="alert"
        className="clarity-improvement-notice clarity-improvement-notice--danger"
      >
        {copy(reviewSave.status)}
      </p>
    );
  return null;
}

function DecisionForm({ registry }: Readonly<{ registry: IdeasRegistry }>) {
  const copy = useIdeasCopy();
  const text = useClarityImprovementCopy();
  const id = useId();
  const { reviewSave, kind, busy, reviewLocked } = registry;
  const locked = busy || reviewLocked;
  const invalid = reviewSave.status === 'validation';
  const noticeId = reviewNoticeId;
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="clarity-improvement-section"
    >
      <h3 id={`${id}-title`}>{text('decideHeading')}</h3>
      <form
        className="clarity-improvement-form"
        onSubmit={registry.review}
        noValidate
      >
        <p className="clarity-field-hint">{copy('reviewHelp')}</p>
        <fieldset className="clarity-improvement-choice" disabled={locked}>
          <legend>{copy('kind')}</legend>
          {(
            [
              ['deferred', text('postpone')],
              ['rejected', text('reject')],
            ] as const
          ).map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name={`${id}-kind`}
                value={value}
                checked={kind === value}
                onChange={() => registry.changeKind(value)}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        <ClarityField label={copy('reason')}>
          {(control) => (
            <textarea
              {...control}
              className="clarity-input"
              rows={3}
              required
              value={registry.reason}
              disabled={locked}
              aria-invalid={invalid || undefined}
              aria-describedby={
                [control['aria-describedby'], invalid ? noticeId : undefined]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              onChange={(event) => registry.changeReason(event.target.value)}
            />
          )}
        </ClarityField>
        {kind === 'deferred' && (
          <ClarityField label={copy('date')} hint={copy('dateHelp')}>
            {(control) => (
              <input
                {...control}
                type="date"
                className="clarity-input clarity-improvement-date"
                value={registry.date}
                disabled={locked}
                onChange={(event) => registry.changeDate(event.target.value)}
              />
            )}
          </ClarityField>
        )}
        <div className="clarity-improvement-actions">
          <ClarityButton
            type="submit"
            variant={kind === 'rejected' ? 'danger' : 'primary'}
            disabled={locked}
          >
            {copy(reviewSave.status === 'saving' ? 'recording' : 'review')}
          </ClarityButton>
        </div>
      </form>
    </section>
  );
}

function DecisionHistory({
  registry,
  history,
  idea,
  headingRef,
}: Readonly<{
  registry: IdeasRegistry;
  history: History;
  idea: Idea;
  headingRef: Ref<HTMLHeadingElement>;
}>) {
  const copy = useIdeasCopy();
  const text = useClarityImprovementCopy();
  const { formatDate, formatDateTime } = useInterfaceLocale();
  return (
    <section
      aria-label={copy('history')}
      className="clarity-improvement-section"
    >
      <h3 ref={headingRef} tabIndex={-1}>
        {copy('history')}
      </h3>
      {history.entries.length === 0 && (
        <p className="clarity-improvement-quiet">{copy('historyEmpty')}</p>
      )}
      <ol className="clarity-improvement-timeline">
        {history.entries.map((entry) => (
          <li key={entry.id}>
            <strong>{copy(entry.kind)}</strong>
            <p className="clarity-improvement-literal">{entry.reason}</p>
            <p className="clarity-improvement-meta">
              {entry.recordedBy.displayName} ·{' '}
              {formatDateTime(entry.recordedAt)}
            </p>
            {entry.reconsiderationDate && (
              <p className="clarity-improvement-meta">
                {text('reviewDate')}: {formatDate(entry.reconsiderationDate)}
              </p>
            )}
          </li>
        ))}
        <li>
          <strong>{text('ideaSubmitted')}</strong>
          <p className="clarity-improvement-meta">
            {copy('submittedBy')}: {idea.submittedBy.displayName}
          </p>
          <p className="clarity-improvement-meta">
            {copy('submittedAt')}: {formatDateTime(idea.submittedAt)}
          </p>
        </li>
      </ol>
      {history.nextCursor && (
        <ClarityButton
          size="small"
          disabled={registry.busy}
          onClick={(event) => registry.moreHistory(event.currentTarget)}
        >
          {copy('moreHistory')}
        </ClarityButton>
      )}
    </section>
  );
}
