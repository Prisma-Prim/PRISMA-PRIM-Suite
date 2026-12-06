import { formatMessage } from '../../localization/messages';
import type { AgentReviewMessageKey } from './agent-review.copy';
import { familyLabel, fieldLabel, ruleKindLabel } from './agent-review-labels';
import type { Rule } from './agent-review-response';

/** What one suggested rule changes once confirmed, in words. */
export function effectText(
  t: (key: AgentReviewMessageKey) => string,
  rule: Rule,
  category: (value: string) => string,
): string {
  return [
    formatMessage(t('ruleEffect'), {
      kind: ruleKindLabel(t, rule.kind),
      parameters: parametersText(t, rule, category),
    }),
    rule.severity === null ? null : t(`severity_${rule.severity}`),
    instructionText(t, rule, category),
  ]
    .filter((part) => part !== null)
    .join(' · ');
}

/**
 * A rule's instruction for the agent: a guidance PRISMA generated is worded
 * from its facts in the reader's language, a member's own as written.
 */
export function instructionText(
  t: (key: AgentReviewMessageKey) => string,
  rule: Rule,
  category: (value: string) => string,
): string | null {
  const generated = rule.generatedInstruction;
  if (generated === null) return rule.instruction;
  return formatMessage(t('generatedGuidance'), {
    field: fieldLabel(t, generated.fieldKey),
    categories: generated.categories.map(category).join(', '),
  });
}

export function parametersText(
  t: (key: AgentReviewMessageKey) => string,
  rule: Rule,
  category: (value: string) => string,
): string {
  const parameters = rule.parameters;
  if ('check' in parameters) {
    switch (parameters.check) {
      case 'cite_piece_category':
        return formatMessage(t('parametersCategories'), {
          list: parameters.categories.map(category).join(', '),
        });
      case 'leave_empty_on_conflict':
        return t('parametersConflict');
      case 'match_native_field':
        return formatMessage(t('parametersMatch'), {
          field: fieldLabel(t, parameters.fieldKey),
          family: familyLabel(t, parameters.family),
        });
    }
  }
  if ('preferPieceCategories' in parameters)
    return formatMessage(t('parametersPrefer'), {
      list:
        parameters.preferPieceCategories.map(category).join(', ') ||
        t('noValue'),
    });
  return formatMessage(t('parametersRegression'), {
    value:
      'expectedValue' in parameters
        ? parameters.expectedValue
        : t('toComplete'),
  });
}
