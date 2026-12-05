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
  channelLabel,
  decisionLabel,
  familyLabel,
  fieldLabel,
  reasonLabel,
  ruleDecisionLabel,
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
  ruleDecisionReceipt,
  ruleReceipt,
  type FormFamily,
  type Observation,
  type ObservationGroup,
  type Rule,
  type RuleDecision,
  type RuleKind,
  type RuleParameters,
  type RuleQuestion,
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
      questions: readonly RuleQuestion[];
      rules: readonly Rule[];
    }>
  | Readonly<{ status: 'denied' | 'error' }>;

/** Where the member acted: the proposal, a question, or a rule. */
type Place =
  'proposal' | Readonly<{ question: string }> | Readonly<{ ruleId: string }>;

/** One write as sent, kept whole with its reading so a retry repeats it exactly. */
type Command = Readonly<{
  at: Place;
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
  | (Outcome & Readonly<{ at: Place }>)
  | Readonly<{ status: 'uncertain'; command: Command }>;

const CHECKS = [
  'cite_piece_category',
  'leave_empty_on_conflict',
  'match_native_field',
] as const;
type Check = (typeof CHECKS)[number];

/** The server's bound on the piece categories of one rule. */
const MAXIMUM_CATEGORIES = 20;

/** The server's bound on the source decisions of one proposed rule. */
const MAXIMUM_SOURCES = 50;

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
      /** The most recent distinct decisions, as many as a rule keeps. */
      reviewIds: readonly string[];
      /** How many distinct decisions the selection holds. */
      selectedCount: number;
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
  const decisions = new Map<string, Observation>();
  for (const group of chosen)
    for (const entry of group.observations)
      decisions.set(entry.reviewId, entry);
  // Newest first; decisions recorded at the same instant keep the server order.
  const newest = [...decisions.values()].sort((a, b) =>
    b.recordedAt.localeCompare(a.recordedAt),
  );
  return {
    status: 'one',
    family: first.family,
    fieldKey: first.fieldKey,
    reviewIds: newest.slice(0, MAXIMUM_SOURCES).map((entry) => entry.reviewId),
    selectedCount: newest.length,
  };
}

function groupKey(group: ObservationGroup): string {
  return `${group.family}/${group.fieldKey}/${group.reasonCode}`;
}

function questionKey(question: RuleQuestion): string {
  return question.ruleIds.join(' ');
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

/** The lineages a new version of this kind may follow for the target's field. */
function lineagesFor(
  rules: readonly Rule[],
  kind: RuleKind,
  chosen: Target,
): readonly Rule[] {
  if (chosen.status !== 'one') return [];
  return latestPerLineage(rules).filter(
    (rule) =>
      rule.kind === kind &&
      rule.family === chosen.family &&
      rule.fieldKey === chosen.fieldKey,
  );
}

const DONE: Readonly<Record<RuleDecision, AgentReviewMessageKey>> = {
  confirm: 'confirmedDone',
  postpone: 'postponedDone',
  dismiss: 'dismissedDone',
  disable: 'disabledDone',
  enable: 'enabledDone',
};

/**
 * Agent improvement in the Settings console (agent audit assistance §10):
 * first the questions PRISMA asks about the rules it suggested from recurring
 * corrections, answered once (Confirm, Not now, Never); then, collapsed, the
 * rules with their history, disabled or re-enabled in one step; then,
 * collapsed, the observations and a manual proposal. Only the server decides
 * who may answer or propose; its refusals are shown as they come.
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
  const [showRules, setShowRules] = useState(false);
  const [showObservations, setShowObservations] = useState(false);
  const formId = useId();
  const rulesId = useId();
  const observationsId = useId();
  const outcome = useRef<HTMLDivElement>(null);
  // The control that sent the write in progress, while it may still hold
  // focus: a one-step answer keeps its button on screen.
  const sender = useRef<Element | null>(null);

  // A write disables the button that sent it, and the reload can move or
  // remove the question or rule answered: focus would fall back to the page,
  // or stay on a button that no longer answers anything. It lands on the
  // outcome where the member acted; focus moved elsewhere is never taken.
  useEffect(() => {
    const focused = document.activeElement;
    if (
      focusFellToPage() ||
      (sender.current !== null && focused === sender.current)
    )
      outcome.current?.focus();
    if (feedback.status !== 'sending') sender.current = null;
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
      if (observations.status === 'ok' && rules.status === 'ok') {
        const improvement = improvementRules(rules.value);
        setView({
          status: 'ready',
          groups: observationGroups(observations.value),
          questions: improvement.questions,
          rules: improvement.rules,
        });
      } else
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
    sender.current = document.activeElement;
    setFeedback({ status: 'sending', command });
    try {
      const result = await transport.write(signal, command.path, command);
      if (signal.aborted) return;
      const next: Feedback =
        result.status === 'error'
          ? { status: 'uncertain', command }
          : { ...command.settle(result), at: command.at };
      setFeedback(next);
      // Only a recorded proposal consumes the selection and the form; an
      // answer on a question or a rule leaves an unsent proposal intact.
      if (next.status === 'done' && command.at === 'proposal') {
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
    decision: RuleDecision,
  ): (result: ApiResult<unknown>) => Outcome {
    return (result) => {
      switch (result.status) {
        case 'ok':
          try {
            ruleDecisionReceipt(result.value);
            return { status: 'done', message: t(DONE[decision]) };
          } catch {
            return refused('writeFailed');
          }
        case 'conflict':
          switch (conflictCode(result)) {
            case 'rule_state_changed':
              return refused('ruleStateChanged');
            case 'newer_version_active':
              return refused('newerVersionActive');
            default:
              return refused('writeFailed');
          }
        case 'unauthorized':
        case 'forbidden':
        case 'notFound':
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

  const { groups, questions, rules } = view;
  const sending = feedback.status === 'sending';
  const chosen = target(groups, selected);
  const regression = regressionSource(groups, selected);
  const lineages = lineagesFor(rules, draft.kind, chosen);
  // A version chosen for another field or kind never reaches the server.
  const lineageId = lineages.some((rule) => rule.lineageId === draft.lineageId)
    ? draft.lineageId
    : '';

  function select(key: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(key);
    else next.delete(key);
    setSelected(next);
    if (
      draft.lineageId &&
      !lineagesFor(rules, draft.kind, target(groups, next)).some(
        (rule) => rule.lineageId === draft.lineageId,
      )
    )
      setDraft({ ...draft, lineageId: '' });
  }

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
        ...(lineageId ? { lineageId } : {}),
      }),
      key: crypto.randomUUID(),
      settle: settleProposal,
    });
  }

  function decide(
    at: Place,
    decision: RuleDecision,
    ruleIds: readonly string[],
  ) {
    void send({
      at,
      path: '/audit-assistance/improvement/rules/decisions',
      body: JSON.stringify({ decision, ruleIds }),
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

  // An outcome is shown where the member acted: on the proposal form, the
  // question or the rule; one no longer shown answers at the top.
  const at =
    feedback.status === 'idle'
      ? undefined
      : 'command' in feedback
        ? feedback.command.at
        : feedback.at;
  const atQuestion =
    at !== undefined && at !== 'proposal' && 'question' in at
      ? at.question
      : undefined;
  const atRule =
    at !== undefined && at !== 'proposal' && 'ruleId' in at
      ? at.ruleId
      : undefined;
  const shown =
    at === undefined ||
    (at === 'proposal' && showObservations) ||
    (atQuestion !== undefined &&
      questions.some((question) => questionKey(question) === atQuestion)) ||
    (atRule !== undefined &&
      showRules &&
      rules.some((rule) => rule.ruleId === atRule));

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
      {!shown && message}
      <ClarityCard title={t('questionsTitle')}>
        <p className="clarity-agent-note">{t('questionsHelp')}</p>
        {questions.length === 0 ? (
          <ClarityEmptyState title={t('questionsEmpty')} />
        ) : (
          <ul className="clarity-agent-list">
            {questions.map((question) => {
              const key = questionKey(question);
              return (
                <QuestionRow
                  key={key}
                  question={question}
                  rules={rules}
                  outcome={key === atQuestion ? message : null}
                  disabled={sending}
                  onAnswer={(decision) =>
                    decide({ question: key }, decision, question.ruleIds)
                  }
                />
              );
            })}
          </ul>
        )}
      </ClarityCard>
      <ClarityCard
        title={t('rulesListTitle')}
        actions={
          <ClarityButton
            size="small"
            variant="quiet"
            aria-expanded={showRules}
            aria-controls={rulesId}
            onClick={() => setShowRules((shownNow) => !shownNow)}
          >
            {showRules
              ? t('hideRules')
              : formatMessage(t('showRules'), { count: rules.length })}
          </ClarityButton>
        }
      >
        {showRules && (
          <div id={rulesId}>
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
                    onDecide={(decision) =>
                      decide({ ruleId: rule.ruleId }, decision, [rule.ruleId])
                    }
                  />
                ))}
              </ul>
            )}
          </div>
        )}
      </ClarityCard>
      <ClarityCard
        title={t('observationsTitle')}
        actions={
          <ClarityButton
            size="small"
            variant="quiet"
            aria-expanded={showObservations}
            aria-controls={observationsId}
            onClick={() => setShowObservations((shownNow) => !shownNow)}
          >
            {showObservations
              ? t('hideObservations')
              : formatMessage(t('showObservations'), {
                  count: groups.length,
                })}
          </ClarityButton>
        }
      >
        {showObservations && (
          <div id={observationsId}>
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
                            onChange={(event) =>
                              select(key, event.target.checked)
                            }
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
                                client:
                                  entry.declaredClient ?? t('notDeclared'),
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
          </div>
        )}
      </ClarityCard>
      {showObservations && (
        <ClarityCard title={t('proposeTitle')}>
          <p className="clarity-agent-note">{t('proposeHelp')}</p>
          {at === 'proposal' && message}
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
              {chosen.selectedCount > chosen.reviewIds.length && (
                <p className="clarity-agent-note">
                  {formatMessage(t('sourceCap'), {
                    kept: chosen.reviewIds.length,
                    total: chosen.selectedCount,
                  })}
                </p>
              )}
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
                    onChange={(categories) =>
                      setDraft({ ...draft, categories })
                    }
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
                          setDraft({
                            ...draft,
                            instruction: event.target.value,
                          })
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
                      value={lineageId}
                      disabled={sending}
                      options={[
                        { value: '', label: t('newLineage') },
                        ...lineages.map((rule) => ({
                          value: rule.lineageId,
                          label: formatMessage(t('lineageVersion'), {
                            kind: ruleKindLabel(t, rule.kind),
                            version: rule.version,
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
                    (draft.kind === 'regression_case' &&
                      regression === undefined)
                  }
                >
                  {t(sending ? 'proposing' : 'submitProposal')}
                </ClarityButton>
              </div>
            </form>
          )}
        </ClarityCard>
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

/**
 * One question about the suggested rules of a field, rendered from the facts
 * the server stored: the corrections behind it, the dossiers, the reasons and
 * what each rule changes once confirmed.
 */
function QuestionRow({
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
        {formatMessage(t('questionFacts'), {
          count: question.corrections,
          dossiers: question.orderReferences.join(', ') || t('noValue'),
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

/** What one suggested rule changes once confirmed, in words. */
function effectText(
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
    rule.instruction,
  ]
    .filter((part) => part !== null)
    .join(' · ');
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
