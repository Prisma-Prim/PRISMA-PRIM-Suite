import { defineMessages, useMessages } from '../../localization/messages';

/**
 * The Clarity entry screens reuse the existing welcome, access, invitation and
 * callback texts; only what Clarity adds lives here.
 */
const keys = ['chatGptConnection'] as const;

export const clarityEntryMessages = defineMessages(keys, {
  ro: { chatGptConnection: 'Conectarea ChatGPT' },
  ru: { chatGptConnection: 'Подключение ChatGPT' },
  fr: { chatGptConnection: 'Connexion de ChatGPT' },
  en: { chatGptConnection: 'ChatGPT connection' },
});

export function useClarityEntryCopy() {
  const message = useMessages(clarityEntryMessages);
  return { chatGptConnection: message('chatGptConnection') };
}
