import { defineMessages } from '../../localization/messages';

const keys = [
  'title',
  'revision',
  'digest',
  'notice',
  'clock',
  'listen',
  'stop',
  'pending',
  'empty',
  'truncated',
  'unavailable',
  'retry',
  'playFailed',
  'loadingFailed',
] as const;

export const caseAudioMessages = defineMessages(keys, {
  en: {
    title: 'Case recording',
    revision: 'Version {n}',
    digest: 'SHA-256 · {prefix}…',
    notice:
      'The excerpts match this recording. The auditor decides what they prove.',
    clock: 'In the original: {offset} + {local} in the clip',
    listen: 'Listen {interval}',
    stop: 'Stop',
    pending: 'Checking access…',
    empty: 'No checked excerpts for you in this version.',
    truncated: 'Only your 25 most recent checks are shown.',
    unavailable:
      'This excerpt is no longer available. Reload to check the current version and your access.',
    retry: 'Reload',
    playFailed: 'Cannot verify or play this excerpt. Reload and try again.',
    loadingFailed: 'Cannot check the recording right now.',
  },
  ro: {
    title: 'Înregistrarea dosarului',
    revision: 'Versiunea {n}',
    digest: 'SHA-256 · {prefix}…',
    notice:
      'Fragmentele corespund acestei înregistrări. Auditorul decide ce demonstrează acestea.',
    clock: 'În original: {offset} + {local} în fragment',
    listen: 'Ascultă {interval}',
    stop: 'Oprește',
    pending: 'Se verifică accesul…',
    empty: 'Nu ai fragmente verificate în această versiune.',
    truncated: 'Sunt afișate doar ultimele tale 25 de verificări.',
    unavailable:
      'Fragmentul nu mai este disponibil. Reîncarcă pentru a verifica versiunea actuală și dreptul de acces.',
    retry: 'Reîncarcă',
    playFailed:
      'Fragmentul nu poate fi verificat sau redat. Reîncarcă și încearcă din nou.',
    loadingFailed: 'Înregistrarea nu poate fi verificată momentan.',
  },
  ru: {
    title: 'Запись по делу',
    revision: 'Версия {n}',
    digest: 'SHA-256 · {prefix}…',
    notice:
      'Фрагменты соответствуют этой записи. Аудитор решает, что они доказывают.',
    clock: 'В оригинале: {offset} + {local} во фрагменте',
    listen: 'Прослушать {interval}',
    stop: 'Остановить',
    pending: 'Проверка доступа…',
    empty: 'У вас нет проверенных фрагментов в этой версии.',
    truncated: 'Показаны только ваши последние 25 проверок.',
    unavailable:
      'Фрагмент больше не доступен. Обновите список, чтобы проверить версию записи и права доступа.',
    retry: 'Обновить',
    playFailed:
      'Не удалось проверить или воспроизвести фрагмент. Обновите список и повторите попытку.',
    loadingFailed: 'Сейчас не удаётся проверить запись.',
  },
  fr: {
    title: 'Enregistrement du dossier',
    revision: 'Version {n}',
    digest: 'SHA-256 · {prefix}…',
    notice:
      'Les extraits correspondent à cet enregistrement. L’auditeur décide de ce qu’ils prouvent.',
    clock: 'Dans l’original : {offset} + {local} dans le segment',
    listen: 'Écouter {interval}',
    stop: 'Arrêter',
    pending: 'Vérification de l’accès…',
    empty: 'Aucun extrait vérifié pour vous dans cette version.',
    truncated: 'Seuls vos 25 derniers contrôles sont affichés.',
    unavailable:
      'Cet extrait n’est plus disponible. Rechargez la liste pour vérifier la version en cours et vos droits.',
    retry: 'Recharger',
    playFailed:
      'Impossible de vérifier ou de lire cet extrait. Rechargez la liste et réessayez.',
    loadingFailed: 'Impossible de vérifier l’enregistrement actuellement.',
  },
});
