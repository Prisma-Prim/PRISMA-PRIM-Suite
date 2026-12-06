import type { ReactNode } from 'react';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { useAgentReviewCopy } from './agent-review.copy';
import {
  channelLabel,
  familyLabel,
  fieldLabel,
  ruleDecisionLabel,
  ruleKindLabel,
  ruleStatusLabel,
  ruleStatusTone,
} from './agent-review-labels';
import type { Rule, RuleHistoryEntry } from './agent-review-response';
import { usePieceLabels } from './use-piece-labels';
import { instructionText, parametersText } from './rule-text';

export function RuleRow({
  rule,
  rules,
  outcome,
  disabled,
  onDecide,
}: Readonly<{
  rule: Rule;
  /** The rules listed, where a replacing rule is looked up. */
  rules: readonly Rule[];
  /** The outcome of a decision on this rule, shown where it was taken. */
  outcome: ReactNode;
  disabled: boolean;
  onDecide: (decision: 'disable' | 'enable') => void;
}>) {
  const t = useAgentReviewCopy();
  const labels = usePieceLabels();
  const { formatDateTime } = useInterfaceLocale();
  const dossiers = [
    ...new Set(rule.origin.map((entry) => entry.orderReference)),
  ];
  const instruction = instructionText(t, rule, labels.category);
  /** The rule whose activation gave an answer, in words. */
  const replacement = (entry: RuleHistoryEntry): string | null => {
    if (entry.replacedBy === null) return null;
    const replacing = rules.find((other) => other.ruleId === entry.replacedBy);
    return replacing
      ? formatMessage(t('ruleReplacedBy'), {
          version: replacing.version,
          kind: ruleKindLabel(t, replacing.kind),
        })
      : t('ruleReplacedByUnlisted');
  };
  return (
    <li className="clarity-agent-rule">
      <div className="clarity-agent-rule-head">
        <strong>
          {formatMessage(t('ruleTitle'), {
            kind: ruleKindLabel(t, rule.kind),
            family: familyLabel(t, rule.family),
            field: fieldLabel(t, rule.fieldKey),
          })}
        </strong>
        <span>
          {formatMessage(t('ruleVersion'), { version: rule.version })}
        </span>
        <ClarityBadge tone={ruleStatusTone(rule.status)}>
          {ruleStatusLabel(t, rule.status)}
        </ClarityBadge>
        {rule.severity !== null && (
          <ClarityBadge tone={rule.severity === 'block' ? 'danger' : 'warning'}>
            {t(`severity_${rule.severity}`)}
          </ClarityBadge>
        )}
      </div>
      <p className="clarity-agent-meta">
        {parametersText(t, rule, labels.category)}
      </p>
      {instruction !== null && <p>{instruction}</p>}
      <p className="clarity-agent-meta">
        <span>
          {formatMessage(t('proposedBy'), {
            date: formatDateTime(rule.proposed.at),
            name: rule.proposed.by.displayName,
          })}
        </span>
        {dossiers.length > 0 && (
          <span>
            {formatMessage(t('ruleOrigin'), { list: dossiers.join(', ') })}
          </span>
        )}
      </p>
      {rule.history.length > 0 && (
        <ul className="clarity-agent-effects">
          {rule.history.map((entry, index) => {
            const replaced = replacement(entry);
            return (
              <li key={index}>
                {formatMessage(t('ruleHistoryLine'), {
                  date: formatDateTime(entry.at),
                  name: entry.by.displayName,
                  decision: ruleDecisionLabel(t, entry.decision),
                  channel: channelLabel(t, entry.channel),
                })}
                {replaced !== null && (
                  <>
                    {' '}
                    <span>{replaced}</span>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {(rule.status === 'active' || rule.status === 'disabled') && (
        <div className="clarity-agent-actions">
          {rule.status === 'active' ? (
            <ClarityButton
              size="small"
              variant="danger"
              disabled={disabled}
              onClick={() => onDecide('disable')}
            >
              {t('disable')}
            </ClarityButton>
          ) : (
            <ClarityButton
              size="small"
              variant="soft"
              disabled={disabled}
              onClick={() => onDecide('enable')}
            >
              {t('enable')}
            </ClarityButton>
          )}
        </div>
      )}
      {outcome}
    </li>
  );
}
