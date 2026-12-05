import { RefreshCw } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import {
  conflictCode,
  type ApiResult,
} from '../../api/authenticated-api-client';
import { useScopedOperation } from '../../api/use-scoped-operation';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { Select } from '../../presentation/Select';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import { ClarityConfirmDialog } from '../components/ClarityConfirmDialog';
import { ClarityField } from '../components/ClarityField';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import {
  useAgentReviewCopy,
  type AgentReviewMessageKey,
} from './agent-review.copy';
import {
  decisionLabel,
  familyLabel,
  fieldLabel,
  reasonLabel,
  ruleKindLabel,
  ruleStatusLabel,
  ruleStatusTone,
} from './agent-review-labels';
import {
  FORM_FAMILIES,
  RULE_KINDS,
  RULE_SEVERITIES,
  improvementRules,
  observationGroups,
  ruleReceipt,
  type FormFamily,
  type ObservationGroup,
  type Rule,
  type RuleKind,
  type RuleParameters,
  type RuleSeverity,
} from './agent-review-response';
import {
  useAgentReviewTransport,
  type AgentReviewAccess,
} from './use-agent-review-transport';
import { focusFellToPage } from './outcome-focus';
import { NAMED_PIECE_CATEGORIES, usePieceLabels } from './use-piece-labels';
import './agent-review.css';

type View =
  | Readonly<{ status: 'loading' }>
  | Readonly<{
      status: 'ready';
      groups: readonly ObservationGroup[];
      rules: readonly Rule[];
    }>
  | Readonly<{ status: 'denied' | 'error' }>;

/** One write as sent, kept whole with its reading so a retry repeats it exactly. */
type Command = Readonly<{
  /** Where the member acted: the rule proposal, or the rule decided on. */
  at: 'proposal' | Readonly<{ ruleId: string }>;
  path: string;
  body: string;
  key: string;
  settle: (result: ApiResult<unknown>) => Outcome;
}>;

type Outcome =
  | Readonly<{ status: 'done'; message: string }>
  | Readonly<{ status: 'refused'; message: string }>;

type Feedback =
  | Readonly<{ status: 'idle' }>
  | Readonly<{ status: 'sending'; command: Command }>
  | (Outcome & Readonly<{ at: Command['at'] }>)
  | Readonly<{ status: 'uncertain'; command: Command }>;

const CHECKS = [
  'cite_piece_category',
  'leave_empty_on_conflict',
  'match_native_field',
] as const;
type Check = (typeof CHECKS)[number];

/** The server's bound on the piece categories of one rule. */
const MAXIMUM_CATEGORIES = 20;

type Draft = Readonly<{
  kind: RuleKind;
  check: Check;
  categories: readonly string[];
  matchFamily: FormFamily;
  matchField: string;
  severity: RuleSeverity;
  instruction: string;
  expectedValue: string;
  lineageId: string;
  attempted: boolean;
}>;

const EMPTY_DRAFT: Draft = {
  kind: 'automatic_check',
  check: 'cite_piece_category',
  categories: [],
  matchFamily: 'certification-application',
  matchField: '',
  severity: 'block',
  instruction: '',
  expectedValue: '',
  lineageId: '',
  attempted: false,
};

/** One field the selected observations concern, or why there is none. */
type Target =
  | Readonly<{
      status: 'one';
      family: FormFamily;
      fieldKey: string;
      reviewIds: readonly string[];
    }>
  | Readonly<{ status: 'none' | 'mixed' }>;

function target(
  groups: readonly ObservationGroup[],
  selected: ReadonlySet<string>,
): Target {
  const chosen = groups.filter((group) => selected.has(groupKey(group)));
  const [first] = chosen;
  if (first === undefined) return { status: 'none' };
  if (
    chosen.some(
      (group) =>
        group.family !== first.family || group.fieldKey !== first.fieldKey,
    )
  )
    return { status: 'mixed' };
  return {
    status: 'one',
    family: first.family,
    fieldKey: first.fieldKey,
    reviewIds: [
      ...new Set(
        chosen.flatMap((group) =>
          group.observations.map((entry) => entry.reviewId),
        ),
      ),
    ],
  };
}

function groupKey(group: ObservationGroup): string {
  return `${group.family}/${group.fieldKey}/${group.reasonCode}`;
}

/** The chosen categories once each, in the order the choice lists them. */
function chosenCategories(chosen: readonly string[]): string[] {
  return NAMED_PIECE_CATEGORIES.filter((category) => chosen.includes(category));
}

/** The latest correction among the selection, when every one concerns one Case. */
function regressionSource(
  groups: readonly ObservationGroup[],
  selected: ReadonlySet<string>,
) {
  const corrections = groups
    .filter((group) => selected.has(groupKey(group)))
    .flatMap((group) => group.observations)
    .filter((entry) => entry.decision === 'correct');
  const cases = new Set(corrections.map((entry) => entry.caseId));
  if (cases.size !== 1) return undefined;
  return corrections
    .slice()
    .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0];
}

/**
 * Agent improvement in the Settings console (agent audit assistance §10):
 * the Company's observations grouped by form, field and reason with their
 * recurrence, a rule proposed from selected observations, and the rule
 * versions with approval and revocation. Only the server decides who may
 * propose, approve or revoke; its refusals are shown as they come.
 */
export function ClarityAgentImprovement(access: AgentReviewAccess) {
  const t = useAgentReviewCopy();
  const { formatDateTime } = useInterfaceLocale();
  const transport = useAgentReviewTransport(access);
  const reads = useScopedOperation(`${transport.scope}:improvement:read`);
  const writes = useScopedOperation(`${transport.scope}:improvement:write`);
  const [view, setView] = useState<View>({ status: 'loading' });
  const [feedback, setFeedback] = useState<Feedback>({ status: 'idle' });
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [deciding, setDeciding] = useState<
    Readonly<{ rule: Rule; decision: 'approve' | 'revoke' }> | undefined
  >();
  const formId = useId();
  const outcome = useRef<HTMLDivElement>(null);

  // A confirmation closes while the write disables its opener, the proposal
  // form leaves once sent, and the reload can move the decided rule: focus
  // would fall back to the page. It lands on the outcome where the member acted.
  useEffect(() => {
    if (focusFellToPage()) outcome.current?.focus();
  }, [feedback, view]);

  async function load() {
    const signal = reads.begin();
    if (!signal) return;
    try {
      const [observations, rules] = await Promise.all([
        transport.read(signal, '/audit-assistance/improvement/observations'),
        transport.read(signal, '/audit-assistance/improvement/rules'),
      ]);
      if (signal.aborted) return;
      if (observations.status === 'ok' && rules.status === 'ok')
        setView({
          status: 'ready',
          groups: observationGroups(observations.value),
          rules: improvementRules(rules.value),
        });
      else
        setView({
          status: [observations, rules].some(
            (result) =>
              result.status === 'forbidden' ||
              result.status === 'unauthorized' ||
              result.status === 'notFound',
          )
            ? 'denied'
            : 'error',
        });
    } catch {
      if (!signal.aborted) setView({ status: 'error' });
    }
  }

  useEffect(() => {
    setFeedback({ status: 'idle' });
    void load();
  }, [transport.scope]);

  async function send(command: Command) {
    const signal = writes.begin();
    if (!signal) return;
    setFeedback({ status: 'sending', command });
    try {
      const result = await transport.write(signal, command.path, command);
      if (signal.aborted) return;
      const next: Feedback =
        result.status === 'error'
          ? { status: 'uncertain', command }
          : { ...command.settle(result), at: command.at };
      setFeedback(next);
      if (next.status === 'done') {
        setSelected(new Set());
        setDraft(EMPTY_DRAFT);
      }
      if (result.status !== 'error') void load();
    } catch {
      if (!signal.aborted) setFeedback({ status: 'uncertain', command });
    }
  }

  const refused = (key: AgentReviewMessageKey): Outcome => ({
    status: 'refused',
    message: t(key),
  });

  function settleProposal(result: ApiResult<unknown>): Outcome {
    switch (result.status) {
      case 'ok':
        try {
          ruleReceipt(result.value);
          return { status: 'done', message: t('proposed') };
        } catch {
          return refused('writeFailed');
        }
      case 'validation':
        return refused(
          result.code === 'invalid_sources' ? 'invalidSources' : 'invalidRule',
        );
      case 'unauthorized':
      case 'forbidden':
      case 'notFound':
        return refused('refusedAccess');
      default:
        return refused('invalidRule');
    }
  }

  function settleDecision(
    decision: 'approve' | 'revoke',
  ): (result: ApiResult<unknown>) => Outcome {
    return (result) => {
      switch (result.status) {
        case 'ok':
          try {
            ruleReceipt(result.value);
            return {
              status: 'done',
              message: t(
                decision === 'approve' ? 'approvedDone' : 'revokedDone',
              ),
            };
          } catch {
            return refused('writeFailed');
          }
        case 'conflict':
          switch (conflictCode(result)) {
            case 'approver_is_proposer':
              return refused('approverIsProposer');
            case 'not_proposed':
              return refused('notProposed');
            case 'not_approved':
              return refused('notApproved');
            default:
              return refused('writeFailed');
          }
        case 'unauthorized':
        case 'forbidden':
          return refused('decisionDenied');
        default:
          return refused('writeFailed');
      }
    };
  }

  if (view.status === 'loading')
    return <ClarityLoadingState label={t('loading')} />;
  if (view.status !== 'ready')
    return (
      <ClarityErrorState
        title={t(view.status === 'denied' ? 'denied' : 'loadFailed')}
        action={
          view.status === 'error' ? (
            <ClarityButton size="small" onClick={() => void load()}>
              {t('retry')}
            </ClarityButton>
          ) : undefined
        }
      />
    );

  const { groups, rules } = view;
  const sending = feedback.status === 'sending';
  const chosen = target(groups, selected);
  const regression = regressionSource(groups, selected);
  const lineages =
    chosen.status === 'one'
      ? latestPerLineage(rules).filter(
          (rule) =>
            rule.kind === draft.kind &&
            rule.family === chosen.family &&
            rule.fieldKey === chosen.fieldKey,
        )
      : [];

  function parametersOf(): RuleParameters | null {
    switch (draft.kind) {
      case 'automatic_check':
        switch (draft.check) {
          case 'cite_piece_category': {
            const categories = chosenCategories(draft.categories);
            return categories.length > 0 &&
              categories.length <= MAXIMUM_CATEGORIES
              ? { check: 'cite_piece_category', categories }
              : null;
          }
          case 'leave_empty_on_conflict':
            return { check: 'leave_empty_on_conflict' };
          case 'match_native_field':
            return /^[a-zA-Z][a-zA-Z0-9]{0,63}$/u.test(draft.matchField.trim())
              ? {
                  check: 'match_native_field',
                  family: draft.matchFamily,
                  fieldKey: draft.matchField.trim(),
                }
              : null;
        }
        return null;
      case 'agent_guidance': {
        const categories = chosenCategories(draft.categories);
        return categories.length <= MAXIMUM_CATEGORIES
          ? { preferPieceCategories: categories }
          : null;
      }
      case 'regression_case':
        return regression && draft.expectedValue.trim()
          ? {
              caseId: regression.caseId,
              expectedValue: draft.expectedValue.trim(),
            }
          : null;
    }
    return null;
  }

  function propose() {
    if (chosen.status !== 'one') return;
    const parameters = parametersOf();
    const instruction = draft.instruction.trim();
    if (
      parameters === null ||
      (draft.kind === 'agent_guidance' &&
        (!instruction || instruction.length > 600))
    ) {
      setDraft({ ...draft, attempted: true });
      return;
    }
    void send({
      at: 'proposal',
      path: '/audit-assistance/improvement/rules',
      body: JSON.stringify({
        kind: draft.kind,
        family: chosen.family,
        fieldKey: chosen.fieldKey,
        parameters,
        ...(draft.kind === 'agent_guidance' ? { instruction } : {}),
        ...(draft.kind === 'automatic_check'
          ? { severity: draft.severity }
          : {}),
        sourceReviewIds: chosen.reviewIds,
        ...(draft.lineageId ? { lineageId: draft.lineageId } : {}),
      }),
      key: crypto.randomUUID(),
      settle: settleProposal,
    });
  }

  function decide(rule: Rule, decision: 'approve' | 'revoke') {
    setDeciding(undefined);
    void send({
      at: { ruleId: rule.ruleId },
      path: `/audit-assistance/improvement/rules/${encodeURIComponent(rule.ruleId)}/decision`,
      body: JSON.stringify({ decision }),
      key: crypto.randomUUID(),
      settle: settleDecision(decision),
    });
  }

  const outcomeText = (() => {
    switch (feedback.status) {
      case 'idle':
        return null;
      case 'sending':
        return <p role="status">{t('recording')}</p>;
      case 'done':
        return (
          <p role="status" className="clarity-agent-success">
            {feedback.message}
          </p>
        );
      case 'refused':
        return (
          <p role="alert" className="clarity-agent-alert">
            {feedback.message}
          </p>
        );
      case 'uncertain':
        return (
          <div role="alert" className="clarity-agent-alert">
            <p>{t('writeUncertain')}</p>
            <ClarityButton
              size="small"
              onClick={() => void send(feedback.command)}
            >
              {t('retryWrite')}
            </ClarityButton>
          </div>
        );
    }
    return null;
  })();
  // One place takes focus when it falls back to the page; only one is shown.
  const message =
    outcomeText === null ? null : (
      <div ref={outcome} tabIndex={-1} className="clarity-agent-outcome">
        {outcomeText}
      </div>
    );

  // An outcome is shown where the member acted: on the proposal form or on
  // the rule decided on; a rule no longer listed answers at the top.
  const at =
    feedback.status === 'idle'
      ? undefined
      : 'command' in feedback
        ? feedback.command.at
        : feedback.at;
  const atRule = at === undefined || at === 'proposal' ? undefined : at.ruleId;
  const listed = rules.some((rule) => rule.ruleId === atRule);

  const invalidParameters = draft.attempted && parametersOf() === null;
  const invalidInstruction =
    draft.attempted &&
    draft.kind === 'agent_guidance' &&
    (!draft.instruction.trim() || draft.instruction.trim().length > 600);

  return (
    <div className="clarity-agent-improvement">
      {/* The Settings page heading already describes the section. */}
      <div className="clarity-agent-intro">
        <ClarityButton
          size="small"
          variant="quiet"
          disabled={sending}
          onClick={() => void load()}
        >
          <RefreshCw aria-hidden="true" />
          {t('reload')}
        </ClarityButton>
      </div>
      {atRule !== undefined && !listed && message}
      <ClarityCard title={t('observationsTitle')}>
        <p className="clarity-agent-note">{t('observationsHelp')}</p>
        {groups.length === 0 ? (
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
                        disabled={sending}
                        aria-describedby={`${formId}-${key}`}
                        onChange={(event) => {
                          const next = new Set(selected);
                          if (event.target.checked) next.add(key);
                          else next.delete(key);
                          setSelected(next);
                        }}
                      />
                      {title}
                    </label>
                    <ClarityBadge
                      tone={group.recurring ? 'warning' : 'neutral'}
                    >
                      {t(group.recurring ? 'recurring' : 'singleCase')}
                    </ClarityBadge>
                  </div>
                  <p className="clarity-agent-meta" id={`${formId}-${key}`}>
                    <span>
                      {formatMessage(t('groupCounts'), {
                        reviews: group.reviewCount,
                        cases: group.caseCount,
                      })}
                    </span>
                    {group.markedRecurring && (
                      <span>{t('markedRecurring')}</span>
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
        )}
      </ClarityCard>
      <ClarityCard title={t('proposeTitle')}>
        <p className="clarity-agent-note">{t('proposeHelp')}</p>
        {at === 'proposal' && message}
        {chosen.status === 'none' && (
          <p className="clarity-agent-note">{t('proposeNeedsSelection')}</p>
        )}
        {chosen.status === 'mixed' && (
          <p role="alert" className="clarity-agent-alert">
            {t('proposeMixed')}
          </p>
        )}
        {chosen.status === 'one' && (
          <form
            className="clarity-agent-form"
            aria-label={t('proposeTitle')}
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (!sending) propose();
            }}
          >
            <p>
              {formatMessage(t('proposeFor'), {
                family: familyLabel(t, chosen.family),
                field: fieldLabel(t, chosen.fieldKey),
              })}
            </p>
            <fieldset className="clarity-agent-scope">
              <legend>{t('ruleKind')}</legend>
              {RULE_KINDS.map((kind) => (
                <label key={kind}>
                  <input
                    type="radio"
                    name={`${formId}-kind`}
                    checked={draft.kind === kind}
                    disabled={sending}
                    onChange={() =>
                      setDraft({
                        ...draft,
                        kind,
                        lineageId: '',
                        expectedValue:
                          kind === 'regression_case'
                            ? (regression?.replacementValue ?? '')
                            : draft.expectedValue,
                      })
                    }
                  />
                  {ruleKindLabel(t, kind)}
                </label>
              ))}
            </fieldset>
            {draft.kind === 'automatic_check' && (
              <>
                <ClarityField label={t('check')}>
                  {(control) => (
                    <Select
                      id={control.id}
                      value={draft.check}
                      disabled={sending}
                      options={CHECKS.map((check) => ({
                        value: check,
                        label: t(`check_${check}`),
                      }))}
                      onValueChange={(value) =>
                        setDraft({
                          ...draft,
                          check:
                            CHECKS.find((check) => check === value) ??
                            draft.check,
                        })
                      }
                    />
                  )}
                </ClarityField>
                {draft.check === 'cite_piece_category' && (
                  <CategoriesField
                    label={t('categories')}
                    hint={t('categoriesHint')}
                    value={draft.categories}
                    invalid={invalidParameters}
                    disabled={sending}
                    onChange={(categories) =>
                      setDraft({ ...draft, categories })
                    }
                  />
                )}
                {draft.check === 'match_native_field' && (
                  <>
                    <ClarityField label={t('matchFamily')}>
                      {(control) => (
                        <Select
                          id={control.id}
                          value={draft.matchFamily}
                          disabled={sending}
                          options={FORM_FAMILIES.map((family) => ({
                            value: family,
                            label: familyLabel(t, family),
                          }))}
                          onValueChange={(value) =>
                            setDraft({
                              ...draft,
                              matchFamily:
                                FORM_FAMILIES.find(
                                  (family) => family === value,
                                ) ?? draft.matchFamily,
                            })
                          }
                        />
                      )}
                    </ClarityField>
                    <ClarityField
                      label={t('nativeField')}
                      error={invalidParameters ? t('invalidRule') : undefined}
                    >
                      {(control) => (
                        <input
                          {...control}
                          className="clarity-input"
                          value={draft.matchField}
                          maxLength={64}
                          disabled={sending}
                          onChange={(event) =>
                            setDraft({
                              ...draft,
                              matchField: event.target.value,
                            })
                          }
                        />
                      )}
                    </ClarityField>
                  </>
                )}
                <fieldset className="clarity-agent-scope">
                  <legend>{t('severity')}</legend>
                  {RULE_SEVERITIES.map((severity) => (
                    <label key={severity}>
                      <input
                        type="radio"
                        name={`${formId}-severity`}
                        checked={draft.severity === severity}
                        disabled={sending}
                        onChange={() => setDraft({ ...draft, severity })}
                      />
                      {t(`severity_${severity}`)}
                    </label>
                  ))}
                </fieldset>
              </>
            )}
            {draft.kind === 'agent_guidance' && (
              <>
                <CategoriesField
                  label={t('preferCategories')}
                  hint={t('preferCategoriesHint')}
                  value={draft.categories}
                  invalid={invalidParameters}
                  disabled={sending}
                  onChange={(categories) => setDraft({ ...draft, categories })}
                />
                <ClarityField
                  label={t('instruction')}
                  hint={t('instructionHint')}
                  error={invalidInstruction ? t('invalidRule') : undefined}
                >
                  {(control) => (
                    <textarea
                      {...control}
                      className="clarity-input"
                      value={draft.instruction}
                      maxLength={600}
                      rows={3}
                      disabled={sending}
                      onChange={(event) =>
                        setDraft({ ...draft, instruction: event.target.value })
                      }
                    />
                  )}
                </ClarityField>
              </>
            )}
            {draft.kind === 'regression_case' &&
              (regression ? (
                <ClarityField
                  label={t('regressionValue')}
                  error={invalidParameters ? t('invalidRule') : undefined}
                >
                  {(control) => (
                    <input
                      {...control}
                      className="clarity-input"
                      value={draft.expectedValue}
                      maxLength={4000}
                      disabled={sending}
                      onChange={(event) =>
                        setDraft({
                          ...draft,
                          expectedValue: event.target.value,
                        })
                      }
                    />
                  )}
                </ClarityField>
              ) : (
                <p role="alert" className="clarity-agent-alert">
                  {t('regressionNeedsCorrection')}
                </p>
              ))}
            {lineages.length > 0 && (
              <ClarityField label={t('lineage')}>
                {(control) => (
                  <Select
                    id={control.id}
                    value={draft.lineageId}
                    disabled={sending}
                    options={[
                      { value: '', label: t('newLineage') },
                      ...lineages.map((rule) => ({
                        value: rule.lineageId,
                        label: formatMessage(t('lineageVersion'), {
                          title: `${ruleKindLabel(t, rule.kind)} v${rule.version}`,
                        }),
                      })),
                    ]}
                    onValueChange={(value) =>
                      setDraft({ ...draft, lineageId: value })
                    }
                  />
                )}
              </ClarityField>
            )}
            <div className="clarity-agent-actions">
              <ClarityButton
                type="submit"
                variant="primary"
                disabled={
                  sending ||
                  (draft.kind === 'regression_case' && regression === undefined)
                }
              >
                {t(sending ? 'proposing' : 'submitProposal')}
              </ClarityButton>
            </div>
          </form>
        )}
      </ClarityCard>
      <ClarityCard title={t('rulesListTitle')}>
        {rules.length === 0 ? (
          <ClarityEmptyState title={t('rulesEmpty')} />
        ) : (
          <ul className="clarity-agent-list">
            {rules.map((rule) => (
              <RuleRow
                key={rule.ruleId}
                rule={rule}
                outcome={rule.ruleId === atRule ? message : null}
                disabled={sending}
                onDecide={(decision) => setDeciding({ rule, decision })}
              />
            ))}
          </ul>
        )}
      </ClarityCard>
      {deciding && (
        <ClarityConfirmDialog
          title={t(
            deciding.decision === 'approve'
              ? 'approveConfirmTitle'
              : 'revokeConfirmTitle',
          )}
          description={t('decisionConfirmBody')}
          confirmLabel={t(
            deciding.decision === 'approve' ? 'approve' : 'revoke',
          )}
          cancelLabel={t('cancel')}
          tone={deciding.decision === 'revoke' ? 'danger' : 'primary'}
          busy={sending}
          onConfirm={() => decide(deciding.rule, deciding.decision)}
          onCancel={() => setDeciding(undefined)}
        />
      )}
    </div>
  );
}

/**
 * The piece categories a rule names, chosen in words as the rule cards show
 * them; the rule still carries their codes.
 */
function CategoriesField({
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

function RuleRow({
  rule,
  outcome,
  disabled,
  onDecide,
}: Readonly<{
  rule: Rule;
  /** The outcome of a decision on this rule, shown where it was taken. */
  outcome: ReactNode;
  disabled: boolean;
  onDecide: (decision: 'approve' | 'revoke') => void;
}>) {
  const t = useAgentReviewCopy();
  const labels = usePieceLabels();
  const { formatDateTime } = useInterfaceLocale();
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
        {rule.decided && (
          <span>
            {formatMessage(t('approvedBy'), {
              date: formatDateTime(rule.decided.at),
              name: rule.decided.by.displayName,
            })}
          </span>
        )}
        {rule.revoked && (
          <span>
            {formatMessage(t('revokedBy'), {
              date: formatDateTime(rule.revoked.at),
              name: rule.revoked.by.displayName,
            })}
          </span>
        )}
      </p>
      {(rule.status === 'proposed' || rule.status === 'approved') && (
        <div className="clarity-agent-actions">
          {rule.status === 'proposed' ? (
            <ClarityButton
              size="small"
              variant="soft"
              disabled={disabled}
              onClick={() => onDecide('approve')}
            >
              {t('approve')}
            </ClarityButton>
          ) : (
            <ClarityButton
              size="small"
              variant="danger"
              disabled={disabled}
              onClick={() => onDecide('revoke')}
            >
              {t('revoke')}
            </ClarityButton>
          )}
        </div>
      )}
      {outcome}
    </li>
  );
}

function parametersText(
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
          field: `${familyLabel(t, parameters.family)} · ${fieldLabel(t, parameters.fieldKey)}`,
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

/** The newest version of each lineage, which a new version would follow. */
function latestPerLineage(rules: readonly Rule[]): readonly Rule[] {
  const latest = new Map<string, Rule>();
  for (const rule of rules) {
    const known = latest.get(rule.lineageId);
    if (!known || known.version < rule.version)
      latest.set(rule.lineageId, rule);
  }
  return [...latest.values()];
}
