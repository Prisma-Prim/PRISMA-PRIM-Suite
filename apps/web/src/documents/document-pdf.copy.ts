import {
  defineMessages,
  formatMessage,
  useMessages,
} from '../localization/messages';
import { MAXIMUM_DOCUMENT_PDF_BYTES } from './document-pdf-bound';
import type { DocumentPdfRefusal } from './document-pdf-refusal';

const keys = [
  'title',
  'fileLabel',
  'fileHelp',
  'save',
  'saving',
  'saved',
  'invalid',
  'denied',
  'uncertain',
  'retry',
  'reload',
  'conflict',
  'absent',
  'preserved',
  'download',
  'downloading',
  'downloadFailed',
  'downloadDenied',
  'storedBy',
  'storedAt',
  'readerBundle',
  'uploaderBundle',
  'readerPrerequisites',
  'uploaderPrerequisites',
  'readerGranted',
  'readerRevoked',
  'uploaderGranted',
  'uploaderRevoked',
  'unsafe',
  'unavailable',
  'history',
  'older',
  'current',
  'historyFailed',
  'refusedTooLarge',
  'refusedEmpty',
  'refusedNotPdf',
  'refusedNameNotPdf',
  'refusedNameTooLong',
  'refusedNameUnsafe',
  'refusedHeader',
  'refusedEnd',
  'refusedEncrypted',
  'refusedUnreadable',
  'refusedRequest',
  'refusedTransfer',
] as const;
export const documentPdfMessages = defineMessages(keys, {
  ro: {
    refusedTooLarge:
      'Fișierul depășește {mebibytes} MiB, dimensiunea maximă acceptată. Alege un PDF mai mic.',
    refusedEmpty: 'Fișierul este gol. Alege PDF-ul complet.',
    refusedNotPdf:
      'Fișierul nu este un PDF. Alege un fișier PDF sau exportă mai întâi documentul ca PDF.',
    refusedNameNotPdf:
      'Numele fișierului trebuie să se termine cu .pdf, de exemplu raport.pdf. Redenumește fișierul, apoi alege-l din nou.',
    refusedNameTooLong:
      'Numele fișierului are mai mult de 120 de caractere. Scurtează-l, apoi alege din nou fișierul.',
    refusedNameUnsafe:
      'Numele fișierului începe sau se termină cu un spațiu ori conține o bară oblică, o bară oblică inversă sau un caracter invizibil. Redenumește fișierul, apoi alege-l din nou.',
    refusedHeader:
      'Fișierul nu începe ca un PDF. Poate fi un alt tip de fișier redenumit în .pdf. Exportă din nou documentul ca PDF, apoi alege fișierul nou.',
    refusedEnd:
      'Fișierul nu se termină ca un PDF complet. Este posibil să fi fost trunchiat la descărcare sau la copiere. Obține din nou fișierul complet, apoi alege-l.',
    refusedEncrypted:
      'PDF-ul este protejat cu parolă sau criptat. Salvează o copie fără protecție, apoi alege acea copie.',
    refusedUnreadable:
      'Conținutul acestui PDF nu poate fi citit. Fișierul poate fi deteriorat. Exportă din nou documentul ca PDF, apoi alege fișierul nou.',
    refusedRequest:
      'Încărcarea nu a putut fi pregătită. Reîncarcă pagina, apoi încearcă din nou.',
    refusedTransfer: 'Fișierul nu a ajuns complet. Încearcă din nou.',
    unavailable:
      'Scanarea nu este disponibilă. PDF-ul nu a fost păstrat. Încearcă din nou când scanarea este disponibilă.',
    unsafe: 'PDF-ul nu a trecut verificarea antivirus. Alege un alt fișier.',
    history: 'Istoricul PDF-urilor',
    older: 'PDF-uri mai vechi',
    current: 'PDF curent',
    historyFailed: 'Istoricul PDF-urilor nu a putut fi încărcat.',
    title: 'PDF păstrat',
    fileLabel: 'Alege fișierul PDF',
    fileHelp:
      'PDF de cel mult {mebibytes} MiB. Fișierul este verificat înainte de păstrare.',
    save: 'Păstrează PDF-ul',
    saving: 'PDF-ul este verificat și păstrat…',
    saved: 'PDF-ul a fost păstrat.',
    invalid:
      'Alege un PDF de cel mult {mebibytes} MiB, cu un nume de fișier valid.',
    denied: 'Nu mai ai dreptul de a păstra acest PDF.',
    uncertain:
      'Rezultatul încărcării este incert. Poți reîncerca exact același fișier.',
    retry: 'Reîncearcă același PDF',
    reload: 'Reîncarcă Documentul și Versiunile',
    conflict: 'Documentul s-a schimbat. Reîncarcă înainte de o nouă încercare.',
    absent: 'Această Versiune nu are încă un PDF păstrat.',
    preserved:
      'Fișierele încărcate se păstrează. O Versiune oficială se corectează printr-o Versiune nouă; nimic nu se șterge.',
    download: 'Descarcă PDF-ul Versiunii {version}',
    downloading: 'PDF-ul se descarcă…',
    downloadFailed: 'PDF-ul nu a putut fi descărcat. Poți încerca din nou.',
    downloadDenied: 'Citirea metadatelor nu acordă acces la fișierul PDF.',
    storedBy: 'Păstrat de {actor}',
    storedAt: 'Păstrat la',
    readerBundle: 'Cititor de PDF-uri confidențiale ale Companiei',
    uploaderBundle: 'Încărcare de PDF-uri confidențiale ale Companiei',
    readerPrerequisites:
      'Permite doar citirea conținutului PDF. Contextul Companiei, citirea Clientului și metadatele Documentului trebuie autorizate separat.',
    uploaderPrerequisites:
      'Permite doar încărcarea PDF-urilor de lucru. Citirea conținutului, metadatele și gestionarea Versiunilor trebuie autorizate separat.',
    readerGranted: 'a acordat citirea PDF-urilor confidențiale ale Companiei',
    readerRevoked: 'a revocat citirea PDF-urilor confidențiale ale Companiei',
    uploaderGranted:
      'a acordat încărcarea PDF-urilor confidențiale ale Companiei',
    uploaderRevoked:
      'a revocat încărcarea PDF-urilor confidențiale ale Companiei',
  },
  ru: {
    refusedTooLarge:
      'Файл больше {mebibytes} МиБ, максимального допустимого размера. Выберите PDF меньшего размера.',
    refusedEmpty: 'Файл пуст. Выберите полный PDF.',
    refusedNotPdf:
      'Этот файл не является PDF. Выберите файл PDF или сначала экспортируйте документ в PDF.',
    refusedNameNotPdf:
      'Имя файла должно заканчиваться на .pdf, например report.pdf. Переименуйте файл и выберите его снова.',
    refusedNameTooLong:
      'Имя файла длиннее 120 символов. Сократите его и выберите файл снова.',
    refusedNameUnsafe:
      'Имя файла начинается или заканчивается пробелом либо содержит косую черту, обратную косую черту или невидимый символ. Переименуйте файл и выберите его снова.',
    refusedHeader:
      'Файл начинается не так, как PDF. Возможно, это файл другого типа, переименованный в .pdf. Экспортируйте документ в PDF заново и выберите новый файл.',
    refusedEnd:
      'Файл заканчивается не так, как полный PDF. Возможно, он был обрезан при скачивании или копировании. Получите полный файл заново и выберите его.',
    refusedEncrypted:
      'PDF защищён паролем или зашифрован. Сохраните копию без защиты и выберите её.',
    refusedUnreadable:
      'Содержимое этого PDF не удаётся прочитать. Возможно, файл повреждён. Экспортируйте документ в PDF заново и выберите новый файл.',
    refusedRequest:
      'Не удалось подготовить загрузку. Обновите страницу и повторите попытку.',
    refusedTransfer: 'Файл получен не полностью. Повторите попытку.',
    unavailable:
      'Проверка недоступна. PDF не сохранён. Повторите попытку, когда проверка станет доступна.',
    unsafe: 'PDF не прошёл антивирусную проверку. Выберите другой файл.',
    history: 'История PDF',
    older: 'Предыдущие PDF',
    current: 'Текущий PDF',
    historyFailed: 'Не удалось загрузить историю PDF.',
    title: 'Сохранённый PDF',
    fileLabel: 'Выберите файл PDF',
    fileHelp:
      'PDF размером не более {mebibytes} МиБ. Файл проверяется перед сохранением.',
    save: 'Сохранить PDF',
    saving: 'PDF проверяется и сохраняется…',
    saved: 'PDF сохранён.',
    invalid:
      'Выберите PDF размером не более {mebibytes} МиБ с допустимым именем файла.',
    denied: 'У вас больше нет права сохранять этот PDF.',
    uncertain:
      'Результат загрузки неизвестен. Можно повторить отправку точно того же файла.',
    retry: 'Повторить тот же PDF',
    reload: 'Обновить Документ и Версии',
    conflict: 'Документ изменился. Обновите его перед новой попыткой.',
    absent: 'Для этой Версии ещё нет сохранённого PDF.',
    preserved:
      'Все загруженные файлы сохраняются. Официальная Версия исправляется новой Версией; удаление невозможно.',
    download: 'Скачать PDF Версии {version}',
    downloading: 'PDF скачивается…',
    downloadFailed: 'Не удалось скачать PDF. Можно повторить попытку.',
    downloadDenied: 'Чтение метаданных не даёт доступа к файлу PDF.',
    storedBy: 'Сохранил: {actor}',
    storedAt: 'Время сохранения',
    readerBundle: 'Чтение конфиденциальных PDF Компании',
    uploaderBundle: 'Загрузка конфиденциальных PDF Компании',
    readerPrerequisites:
      'Даёт только право читать содержимое PDF. Контекст Компании, чтение Клиента и метаданных Документа разрешаются отдельно.',
    uploaderPrerequisites:
      'Даёт только право загружать рабочие PDF. Чтение содержимого и метаданных, а также управление Версиями разрешаются отдельно.',
    readerGranted: 'предоставил чтение конфиденциальных PDF Компании',
    readerRevoked: 'отозвал чтение конфиденциальных PDF Компании',
    uploaderGranted: 'предоставил загрузку конфиденциальных PDF Компании',
    uploaderRevoked: 'отозвал загрузку конфиденциальных PDF Компании',
  },
  fr: {
    refusedTooLarge:
      'Ce fichier dépasse {mebibytes} Mio, la taille maximale acceptée. Choisissez un PDF plus léger.',
    refusedEmpty: 'Ce fichier est vide. Choisissez le PDF complet.',
    refusedNotPdf:
      'Ce fichier n’est pas un PDF. Choisissez un fichier PDF, ou exportez d’abord le document en PDF.',
    refusedNameNotPdf:
      'Le nom du fichier doit se terminer par .pdf, par exemple rapport.pdf. Renommez le fichier, puis choisissez-le de nouveau.',
    refusedNameTooLong:
      'Le nom du fichier dépasse 120 caractères. Raccourcissez-le, puis choisissez de nouveau le fichier.',
    refusedNameUnsafe:
      'Le nom du fichier commence ou finit par un espace, ou contient une barre oblique, une barre oblique inverse ou un caractère invisible. Renommez le fichier, puis choisissez-le de nouveau.',
    refusedHeader:
      'Ce fichier ne commence pas comme un PDF. Il s’agit peut-être d’un autre type de fichier renommé en .pdf. Exportez de nouveau le document en PDF, puis choisissez le nouveau fichier.',
    refusedEnd:
      'Ce fichier ne se termine pas comme un PDF complet. Il a peut-être été coupé pendant un téléchargement ou une copie. Récupérez le fichier complet, puis choisissez-le.',
    refusedEncrypted:
      'Ce PDF est protégé par un mot de passe ou chiffré. Enregistrez une copie sans protection, puis choisissez cette copie.',
    refusedUnreadable:
      'Le contenu de ce PDF est illisible. Le fichier est peut-être endommagé. Exportez de nouveau le document en PDF, puis choisissez le nouveau fichier.',
    refusedRequest:
      'Le dépôt n’a pas pu être préparé. Rechargez la page, puis réessayez.',
    refusedTransfer: 'Le fichier n’est pas arrivé en entier. Réessayez.',
    unavailable:
      'L’analyse est indisponible. Le PDF n’a pas été conservé. Réessayez lorsque l’analyse sera disponible.',
    unsafe:
      'Le PDF n’a pas passé le contrôle antivirus. Choisissez un autre fichier.',
    history: 'Historique des PDF',
    older: 'PDF plus anciens',
    current: 'PDF courant',
    historyFailed: 'L’historique des PDF n’a pas pu être chargé.',
    title: 'PDF conservé',
    fileLabel: 'Choisir le fichier PDF',
    fileHelp:
      'PDF de {mebibytes} Mio maximum. Le fichier est contrôlé avant sa conservation.',
    save: 'Conserver le PDF',
    saving: 'Contrôle et conservation du PDF…',
    saved: 'Le PDF a été conservé.',
    invalid:
      'Choisissez un PDF de {mebibytes} Mio maximum avec un nom de fichier valide.',
    denied: 'Vous ne pouvez plus conserver ce PDF.',
    uncertain:
      'Le résultat du dépôt est incertain. Vous pouvez renvoyer exactement le même fichier.',
    retry: 'Réessayer le même PDF',
    reload: 'Recharger le Document et ses Versions',
    conflict: 'Le Document a changé. Rechargez-le avant de réessayer.',
    absent: 'Cette Version ne contient pas encore de PDF conservé.',
    preserved:
      'Tous les fichiers déposés sont conservés. Une Version officielle se corrige par une nouvelle Version ; aucune suppression n’est possible.',
    download: 'Télécharger le PDF de la Version {version}',
    downloading: 'Téléchargement du PDF…',
    downloadFailed: 'Le PDF n’a pas pu être téléchargé. Vous pouvez réessayer.',
    downloadDenied:
      'La lecture des métadonnées ne donne pas accès au fichier PDF.',
    storedBy: 'Conservé par {actor}',
    storedAt: 'Conservé le',
    readerBundle: 'Lecture des PDF confidentiels de la Compagnie',
    uploaderBundle: 'Dépôt des PDF confidentiels de la Compagnie',
    readerPrerequisites:
      'Accorde uniquement la lecture du contenu PDF. Le contexte de Compagnie, la lecture du Client et des métadonnées du Document restent autorisés séparément.',
    uploaderPrerequisites:
      'Accorde uniquement le dépôt des PDF de travail. La lecture du contenu, les métadonnées et la gestion des Versions restent autorisées séparément.',
    readerGranted: 'a accordé la lecture des PDF confidentiels de la Compagnie',
    readerRevoked: 'a révoqué la lecture des PDF confidentiels de la Compagnie',
    uploaderGranted: 'a accordé le dépôt des PDF confidentiels de la Compagnie',
    uploaderRevoked: 'a révoqué le dépôt des PDF confidentiels de la Compagnie',
  },
  en: {
    refusedTooLarge:
      'This file is larger than {mebibytes} MiB, the largest size accepted. Choose a smaller PDF.',
    refusedEmpty: 'This file is empty. Choose the complete PDF.',
    refusedNotPdf:
      'This file is not a PDF. Choose a PDF file, or export the document as PDF first.',
    refusedNameNotPdf:
      'The file name must end in .pdf, for example report.pdf. Rename the file, then choose it again.',
    refusedNameTooLong:
      'The file name has more than 120 characters. Shorten it, then choose the file again.',
    refusedNameUnsafe:
      'The file name starts or ends with a space, or contains a slash, a backslash or an invisible character. Rename the file, then choose it again.',
    refusedHeader:
      'This file does not start like a PDF. It may be another kind of file renamed to .pdf. Export the document as PDF again, then choose the new file.',
    refusedEnd:
      'This file does not end like a complete PDF. It may have been cut off while it was downloaded or copied. Get the complete file again, then choose it.',
    refusedEncrypted:
      'This PDF is protected by a password or by encryption. Save a copy without protection, then choose that copy.',
    refusedUnreadable:
      'The content of this PDF cannot be read. The file may be damaged. Export the document as PDF again, then choose the new file.',
    refusedRequest:
      'The upload could not be prepared. Reload the page, then try again.',
    refusedTransfer: 'The file did not arrive completely. Try again.',
    unavailable:
      'Scanning is unavailable. The PDF was not preserved. Try again when scanning is available.',
    unsafe: 'The PDF failed the malware scan. Choose another file.',
    history: 'PDF history',
    older: 'Older PDFs',
    current: 'Current PDF',
    historyFailed: 'The PDF history could not be loaded.',
    title: 'Preserved PDF',
    fileLabel: 'Choose the PDF file',
    fileHelp:
      'PDF up to {mebibytes} MiB. The file is checked before preservation.',
    save: 'Preserve PDF',
    saving: 'Checking and preserving the PDF…',
    saved: 'The PDF was preserved.',
    invalid: 'Choose a PDF up to {mebibytes} MiB with a valid filename.',
    denied: 'You no longer have permission to preserve this PDF.',
    uncertain:
      'The upload result is uncertain. You can retry the exact same file.',
    retry: 'Retry the same PDF',
    reload: 'Reload Document and Versions',
    conflict: 'This Document changed. Reload it before trying again.',
    absent: 'This Version has no preserved PDF yet.',
    preserved:
      'Every uploaded file is preserved. Correct an official Version through a successor Version; nothing can be deleted.',
    download: 'Download Version {version} PDF',
    downloading: 'Downloading the PDF…',
    downloadFailed: 'The PDF could not be downloaded. You can retry.',
    downloadDenied: 'Reading metadata does not grant access to the PDF file.',
    storedBy: 'Preserved by {actor}',
    storedAt: 'Preserved at',
    readerBundle: 'Company confidential PDF reader',
    uploaderBundle: 'Company confidential PDF uploader',
    readerPrerequisites:
      'Grants PDF content read only. Company context, Client read and Document metadata read must be authorized separately.',
    uploaderPrerequisites:
      'Grants working PDF upload only. Content read, metadata read and Version management must be authorized separately.',
    readerGranted: 'granted Company confidential PDF read',
    readerRevoked: 'revoked Company confidential PDF read',
    uploaderGranted: 'granted Company confidential PDF upload',
    uploaderRevoked: 'revoked Company confidential PDF upload',
  },
});

/** The text for each refusal: its cause, then what the uploader corrects. */
const refusalKeys = {
  unspecified: 'invalid',
  too_large: 'refusedTooLarge',
  file_empty: 'refusedEmpty',
  media_type_not_pdf: 'refusedNotPdf',
  file_name_not_pdf: 'refusedNameNotPdf',
  file_name_too_long: 'refusedNameTooLong',
  file_name_unsafe: 'refusedNameUnsafe',
  pdf_header_missing: 'refusedHeader',
  pdf_end_missing: 'refusedEnd',
  pdf_encrypted: 'refusedEncrypted',
  pdf_unreadable: 'refusedUnreadable',
  upload_request_malformed: 'refusedRequest',
  transfer_incomplete: 'refusedTransfer',
} as const satisfies Record<DocumentPdfRefusal, (typeof keys)[number]>;

/**
 * The native bound as the size sentences state it. No language writes the
 * number itself, so none can state another.
 */
const mebibytes = String(MAXIMUM_DOCUMENT_PDF_BYTES / 1024 ** 2);

export function useDocumentPdfCopy() {
  const messages = useMessages(documentPdfMessages);
  const t = (key: (typeof keys)[number]) =>
    messages(key).replace('{mebibytes}', mebibytes);
  return {
    t,
    refusal: (refusal: DocumentPdfRefusal) => t(refusalKeys[refusal]),
    download: (version: number) => formatMessage(t('download'), { version }),
    storedBy: (actor: string) => formatMessage(t('storedBy'), { actor }),
    activityActionLabels: {
      'company_document_content_reader_assignment.granted': t('readerGranted'),
      'company_document_content_reader_assignment.revoked': t('readerRevoked'),
      'company_document_content_uploader_assignment.granted':
        t('uploaderGranted'),
      'company_document_content_uploader_assignment.revoked':
        t('uploaderRevoked'),
    },
  };
}
export type DocumentPdfCopy = ReturnType<typeof useDocumentPdfCopy>;
