import { DOSSIER_ITEMS } from '../../certification/certification-decision';
import { defineMessages } from '../../localization/messages';

const keys = [
  'title',
  'scope',
  'markedMissing',
  'compare',
  'unrecorded',
  'pending',
  ...DOSSIER_ITEMS,
] as const;

export const auditPreparationMessages = defineMessages(keys, {
  ro: {
    title: 'Pregătirea auditului · {reference}',
    scope:
      'Lipsa unui răspuns nu dovedește că lipsește un document. Dacă sursa este inaccesibilă sau ilizibilă, ce versiune datată și lizibilă putem verifica?',
    markedMissing: 'Semnalate ca lipsă la verificare',
    compare:
      'Ce sursă datată explică diferența? Comparați valorile în „{register}”.',
    unrecorded: 'Fără înregistrare în dosar',
    pending: 'Înregistrate, în așteptarea verificării umane',
    application:
      'Ce sursă confirmă echivalentul efectiv în normă întreagă, separat de numărul de angajați și de schimburi?',
    application_review:
      'Cine a analizat cererea și unde este consemnat rezultatul?',
    duration:
      'Câte zile de audit au fost confirmate pentru fiecare etapă și pe ce bază?',
    agreement: 'Ce versiune a acordului a fost semnată și la ce dată?',
    team_approval:
      'Cine a aprobat componența echipei și ce versiune a verificat?',
    stage_1_plan: 'Ce plan confirmă datele și domeniul etapei 1?',
    stage_1_report:
      'Unde este consemnată concluzia etapei 1 privind pregătirea pentru etapa 2?',
    stage_2_plan: 'Ce plan confirmă datele și domeniul etapei 2?',
    stage_2_report: 'Ce versiune a raportului prezintă rezultatele etapei 2?',
    participant_lists:
      'Sunt aplicabile listele de participanți și unde le putem verifica?',
    findings_follow_up:
      'Ce răspunsuri și dovezi există pentru fiecare neconformitate aplicabilă?',
    recommendation:
      'Care este recomandarea conducătorului echipei și pe ce se bazează?',
    certificate_data:
      'Ce denumire, adresă și domeniu a confirmat clientul în fiecare limbă?',
  },
  ru: {
    title: 'Подготовка к аудиту · {reference}',
    scope:
      'Отсутствие ответа не означает, что документа нет. Если источник недоступен или не читается, какую разборчивую версию с датой можно проверить?',
    markedMissing: 'Отмечено как отсутствующее при проверке',
    compare:
      'Какой датированный источник объясняет расхождение? Сравните значения в разделе «{register}».',
    unrecorded: 'Нет записи в деле',
    pending: 'Записано, ожидает проверки человеком',
    application:
      'Какой источник подтверждает эквивалент полной занятости отдельно от численности сотрудников и количества смен?',
    application_review: 'Кто рассмотрел заявку и где зафиксирован результат?',
    duration:
      'Сколько дней аудита подтверждено для каждого этапа и на каком основании?',
    agreement: 'Какая версия договора подписана и когда?',
    team_approval: 'Кто утвердил состав группы и какую версию проверил?',
    stage_1_plan: 'Какой план подтверждает даты и область аудита на этапе 1?',
    stage_1_report: 'Где зафиксирован вывод этапа 1 о готовности к этапу 2?',
    stage_2_plan: 'Какой план подтверждает даты и область аудита на этапе 2?',
    stage_2_report: 'Какая версия отчёта содержит результаты этапа 2?',
    participant_lists: 'Нужны ли списки участников и где их можно проверить?',
    findings_follow_up:
      'Какие ответы и доказательства есть по каждому выявленному несоответствию?',
    recommendation: 'Что рекомендует руководитель группы и на каком основании?',
    certificate_data:
      'Какие название, адрес и область сертификации клиент подтвердил на каждом языке?',
  },
  fr: {
    title: 'Préparation de l’audit · {reference}',
    scope:
      'Une question sans réponse ne prouve pas qu’une pièce manque. Si la source est inaccessible ou illisible, quelle version datée et lisible pouvons-nous vérifier ?',
    markedMissing: 'Signalés comme manquants lors de la revue',
    compare:
      'Quelle source datée explique cet écart ? Comparez les valeurs dans « {register} ».',
    unrecorded: 'Sans enregistrement au dossier',
    pending: 'Enregistrés, en attente de vérification humaine',
    application:
      'Quelle source confirme les équivalents temps plein, indépendamment du nombre de salariés et d’équipes ?',
    application_review:
      'Qui a examiné la demande et où le résultat est-il consigné ?',
    duration:
      'Combien de jours d’audit ont été confirmés pour chaque étape et sur quelle base ?',
    agreement: 'Quelle version de l’accord a été signée et à quelle date ?',
    team_approval:
      'Qui a approuvé la composition de l’équipe et quelle version a été examinée ?',
    stage_1_plan: 'Quel plan confirme les dates et le périmètre de l’étape 1 ?',
    stage_1_report:
      'Où le rapport de l’étape 1 indique-t-il si le client est prêt pour l’étape 2 ?',
    stage_2_plan: 'Quel plan confirme les dates et le périmètre de l’étape 2 ?',
    stage_2_report:
      'Quelle version du rapport présente les résultats de l’étape 2 ?',
    participant_lists:
      'Les listes de participants sont-elles nécessaires et où pouvons-nous les vérifier ?',
    findings_follow_up:
      'Quelles réponses et quelles preuves avons-nous pour chaque non-conformité relevée ?',
    recommendation:
      'Que recommande le responsable de l’équipe et sur quelle base ?',
    certificate_data:
      'Quels nom, adresse et périmètre le client a-t-il confirmés dans chaque langue ?',
  },
  en: {
    title: 'Audit preparation · {reference}',
    scope:
      'An unanswered question does not prove a document is missing. If the source is unavailable or unreadable, which dated, legible version can we check?',
    markedMissing: 'Marked missing in the review',
    compare:
      'Which dated source explains the difference? Compare the values in {register}.',
    unrecorded: 'No Case record',
    pending: 'Recorded, awaiting human review',
    application:
      'Which source confirms the effective full-time equivalents separately from headcount and shifts?',
    application_review:
      'Who reviewed the application and where is the outcome recorded?',
    duration:
      'How many audit days were confirmed for each Stage and on what basis?',
    agreement: 'Which version of the agreement was signed and on what date?',
    team_approval:
      'Who approved the team and which version of its membership did they review?',
    stage_1_plan: 'Which plan confirms the Stage 1 dates and scope?',
    stage_1_report:
      'Where does the Stage 1 report assess readiness for Stage 2?',
    stage_2_plan: 'Which plan confirms the Stage 2 dates and scope?',
    stage_2_report: 'Which report version documents the Stage 2 results?',
    participant_lists:
      'Do participant lists apply, and where can we check them?',
    findings_follow_up:
      'Which responses and evidence address each nonconformity raised?',
    recommendation: 'What does the team leader recommend and on what basis?',
    certificate_data:
      'Which name, address and scope did the client confirm in each language?',
  },
});
