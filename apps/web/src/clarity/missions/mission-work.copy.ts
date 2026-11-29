import { defineMessages, useMessages } from '../../localization/messages';

const keys = [
  'activity',
  'expectedResult',
  'applicability',
  'observation',
  'lastUpdated',
  'reviewActivities',
  'recordReview',
] as const;
export const missionWorkMessages = defineMessages(keys, {
  ro: {
    activity: 'Activitate',
    expectedResult: 'Rezultat așteptat',
    applicability: 'Aplicabilitate',
    observation: 'Observație',
    lastUpdated: 'Ultima actualizare',
    reviewActivities: 'Activități și rezultate de verificat',
    recordReview: 'Adaugă o revizuire',
  },
  ru: {
    activity: 'Действие',
    expectedResult: 'Ожидаемый результат',
    applicability: 'Применимость',
    observation: 'Наблюдение',
    lastUpdated: 'Последнее изменение',
    reviewActivities: 'Действия и результаты для проверки',
    recordReview: 'Добавить заключение',
  },
  fr: {
    activity: 'Activité',
    expectedResult: 'Résultat attendu',
    applicability: 'Applicabilité',
    observation: 'Observation',
    lastUpdated: 'Dernière mise à jour',
    reviewActivities: 'Activités et résultats à examiner',
    recordReview: 'Ajouter une revue',
  },
  en: {
    activity: 'Activity',
    expectedResult: 'Expected result',
    applicability: 'Applicability',
    observation: 'Observation',
    lastUpdated: 'Last updated',
    reviewActivities: 'Activities and results to review',
    recordReview: 'Add a results review',
  },
});

export function useMissionWorkCopy() {
  return useMessages(missionWorkMessages);
}
