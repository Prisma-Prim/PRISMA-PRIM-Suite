import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, FileSearch } from 'lucide-react';
import type {
  citation,
  detail,
} from '../../dossier-analysis/analysis-response';
import {
  useAnalysisCopy,
  useAnalysisTerms,
} from '../../dossier-analysis/analysis-copy';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { ClarteBadge, type ClarteTone } from '../components/ClarteBadge';
import { ClarteButton } from '../components/ClarteButton';
import { ClarteEmptyState } from '../components/ClarteState';
import { useVerificationCopy } from './verification.copy';

type Run = ReturnType<typeof detail>;
type Suggestion = Run['suggestions'][number];
type ProposalKind = 'verbatim' | 'inferred' | 'missing' | 'contradictory';
export type ProposalDecision =
  | { decision: 'confirm' | 'reject' }
  | { decision: 'correct'; replacementValue: string };

const tones = {
  verbatim: 'info',
  inferred: 'warning',
  missing: 'neutral',
  contradictory: 'danger',
  confirmed: 'success',
  rejected: 'neutral',
  corrected: 'success',
} satisfies Record<string, ClarteTone>;

function proposalKind(run: Run, suggestion: Suggestion): ProposalKind {
  const { field, value, citations } = suggestion.proposal;
  if (!value.trim() || citations.length === 0) return 'missing';
  const comparisons = run.comparisons.filter((entry) => entry.field === field);
  if (
    comparisons.some((entry) => entry.outcome === 'conflict') ||
    run.suggestions.some(
      (entry) =>
        entry.proposal.field === field && entry.proposal.value !== value,
    )
  )
    return 'contradictory';
  // The service supplies citations, not a confidence label. Only exact text
  // match across all citations on a complete comparison can enter a group.
  return !run.coverage.truncatedCandidates &&
    !run.coverage.truncatedComparisons &&
    comparisons.every((entry) => entry.outcome === 'match') &&
    citations.every((entry) => entry.quote === value)
    ? 'verbatim'
    : 'inferred';
}

function reviewStatus(decision: ProposalDecision['decision']) {
  switch (decision) {
    case 'confirm':
      return 'confirmed';
    case 'correct':
      return 'corrected';
    case 'reject':
      return 'rejected';
  }
}

export function ClarteProposalReview({
  run,
  disabled,
  canReview,
  renderCitation,
  onReview,
}: Readonly<{
  run: Run;
  disabled: boolean;
  canReview: boolean;
  renderCitation: (item: ReturnType<typeof citation>) => ReactNode;
  onReview: (
    suggestions: readonly Suggestion[],
    decision: ProposalDecision,
  ) => void;
}>) {
  const t = useVerificationCopy();
  const c = useAnalysisCopy();
  const term = useAnalysisTerms();
  const { formatDateTime, formatNumber } = useInterfaceLocale();
  const [selected, setSelected] = useState<string>();
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  const [replacement, setReplacement] = useState('');
  const evidence = useRef<HTMLDivElement>(null);
  const entries = run.suggestions.map((suggestion) => ({
    suggestion,
    kind: proposalKind(run, suggestion),
    last: suggestion.reviews.at(-1),
  }));
  const active = entries.find(({ suggestion }) => suggestion.id === selected);
  const shownVerbatim =
    active?.kind === 'verbatim' ? active.suggestion.id : undefined;
  useEffect(() => {
    if (shownVerbatim !== undefined)
      setSeen((previous) =>
        previous.has(shownVerbatim)
          ? previous
          : new Set([...previous, shownVerbatim]),
      );
  }, [shownVerbatim]);
  const verbatim = entries.filter(
    ({ kind, last }) => kind === 'verbatim' && !last,
  );
  const done = entries.filter(({ last }) => last).length;
  if (entries.length === 0) return <ClarteEmptyState title={t('empty')} />;

  return (
    <div className="clarte-proposal-review">
      <div className="clarte-review-summary">
        <p>{c[51]}</p>
        <label>
          {formatMessage(t('progress'), {
            done: formatNumber(done),
            total: formatNumber(entries.length),
          })}
          <progress value={done} max={entries.length} />
        </label>
      </div>
      <div className="clarte-review-split">
        {active && (
          <div className="clarte-review-evidence" ref={evidence}>
            {active.suggestion.proposal.citations.length === 0 && (
              <ClarteEmptyState title={t('noPassage')} />
            )}
            {active.suggestion.proposal.citations.map((item, index) => (
              <div key={index}>{renderCitation(item)}</div>
            ))}
          </div>
        )}
        <div className="clarte-review-queue">
          {entries.map(({ suggestion, kind, last }) => {
            const status = last ? reviewStatus(last.decision) : kind;
            const { field, value, rationale, citations } = suggestion.proposal;
            const shownValue = last?.replacementValue ?? value;
            const expanded = suggestion.id === selected;
            return (
              <div
                key={suggestion.id}
                className={
                  expanded ? 'clarte-review-active' : 'clarte-review-row'
                }
              >
                <button
                  type="button"
                  className="clarte-review-choice"
                  aria-expanded={expanded}
                  disabled={disabled}
                  onClick={() => {
                    setSelected(suggestion.id);
                    if (!expanded) {
                      setReplacement('');
                      if (window.matchMedia?.('(max-width: 720px)').matches)
                        window.requestAnimationFrame(() =>
                          evidence.current?.scrollIntoView?.({
                            block: 'nearest',
                          }),
                        );
                    }
                  }}
                >
                  {last ? (
                    <Check size={17} aria-hidden="true" />
                  ) : (
                    <FileSearch size={17} aria-hidden="true" />
                  )}
                  <span>
                    <strong>{term(field)}</strong>
                    <small>{shownValue || t('missing')}</small>
                  </span>
                  <ClarteBadge tone={tones[status]}>{t(status)}</ClarteBadge>
                </button>
                {expanded && (
                  <div className="clarte-review-decision">
                    <p>{rationale}</p>
                    <dl>
                      <dt>{t('originalValue')}</dt>
                      <dd>{value || t('missing')}</dd>
                      {last?.replacementValue && (
                        <>
                          <dt>{t('correctedValue')}</dt>
                          <dd>{last.replacementValue}</dd>
                        </>
                      )}
                    </dl>
                    {suggestion.reviews.length > 0 && (
                      <details>
                        <summary>{c[36]}</summary>
                        <ul>
                          {suggestion.reviews.map((review) => (
                            <li key={review.revision}>
                              {formatDateTime(review.recordedAt)} ·{' '}
                              {review.actorDisplayName} ·{' '}
                              {t(reviewStatus(review.decision))}{' '}
                              {review.replacementValue}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {canReview && (
                      <div className="clarte-review-actions">
                        <ClarteButton
                          variant="primary"
                          disabled={disabled || citations.length === 0}
                          onClick={() =>
                            onReview([suggestion], { decision: 'confirm' })
                          }
                        >
                          {c[32]}
                        </ClarteButton>
                        <ClarteButton
                          disabled={disabled}
                          onClick={() =>
                            onReview([suggestion], { decision: 'reject' })
                          }
                        >
                          {c[33]}
                        </ClarteButton>
                        <form
                          onSubmit={(event) => {
                            event.preventDefault();
                            if (!disabled && replacement.trim())
                              onReview([suggestion], {
                                decision: 'correct',
                                replacementValue: replacement.trim(),
                              });
                          }}
                        >
                          <label>
                            {c[35]}
                            <input
                              value={replacement}
                              disabled={disabled}
                              maxLength={2000}
                              onChange={(event) =>
                                setReplacement(event.target.value)
                              }
                            />
                          </label>
                          <ClarteButton
                            type="submit"
                            disabled={disabled || !replacement.trim()}
                          >
                            {c[34]}
                          </ClarteButton>
                        </form>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {canReview && verbatim.length > 1 && (
            <div className="clarte-review-bulk">
              <p>{t('bulkHelp')}</p>
              <ClarteButton
                disabled={
                  disabled ||
                  verbatim.some(({ suggestion }) => !seen.has(suggestion.id))
                }
                onClick={() =>
                  onReview(
                    verbatim.map(({ suggestion }) => suggestion),
                    { decision: 'confirm' },
                  )
                }
              >
                {t('bulk')}
              </ClarteButton>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
