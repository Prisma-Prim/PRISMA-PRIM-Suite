import { defineMessages, useMessages } from './localization/messages';

const keys = [
  'risksLabel',
  'risksDescription',
  'clientsLabel',
  'clientsDescription',
  'documentsLabel',
  'documentsDescription',
  'projectsLabel',
  'projectsDescription',
  'myTasksLabel',
  'myTasksDescription',
  'requestsLabel',
  'requestsDescription',
  'catalogueLabel',
  'catalogueDescription',
  'pricingLabel',
  'pricingDescription',
  'accessLabel',
  'accessDescription',
  'companiesLabel',
  'companiesDescription',
  'activityLabel',
  'activityDescription',
  'invitationsLabel',
  'invitationsDescription',
] as const;
type Key = (typeof keys)[number];

/** The label and description of each App section: its screen title and menu entry. */
export const appSectionMessages = defineMessages(keys, {
  ro: {
    risksLabel: 'Riscuri operaționale',
    risksDescription:
      'Consultați riscurile și păstrați un istoric manual confidențial.',
    clientsLabel: 'Clienți',
    clientsDescription: 'Găsiți Clienți și lucrați cu dosarele lor comune.',
    documentsLabel: 'Documente de lucru',
    documentsDescription: 'Documente de lucru confidențiale ale Companiei.',
    projectsLabel: 'Proiecte',
    projectsDescription: 'Înregistrați și redeschideți Proiecte pregătitoare.',
    myTasksLabel: 'Sarcinile mele',
    myTasksDescription: 'Sarcinile deschise din Compania activă, după termen.',
    requestsLabel: 'Solicitări ale Clienților',
    requestsDescription:
      'Înregistrați solicitări manuale și Oportunitățile lor inițiale.',
    catalogueLabel: 'Catalog de servicii',
    catalogueDescription:
      'Definiți Servicii comune și înregistrați ce oferă această Companie.',
    pricingLabel: 'Configurarea tarifelor',
    pricingDescription:
      'Publicați versiuni ilustrative și datate ale Regulilor de tarifare pentru această Companie.',
    accessLabel: 'Echipă și acces',
    accessDescription:
      'Gestionați accesul la Companie, suspendarea apartenenței și recuperarea sesiunii.',
    companiesLabel: 'Companii',
    companiesDescription: 'Înregistrați o Companie în spațiul de lucru.',
    activityLabel: 'Jurnal de activitate',
    activityDescription: 'Citiți activitatea disponibilă în contextul curent.',
    invitationsLabel: 'Invitații',
    invitationsDescription: 'Gestionați invitațiile în spațiul de lucru.',
  },
  ru: {
    risksLabel: 'Операционные риски',
    risksDescription:
      'Просмотр рисков и конфиденциальная история ручных записей.',
    clientsLabel: 'Клиенты',
    clientsDescription: 'Находите Клиентов и работайте с их общими досье.',
    documentsLabel: 'Рабочие Документы',
    documentsDescription: 'Конфиденциальные рабочие Документы Компании.',
    projectsLabel: 'Проекты',
    projectsDescription:
      'Регистрируйте и повторно открывайте подготовительные Проекты.',
    myTasksLabel: 'Мои задачи',
    myTasksDescription: 'Ваши открытые Задачи в активной Компании по сроку.',
    requestsLabel: 'Запросы Клиентов',
    requestsDescription:
      'Регистрируйте запросы вручную и их начальные Возможности.',
    catalogueLabel: 'Каталог услуг',
    catalogueDescription:
      'Определяйте общие Услуги и фиксируйте предложения этой Компании.',
    pricingLabel: 'Настройка тарифов',
    pricingDescription:
      'Публикуйте версии Правил ценообразования с датой действия для этой Компании.',
    accessLabel: 'Команда и доступ',
    accessDescription:
      'Управляйте доступом к Компании, приостановкой участия и восстановлением сеанса.',
    companiesLabel: 'Компании',
    companiesDescription: 'Зарегистрируйте Компанию в рабочем пространстве.',
    activityLabel: 'Журнал активности',
    activityDescription:
      'Просматривайте активность, доступную в текущем контексте.',
    invitationsLabel: 'Приглашения',
    invitationsDescription: 'Управляйте приглашениями в рабочее пространство.',
  },
  fr: {
    risksLabel: 'Risques opérationnels',
    risksDescription:
      'Consultez les risques et conservez leur suivi manuel confidentiel.',
    clientsLabel: 'Clients',
    clientsDescription:
      'Retrouvez les Clients et travaillez avec leurs dossiers partagés.',
    documentsLabel: 'Documents de travail',
    documentsDescription: 'Documents de travail confidentiels de l’Entreprise.',
    projectsLabel: 'Projets',
    projectsDescription: 'Enregistrez et rouvrez les Projets préparatoires.',
    myTasksLabel: 'Mes Tâches',
    myTasksDescription:
      'Vos Tâches ouvertes dans l’Entreprise active, par échéance.',
    requestsLabel: 'Demandes Client',
    requestsDescription:
      'Saisissez les demandes manuelles et leurs Opportunités initiales.',
    catalogueLabel: 'Catalogue de services',
    catalogueDescription:
      'Définissez les Services partagés et indiquez ceux proposés par cette Entreprise.',
    pricingLabel: 'Configuration tarifaire',
    pricingDescription:
      'Publiez des versions datées des Règles tarifaires de cette Entreprise.',
    accessLabel: 'Équipe et accès',
    accessDescription:
      'Gérez l’accès à l’Entreprise, la suspension d’adhésion et la récupération de session.',
    companiesLabel: 'Entreprises',
    companiesDescription:
      'Enregistrez une Entreprise dans votre espace de travail.',
    activityLabel: 'Journal d’activité',
    activityDescription:
      'Consultez l’activité disponible dans votre contexte actuel.',
    invitationsLabel: 'Invitations',
    invitationsDescription: 'Gérez les invitations à votre espace de travail.',
  },
  en: {
    risksLabel: 'Operational risks',
    risksDescription:
      'Read risks and preserve their confidential manual follow-up.',
    clientsLabel: 'Clients',
    clientsDescription: 'Find Clients and work with their shared dossiers.',
    documentsLabel: 'Working Documents',
    documentsDescription: 'Company-confidential working Documents',
    projectsLabel: 'Projects',
    projectsDescription: 'Register and reopen preparatory Projects.',
    myTasksLabel: 'My Tasks',
    myTasksDescription: 'Your open Tasks in the active Company, by due date.',
    requestsLabel: 'Client Requests',
    requestsDescription:
      'Capture manual requests and their initial Opportunities.',
    catalogueLabel: 'Service Catalogue',
    catalogueDescription:
      'Define shared illustrative Services and record which ones this Company offers.',
    pricingLabel: 'Pricing Configuration',
    pricingDescription:
      'Publish illustrative, effective-dated Pricing Rule Versions for this Company.',
    accessLabel: 'Team & access',
    accessDescription:
      'Manage Company access, membership suspension and session recovery.',
    companiesLabel: 'Companies',
    companiesDescription: 'Register a Company in your Workspace.',
    activityLabel: 'Activity Log',
    activityDescription: 'Read the activity available in your current context.',
    invitationsLabel: 'Invitations',
    invitationsDescription: 'Manage invitations to your Workspace.',
  },
});

export function useAppSectionCopy() {
  const message = useMessages(appSectionMessages);
  const section = ({
    label,
    description,
  }: {
    label: Key;
    description: Key;
  }) => ({
    label: message(label),
    description: message(description),
  });
  return {
    risks: section({ label: 'risksLabel', description: 'risksDescription' }),
    clients: section({
      label: 'clientsLabel',
      description: 'clientsDescription',
    }),
    documents: section({
      label: 'documentsLabel',
      description: 'documentsDescription',
    }),
    projects: section({
      label: 'projectsLabel',
      description: 'projectsDescription',
    }),
    myTasks: section({
      label: 'myTasksLabel',
      description: 'myTasksDescription',
    }),
    requests: section({
      label: 'requestsLabel',
      description: 'requestsDescription',
    }),
    catalogue: section({
      label: 'catalogueLabel',
      description: 'catalogueDescription',
    }),
    pricing: section({
      label: 'pricingLabel',
      description: 'pricingDescription',
    }),
    access: section({ label: 'accessLabel', description: 'accessDescription' }),
    companies: section({
      label: 'companiesLabel',
      description: 'companiesDescription',
    }),
    activity: section({
      label: 'activityLabel',
      description: 'activityDescription',
    }),
    invitations: section({
      label: 'invitationsLabel',
      description: 'invitationsDescription',
    }),
  };
}
