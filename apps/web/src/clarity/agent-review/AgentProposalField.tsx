import { useId, useState } from 'react';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { Select } from '../../presentation/Select';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityField } from '../components/ClarityField';
import { SourcePassage } from '../verification/SourcePassage';
import { useAgentReviewCopy } from './agent-review.copy';
import {
  approvalLabel,
  codeText,
  decisionLabel,
  fieldLabel,
  originLabel,
  outcomeLabel,
  outcomeTone,
  provenanceLabel,
  provenanceTone,
  reasonLabel,
  ruleKindLabel,
} from './agent-review-labels';
import {
  REASON_CODES,
  REVIEW_SCOPES,
  type Citation,
  type DraftField,
  type PieceStanding,
  type ReasonCode,
  type ReviewScope,
} from './agent-review-response';
import { usePieceLabels } from './use-piece-labels';

/** One decision the reviewer sends for a field; the screen adds the revision. */
export type FieldDecision =
  | Readonly<{ decision: 'accept' }>
  | Readonly<{
      decision: 'reject';
      reasonCode: ReasonCode;
      scope: ReviewScope;
      note: string | null;
    }>
  | Readonly<{
      decision: 'correct';
      replacementValue: string;
      reasonCode: ReasonCode;
      scope: ReviewScope;
      note: string | null;
    }>;

type Form = Readonly<{
  decision: 'reject' | 'correct';
  replacement: string;
  reason: ReasonCode | '';
  scope: ReviewScope;
  note: string;
  attempted: boolean;
}>;

/**
 * The multiline fields of the current form models (the API's
 * `audit-assistance/form-models.ts`): their values keep line breaks, so a
 * correction is typed in a text area. A value already holding a line break
 * is multiline too, whatever its field.
 */
const MULTILINE_FIELDS: ReadonlySet<string> = new Set([
  'declaredAddress',
  'requestedScope',
  'otherCertifiedSystems',
  'outsourcedProcesses',
  'sites',
  'seasonalActivity',
  'scope',
  'objectives',
  'deviationNote',
  'conclusionNote',
  'summary',
  'address',
]);

function multiline(field: DraftField): boolean {
  return (
    MULTILINE_FIELDS.has(field.key) ||
    [field.currentValue, field.proposedValue].some(
      (value) => value?.includes('\n') === true,
    )
  );
}

/**
 * How a proposal differs from the current value. Apply writes the value
 * exactly as proposed, so only the same characters (in the same Unicode
 * composition) are the same value; a difference of letter case or accents
 * alone is named, since it is easy to overlook.
 */
function difference(
  proposed: string,
  current: string | null,
): 'same' | 'spelling' | 'value' {
  const exact = (value: string) => value.normalize('NFC');
  if (current !== null && exact(proposed) === exact(current)) return 'same';
  const folded = (value: string) =>
    value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
  return current !== null && folded(proposed) === folded(current)
    ? 'spelling'
    : 'value';
}

/** Whether Accept can carry this field's proposal; the server rechecks it. */
export function acceptable(field: DraftField): boolean {
  return (
    field.evidence === 'cited' &&
    field.status === 'proposed' &&
    field.outcome !== 'rejected' &&
    field.proposedValue !== null
  );
}

/**
 * One field of an agent draft: the current native value beside the proposed
 * one with their difference, the validation result in plain language, the
 * rules applied, every visible citation with its exact passage, the decision
 * history and, while the draft is in review, Accept, Reject and Correct.
 */
export function AgentProposalField({
  field,
  reviewable,
  disabled,
  saved,
  onDecide,
  onOpenOriginal,
}: Readonly<{
  field: DraftField;
  reviewable: boolean;
  disabled: boolean;
  /**
   * How many decisions on this field the server confirmed while it is shown:
   * an open Reject or Correct closes only then, so a refusal keeps it whole.
   */
  saved: number;
  onDecide: (decision: FieldDecision) => void;
  onOpenOriginal: (original: NonNullable<Citation['original']>) => void;
}>) {
  const t = useAgentReviewCopy();
  const { formatDateTime } = useInterfaceLocale();
  const heading = useId();
  const [form, setForm] = useState<Form | null>(null);
  const [savedShown, setSavedShown] = useState(saved);
  if (savedShown !== saved) {
    setSavedShown(saved);
    setForm(null);
  }
  const label = fieldLabel(t, field.labelKey);
  const last = field.reviews.at(-1);
  const proposal =
    field.proposedValue ??
    (field.evidence === 'human'
      ? null
      : field.outcome === 'rejected'
        ? t('valueWithheld')
        : field.status === 'to_complete'
          ? t('toComplete')
          : null);
  const change =
    field.proposedValue === null
      ? null
      : difference(field.proposedValue, field.currentValue);
  const differs = change !== null && change !== 'same';

  function submit() {
    if (!form) return;
    const reason = form.reason;
    const replacement = form.replacement.trim();
    if (reason === '' || (form.decision === 'correct' && !replacement)) {
      setForm({ ...form, attempted: true });
      return;
    }
    const note = form.note.trim() || null;
    onDecide(
      form.decision === 'correct'
        ? {
            decision: 'correct',
            replacementValue: replacement,
            reasonCode: reason,
            scope: form.scope,
            note,
          }
        : { decision: 'reject', reasonCode: reason, scope: form.scope, note },
    );
  }

  return (
    <article
      className="clarity-agent-field"
      aria-labelledby={heading}
      data-outcome={field.outcome}
      data-evidence={field.evidence}
    >
      <header className="clarity-agent-field-head">
        <h6 id={heading}>{label}</h6>
        {field.evidence === 'cited' && (
          <ClarityBadge tone={outcomeTone(field.outcome)}>
            {outcomeLabel(t, field.outcome)}
          </ClarityBadge>
        )}
        <span className="clarity-agent-field-decision">
          {last
            ? formatMessage(t('currentDecision'), {
                decision: decisionLabel(t, last.decision),
              })
            : field.evidence === 'cited'
              ? t('noDecision')
              : null}
        </span>
      </header>
      {field.evidence === 'human' && (
        <p className="clarity-agent-note">{t('humanOnly')}</p>
      )}
      <dl className="clarity-agent-values" data-differs={differs || undefined}>
        <div>
          <dt>{t('currentValue')}</dt>
          <dd>
            {field.currentValue === null ? (
              <span className="clarity-agent-empty">{t('noValue')}</span>
            ) : differs ? (
              <del>{field.currentValue}</del>
            ) : (
              field.currentValue
            )}
          </dd>
        </div>
        {field.evidence === 'cited' && (
          <div>
            <dt>{t('proposedValue')}</dt>
            <dd>
              {field.proposedValue !== null ? (
                differs ? (
                  <ins>{field.proposedValue}</ins>
                ) : (
                  field.proposedValue
                )
              ) : (
                <span className="clarity-agent-empty">{proposal}</span>
              )}
            </dd>
          </div>
        )}
        {last !== undefined && last.replacementValue !== null && (
          <div>
            <dt>{t('replacement')}</dt>
            <dd>{last.replacementValue}</dd>
          </div>
        )}
      </dl>
      {change !== null && (
        <p className="clarity-agent-difference">
          {t(
            change === 'same'
              ? 'same'
              : change === 'spelling'
                ? 'differsSpelling'
                : 'differs',
          )}
        </p>
      )}
      {field.codes.length > 0 && (
        <section
          className="clarity-agent-codes"
          aria-label={formatMessage(t('codesFor'), { field: label })}
        >
          <ul>
            {field.codes.map((code) => (
              <li key={code}>{codeText(t, formatMessage, code)}</li>
            ))}
          </ul>
        </section>
      )}
      {field.rules.length > 0 && (
        <section
          className="clarity-agent-rules"
          aria-label={formatMessage(t('rulesFor'), { field: label })}
        >
          <ul>
            {field.rules.map((rule) => (
              <li key={`${rule.ruleId}/${rule.version}`}>
                {formatMessage(t('ruleApplied'), {
                  kind: ruleKindLabel(t, rule.kind),
                  version: rule.version,
                  effect: t(
                    rule.effect === 'violation'
                      ? 'effectViolation'
                      : 'effectFlag',
                  ),
                })}
              </li>
            ))}
          </ul>
        </section>
      )}
      {field.rationale !== null && (
        <p className="clarity-agent-rationale">
          <strong>{t('rationale')}</strong> {field.rationale}
        </p>
      )}
      {field.evidence === 'cited' && (
        <div className="clarity-agent-evidence">
          <p className="clarity-agent-subtitle">{t('evidence')}</p>
          {field.citations.length === 0 ? (
            <p className="clarity-agent-empty">{t('noCitations')}</p>
          ) : (
            field.citations.map((citation, index) => (
              <CitationPassage
                key={`${citation.pieceId}:${citation.locator}:${index}`}
                citation={citation}
                onOpenOriginal={onOpenOriginal}
              />
            ))
          )}
        </div>
      )}
      {field.reviews.length > 0 && (
        <details className="clarity-agent-history">
          <summary>{t('history')}</summary>
          <ol>
            {field.reviews.map((review) => (
              <li key={review.reviewId}>
                {formatMessage(t('historyLine'), {
                  date: formatDateTime(review.recordedAt),
                  name: review.actor.displayName,
                  decision: decisionLabel(t, review.decision),
                })}
                {review.replacementValue !== null &&
                  ` · ${review.replacementValue}`}
                {review.reasonCode !== null &&
                  ` · ${reasonLabel(t, review.reasonCode)}`}
                {review.decision !== 'accept' &&
                  ` · ${t(`scope_${review.scope}`)}`}
                {review.note !== null && ` · ${review.note}`}
              </li>
            ))}
          </ol>
        </details>
      )}
      {reviewable && field.evidence === 'cited' && (
        <div className="clarity-agent-actions">
          <ClarityButton
            size="small"
            variant="soft"
            disabled={disabled || !acceptable(field)}
            onClick={() => onDecide({ decision: 'accept' })}
          >
            {t('accept')}
          </ClarityButton>
          <ClarityButton
            size="small"
            disabled={disabled}
            aria-expanded={form?.decision === 'reject'}
            onClick={() => setForm(openForm('reject'))}
          >
            {t('reject')}
          </ClarityButton>
          <ClarityButton
            size="small"
            disabled={disabled}
            aria-expanded={form?.decision === 'correct'}
            onClick={() => setForm(openForm('correct'))}
          >
            {t('correct')}
          </ClarityButton>
        </div>
      )}
      {reviewable && form && (
        <form
          className="clarity-agent-form"
          aria-label={formatMessage(t('decideFor'), {
            decision: t(form.decision === 'reject' ? 'reject' : 'correct'),
            field: label,
          })}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!disabled) submit();
          }}
        >
          {form.decision === 'correct' && (
            <ClarityField
              label={t('replacement')}
              error={
                form.attempted && !form.replacement.trim()
                  ? t('replacementRequired')
                  : undefined
              }
            >
              {(control) =>
                multiline(field) ? (
                  <textarea
                    {...control}
                    className="clarity-input"
                    value={form.replacement}
                    maxLength={4000}
                    rows={3}
                    disabled={disabled}
                    onChange={(event) =>
                      setForm({ ...form, replacement: event.target.value })
                    }
                  />
                ) : (
                  <input
                    {...control}
                    className="clarity-input"
                    value={form.replacement}
                    maxLength={4000}
                    disabled={disabled}
                    onChange={(event) =>
                      setForm({ ...form, replacement: event.target.value })
                    }
                  />
                )
              }
            </ClarityField>
          )}
          <ClarityField
            label={t('reason')}
            error={
              form.attempted && form.reason === ''
                ? t('reasonRequired')
                : undefined
            }
          >
            {(control) => (
              <Select
                id={control.id}
                describedBy={control['aria-describedby']}
                invalid={control['aria-invalid']}
                value={form.reason}
                placeholder={t('chooseReason')}
                disabled={disabled}
                options={REASON_CODES.map((reason) => ({
                  value: reason,
                  label: reasonLabel(t, reason),
                }))}
                onValueChange={(value) =>
                  setForm({
                    ...form,
                    reason: REASON_CODES.find((code) => code === value) ?? '',
                  })
                }
              />
            )}
          </ClarityField>
          <fieldset
            className="clarity-agent-scope"
            aria-describedby={`${heading}-scope-hint`}
          >
            <legend>{t('scope')}</legend>
            <p id={`${heading}-scope-hint`} className="clarity-field-hint">
              {t('recurringHint')}
            </p>
            {REVIEW_SCOPES.map((scope) => (
              <label key={scope}>
                <input
                  type="radio"
                  name={`${heading}-scope`}
                  value={scope}
                  checked={form.scope === scope}
                  disabled={disabled}
                  onChange={() => setForm({ ...form, scope })}
                />
                {t(`scope_${scope}`)}
              </label>
            ))}
          </fieldset>
          <ClarityField label={t('note')}>
            {(control) => (
              <textarea
                {...control}
                className="clarity-input"
                value={form.note}
                maxLength={2000}
                rows={2}
                disabled={disabled}
                onChange={(event) =>
                  setForm({ ...form, note: event.target.value })
                }
              />
            )}
          </ClarityField>
          <div className="clarity-agent-actions">
            <ClarityButton type="submit" variant="primary" disabled={disabled}>
              {t(form.decision === 'reject' ? 'recordReject' : 'recordCorrect')}
            </ClarityButton>
            <ClarityButton variant="quiet" onClick={() => setForm(null)}>
              {t('cancel')}
            </ClarityButton>
          </div>
        </form>
      )}
    </article>
  );
}

function openForm(decision: 'reject' | 'correct'): Form {
  return {
    decision,
    replacement: '',
    reason: '',
    scope: 'case_exception',
    note: '',
    attempted: false,
  };
}

/**
 * A citation with its passage, the quote marked where it occurs; a window of
 * a longer passage says it is an excerpt.
 */
export function CitationPassage({
  citation,
  onOpenOriginal,
}: Readonly<{
  citation: Citation;
  onOpenOriginal: (original: NonNullable<Citation['original']>) => void;
}>) {
  const t = useAgentReviewCopy();
  const labels = usePieceLabels();
  const { passage, original } = citation;
  const start = passage ? passage.text.indexOf(citation.quote) : -1;
  return (
    <div className="clarity-agent-citation">
      <SourcePassage
        title={citation.documentTitle}
        locator={`${labels.category(citation.category)} · ${labels.locator(citation.locator)}`}
        passage={
          passage
            ? {
                text: passage.text,
                ...(start >= 0
                  ? { span: { start, end: start + citation.quote.length } }
                  : {}),
              }
            : { text: citation.quote }
        }
        {...(original
          ? {
              original: {
                label: t('openOriginal'),
                open: () => onOpenOriginal(original),
              },
            }
          : {})}
      />
      {passage?.truncated && (
        <p className="clarity-agent-meta">{t('passageExcerpt')}</p>
      )}
      {!passage && <p className="clarity-agent-empty">{t('passageMissing')}</p>}
      <PieceStandingBadges standing={citation} />
    </div>
  );
}

/** Provenance, origin and approval of a piece, each stated in words. */
export function PieceStandingBadges({
  standing,
}: Readonly<{
  standing: Pick<PieceStanding, 'provenance' | 'origin' | 'approval'>;
}>) {
  const t = useAgentReviewCopy();
  return (
    <p className="clarity-agent-standing" aria-label={t('standingLabel')}>
      <ClarityBadge tone={provenanceTone(standing.provenance)}>
        {provenanceLabel(t, standing.provenance)}
      </ClarityBadge>
      <ClarityBadge
        tone={standing.origin === 'generated' ? 'danger' : 'neutral'}
      >
        {originLabel(t, standing.origin)}
      </ClarityBadge>
      <ClarityBadge
        tone={standing.approval === 'official' ? 'success' : 'warning'}
      >
        {approvalLabel(t, standing.approval)}
      </ClarityBadge>
    </p>
  );
}
