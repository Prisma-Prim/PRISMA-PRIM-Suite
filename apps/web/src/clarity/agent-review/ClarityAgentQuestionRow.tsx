import { useId, type ReactNode } from 'react';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { useAgentReviewCopy } from './agent-review.copy';
import { familyLabel, fieldLabel, reasonLabel } from './agent-review-labels';
import type { Rule, RuleQuestion } from './agent-review-response';
import { usePieceLabels } from './use-piece-labels';
import { effectText } from './rule-text';

/** The dossiers a question names; the others are counted, never listed. */
const DOSSIERS_NAMED = 5;

/**
 * One question about the suggested rules of a field, rendered from the facts
 * the server stored: the corrections behind it, the dossiers, the reasons and
 * what each rule changes once confirmed.
 */
export function QuestionRow({
  question,
  rules,
  outcome,
  disabled,
  onAnswer,
}: Readonly<{
  question: RuleQuestion;
  rules: readonly Rule[];
  /** The outcome of an answer to this question, shown where it was given. */
  outcome: ReactNode;
  disabled: boolean;
  onAnswer: (decision: 'confirm' | 'postpone' | 'dismiss') => void;
}>) {
  const t = useAgentReviewCopy();
  const labels = usePieceLabels();
  const { formatDateTime } = useInterfaceLocale();
  const titleId = useId();
  const suggested = question.ruleIds.flatMap((id) =>
    rules.filter((rule) => rule.ruleId === id),
  );
  const more = question.orderReferences.length - DOSSIERS_NAMED;
  return (
    <li className="clarity-agent-rule">
      <div className="clarity-agent-rule-head">
        <strong id={titleId}>
          {formatMessage(t('questionTitle'), {
            family: familyLabel(t, question.family),
            field: fieldLabel(t, question.fieldKey),
          })}
        </strong>
        {question.postponedAt !== null && (
          <ClarityBadge tone="neutral">
            {formatMessage(t('questionPostponed'), {
              date: formatDateTime(question.postponedAt),
            })}
          </ClarityBadge>
        )}
      </div>
      <p className="clarity-agent-meta">
        {formatMessage(t(more > 0 ? 'questionFactsMore' : 'questionFacts'), {
          count: question.corrections,
          dossiers:
            question.orderReferences.slice(0, DOSSIERS_NAMED).join(', ') ||
            t('noValue'),
          more,
          reasons:
            question.reasonCodes
              .map((code) => reasonLabel(t, code))
              .join(', ') || t('noValue'),
        })}
      </p>
      <p>{t('questionEffects')}</p>
      <ul className="clarity-agent-effects">
        {suggested.map((rule) => (
          <li key={rule.ruleId}>{effectText(t, rule, labels.category)}</li>
        ))}
      </ul>
      <div
        className="clarity-agent-actions"
        role="group"
        aria-labelledby={titleId}
      >
        <ClarityButton
          size="small"
          variant="soft"
          disabled={disabled}
          onClick={() => onAnswer('confirm')}
        >
          {t('confirm')}
        </ClarityButton>
        <ClarityButton
          size="small"
          disabled={disabled}
          onClick={() => onAnswer('postpone')}
        >
          {t('notNow')}
        </ClarityButton>
        <ClarityButton
          size="small"
          variant="quiet"
          disabled={disabled}
          onClick={() => onAnswer('dismiss')}
        >
          {t('never')}
        </ClarityButton>
      </div>
      {outcome}
    </li>
  );
}
