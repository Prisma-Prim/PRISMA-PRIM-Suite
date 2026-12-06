// The shared texts below are copied from the Clarity catalogues
// apps/web/src/clarity/agent-review/agent-review.copy.ts, for Case attachment
// roles apps/web/src/certification/certification.copy.ts and, for Project
// document families, the family copies in apps/web/src/documents/*.copy.ts,
// so the export says exactly what the review screen says: change them
// together.
import type { RegisterLanguage } from '../certification/certification-register.labels.js';
import type { workingDocuments } from '../database/schema/documents.js';

/** The Project document families the review screen names in words. */
export type NamedDocumentFamily = Exclude<
  (typeof workingDocuments.$inferSelect)['type'],
  'payment-evidence'
>;

type Texts<Key extends string> = Readonly<Record<Key, string>>;

/** Every fixed text of the non-official review export, in one language. */
export interface ReviewExportLabels {
  title: string;
  notice: string;
  scope: string;
  proposalSection: string;
  fieldsSection: string;
  form: string;
  modelVersion: string;
  draftId: string;
  submittedAt: string;
  draftStatus: string;
  boundRevision: string;
  declaredAgent: string;
  validation: string;
  citation: string;
  projectDocument: string;
  /** A Project document with its family, as {family}. */
  projectDocumentFamily: string;
  /** Project document families, as the Documents workspace names them. */
  documentFamily: Texts<NamedDocumentFamily>;
  none: string;
  toComplete: string;
  unknownCode: string;
  caseAttachment: string;
  currentValue: string;
  proposedValue: string;
  nativeStepTitle: string;
  codesTitle: string;
  noCitations: string;
  notDeclared: string;
  noValue: string;
  evidence: string;
  valueWithheld: string;
  family: Texts<
    | 'certification-application'
    | 'stage-1-plan'
    | 'stage-2-plan'
    | 'stage-1-report'
    | 'stage-2-report'
    | 'certificate-data'
    | 'certification-agreement'
  >;
  status: Texts<'in_review' | 'applied' | 'superseded'>;
  outcome: Texts<'accepted' | 'flagged' | 'rejected'>;
  provenance: Texts<
    | 'as_uploaded'
    | 'declared_original'
    | 'declared_technical_copy'
    | 'declared_generated'
  >;
  origin: Texts<'received' | 'generated'>;
  approval: Texts<'official' | 'draft' | 'superseded'>;
  nativeStep: Texts<'not_recorded' | 'recorded' | 'validated'>;
  validationAct: Texts<
    | 'application_review_accepted'
    | 'stage_report_certification_body_approval'
    | 'certificate_draft_approved'
    | 'no_validation_act'
  >;
  locator: Texts<
    | 'Page'
    | 'Paragraph'
    | 'TableRow'
    | 'TextBox'
    | 'Header'
    | 'Footer'
    | 'Footnotes'
    | 'Endnotes'
    | 'Comments'
  >;
  /** Case attachment roles, as the Certification workspace names them. */
  role: Texts<
    | 'questionnaire'
    | 'iso22000_annex'
    | 'agreement'
    | 'plan'
    | 'participant_list'
    | 'report'
    | 'evidence'
    | 'certificate'
    | 'certificate_data'
    | 'certificate_draft'
    | 'client_opinion'
    | 'decision_form'
    | 'correspondence'
    | 'other'
  >;
  /** Field labels by the form model's label key; an unknown key prints as stored. */
  field: Readonly<Record<string, string>>;
  /** Validation code texts by code stem; an unknown code uses `unknownCode`. */
  code: Readonly<Record<string, string>>;
}

export const REVIEW_EXPORT_LABELS: Readonly<
  Record<RegisterLanguage, ReviewExportLabels>
> = {
  en: {
    title: 'Agent proposal for review',
    notice: 'Non-official draft for review — not a certification body document',
    scope:
      'An agent prepared these values from the dossier pieces. They are proposals: a person accepts, rejects or corrects each field, and applying only records them in the native form, never validates them. This page has no certification body layout, signature or certificate number.',
    proposalSection: 'Proposal',
    fieldsSection: 'Proposed fields',
    form: 'Form',
    modelVersion: 'Model version',
    draftId: 'Draft identifier',
    submittedAt: 'Submitted',
    draftStatus: 'Draft status',
    boundRevision: 'Prepared on Case revision',
    declaredAgent: 'Declared agent',
    validation: 'Validation',
    citation: 'Citation {number}',
    projectDocument: 'Project document',
    projectDocumentFamily: 'Project document: {family}',
    documentFamily: {
      questionnaire: 'Questionnaire reference',
      'project-source': 'Project working source',
      'received-audit-source': 'Received Audit source PDF',
      'mission-deliverable': 'Mission deliverable PDF',
      'external-invoice': 'External invoice PDF',
      'received-addendum': 'Received Addendum PDF',
      'received-contract': 'Received Contract PDF',
    },
    none: 'None',
    toComplete: 'The agent left this field to complete.',
    unknownCode: 'Validation code {code}',
    caseAttachment: 'Case attachment: {role}',
    currentValue: 'Current value',
    proposedValue: 'Proposed value',
    nativeStepTitle: 'Native form',
    codesTitle: 'Validation result',
    noCitations: 'No visible citation.',
    notDeclared: 'not declared',
    noValue: 'Empty',
    evidence: 'Evidence',
    valueWithheld:
      'Rejected by validation: the value is not offered for review.',
    family: {
      'certification-application': 'Certification application',
      'stage-1-plan': 'Stage 1 plan',
      'stage-2-plan': 'Stage 2 plan',
      'stage-1-report': 'Stage 1 report',
      'stage-2-report': 'Stage 2 report',
      'certificate-data': 'Certificate data',
      'certification-agreement': 'Certification agreement',
    },
    status: {
      in_review: 'In review',
      applied: 'Applied',
      superseded: 'Superseded',
    },
    outcome: {
      accepted: 'Passed validation',
      flagged: 'Needs attention',
      rejected: 'Rejected',
    },
    provenance: {
      as_uploaded: 'As uploaded',
      declared_original: 'Declared original',
      declared_technical_copy: 'Declared technical copy',
      declared_generated: 'Declared generated by PRISMA',
    },
    origin: {
      received: 'Received',
      generated: 'Generated',
    },
    approval: {
      official: 'Official version',
      draft: 'Draft version, not approved',
      superseded: 'Superseded version',
    },
    nativeStep: {
      not_recorded: 'Not recorded',
      recorded: 'Recorded, not validated',
      validated: 'Validated',
    },
    validationAct: {
      application_review_accepted:
        'Validation act: an accepted application review.',
      stage_report_certification_body_approval:
        'Validation act: the certification body’s approval of the report.',
      certificate_draft_approved:
        'Validation act: the certificate draft approval.',
      no_validation_act:
        'This form has no validation act: it can only be recorded.',
    },
    locator: {
      Page: 'Page {page}',
      Paragraph: 'Paragraph {paragraph}',
      TableRow: 'Table {table}, row {row}',
      TextBox: 'Text box {box}, paragraph {paragraph}',
      Header: 'Header {number}',
      Footer: 'Footer {number}',
      Footnotes: 'Footnotes',
      Endnotes: 'Endnotes',
      Comments: 'Comments',
    },
    role: {
      questionnaire: 'Application questionnaire',
      iso22000_annex: 'ISO 22000 annex',
      agreement: 'Certification agreement',
      plan: 'Audit plan',
      participant_list: 'Participant list',
      report: 'Audit report',
      evidence: 'Evidence',
      certificate: 'Certificate',
      certificate_data: 'Certificate data form',
      certificate_draft: 'Certificate draft',
      client_opinion: 'Client opinion',
      decision_form: 'Decision form',
      correspondence:
        'Correspondence (cover letter, transmittal list, saved message)',
      other: 'Other document',
    },
    field: {
      address: 'Address',
      agreedOn: 'Agreement date',
      agreementAttachmentId: 'Signed agreement',
      signedOn: 'Signed on',
      annexAttachmentId: 'Report annex',
      auditLanguages: 'Audit languages',
      certificationBodyApproval: 'Certification body approval',
      conclusion: 'Conclusion',
      conclusionNote: 'Conclusion note',
      consultantName: 'Consultant',
      declaredAddress: 'Address',
      declaredLegalName: 'Legal name',
      deviationNote: 'Deviation note',
      effectiveFte: 'Full-time equivalent',
      endDate: 'End date',
      foodChainSubcategories: 'Food chain subcategories',
      haccpStudyCount: 'Number of HACCP studies',
      holderName: 'Certificate holder',
      language: 'Agreement language',
      objectives: 'Objectives',
      onSiteDays: 'On-site auditor-days',
      otherCertifiedSystems: 'Other certified systems',
      outsourcedProcesses: 'Outsourced processes',
      participantListAttachmentId: 'Participant list',
      planAttachmentId: 'Signed plan',
      preferredAuditPeriod: 'Preferred audit period',
      remoteDays: 'Remote auditor-days',
      reportAttachmentId: 'Signed report',
      reportDate: 'Report date',
      requestedScope: 'Requested scope',
      scope: 'Scope',
      seasonalActivity: 'Seasonal activity',
      sentToClientOn: 'Date sent to the client',
      shiftCount: 'Number of shifts',
      sites: 'Sites',
      startDate: 'Start date',
      submittedOn: 'Application date',
      summary: 'Summary',
      totalHeadcount: 'Total headcount',
    },
    code: {
      citation_not_found:
        'The cited source was not found: a piece outside the dossier, unreadable, or a missing location.',
      contradiction: 'The dossier pieces contradict each other for this field.',
      comparison_incomplete:
        'The dossier was too large for PRISMA to finish comparing this field: a contradiction may exist that it did not record.',
      cross_form_mismatch:
        'The value differs from the same information in another form.',
      generated_source:
        'The cited source is a document PRISMA generated: it never proves the fact it was derived from.',
      human_judgement_field:
        'Human judgement field: the agent must not fill it.',
      invalid_value: 'The value does not have the format the form needs.',
      missing_citation: 'The value cites no source.',
      possible_omission:
        'Left to complete although readable pieces hold candidates.',
      quote_mismatch:
        'The quote is not found word for word in the piece’s passage.',
      regression: 'Differs from a value already corrected for this Case.',
      rule_flag: 'Flagged by an active improvement rule.',
      rule_violation: 'Blocked by an active improvement rule.',
      technical_copy_evidence:
        'The cited source is declared a technical copy, not the original.',
      value_not_in_citation: 'The proposed value does not appear in any quote.',
      value_spelling_differs:
        'The value matches its quote only once accents or letter case are ignored: check its spelling.',
      more_codes:
        'More validation results apply than can be listed here: {count} not listed.',
    },
  },
  fr: {
    title: 'Proposition de l’agent pour revue',
    notice:
      'Brouillon non officiel pour revue — pas un document de l’organisme de certification',
    scope:
      'Un agent a préparé ces valeurs à partir des pièces du dossier. Ce sont des propositions : une personne accepte, rejette ou corrige chaque champ, et l’application ne fait que les enregistrer dans le formulaire natif, sans jamais les valider. Cette page n’a ni mise en page de l’organisme de certification, ni signature, ni numéro de certificat.',
    proposalSection: 'Proposition',
    fieldsSection: 'Champs proposés',
    form: 'Formulaire',
    modelVersion: 'Version du modèle',
    draftId: 'Identifiant du brouillon',
    submittedAt: 'Soumis',
    draftStatus: 'Statut du brouillon',
    boundRevision: 'Préparé sur la révision du dossier',
    declaredAgent: 'Agent déclaré',
    validation: 'Validation',
    citation: 'Citation {number}',
    projectDocument: 'Document du projet',
    projectDocumentFamily: 'Document du projet : {family}',
    documentFamily: {
      questionnaire: 'Référence de questionnaire',
      'project-source': 'Source de travail du projet',
      'received-audit-source': 'Source d’Audit reçue PDF',
      'mission-deliverable': 'Livrable de mission PDF',
      'external-invoice': 'PDF de facture externe',
      'received-addendum': 'PDF d’avenant reçu',
      'received-contract': 'PDF de contrat reçu',
    },
    none: 'Aucune',
    toComplete: 'L’agent a laissé ce champ à compléter.',
    unknownCode: 'Code de validation {code}',
    caseAttachment: 'Pièce jointe du dossier de certification : {role}',
    currentValue: 'Valeur actuelle',
    proposedValue: 'Valeur proposée',
    nativeStepTitle: 'Formulaire natif',
    codesTitle: 'Résultat de la validation',
    noCitations: 'Aucune citation visible.',
    notDeclared: 'non déclaré',
    noValue: 'Vide',
    evidence: 'Preuves',
    valueWithheld:
      'Rejetée par la validation : la valeur n’est pas soumise à vérification.',
    family: {
      'certification-application': 'Demande de certification',
      'stage-1-plan': 'Plan de l’étape 1',
      'stage-2-plan': 'Plan de l’étape 2',
      'stage-1-report': 'Rapport de l’étape 1',
      'stage-2-report': 'Rapport de l’étape 2',
      'certificate-data': 'Données du certificat',
      'certification-agreement': 'Contrat de certification',
    },
    status: {
      in_review: 'En vérification',
      applied: 'Appliquée',
      superseded: 'Remplacée',
    },
    outcome: {
      accepted: 'Validation réussie',
      flagged: 'À examiner',
      rejected: 'Rejetée',
    },
    provenance: {
      as_uploaded: 'Tel que téléversé',
      declared_original: 'Déclaré original',
      declared_technical_copy: 'Déclaré copie technique',
      declared_generated: 'Déclaré généré par PRISMA',
    },
    origin: {
      received: 'Reçu',
      generated: 'Généré',
    },
    approval: {
      official: 'Version officielle',
      draft: 'Version de travail, non approuvée',
      superseded: 'Version remplacée',
    },
    nativeStep: {
      not_recorded: 'Non enregistré',
      recorded: 'Enregistré, non validé',
      validated: 'Validé',
    },
    validationAct: {
      application_review_accepted:
        'Acte de validation : revue de la demande acceptée.',
      stage_report_certification_body_approval:
        'Acte de validation : approbation du rapport par l’organisme de certification.',
      certificate_draft_approved:
        'Acte de validation : approbation du projet de certificat.',
      no_validation_act:
        'Ce formulaire n’a pas d’acte de validation : il peut seulement être enregistré.',
    },
    locator: {
      Page: 'Page {page}',
      Paragraph: 'Paragraphe {paragraph}',
      TableRow: 'Tableau {table}, ligne {row}',
      TextBox: 'Zone de texte {box}, paragraphe {paragraph}',
      Header: 'En-tête {number}',
      Footer: 'Pied de page {number}',
      Footnotes: 'Notes de bas de page',
      Endnotes: 'Notes de fin',
      Comments: 'Commentaires',
    },
    role: {
      questionnaire: 'Questionnaire de demande',
      iso22000_annex: 'Annexe ISO 22000',
      agreement: 'Contrat de certification',
      plan: 'Plan d’audit',
      participant_list: 'Liste des participants',
      report: 'Rapport d’audit',
      evidence: 'Preuve',
      certificate: 'Certificat',
      certificate_data: 'Formulaire des données du certificat',
      certificate_draft: 'Projet de certificat',
      client_opinion: 'Avis du client',
      decision_form: 'Formulaire de décision',
      correspondence:
        'Correspondance (lettre d’accompagnement, bordereau, message enregistré)',
      other: 'Autre document',
    },
    field: {
      address: 'Adresse',
      agreedOn: 'Date de l’accord',
      agreementAttachmentId: 'Accord signé',
      signedOn: 'Signé le',
      annexAttachmentId: 'Annexe du rapport',
      auditLanguages: 'Langues d’audit',
      certificationBodyApproval: 'Approbation de l’organisme de certification',
      conclusion: 'Conclusion',
      conclusionNote: 'Note de conclusion',
      consultantName: 'Consultant',
      declaredAddress: 'Adresse',
      declaredLegalName: 'Dénomination légale',
      deviationNote: 'Note d’écart',
      effectiveFte: 'Équivalent temps plein',
      endDate: 'Date de fin',
      foodChainSubcategories: 'Sous-catégories de la chaîne alimentaire',
      haccpStudyCount: 'Nombre d’études HACCP',
      holderName: 'Titulaire du certificat',
      language: 'Langue de l’accord',
      objectives: 'Objectifs',
      onSiteDays: 'Jours-auditeur sur site',
      otherCertifiedSystems: 'Autres systèmes certifiés',
      outsourcedProcesses: 'Processus externalisés',
      participantListAttachmentId: 'Liste des participants',
      planAttachmentId: 'Plan signé',
      preferredAuditPeriod: 'Période d’audit souhaitée',
      remoteDays: 'Jours-auditeur à distance',
      reportAttachmentId: 'Rapport signé',
      reportDate: 'Date du rapport',
      requestedScope: 'Périmètre demandé',
      scope: 'Périmètre',
      seasonalActivity: 'Activité saisonnière',
      sentToClientOn: 'Date d’envoi au client',
      shiftCount: 'Nombre d’équipes',
      sites: 'Sites',
      startDate: 'Date de début',
      submittedOn: 'Date de la demande',
      summary: 'Synthèse',
      totalHeadcount: 'Effectif total',
    },
    code: {
      citation_not_found:
        'Source citée introuvable : pièce hors du dossier, illisible ou emplacement absent.',
      contradiction: 'Les pièces du dossier se contredisent pour ce champ.',
      comparison_incomplete:
        'Le dossier était trop volumineux pour que PRISMA termine la comparaison de ce champ : une contradiction non relevée peut exister.',
      cross_form_mismatch:
        'La valeur diffère de la même information dans un autre formulaire.',
      generated_source:
        'La source citée est un document généré par PRISMA : elle ne prouve pas le fait dont elle est dérivée.',
      human_judgement_field:
        'Champ de jugement humain : l’agent ne doit pas le remplir.',
      invalid_value: 'La valeur n’a pas le format demandé par le formulaire.',
      missing_citation: 'La valeur n’a aucune source citée.',
      possible_omission:
        'Laissé à compléter alors que des pièces lisibles contiennent des candidats.',
      quote_mismatch:
        'La citation ne figure pas exactement dans le passage de la pièce.',
      regression: 'Diffère d’une valeur déjà corrigée pour ce Dossier.',
      rule_flag: 'Signalée par une règle d’amélioration active.',
      rule_violation: 'Bloquée par une règle d’amélioration active.',
      technical_copy_evidence:
        'La source citée est déclarée copie technique, pas original.',
      value_not_in_citation:
        'La valeur proposée n’apparaît dans aucune citation.',
      value_spelling_differs:
        'La valeur ne correspond à la citation qu’en ignorant les accents ou la casse : vérifiez son orthographe.',
      more_codes:
        'D’autres résultats de validation s’appliquent sans pouvoir tous être listés ici : {count} non listés.',
    },
  },
  ro: {
    title: 'Propunerea agentului pentru revizuire',
    notice:
      'Ciornă neoficială pentru revizuire — nu este un document al organismului de certificare',
    scope:
      'Un agent a pregătit aceste valori din piesele dosarului. Sunt propuneri: o persoană acceptă, respinge sau corectează fiecare câmp, iar aplicarea doar le înregistrează în formularul nativ, fără a le valida vreodată. Această pagină nu are machetă a organismului de certificare, semnătură sau număr de certificat.',
    proposalSection: 'Propunere',
    fieldsSection: 'Câmpuri propuse',
    form: 'Formular',
    modelVersion: 'Versiunea modelului',
    draftId: 'Identificatorul ciornei',
    submittedAt: 'Trimis',
    draftStatus: 'Starea ciornei',
    boundRevision: 'Pregătit pe revizia dosarului',
    declaredAgent: 'Agent declarat',
    validation: 'Validare',
    citation: 'Citarea {number}',
    projectDocument: 'Document al proiectului',
    projectDocumentFamily: 'Document al proiectului: {family}',
    documentFamily: {
      questionnaire: 'Referință de chestionar',
      'project-source': 'Sursă de lucru a proiectului',
      'received-audit-source': 'Sursă de Audit primită PDF',
      'mission-deliverable': 'Livrabil de misiune PDF',
      'external-invoice': 'PDF de factură externă',
      'received-addendum': 'PDF de act adițional primit',
      'received-contract': 'PDF de contract primit',
    },
    none: 'Niciuna',
    toComplete: 'Agentul a lăsat acest câmp de completat.',
    unknownCode: 'Cod de validare {code}',
    caseAttachment: 'Anexă la dosarul de certificare: {role}',
    currentValue: 'Valoarea actuală',
    proposedValue: 'Valoarea propusă',
    nativeStepTitle: 'Formularul nativ',
    codesTitle: 'Rezultatul validării',
    noCitations: 'Nicio sursă citată vizibilă.',
    notDeclared: 'nedeclarat',
    noValue: 'Necompletat',
    evidence: 'Dovezi',
    valueWithheld:
      'Respinsă de validare: valoarea nu este prezentată spre verificare.',
    family: {
      'certification-application': 'Cererea de certificare',
      'stage-1-plan': 'Planul etapei 1',
      'stage-2-plan': 'Planul etapei 2',
      'stage-1-report': 'Raportul etapei 1',
      'stage-2-report': 'Raportul etapei 2',
      'certificate-data': 'Datele certificatului',
      'certification-agreement': 'Contractul de certificare',
    },
    status: {
      in_review: 'În verificare',
      applied: 'Aplicată',
      superseded: 'Înlocuită',
    },
    outcome: {
      accepted: 'Validare trecută',
      flagged: 'Necesită atenție',
      rejected: 'Respinsă',
    },
    provenance: {
      as_uploaded: 'Așa cum a fost încărcat',
      declared_original: 'Declarat original',
      declared_technical_copy: 'Declarat copie tehnică',
      declared_generated: 'Declarat generat de PRISMA',
    },
    origin: {
      received: 'Primit',
      generated: 'Generat',
    },
    approval: {
      official: 'Versiune oficială',
      draft: 'Versiune de lucru, neaprobată',
      superseded: 'Versiune înlocuită',
    },
    nativeStep: {
      not_recorded: 'Neînregistrat',
      recorded: 'Înregistrat, nevalidat',
      validated: 'Validat',
    },
    validationAct: {
      application_review_accepted:
        'Act de validare: analiza cererii acceptată.',
      stage_report_certification_body_approval:
        'Act de validare: aprobarea raportului de către organismul de certificare.',
      certificate_draft_approved:
        'Act de validare: aprobarea proiectului de certificat.',
      no_validation_act:
        'Acest formular nu are act de validare: poate fi doar înregistrat.',
    },
    locator: {
      Page: 'Pagina {page}',
      Paragraph: 'Paragraful {paragraph}',
      TableRow: 'Tabelul {table}, rândul {row}',
      TextBox: 'Caseta de text {box}, paragraful {paragraph}',
      Header: 'Antetul {number}',
      Footer: 'Subsolul {number}',
      Footnotes: 'Note de subsol',
      Endnotes: 'Note de final',
      Comments: 'Comentarii',
    },
    role: {
      questionnaire: 'Chestionar de cerere',
      iso22000_annex: 'Anexa ISO 22000',
      agreement: 'Contract de certificare',
      plan: 'Plan de audit',
      participant_list: 'Lista participanților',
      report: 'Raport de audit',
      evidence: 'Dovadă',
      certificate: 'Certificat',
      certificate_data: 'Formularul datelor certificatului',
      certificate_draft: 'Proiectul certificatului',
      client_opinion: 'Opinia clientului',
      decision_form: 'Formular de decizie',
      correspondence:
        'Corespondență (scrisoare de însoțire, borderou, mesaj salvat)',
      other: 'Alt document',
    },
    field: {
      address: 'Adresa',
      agreedOn: 'Data acordului',
      agreementAttachmentId: 'Acordul semnat',
      signedOn: 'Semnat la',
      annexAttachmentId: 'Anexa raportului',
      auditLanguages: 'Limbile auditului',
      certificationBodyApproval: 'Aprobarea organismului de certificare',
      conclusion: 'Concluzia',
      conclusionNote: 'Nota concluziei',
      consultantName: 'Consultant',
      declaredAddress: 'Adresa',
      declaredLegalName: 'Denumirea juridică',
      deviationNote: 'Nota privind abaterea',
      effectiveFte: 'Echivalent normă întreagă',
      endDate: 'Data încheierii',
      foodChainSubcategories: 'Subcategoriile lanțului alimentar',
      haccpStudyCount: 'Număr de studii HACCP',
      holderName: 'Titularul certificatului',
      language: 'Limba acordului',
      objectives: 'Obiectivele',
      onSiteDays: 'Zile-auditor la fața locului',
      otherCertifiedSystems: 'Alte sisteme certificate',
      outsourcedProcesses: 'Procese externalizate',
      participantListAttachmentId: 'Lista participanților',
      planAttachmentId: 'Planul semnat',
      preferredAuditPeriod: 'Perioada preferată a auditului',
      remoteDays: 'Zile-auditor la distanță',
      reportAttachmentId: 'Raportul semnat',
      reportDate: 'Data raportului',
      requestedScope: 'Domeniul solicitat',
      scope: 'Domeniul',
      seasonalActivity: 'Activitate sezonieră',
      sentToClientOn: 'Data trimiterii către client',
      shiftCount: 'Număr de schimburi',
      sites: 'Amplasamente',
      startDate: 'Data începerii',
      submittedOn: 'Data cererii',
      summary: 'Rezumatul',
      totalHeadcount: 'Număr total de angajați',
    },
    code: {
      citation_not_found:
        'Sursa citată nu a fost găsită: document în afara dosarului, ilizibil sau loc inexistent.',
      contradiction: 'Documentele dosarului se contrazic pentru acest câmp.',
      comparison_incomplete:
        'Dosarul a fost prea mare pentru ca PRISMA să termine compararea acestui câmp: poate exista o contradicție pe care nu a înregistrat-o.',
      cross_form_mismatch:
        'Valoarea diferă de aceeași informație dintr-un alt formular.',
      generated_source:
        'Sursa citată este un document generat de PRISMA: nu dovedește faptul din care a fost derivat.',
      human_judgement_field:
        'Câmp de judecată umană: agentul nu trebuie să-l completeze.',
      invalid_value: 'Valoarea nu are formatul cerut de formular.',
      missing_citation: 'Valoarea nu are nicio sursă citată.',
      possible_omission:
        'Lăsat de completat, deși documentele lizibile conțin candidați.',
      quote_mismatch: 'Citatul nu se regăsește exact în pasajul documentului.',
      regression: 'Diferă de o valoare corectată anterior pentru acest Caz.',
      rule_flag: 'Semnalată de o regulă de îmbunătățire activă.',
      rule_violation: 'Blocată de o regulă de îmbunătățire activă.',
      technical_copy_evidence:
        'Sursa citată este declarată copie tehnică, nu original.',
      value_not_in_citation: 'Valoarea propusă nu apare în niciun citat.',
      value_spelling_differs:
        'Valoarea corespunde citatului doar dacă se ignoră diacriticele sau majusculele: verificați ortografia.',
      more_codes:
        'Se aplică mai multe rezultate de validare decât pot fi afișate aici: {count} neafișate.',
    },
  },
  ru: {
    title: 'Предложение агента для проверки',
    notice:
      'Неофициальный черновик для проверки — не документ органа по сертификации',
    scope:
      'Агент подготовил эти значения по документам досье. Это предложения: человек принимает, отклоняет или исправляет каждое поле, а применение лишь записывает их в исходную форму и никогда их не утверждает. На этой странице нет макета органа по сертификации, подписи и номера сертификата.',
    proposalSection: 'Предложение',
    fieldsSection: 'Предложенные поля',
    form: 'Форма',
    modelVersion: 'Версия модели',
    draftId: 'Идентификатор черновика',
    submittedAt: 'Отправлено',
    draftStatus: 'Статус черновика',
    boundRevision: 'Подготовлено на редакции дела',
    declaredAgent: 'Заявленный агент',
    validation: 'Проверка',
    citation: 'Цитата {number}',
    projectDocument: 'Документ проекта',
    projectDocumentFamily: 'Документ проекта: {family}',
    documentFamily: {
      questionnaire: 'Ссылка на анкету',
      'project-source': 'Рабочий источник проекта',
      'received-audit-source': 'Полученный источник Аудита PDF',
      'mission-deliverable': 'Результат миссии PDF',
      'external-invoice': 'PDF внешнего счёта',
      'received-addendum': 'PDF полученного дополнительного соглашения',
      'received-contract': 'PDF полученного договора',
    },
    none: 'Нет',
    toComplete: 'Агент оставил это поле для заполнения.',
    unknownCode: 'Код проверки {code}',
    caseAttachment: 'Вложение дела по сертификации: {role}',
    currentValue: 'Текущее значение',
    proposedValue: 'Предложенное значение',
    nativeStepTitle: 'Исходная форма',
    codesTitle: 'Результат проверки',
    noCitations: 'Нет видимых цитат.',
    notDeclared: 'не указан',
    noValue: 'Не заполнено',
    evidence: 'Доказательства',
    valueWithheld:
      'Отклонено проверкой: значение не выносится на рассмотрение.',
    family: {
      'certification-application': 'Заявка на сертификацию',
      'stage-1-plan': 'План этапа 1',
      'stage-2-plan': 'План этапа 2',
      'stage-1-report': 'Отчёт этапа 1',
      'stage-2-report': 'Отчёт этапа 2',
      'certificate-data': 'Данные сертификата',
      'certification-agreement': 'Договор о сертификации',
    },
    status: {
      in_review: 'На проверке',
      applied: 'Применено',
      superseded: 'Заменено',
    },
    outcome: {
      accepted: 'Проверка пройдена',
      flagged: 'Требует внимания',
      rejected: 'Отклонено',
    },
    provenance: {
      as_uploaded: 'Как загружено',
      declared_original: 'Объявлен оригиналом',
      declared_technical_copy: 'Объявлен технической копией',
      declared_generated: 'Объявлен созданным PRISMA',
    },
    origin: {
      received: 'Получен',
      generated: 'Создан',
    },
    approval: {
      official: 'Официальная версия',
      draft: 'Черновая версия, не утверждена',
      superseded: 'Заменённая версия',
    },
    nativeStep: {
      not_recorded: 'Не записано',
      recorded: 'Записано, не подтверждено',
      validated: 'Подтверждено',
    },
    validationAct: {
      application_review_accepted:
        'Акт подтверждения: принятая проверка заявки.',
      stage_report_certification_body_approval:
        'Акт подтверждения: утверждение отчёта органом по сертификации.',
      certificate_draft_approved:
        'Акт подтверждения: утверждение проекта сертификата.',
      no_validation_act:
        'У этой формы нет акта подтверждения: её можно только записать.',
    },
    locator: {
      Page: 'Страница {page}',
      Paragraph: 'Абзац {paragraph}',
      TableRow: 'Таблица {table}, строка {row}',
      TextBox: 'Надпись {box}, абзац {paragraph}',
      Header: 'Верхний колонтитул {number}',
      Footer: 'Нижний колонтитул {number}',
      Footnotes: 'Сноски',
      Endnotes: 'Концевые сноски',
      Comments: 'Примечания',
    },
    role: {
      questionnaire: 'Анкета заявки',
      iso22000_annex: 'Приложение ISO 22000',
      agreement: 'Договор о сертификации',
      plan: 'План аудита',
      participant_list: 'Список участников',
      report: 'Отчёт об аудите',
      evidence: 'Свидетельство',
      certificate: 'Сертификат',
      certificate_data: 'Форма данных сертификата',
      certificate_draft: 'Проект сертификата',
      client_opinion: 'Мнение клиента',
      decision_form: 'Форма решения',
      correspondence:
        'Переписка (сопроводительное письмо, опись, сохранённое сообщение)',
      other: 'Другой документ',
    },
    field: {
      address: 'Адрес',
      agreedOn: 'Дата согласования',
      agreementAttachmentId: 'Подписанное согласование',
      signedOn: 'Подписано',
      annexAttachmentId: 'Приложение к отчёту',
      auditLanguages: 'Языки аудита',
      certificationBodyApproval: 'Утверждение органа по сертификации',
      conclusion: 'Заключение',
      conclusionNote: 'Примечание к заключению',
      consultantName: 'Консультант',
      declaredAddress: 'Адрес',
      declaredLegalName: 'Юридическое наименование',
      deviationNote: 'Примечание об отклонении',
      effectiveFte: 'Эквивалент полной занятости',
      endDate: 'Дата окончания',
      foodChainSubcategories: 'Подкатегории пищевой цепи',
      haccpStudyCount: 'Количество исследований HACCP',
      holderName: 'Владелец сертификата',
      language: 'Язык согласования',
      objectives: 'Цели',
      onSiteDays: 'Дни аудитора на месте',
      otherCertifiedSystems: 'Другие сертифицированные системы',
      outsourcedProcesses: 'Переданные на аутсорсинг процессы',
      participantListAttachmentId: 'Список участников',
      planAttachmentId: 'Подписанный план',
      preferredAuditPeriod: 'Предпочтительный период аудита',
      remoteDays: 'Дни аудитора удалённо',
      reportAttachmentId: 'Подписанный отчёт',
      reportDate: 'Дата отчёта',
      requestedScope: 'Запрошенная область',
      scope: 'Область',
      seasonalActivity: 'Сезонная деятельность',
      sentToClientOn: 'Дата отправки клиенту',
      shiftCount: 'Количество смен',
      sites: 'Площадки',
      startDate: 'Дата начала',
      submittedOn: 'Дата заявки',
      summary: 'Резюме',
      totalHeadcount: 'Общая численность персонала',
    },
    code: {
      citation_not_found:
        'Цитируемый источник не найден: документ вне досье, нечитаемый или место отсутствует.',
      contradiction: 'Документы досье противоречат друг другу по этому полю.',
      comparison_incomplete:
        'Досье оказалось слишком большим, чтобы PRISMA завершила сравнение по этому полю: противоречие могло остаться незамеченным.',
      cross_form_mismatch:
        'Значение отличается от тех же сведений в другой форме.',
      generated_source:
        'Цитируемый источник создан PRISMA: он не доказывает факт, из которого получен.',
      human_judgement_field:
        'Поле для решения человека: агент не должен его заполнять.',
      invalid_value: 'Значение не соответствует формату формы.',
      missing_citation: 'У значения нет цитируемого источника.',
      possible_omission:
        'Оставлено для заполнения, хотя в читаемых документах есть кандидаты.',
      quote_mismatch: 'Цитата не найдена дословно во фрагменте документа.',
      regression: 'Отличается от значения, ранее исправленного для этого дела.',
      rule_flag: 'Отмечено действующим правилом улучшения.',
      rule_violation: 'Заблокировано действующим правилом улучшения.',
      technical_copy_evidence:
        'Цитируемый источник объявлен технической копией, а не оригиналом.',
      value_not_in_citation:
        'Предложенное значение не встречается ни в одной цитате.',
      value_spelling_differs:
        'Значение совпадает с цитатой, только если не учитывать диакритические знаки или регистр букв: проверьте написание.',
      more_codes:
        'Применяется больше результатов проверки, чем можно показать здесь: не показано — {count}.',
    },
  },
};
