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
import type { Rule } from './agent-review-response';
import { usePieceLabels } from './use-piece-labels';
import { parametersText } from './rule-text';

export function RuleRow({
  rule,
  outcome,
  disabled,
  onDecide,
}: Readonly<{
  rule: Rule;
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
      {rule.instruction !== null && <p>{rule.instruction}</p>}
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
          {rule.history.map((entry, index) => (
            <li key={index}>
              {formatMessage(t('ruleHistoryLine'), {
                date: formatDateTime(entry.at),
                name: entry.by.displayName,
                decision: ruleDecisionLabel(t, entry.decision),
                channel: channelLabel(t, entry.channel),
              })}
            </li>
          ))}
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
