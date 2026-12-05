import {
  REGISTER_LANGUAGES,
  type RegisterLanguage,
} from '../certification/certification-register.labels.js';
import type { AuditFormFamily } from './form-models.js';
import {
  RULE_DECISION_LIMIT,
  type ReasonCode,
  type RuleDecision,
  type RuleDecisionChannel,
  type RuleQuestion,
  type RuleView,
} from './review-contract.js';
import { REVIEW_EXPORT_LABELS } from './review-export.labels.js';
import { pieceCategoryText } from './review-export.js';

/**
 * The questions PRISMA asks about its suggested rules, as the agent channel
 * states them (agent audit assistance PRD §10): the human channel's question,
 * plus one self-contained text in the member's language, so a person answers
 * it in the agent conversation without a list or remembered context. The
 * answer is the member's own: asked by their MCP client (elicited) or passed
 * on by the agent (relayed). An agent never decides.
 */

/** The three answers a person gives to one question. */
export const RULE_ANSWERS = ['confirm', 'not_now', 'never'] as const;
export type RuleAnswer = (typeof RULE_ANSWERS)[number];

/** The rule decision each answer records. */
export const RULE_ANSWER_DECISION: Readonly<
  Record<RuleAnswer, Extract<RuleDecision, 'confirm' | 'postpone' | 'dismiss'>>
> = { confirm: 'confirm', not_now: 'postpone', never: 'dismiss' };

/** How the answer reached PRISMA from the agent conversation. */
export const AGENT_ANSWER_CHANNELS = ['elicited', 'relayed'] as const;
export type AgentAnswerChannel = (typeof AGENT_ANSWER_CHANNELS)[number];
const DECISION_CHANNEL: Readonly<
  Record<AgentAnswerChannel, Exclude<RuleDecisionChannel, 'human_channel'>>
> = { elicited: 'agent_elicited', relayed: 'agent_relayed' };

/** The most questions one list returns; answering one brings the next. */
export const AGENT_QUESTION_LIMIT = 20;

export type AgentRuleQuestion = RuleQuestion &
  Readonly<{
    /** The whole question, in the requested language, from stored facts. */
    text: string;
    answers: readonly Readonly<{ answer: RuleAnswer; label: string }>[];
  }>;

export type AgentRuleQuestions = Readonly<{
  language: RegisterLanguage;
  questions: readonly AgentRuleQuestion[];
  /** Whether pending questions were left out by AGENT_QUESTION_LIMIT. */
  truncated: boolean;
}>;

export type AgentRuleAnswer = Readonly<{
  ruleIds: readonly string[];
  answer: RuleAnswer;
  decision: Extract<RuleDecision, 'confirm' | 'postpone' | 'dismiss'>;
  channel: Exclude<RuleDecisionChannel, 'human_channel'>;
}>;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function member<T extends string>(
  values: readonly T[],
  value: unknown,
): T | null {
  return values.find((entry) => entry === value) ?? null;
}

/**
 * `{ruleIds, answer, channel}`, exact keys: the rule ids of one question as
 * listed, one of the three answers, and how the member's answer arrived.
 */
export function parseRuleAnswer(body: unknown): AgentRuleAnswer | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const map = new Map(Object.entries(body));
  if (
    map.size !== 3 ||
    !['ruleIds', 'answer', 'channel'].every((key) => map.has(key))
  )
    return null;
  const answer = member(RULE_ANSWERS, map.get('answer'));
  const channel = member(AGENT_ANSWER_CHANNELS, map.get('channel'));
  const listed = map.get('ruleIds');
  if (
    answer === null ||
    channel === null ||
    !Array.isArray(listed) ||
    listed.length < 1 ||
    listed.length > RULE_DECISION_LIMIT
  )
    return null;
  const ruleIds: string[] = [];
  for (const entry of listed) {
    const id = typeof entry === 'string' ? entry.toLowerCase() : null;
    if (id === null || !UUID.test(id) || ruleIds.includes(id)) return null;
    ruleIds.push(id);
  }
  return {
    ruleIds,
    answer,
    decision: RULE_ANSWER_DECISION[answer],
    channel: DECISION_CHANNEL[channel],
  };
}

/** `language` (en, fr, ro or ru; en by default) and an optional `ruleId`. */
export function parseQuestionQuery(
  query: unknown,
): Readonly<{ language: RegisterLanguage; ruleId: string | null }> | null {
  if (query === undefined || query === null)
    return { language: 'en', ruleId: null };
  if (typeof query !== 'object' || Array.isArray(query)) return null;
  const map = new Map(Object.entries(query));
  for (const key of map.keys())
    if (key !== 'language' && key !== 'ruleId') return null;
  const languageValue = map.get('language');
  const language =
    languageValue === undefined
      ? 'en'
      : member(REGISTER_LANGUAGES, languageValue);
  const ruleValue = map.get('ruleId');
  const ruleId =
    typeof ruleValue === 'string' && UUID.test(ruleValue.toLowerCase())
      ? ruleValue.toLowerCase()
      : null;
  if (language === null || (ruleValue !== undefined && ruleId === null))
    return null;
  return { language, ruleId };
}

/** The sentences of a question, one set per language. */
interface QuestionTexts {
  intro: string;
  noDossier: string;
  effects: string;
  citeBlock: string;
  citeFlag: string;
  emptyOnConflictBlock: string;
  emptyOnConflictFlag: string;
  matchFieldBlock: string;
  matchFieldFlag: string;
  preferCategories: string;
  instruction: string;
  regressionValue: string;
  regressionEmpty: string;
  oneDossier: string;
  answer: string;
  postponed: string;
  or: string;
  answers: Readonly<Record<RuleAnswer, string>>;
  reasons: Readonly<Record<ReasonCode, string>>;
}

// The reason and answer texts are copied from the Clarity catalogue
// apps/web/src/clarity/agent-review/agent-review.copy.ts, so the agent
// conversation names them as the review screen does: change them together.
const TEXTS: Readonly<Record<RegisterLanguage, QuestionTexts>> = {
  en: {
    intro:
      'PRISMA asks about the field “{field}” of the form “{family}”. People corrected the agent’s proposal for this field; corrections: {count}; dossiers: {dossiers}; reasons: {reasons}.',
    noDossier: 'none known',
    effects: 'If you confirm: {effects}.',
    citeBlock:
      'a value of this field in a later agent draft is refused unless it cites a piece of type {categories}',
    citeFlag:
      'a value of this field in a later agent draft is flagged for review unless it cites a piece of type {categories}',
    emptyOnConflictBlock:
      'a value of this field is refused when the dossier pieces contradict each other on it',
    emptyOnConflictFlag:
      'a value of this field is flagged for review when the dossier pieces contradict each other on it',
    matchFieldBlock:
      'a value of this field is refused unless it equals the field “{field}” of the form “{family}”',
    matchFieldFlag:
      'a value of this field is flagged for review unless it equals the field “{field}” of the form “{family}”',
    preferCategories: 'the agent is told to take this field from {categories}',
    instruction: 'the agent receives this instruction: “{instruction}”',
    regressionValue:
      'later agent drafts for dossier {dossier} are flagged when this field differs from the value a person corrected',
    regressionEmpty:
      'later agent drafts for dossier {dossier} are flagged when they propose a value for this field, which a person left empty',
    oneDossier: 'one dossier',
    answer:
      'Answer {confirm} to apply these rules, {not_now} to be asked again later, or {never} to dismiss them for good. Nothing applies before a person confirms.',
    postponed: 'This question was postponed on {date}.',
    or: ' or ',
    answers: { confirm: 'Confirm', not_now: 'Not now', never: 'Never' },
    reasons: {
      wrong_source: 'Wrong source',
      unsupported_value: 'Value not supported by the source',
      wrong_format: 'Wrong format',
      missed_contradiction: 'Missed contradiction',
      omission: 'Omission',
      other: 'Other reason',
    },
  },
  fr: {
    intro:
      'PRISMA pose une question sur le champ « {field} » du formulaire « {family} ». Des personnes ont corrigé la proposition de l’agent pour ce champ ; corrections : {count} ; dossiers : {dossiers} ; motifs : {reasons}.',
    noDossier: 'aucun connu',
    effects: 'Si vous confirmez : {effects}.',
    citeBlock:
      'une valeur de ce champ dans un futur brouillon de l’agent est refusée si elle ne cite pas une pièce de type {categories}',
    citeFlag:
      'une valeur de ce champ dans un futur brouillon de l’agent est signalée pour vérification si elle ne cite pas une pièce de type {categories}',
    emptyOnConflictBlock:
      'une valeur de ce champ est refusée lorsque les pièces du dossier se contredisent à son sujet',
    emptyOnConflictFlag:
      'une valeur de ce champ est signalée pour vérification lorsque les pièces du dossier se contredisent à son sujet',
    matchFieldBlock:
      'une valeur de ce champ est refusée si elle diffère du champ « {field} » du formulaire « {family} »',
    matchFieldFlag:
      'une valeur de ce champ est signalée pour vérification si elle diffère du champ « {field} » du formulaire « {family} »',
    preferCategories: 'l’agent est invité à prendre ce champ dans {categories}',
    instruction: 'l’agent reçoit cette consigne : « {instruction} »',
    regressionValue:
      'les futurs brouillons de l’agent pour le dossier {dossier} sont signalés lorsque ce champ diffère de la valeur corrigée par une personne',
    regressionEmpty:
      'les futurs brouillons de l’agent pour le dossier {dossier} sont signalés lorsqu’ils proposent une valeur pour ce champ, qu’une personne a laissé vide',
    oneDossier: 'un dossier',
    answer:
      'Répondez {confirm} pour appliquer ces règles, {not_now} pour que la question revienne plus tard, ou {never} pour les écarter définitivement. Rien ne s’applique avant la confirmation d’une personne.',
    postponed: 'Cette question a été reportée le {date}.',
    or: ' ou ',
    answers: {
      confirm: 'Confirmer',
      not_now: 'Pas maintenant',
      never: 'Jamais',
    },
    reasons: {
      wrong_source: 'Mauvaise source',
      unsupported_value: 'Valeur non étayée par la source',
      wrong_format: 'Mauvais format',
      missed_contradiction: 'Contradiction non signalée',
      omission: 'Omission',
      other: 'Autre motif',
    },
  },
  ro: {
    intro:
      'PRISMA întreabă despre câmpul „{field}” din formularul „{family}”. Unele persoane au corectat propunerea agentului pentru acest câmp; corecturi: {count}; dosare: {dossiers}; motive: {reasons}.',
    noDossier: 'niciunul cunoscut',
    effects: 'Dacă confirmați: {effects}.',
    citeBlock:
      'o valoare a acestui câmp într-o ciornă viitoare a agentului este respinsă dacă nu citează o piesă de tipul {categories}',
    citeFlag:
      'o valoare a acestui câmp într-o ciornă viitoare a agentului este semnalată pentru verificare dacă nu citează o piesă de tipul {categories}',
    emptyOnConflictBlock:
      'o valoare a acestui câmp este respinsă atunci când piesele dosarului se contrazic în privința lui',
    emptyOnConflictFlag:
      'o valoare a acestui câmp este semnalată pentru verificare atunci când piesele dosarului se contrazic în privința lui',
    matchFieldBlock:
      'o valoare a acestui câmp este respinsă dacă diferă de câmpul „{field}” din formularul „{family}”',
    matchFieldFlag:
      'o valoare a acestui câmp este semnalată pentru verificare dacă diferă de câmpul „{field}” din formularul „{family}”',
    preferCategories: 'agentului i se cere să ia acest câmp din {categories}',
    instruction: 'agentul primește această instrucțiune: „{instruction}”',
    regressionValue:
      'ciornele viitoare ale agentului pentru dosarul {dossier} sunt semnalate când acest câmp diferă de valoarea corectată de o persoană',
    regressionEmpty:
      'ciornele viitoare ale agentului pentru dosarul {dossier} sunt semnalate când propun o valoare pentru acest câmp, pe care o persoană l-a lăsat gol',
    oneDossier: 'un dosar',
    answer:
      'Răspundeți {confirm} pentru a aplica aceste reguli, {not_now} pentru a fi întrebat din nou mai târziu sau {never} pentru a le respinge definitiv. Nimic nu se aplică înainte ca o persoană să confirme.',
    postponed: 'Această întrebare a fost amânată la {date}.',
    or: ' sau ',
    answers: { confirm: 'Confirmați', not_now: 'Nu acum', never: 'Niciodată' },
    reasons: {
      wrong_source: 'Sursă greșită',
      unsupported_value: 'Valoare nesusținută de sursă',
      wrong_format: 'Format greșit',
      missed_contradiction: 'Contradicție nesemnalată',
      omission: 'Omisiune',
      other: 'Alt motiv',
    },
  },
  ru: {
    intro:
      'PRISMA задаёт вопрос о поле «{field}» формы «{family}». Люди исправляли предложение агента для этого поля; исправлений: {count}; досье: {dossiers}; причины: {reasons}.',
    noDossier: 'неизвестны',
    effects: 'Если вы подтвердите: {effects}.',
    citeBlock:
      'значение этого поля в следующем черновике агента отклоняется, если оно не ссылается на документ типа {categories}',
    citeFlag:
      'значение этого поля в следующем черновике агента отмечается для проверки, если оно не ссылается на документ типа {categories}',
    emptyOnConflictBlock:
      'значение этого поля отклоняется, когда документы досье противоречат друг другу по нему',
    emptyOnConflictFlag:
      'значение этого поля отмечается для проверки, когда документы досье противоречат друг другу по нему',
    matchFieldBlock:
      'значение этого поля отклоняется, если оно отличается от поля «{field}» формы «{family}»',
    matchFieldFlag:
      'значение этого поля отмечается для проверки, если оно отличается от поля «{field}» формы «{family}»',
    preferCategories: 'агенту предлагается брать это поле из {categories}',
    instruction: 'агент получает указание: «{instruction}»',
    regressionValue:
      'следующие черновики агента для досье {dossier} отмечаются, если это поле отличается от значения, исправленного человеком',
    regressionEmpty:
      'следующие черновики агента для досье {dossier} отмечаются, если они предлагают значение для этого поля, которое человек оставил пустым',
    oneDossier: 'одного досье',
    answer:
      'Ответьте «{confirm}», чтобы применить эти правила, «{not_now}», чтобы вопрос вернулся позже, или «{never}», чтобы отклонить их окончательно. Ничего не применяется, пока человек не подтвердит.',
    postponed: 'Этот вопрос был отложен {date}.',
    or: ' или ',
    answers: { confirm: 'Подтвердить', not_now: 'Не сейчас', never: 'Никогда' },
    reasons: {
      wrong_source: 'Неверный источник',
      unsupported_value: 'Значение не подтверждено источником',
      wrong_format: 'Неверный формат',
      missed_contradiction: 'Пропущенное противоречие',
      omission: 'Пропуск',
      other: 'Другая причина',
    },
  },
};

function fill(template: string, values: Readonly<Record<string, string>>) {
  return template.replace(/\{([a-z_]+)\}/gu, (whole, name: string) =>
    Object.hasOwn(values, name) ? (values[name] ?? whole) : whole,
  );
}

/** The answers in the requested language, in the order of RULE_ANSWERS. */
export function ruleAnswers(
  language: RegisterLanguage,
): AgentRuleQuestion['answers'] {
  return RULE_ANSWERS.map((answer) => ({
    answer,
    label: TEXTS[language].answers[answer],
  }));
}

/**
 * The whole question in one language: the form and field, the corrections
 * behind it (how many, in which dossiers by order reference, for which
 * reasons), what each rule changes once confirmed, and the three answers.
 * No value a person corrected is repeated: it stays in PRISMA.
 */
export function ruleQuestionText(
  question: RuleQuestion,
  rules: readonly RuleView[],
  language: RegisterLanguage,
): string {
  const texts = TEXTS[language];
  const labels = REVIEW_EXPORT_LABELS[language];
  const familyText = (family: AuditFormFamily) => labels.family[family];
  const fieldText = (fieldKey: string) => labels.field[fieldKey] ?? fieldKey;
  const categoriesText = (categories: readonly string[]) =>
    categories
      .map((category) => `“${pieceCategoryText(labels, category)}”`)
      .join(texts.or);
  const dossierOf = new Map<string, string>();
  for (const rule of rules)
    for (const origin of rule.origin)
      dossierOf.set(origin.caseId, origin.orderReference);
  const effects: string[] = [];
  for (const rule of rules) {
    const parameters = rule.parameters;
    if ('check' in parameters) {
      const block = rule.severity !== 'flag';
      switch (parameters.check) {
        case 'cite_piece_category':
          effects.push(
            fill(block ? texts.citeBlock : texts.citeFlag, {
              categories: categoriesText(parameters.categories),
            }),
          );
          break;
        case 'leave_empty_on_conflict':
          effects.push(
            block ? texts.emptyOnConflictBlock : texts.emptyOnConflictFlag,
          );
          break;
        case 'match_native_field':
          effects.push(
            fill(block ? texts.matchFieldBlock : texts.matchFieldFlag, {
              field: fieldText(parameters.fieldKey),
              family: familyText(parameters.family),
            }),
          );
          break;
      }
    } else if ('preferPieceCategories' in parameters) {
      if (parameters.preferPieceCategories.length > 0)
        effects.push(
          fill(texts.preferCategories, {
            categories: categoriesText(parameters.preferPieceCategories),
          }),
        );
      // A generated instruction says what the preferred categories say.
      if (rule.instruction !== null && rule.generatedInstruction === null)
        effects.push(
          fill(texts.instruction, { instruction: rule.instruction }),
        );
    } else {
      const dossier = dossierOf.get(parameters.caseId) ?? texts.oneDossier;
      effects.push(
        fill(
          'expectedValue' in parameters
            ? texts.regressionValue
            : texts.regressionEmpty,
          { dossier },
        ),
      );
    }
  }
  const sentences = [
    fill(texts.intro, {
      field: fieldText(question.fieldKey),
      family: familyText(question.family),
      count: String(question.corrections),
      dossiers: question.orderReferences.length
        ? question.orderReferences.join(', ')
        : texts.noDossier,
      reasons: question.reasonCodes.length
        ? question.reasonCodes.map((code) => texts.reasons[code]).join(', ')
        : texts.noDossier,
    }),
    fill(texts.effects, { effects: effects.join('; ') }),
    fill(texts.answer, texts.answers),
  ];
  if (question.postponedAt !== null)
    sentences.push(
      fill(texts.postponed, { date: question.postponedAt.slice(0, 10) }),
    );
  return sentences.join(' ');
}
