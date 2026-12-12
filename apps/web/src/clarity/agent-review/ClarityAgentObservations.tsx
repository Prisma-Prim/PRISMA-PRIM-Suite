import { useId } from 'react';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityEmptyState } from '../components/ClarityState';
import { useAgentReviewCopy } from './agent-review.copy';
import {
  decisionLabel,
  familyLabel,
  fieldLabel,
  reasonLabel,
} from './agent-review-labels';
import type { ObservationGroup } from './agent-review-response';
import { NAMED_PIECE_CATEGORIES, usePieceLabels } from './use-piece-labels';

/**
 * The piece categories a rule names, chosen in words as the rule cards show
 * them; the rule still carries their codes.
 */
export function CategoriesField({
  label,
  hint,
  value,
  invalid,
  disabled,
  onChange,
}: Readonly<{
  label: string;
  hint: string;
  value: readonly string[];
  invalid: boolean;
  disabled: boolean;
  onChange: (value: readonly string[]) => void;
}>) {
  const t = useAgentReviewCopy();
  const labels = usePieceLabels();
  const id = useId();
  return (
    <fieldset
      className="clarity-agent-categories"
      aria-describedby={`${id}-hint${invalid ? ` ${id}-error` : ''}`}
      data-invalid={invalid || undefined}
    >
      <legend>{label}</legend>
      <p id={`${id}-hint`} className="clarity-field-hint">
        {hint}
      </p>
      <div className="clarity-agent-category-list">
        {NAMED_PIECE_CATEGORIES.map((category) => (
          <label key={category}>
            <input
              type="checkbox"
              checked={value.includes(category)}
              disabled={disabled}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...value, category]
                    : value.filter((entry) => entry !== category),
                )
              }
            />
            {labels.category(category)}
          </label>
        ))}
      </div>
      {invalid && (
        <p id={`${id}-error`} className="clarity-field-error">
          {t('invalidRule')}
        </p>
      )}
    </fieldset>
  );
}

export function groupKey(group: ObservationGroup): string {
  return `${group.family}/${group.fieldKey}/${group.reasonCode}`;
}

/**
 * The recorded corrections, one group per form, field and reason, each with
 * its recurrence and history; a group is selected as a source of a rule.
 */
export function ObservationGroups({
  groups,
  selected,
  disabled,
  describedBy,
  onSelect,
}: Readonly<{
  groups: readonly ObservationGroup[];
  selected: ReadonlySet<string>;
  disabled: boolean;
  /** The id prefix of each group's description. */
  describedBy: string;
  onSelect: (key: string, checked: boolean) => void;
}>) {
  const t = useAgentReviewCopy();
  const { formatDateTime } = useInterfaceLocale();
  return groups.length === 0 ? (
    <ClarityEmptyState title={t('observationsEmpty')} />
  ) : (
    <ul className="clarity-agent-list">
      {groups.map((group) => {
        const key = groupKey(group);
        const title = formatMessage(t('groupTitle'), {
          family: familyLabel(t, group.family),
          field: fieldLabel(t, group.fieldKey),
          reason: reasonLabel(t, group.reasonCode),
        });
        return (
          <li key={key} className="clarity-agent-group">
            <div className="clarity-agent-group-head">
              <label>
                <input
                  type="checkbox"
                  checked={selected.has(key)}
                  disabled={disabled}
                  aria-describedby={`${describedBy}-${key}`}
                  onChange={(event) => onSelect(key, event.target.checked)}
                />
                {title}
              </label>
              <ClarityBadge tone={group.recurring ? 'warning' : 'neutral'}>
                {t(group.recurring ? 'recurring' : 'singleCase')}
              </ClarityBadge>
            </div>
            <p className="clarity-agent-meta" id={`${describedBy}-${key}`}>
              <span>
                {formatMessage(t('groupCounts'), {
                  reviews: group.reviewCount,
                  cases: group.caseCount,
                })}
              </span>
              {group.markedRecurring && <span>{t('markedRecurring')}</span>}
              {group.sourceRule !== null && (
                <span>{t(`sourceRule_${group.sourceRule}`)}</span>
              )}
              <span>
                {formatMessage(t('lastSeen'), {
                  date: formatDateTime(group.lastRecordedAt),
                })}
              </span>
            </p>
            <details>
              <summary>{t('history')}</summary>
              <ul>
                {group.observations.map((entry) => (
                  <li key={entry.reviewId}>
                    {formatMessage(t('observationLine'), {
                      date: formatDateTime(entry.recordedAt),
                      name: entry.actor.displayName,
                      decision: decisionLabel(t, entry.decision),
                    })}
                    {entry.replacementValue !== null &&
                      ` · ${entry.replacementValue}`}
                    {` · ${t(`scope_${entry.scope}`)}`}
                    {entry.note !== null && ` · ${entry.note}`}
                    {` · ${entry.modelVersion}`}
                    {` · ${formatMessage(t('declared'), {
                      client: entry.declaredClient ?? t('notDeclared'),
                      model: entry.declaredModel ?? t('notDeclared'),
                    })}`}
                  </li>
                ))}
              </ul>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
