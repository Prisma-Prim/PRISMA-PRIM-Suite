import { defineMessages } from '../localization/messages';

const keys = ['signingOut', 'unconfirmed', 'retry'] as const;

export const desktopAccessMessages = defineMessages(keys, {
  ro: {
    signingOut: 'Se închide sesiunea…',
    unconfirmed:
      'PRISMA nu a putut confirma deconectarea. Aplicația ar putea rula în continuare.',
    retry: 'Încercați din nou',
  },
  ru: {
    signingOut: 'Завершаем сеанс…',
    unconfirmed:
      'PRISMA не удалось подтвердить выход. Возможно, приложение всё ещё работает.',
    retry: 'Повторить попытку',
  },
  fr: {
    signingOut: 'Déconnexion en cours…',
    unconfirmed:
      'PRISMA n’a pas pu confirmer la déconnexion. L’application fonctionne peut-être encore.',
    retry: 'Réessayer',
  },
  en: {
    signingOut: 'Signing out…',
    unconfirmed:
      'PRISMA could not confirm sign-out. The application may still be running.',
    retry: 'Retry',
  },
});
