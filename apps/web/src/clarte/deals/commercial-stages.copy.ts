import { defineMessages, useMessages } from '../../localization/messages';

const keys = [
  'costingSummary',
  'offerPathTitle',
  'offerPathPrepared',
  'offerPathDecision',
  'offerPathTransmission',
  'offerPathResponse',
  'offerPathNone',
  'offerPathNoneHelp',
  'decideEstimate',
  'decideOffer',
] as const;

export type CommercialStageMessageKey = (typeof keys)[number];

/** The Costing and Offer stages of the deal page (#1534). */
export const commercialStageMessages = defineMessages(keys, {
  ro: {
    costingSummary: 'Pe scurt',
    offerPathTitle: 'Etapele Ofertei',
    offerPathPrepared: 'Pregătită',
    offerPathDecision: 'Decizie internă',
    offerPathTransmission: 'Transmitere simulată',
    offerPathResponse: 'Răspunsul Clientului',
    offerPathNone: 'Nicio Ofertă pregătită deocamdată.',
    offerPathNoneHelp:
      'Pregătiți versiunea 1 dintr-un calcul de preț, dintr-o estimare aprobată sau din modelul aprobat.',
    decideEstimate: 'Decideți versiunea {version} a estimării',
    decideOffer: 'Decideți versiunea {version} a Ofertei',
  },
  ru: {
    costingSummary: 'Кратко',
    offerPathTitle: 'Этапы Оферты',
    offerPathPrepared: 'Подготовлена',
    offerPathDecision: 'Внутреннее решение',
    offerPathTransmission: 'Симуляция отправки',
    offerPathResponse: 'Ответ Клиента',
    offerPathNone: 'Оферта ещё не подготовлена.',
    offerPathNoneHelp:
      'Подготовьте версию 1 из расчёта цены, из утверждённой оценки или из утверждённой модели.',
    decideEstimate: 'Решение по версии {version} оценки',
    decideOffer: 'Решение по версии {version} Оферты',
  },
  fr: {
    costingSummary: 'En bref',
    offerPathTitle: 'Étapes de l’Offre',
    offerPathPrepared: 'Préparée',
    offerPathDecision: 'Décision interne',
    offerPathTransmission: 'Transmission simulée',
    offerPathResponse: 'Réponse du Client',
    offerPathNone: 'Aucune Offre préparée pour l’instant.',
    offerPathNoneHelp:
      'Préparez la version 1 à partir d’un calcul de prix, d’une estimation approuvée ou du modèle approuvé.',
    decideEstimate: 'Décider la version {version} de l’estimation',
    decideOffer: 'Décider la version {version} de l’Offre',
  },
  en: {
    costingSummary: 'At a glance',
    offerPathTitle: 'Offer path',
    offerPathPrepared: 'Prepared',
    offerPathDecision: 'Internal decision',
    offerPathTransmission: 'Simulated transmission',
    offerPathResponse: 'Client response',
    offerPathNone: 'No Offer prepared yet.',
    offerPathNoneHelp:
      'Prepare version 1 from a pricing snapshot, an approved estimate or the approved model.',
    decideEstimate: 'Decide estimate version {version}',
    decideOffer: 'Decide Offer version {version}',
  },
});

export function useCommercialStageCopy() {
  return useMessages(commercialStageMessages);
}
