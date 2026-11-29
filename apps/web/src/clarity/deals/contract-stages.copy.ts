import { defineMessages, useMessages } from '../../localization/messages';

const keys = ['noProjects'] as const;

export const contractStageMessages = defineMessages(keys, {
  ro: { noProjects: 'Nu există încă Proiecte legate de această Afacere.' },
  ru: { noProjects: 'С этой Сделкой пока не связан ни один Проект.' },
  fr: { noProjects: 'Aucun Projet lié à cette Affaire pour le moment.' },
  en: { noProjects: 'No Projects are linked to this Deal yet.' },
});

export function useContractStageCopy() {
  return useMessages(contractStageMessages);
}
