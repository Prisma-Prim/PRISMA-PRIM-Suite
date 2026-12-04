import { WorkingEvidenceResolver } from './working-evidence/WorkingEvidenceResolver';
import { useInterfaceLocale } from './localization/interface-locale';
import { PaymentWorkspace } from './payment-observation/PaymentWorkspace';
import { paymentAuthority } from './payment-observation/payment-authority';
import { paymentCopy } from './payment-observation/ui';
import { DocumentsSection } from './documents/DocumentsSection';
import { ClarityDocumentWorkspace } from './clarity/documents/ClarityDocuments';
import { useClarityDocumentsCopy } from './clarity/documents/clarity-documents.copy';
import { ClarityKnowledge } from './clarity/documents/ClarityKnowledge';
import { InvoiceRecordsWorkspace } from './invoice-record/InvoiceRecordsWorkspace';
import { useInvoiceRecordCopy } from './invoice-record/invoice-record-copy';
import {
  invoiceRecordAuthority,
  invoiceRecordProjectionAuthority,
} from './access/invoice-record-authority';
import {
  InternalTaskWorkspace,
  canReadInternalTasks,
  internalTaskAuthority,
} from './internal-task/InternalTaskWorkspace';
import { useInternalTaskCopy } from './internal-task/internal-task.copy';
import {
  KnowledgeEvidenceWorkspace,
  knowledgeAuthority,
  type KnowledgeEvidenceProps,
} from './knowledge-evidence/KnowledgeEvidenceWorkspace';
import { useKnowledgeCopy } from './knowledge-evidence/knowledge.copy';
import { TeamTasks } from './project/TeamTasks';
import { useTeamTasksCopy } from './project/team-tasks.copy';
import { MissionPlanWorkspace } from './mission-plan/MissionPlanWorkspace';
import { missionPlanAuthority } from './mission-plan/mission-plan-authority';
import { IdeasWorkspace } from './ideas/IdeasWorkspace';
import { ClarityIdeas } from './clarity/improvement/ClarityIdeas';
import { ClarityInternalTasks } from './clarity/tasks/ClarityInternalTasks';
import {
  ClarityBlockedTasks,
  ClarityMyTasks,
  ClarityTeamTasks,
  ClarityUnassignedTasks,
} from './clarity/tasks/ClarityTaskViews';
import { ClarityOperationalRisks } from './clarity/improvement/ClarityOperationalRisks';
import { ideasAuthority, ideasContextKey } from './ideas/ideas-contract';
import { useIdeasCopy } from './ideas/ideas.copy';
import {
  OperationalRiskWorkspace,
  canReadOperationalRisks,
} from './operational-risk/OperationalRiskWorkspace';
import { ActivityLog } from './production-shell/ActivityLog';
import {
  ProjectTemplateConfiguration,
  canReadProjectTemplateCatalogue,
} from './project/ProjectTemplateConfiguration';
import { useAppCopy } from './app.copy';
import {
  OFFER_MODEL,
  OfferModelWorkspace,
  offerModelAuthority,
} from './offer-model/offer-model.kind';
import { useOfferModelCopy } from './offer-model/offer-model.copy';
import {
  CONTRACT_MODEL,
  ContractModelWorkspace,
  contractModelAuthority,
} from './contract-model/contract-model.kind';
import { useContractModelCopy } from './contract-model/contract-model.copy';
import { MyTasks, canReadTasks } from './project/MyTasks';
import { BlockedTasks } from './project/BlockedTasks';
import { useBlockedTasksCopy } from './project/blocked-tasks.copy';
import { UnassignedTasks } from './project/UnassignedTasks';
import { useUnassignedTasksCopy } from './project/unassigned-tasks.copy';
import { ProjectWorkspace } from './project/ProjectWorkspace';
import type { ProjectWorkspaceProps } from './project/use-project-workspace';
import { ClarityMissions } from './clarity/missions/ClarityMissions';
import { ClarityEvidenceLink } from './clarity/missions/ClarityEvidenceLink';
import {
  useProjectNavigation,
  type ProjectOpenTarget,
} from './project/use-project-navigation';
import {
  ApplicationShell,
  type ApplicationSection,
} from './production-shell/ApplicationShell';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import {
  type DocumentOpenTarget,
  type RequestedDocument,
} from './documents/DocumentWorkspace';
import { ClientDocumentOverview } from './documents/ClientDocumentOverview';
import { usePrismeCopy } from './production-shell/prisme/prisme.copy';
import type { BrowserIdentity } from './access-composition';
import type { ActorContext } from './access-types';
import { grantOf, holds } from './access/company-grants';
import { CompanyContextAccess } from './access/CompanyContextAccess';
import { WorkspaceInvitations } from './access/WorkspaceInvitations';
import { CompanyContextSelector } from './company/CompanyContextSelector';
import { CompanyRegistration } from './company/CompanyRegistration';
import { ClientWorkspace } from './client/ClientWorkspace';
import type { ClientWorkspaceProps } from './client/use-client-workspace';
import { ClarityClients } from './clarity/clients/ClarityClients';
import { ClientCommercialOverview } from './commercial-intake/ClientCommercialOverview';
import { ClientMissionOverview } from './project/ClientMissionOverview';
import {
  CommercialIntakeWorkspace,
  type RequestedVersion,
} from './commercial-intake/CommercialIntakeWorkspace';
import { ServiceCatalogueWorkspace } from './commercial-catalogue/ServiceCatalogueWorkspace';
import { PricingConfigurationWorkspace } from './pricing-configuration/PricingConfigurationWorkspace';
import { TariffVersionPanel } from './pricing-configuration/TariffVersionPanel';
import { ProfitabilityDecisionQueue } from './profitability-estimate/ProfitabilityDecisionQueue';
import { OfferDecisionQueue } from './offer/OfferDecisionQueue';
import { ContractDecisionQueue } from './contract/ContractDecisionQueue';
import { ContractPanel } from './contract/ContractPanel';
import {
  OperationalHome,
  type OperationalHomeProps,
} from './operational-home/OperationalHome';
import { MultiCompanySummary } from './operational-home/MultiCompanySummary';
import type { RecentChangesProps } from './operational-home/RecentChanges';
import type { CompanySummaryKind } from './operational-home/operational-home-response';
import { useProductionShellContext } from './production-shell/useProductionShellContext';
import { ClarityFrame } from './clarity/ClarityFrame';
import {
  ClarityDeals,
  type RequestedDealRequest,
} from './clarity/deals/ClarityDeals';
import type { LinkedContractTarget } from './contract/contract-projects-response';
import { ClarityToday } from './clarity/today/ClarityToday';
import { offersDirectContract } from './clarity/today/TodayQuickActions';
import {
  ClarityAccessState,
  type ClarityAccessStateKind,
} from './clarity/entry/ClarityAccessState';
import { useInterfacePreference } from './clarity/InterfacePreferenceProvider';
import { ClarityInvoiceRecords } from './clarity/finance/ClarityInvoiceRecords';
import { ClarityPaymentObservations } from './clarity/finance/ClarityPaymentObservations';
import {
  ClarityPaymentProofs,
  type RequestedPaymentProof,
} from './clarity/finance/ClarityPaymentProofs';
import { useClarityFinanceCopy } from './clarity/finance/clarity-finance.copy';
import type { InvoiceContractTarget } from './invoice-record/InvoiceRecordContractLink';
import { paymentEvidenceAuthority } from './payment-evidence/payment-evidence-authority';
import { usePaymentEvidenceCopy } from './payment-evidence/payment-evidence.copy';
import { ClarityActivityLog } from './clarity/settings/ClarityActivityLog';
import { ClarityCompanies } from './clarity/settings/ClarityCompanies';
import { ClarityInvitations } from './clarity/settings/ClarityInvitations';
import { ClarityTeamAccess } from './clarity/settings/ClarityTeamAccess';
import { useSettingsConsoleScreens } from './clarity/settings/settings-screens';
import { ClarityCompanyModel } from './clarity/settings-config/ClarityCompanyModel';
import { ClarityPricing } from './clarity/settings-config/ClarityPricing';
import { ClarityProcedureDeadlines } from './clarity/settings-config/ClarityProcedureDeadlines';
import { ClarityProjectTemplates } from './clarity/settings-config/ClarityProjectTemplates';
import { ClaritySalesStages } from './clarity/settings-config/ClaritySalesStages';
import { ClarityServiceCatalogue } from './clarity/settings-config/ClarityServiceCatalogue';
import { useSettingsConfigCopy } from './clarity/settings-config/settings-config.copy';

/** The Clarity access state shown for each access status before the frame. */
const clarityAccessStates = {
  checking: 'checking',
  forbidden: 'inactive',
  error: 'error',
} as const satisfies Record<
  'checking' | 'forbidden' | 'error',
  ClarityAccessStateKind
>;

type HomeScopeLifetime = {
  readonly scope: string;
  readonly identity: BrowserIdentity;
};

export function App({ identity }: { identity: BrowserIdentity }) {
  const copy = useAppCopy();
  const { locale } = useInterfaceLocale();
  // Presentation only: both interfaces receive the same composition.
  const { preference: interfacePreference } = useInterfacePreference();
  const settingsScreens = useSettingsConsoleScreens();
  const settingsConfigCopy = useSettingsConfigCopy();
  const invoiceCopy = useInvoiceRecordCopy();
  const modelCopy = useOfferModelCopy();
  const contractModelCopy = useContractModelCopy();
  const ideasCopy = useIdeasCopy();
  const internalTaskCopy = useInternalTaskCopy();
  const knowledgeCopy = useKnowledgeCopy();
  const clarityDocumentsCopy = useClarityDocumentsCopy();
  const prismeCopy = usePrismeCopy();
  const unassignedCopy = useUnassignedTasksCopy();
  const blockedCopy = useBlockedTasksCopy();
  const teamCopy = useTeamTasksCopy();
  const financeCopy = useClarityFinanceCopy();
  const paymentEvidenceCopy = usePaymentEvidenceCopy();
  const [clientAuthorityGeneration, setClientAuthorityGeneration] = useState(0);
  const [templateCatalogueRevision, setTemplateCatalogueRevision] = useState(0);
  const [clientIdentityGeneration, setClientIdentityGeneration] = useState(0);
  const [documentClientFilter, setDocumentClientFilter] = useState<{
    navigationContext: string;
    clientDossierId: string;
    displayName: string;
    requestId: number;
  }>();
  const [requestClientFilter, setRequestClientFilter] = useState<{
    navigationContext: string;
    clientDossierId: string;
    displayName: string;
  }>();
  const [requestedClientDossier, setRequestedClientDossier] = useState<{
    companyId: string;
    clientDossierId: string;
    requestId: number;
  }>();
  const [requestedRequest, setRequestedRequest] = useState<
    RequestedDealRequest & {
      requestsMount: string;
      focusTarget?: 'request-detail';
    }
  >();
  const [requestedDocument, setRequestedDocument] = useState<
    RequestedDocument & {
      documentsContext: string;
      paymentEvidenceVersionId?: string;
    }
  >();
  // Clarity's Finance › Payment proofs opens a proof a Payment cites once.
  const [requestedProof, setRequestedProof] = useState<
    RequestedPaymentProof & { documentsContext: string }
  >();
  const multiCompanyNavigation = useRef(0);
  const overdueLifetime = useRef<HomeScopeLifetime>({
    scope: 'inactive',
    identity,
  });
  const [requestedCompanySummary, setRequestedCompanySummary] = useState<{
    actor: ActorContext;
    sessionGeneration: number;
    clientAuthorityGeneration: number;
    requestId: number;
    kind: CompanySummaryKind;
  }>();
  const [requestedOverdue, setRequestedOverdue] = useState<{
    lifetime: HomeScopeLifetime;
    requestId: number;
  }>();
  const retireMultiCompanyNavigation = useCallback(() => {
    multiCompanyNavigation.current += 1;
    overdueLifetime.current = { ...overdueLifetime.current };
    setRequestedCompanySummary(undefined);
    setRequestedOverdue(undefined);
  }, []);
  useEffect(() => {
    window.addEventListener('hashchange', retireMultiCompanyNavigation);
    window.addEventListener('popstate', retireMultiCompanyNavigation);
    return () => {
      retireMultiCompanyNavigation();
      window.removeEventListener('hashchange', retireMultiCompanyNavigation);
      window.removeEventListener('popstate', retireMultiCompanyNavigation);
    };
  }, [retireMultiCompanyNavigation]);
  /** Request ids only increase, so no retired request id is ever reissued. */
  const documentRequests = useRef(0);
  const sourceNavigationProtected = useRef(false);
  const protectedSection = useRef<
    'documents' | 'payments' | 'payment-proofs' | 'overview' | 'projects'
  >('documents');
  const [paymentProtection, setPaymentProtection] = useState<{
    scope: string;
    active: boolean;
  }>();
  const [proofProtection, setProofProtection] = useState<{
    scope: string;
    active: boolean;
  }>();
  // A capture, direct Contract or decision held in a Clarity Today panel.
  const [overviewProtection, setOverviewProtection] = useState<{
    scope: string;
    active: boolean;
  }>();
  const sourceScope = useRef('inactive');
  const sourceIdentity = useRef({ identity, generation: 0 });
  if (sourceIdentity.current.identity !== identity)
    sourceIdentity.current = {
      identity,
      generation: sourceIdentity.current.generation + 1,
    };
  const [sourceProtection, setSourceProtection] = useState<{
    scope: string;
    active: boolean;
  }>();
  const [analysisProtection, setAnalysisProtection] = useState<{
    scope: string;
    active: boolean;
  }>();
  const sectionNavigation = useRef({
    requestId: 0,
    context: 'inactive',
    identity,
  });
  useEffect(
    () => () => {
      sectionNavigation.current.requestId += 1;
    },
    [],
  );
  const navigateToSection = useCallback(
    (
      section:
        | 'payments'
        | 'payment-proofs'
        | 'clients'
        | 'projects'
        | 'documents'
        | 'requests'
        | 'my-tasks'
        | 'activity'
        | 'overview',
      sourceSignal?: AbortSignal,
    ) => {
      if (
        sourceNavigationProtected.current &&
        section !== protectedSection.current
      )
        return;
      retireMultiCompanyNavigation();
      const requestId = ++sectionNavigation.current.requestId;
      const nextUrl = new URL(window.location.href);
      nextUrl.hash = section;
      window.history.pushState(window.history.state, '', nextUrl);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.requestAnimationFrame(() => {
        if (
          sourceSignal?.aborted ||
          requestId !== sectionNavigation.current.requestId ||
          window.location.hash !== `#${section}`
        )
          return;
        const destination = document.getElementById(section);
        // Native detail readiness may already own focus inside this section.
        if (
          !destination ||
          destination.closest('[hidden]') ||
          destination.contains(document.activeElement)
        )
          return;
        destination.scrollIntoView({ block: 'start' });
        destination.focus();
      });
    },
    [retireMultiCompanyNavigation],
  );
  const {
    shellContext: access,
    companySelectionGeneration = 0,
    selectCompany: selectOrdinaryCompany,
    selectCompanyAndContinue,
    rejectCompanyContext,
    rejectCompanyContextAndRefreshActivity,
    rejectWorkspaceAccess,
    acceptRevalidatedActor,
    includeCompany,
    refreshActivityLog,
  } = useProductionShellContext(identity);
  const protectedSourceScope =
    access.status === 'active'
      ? JSON.stringify([
          access.sessionGeneration,
          companySelectionGeneration,
          access.actor.workspaceId,
          access.actor.workspaceMembershipId,
          access.actor.activeCompany?.id,
          sourceIdentity.current.generation,
        ])
      : 'inactive';
  sourceScope.current = protectedSourceScope;
  const sourceProtected =
    sourceProtection?.scope === protectedSourceScope && sourceProtection.active;
  const paymentProtected =
    paymentProtection?.scope === protectedSourceScope &&
    paymentProtection.active;
  const proofProtected =
    proofProtection?.scope === protectedSourceScope && proofProtection.active;
  const overviewProtected =
    overviewProtection?.scope === protectedSourceScope &&
    overviewProtection.active;
  const analysisProtected =
    analysisProtection?.scope === protectedSourceScope &&
    analysisProtection.active;
  const navigationProtected =
    sourceProtected ||
    paymentProtected ||
    proofProtected ||
    overviewProtected ||
    analysisProtected;
  sourceNavigationProtected.current = navigationProtected;
  protectedSection.current = paymentProtected
    ? 'payments'
    : proofProtected
      ? 'payment-proofs'
      : overviewProtected
        ? 'overview'
        : analysisProtected
          ? 'projects'
          : 'documents';
  const reportProtectedAnalysis = useCallback(
    (active: boolean) =>
      setAnalysisProtection((current) => {
        if (sourceScope.current !== protectedSourceScope) return current;
        return current?.scope === protectedSourceScope &&
          current.active === active
          ? current
          : { scope: protectedSourceScope, active };
      }),
    [protectedSourceScope],
  );
  const reportProtectedPayment = useCallback(
    (active: boolean) =>
      setPaymentProtection((current) => {
        if (sourceScope.current !== protectedSourceScope) return current;
        return current?.scope === protectedSourceScope &&
          current.active === active
          ? current
          : { scope: protectedSourceScope, active };
      }),
    [protectedSourceScope],
  );
  const reportProtectedProof = useCallback(
    (active: boolean) =>
      setProofProtection((current) => {
        if (sourceScope.current !== protectedSourceScope) return current;
        return current?.scope === protectedSourceScope &&
          current.active === active
          ? current
          : { scope: protectedSourceScope, active };
      }),
    [protectedSourceScope],
  );
  const reportProtectedOverview = useCallback(
    (active: boolean) =>
      setOverviewProtection((current) => {
        if (sourceScope.current !== protectedSourceScope) return current;
        return current?.scope === protectedSourceScope &&
          current.active === active
          ? current
          : { scope: protectedSourceScope, active };
      }),
    [protectedSourceScope],
  );
  const reportProtectedSource = useCallback(
    (active: boolean) =>
      setSourceProtection((current) => {
        if (sourceScope.current !== protectedSourceScope) return current;
        return current?.scope === protectedSourceScope &&
          current.active === active
          ? current
          : { scope: protectedSourceScope, active };
      }),
    [protectedSourceScope],
  );
  const selectCompany = useCallback(
    async (companyId: string) => {
      if (sourceNavigationProtected.current) return;
      retireMultiCompanyNavigation();
      await selectOrdinaryCompany(companyId);
    },
    [retireMultiCompanyNavigation, selectOrdinaryCompany],
  );
  const homeScope =
    access.status === 'active'
      ? `${access.sessionGeneration}:${clientAuthorityGeneration}:${operationalHomeAuthority(access.actor)}`
      : 'inactive';
  if (
    overdueLifetime.current.scope !== homeScope ||
    overdueLifetime.current.identity !== identity
  )
    // A later equal scope is a new lifetime, never revival of an old intent.
    overdueLifetime.current = { scope: homeScope, identity };
  useEffect(() => {
    setRequestedOverdue((current) =>
      current?.lifetime === overdueLifetime.current ? current : undefined,
    );
  }, [homeScope, identity]);

  // An exact dossier restriction belongs to exactly one Company, session,
  // Client authority and Client identity generation. Any change retires it
  // instead of masking it, so a dossier identity that a union or reversal
  // superseded can never keep restricting the Documents a member sees.
  // Projects owns its corresponding restriction and identity retirement.
  const navigationContext =
    access.status === 'active'
      ? `${access.sessionGeneration}:${clientAuthorityGeneration}:${clientIdentityGeneration}:${access.actor.activeCompany?.id ?? 'no-company'}`
      : 'inactive';
  useEffect(() => {
    setDocumentClientFilter(undefined);
  }, [navigationContext]);
  // A Requests restriction also belongs to the Commercial Intake assignment
  // and the Company Client read it was requested under.
  const requestNavigationContext =
    access.status === 'active'
      ? `${navigationContext}:${requestNavigationAuthority(access.actor)}`
      : 'inactive';
  if (
    sectionNavigation.current.context !== requestNavigationContext ||
    sectionNavigation.current.identity !== identity
  )
    sectionNavigation.current = {
      requestId: sectionNavigation.current.requestId + 1,
      context: requestNavigationContext,
      identity,
    };
  useEffect(() => {
    setRequestClientFilter(undefined);
  }, [requestNavigationContext]);
  // The Requests workspace is mounted once per session, active Company and
  // Commercial Intake assignment, and only while the shell offers it. A
  // requested Request belongs to exactly one mount: any change, including the
  // loss of the section, retires it, so a remounted workspace never replays it.
  const requestsMount =
    access.status === 'active' && canAccessCommercialIntake(access.actor)
      ? requestsMountOf(access.sessionGeneration, access.actor)
      : undefined;
  useEffect(() => {
    setRequestedRequest(undefined);
  }, [requestsMount]);
  // A requested Document belongs to the context that keys the Documents owner:
  // session, Client authority and active Company. Any change retires it. A
  // Client union or reversal does not, because the Document id is stable.
  const documentsContext =
    access.status === 'active'
      ? `${access.sessionGeneration}:${clientAuthorityGeneration}:${access.actor.activeCompany?.id ?? 'no-company'}`
      : 'inactive';
  useEffect(() => {
    setRequestedDocument(undefined);
    setRequestedProof(undefined);
  }, [documentsContext]);
  // A requested Project open belongs to the context that keys the Projects
  // owner. A session, Client authority or Company change, or the loss of the
  // Projects section, retires it for good. Ordinary targets keep their stable
  // Project id across Client identity changes; inline Client openings also
  // carry their originating region's independent source signal.
  const projectRequestContext =
    access.status === 'active' && canAccessProjectsSection(access.actor)
      ? `${access.sessionGeneration}:${clientAuthorityGeneration}:${access.actor.activeCompany?.id ?? 'no-company'}`
      : 'unavailable';
  const projectNavigation = useProjectNavigation(projectRequestContext);
  // Selection may intentionally remount Home. Consume its continuation only in
  // the render that owns the actual selected Actor and destination interfaces.
  useEffect(() => {
    const requested = requestedCompanySummary;
    if (!requested) return;
    setRequestedCompanySummary(undefined);
    if (
      access.status !== 'active' ||
      access.actor !== requested.actor ||
      access.sessionGeneration !== requested.sessionGeneration ||
      clientAuthorityGeneration !== requested.clientAuthorityGeneration ||
      multiCompanyNavigation.current !== requested.requestId
    )
      return;
    switch (requested.kind) {
      case 'active_clients':
        if (
          access.actor.workspacePermissions.includes('client.manage') ||
          holds(
            access.actor.activeCompany,
            'company_director_client_access',
            'client.read',
          )
        )
          navigateToSection('clients');
        return;
      case 'open_projects':
        if (canAccessProjectsSection(access.actor)) {
          projectNavigation.navigate({ kind: 'directory' });
          navigateToSection('projects');
        }
        return;
      case 'overdue_tasks':
        if (canReadTasks(access.actor)) {
          // Its own authorized navigation retires earlier work first. Only then
          // admit the new native-panel continuation in that navigation lifetime.
          navigateToSection('overview');
          setRequestedOverdue({
            lifetime: overdueLifetime.current,
            requestId: multiCompanyNavigation.current,
          });
        }
        return;
      default: {
        const exhaustive: never = requested.kind;
        return exhaustive;
      }
    }
  }, [
    access,
    requestedCompanySummary,
    clientAuthorityGeneration,
    projectNavigation,
    navigateToSection,
  ]);

  if (!identity.loaded)
    return interfacePreference === 'clarity' ? (
      <ClarityAccessState state="checking" />
    ) : (
      <main className="production-access-state">
        <p role="status">{copy.checkingAccess}</p>
      </main>
    );
  if (!identity.signedIn) return <>{identity.signedOutView}</>;
  if (access.status === 'signed-out') return <>{identity.signedOutView}</>;

  if (access.status !== 'active') {
    if (interfacePreference === 'clarity')
      return <ClarityAccessState state={clarityAccessStates[access.status]} />;
    const messages: Record<'checking' | 'forbidden' | 'error', string> = {
      checking: copy.checkingAccess,
      forbidden: copy.inactiveAccess,
      error: copy.accessError,
    };
    return (
      <main className="production-access-state">
        <p role={access.status === 'checking' ? 'status' : 'alert'}>
          {messages[access.status]}
        </p>
      </main>
    );
  }

  const canReadCompanyClients =
    holds(
      access.actor.activeCompany,
      'company_director_client_access',
      'client.read',
    ) === true;
  const canAccessClients =
    access.actor.workspacePermissions.includes('client.manage') ||
    canReadCompanyClients;
  const activeCompanyId = access.actor.activeCompany?.id;
  const canAccessProjects = canAccessProjectsSection(access.actor);
  const canReadDocuments = holds(
    access.actor.activeCompany,
    'company_document_registrar',
    'document.read',
  );
  const canAccessCommercial = requestsMount !== undefined;
  const currentCompany = access.actor.activeCompany;
  const canAccessCatalogue =
    activeCompanyId !== undefined &&
    holds(
      currentCompany,
      'company_service_catalogue',
      'service.definition.read',
    ) &&
    holds(
      currentCompany,
      'company_service_catalogue',
      'service.definition.create',
    ) &&
    holds(
      currentCompany,
      'company_service_catalogue',
      'commercial.offering.read',
    ) &&
    holds(
      currentCompany,
      'company_service_catalogue',
      'commercial.offering.manage',
    );
  // Configuration v1 and Pricing User v1 each carry configuration read. The
  // screen offers publication only through Configuration management.
  const canReadPricingConfiguration =
    activeCompanyId !== undefined &&
    (holds(
      currentCompany,
      'company_pricing_configuration',
      'commercial.pricing.configuration.read',
    ) ||
      holds(
        currentCompany,
        'company_pricing_user',
        'commercial.pricing.configuration.read',
      ));
  const requestedClientDossierRequest =
    requestedClientDossier === undefined
      ? undefined
      : requestedClientDossier.companyId === activeCompanyId
        ? requestedClientDossier
        : undefined;

  // The shell owns one authorized navigation intent for both mounted modules.
  const openClientDossier = activeCompanyId
    ? (clientDossierId: string) => {
        setRequestedClientDossier((current) => ({
          companyId: activeCompanyId,
          clientDossierId,
          requestId: (current?.requestId ?? 0) + 1,
        }));
        navigateToSection('clients');
      }
    : undefined;
  // The shell owns one requested Request for the Requests workspace it offers.
  const openRequest = canAccessCommercial
    ? (
        clientRequestId: string,
        selection?: RequestedVersion | LinkedContractTarget,
        navigation?: {
          focusTarget: 'request-detail';
          sourceSignal: AbortSignal;
        },
      ) => {
        setRequestedRequest((current) => ({
          requestsMount,
          clientRequestId,
          ...(selection && !('type' in selection)
            ? { agreement: selection }
            : { version: selection }),
          focusTarget: navigation?.focusTarget,
          sourceSignal: navigation?.sourceSignal,
          requestId: (current?.requestId ?? 0) + 1,
        }));
        navigateToSection('requests', navigation?.sourceSignal);
      }
    : undefined;
  // Offered only where the shell offers the Documents section, whose own detail
  // read decides what is shown.
  const openDocument =
    access.actor.activeCompany && canAccessClients
      ? (target: DocumentOpenTarget, paymentEvidenceVersionId?: string) => {
          documentRequests.current += 1;
          setRequestedDocument({
            documentsContext,
            paymentEvidenceVersionId,
            ...(typeof target === 'string' ? { documentId: target } : target),
            requestId: documentRequests.current,
          });
          navigateToSection('documents');
        }
      : undefined;
  // A retired request is never passed on, not even in the render that retires
  // it before the effect above clears it.
  const currentRequestedDocument =
    requestedDocument?.documentsContext === documentsContext
      ? requestedDocument
      : undefined;
  // The Projects owner reads the requested Project itself, then its optional
  // Task; no Project or Task identity reaches the URL or history state.
  const openProject = canAccessProjects
    ? (target: ProjectOpenTarget) => {
        projectNavigation.navigate({ kind: 'project', ...target });
        navigateToSection('projects', target.sourceSignal);
      }
    : undefined;

  // The Company summary appears only for an active Company where App's
  // existing predicates grant at least one of the Client directory, Project
  // list and Task reads. Any session, Company, Client authority, assignment or
  // version change remounts it, dropping its late replies and closing its panel.
  const activeCompany = access.actor.activeCompany;
  // The latest Activity Log changes follow the same rule; the Clarity bell
  // offers exactly these.
  const recentChanges: RecentChangesProps | undefined =
    activeCompany &&
    (canAccessClients || canAccessProjects || canReadTasks(access.actor))
      ? {
          state: access.activityLog,
          activeCompanyId: activeCompany.id,
          onRefresh: refreshActivityLog,
          onOpenActivity: () => navigateToSection('activity'),
          onOpenRequest: openRequest,
        }
      : undefined;
  const operationalHomeScope = `operational-home:${access.sessionGeneration}:${clientAuthorityGeneration}:${operationalHomeAuthority(access.actor)}`;
  // One composition of the Company summary for both interfaces.
  const operationalHomeProps: OperationalHomeProps | undefined =
    activeCompany && recentChanges
      ? {
          workspaceMembershipId: access.actor.workspaceMembershipId,
          company: {
            id: activeCompany.id,
            displayName: activeCompany.displayName,
          },
          identity,
          availableSummaries: {
            active_clients: canAccessClients,
            open_projects: canAccessProjects,
            overdue_tasks: canReadTasks(access.actor),
          },
          overdueOpenIntent:
            requestedOverdue?.lifetime === overdueLifetime.current &&
            requestedOverdue.requestId === multiCompanyNavigation.current
              ? {
                  requestId: requestedOverdue.requestId,
                  onConsumed: () =>
                    setRequestedOverdue((current) =>
                      current?.requestId === requestedOverdue.requestId
                        ? undefined
                        : current,
                    ),
                }
              : undefined,
          onRevalidateAuthority: () => selectCompany(activeCompany.id),
          onOpenClients: () => navigateToSection('clients'),
          onOpenProjects: () => {
            projectNavigation.navigate({ kind: 'directory' });
            navigateToSection('projects');
          },
          onOpenMyTasks: () => navigateToSection('my-tasks'),
          onOpenTask: openProject,
          onOpenOverdueTask: openProject
            ? (target) => openProject({ ...target, focus: 'task' })
            : undefined,
        }
      : undefined;
  const operationalSummary =
    operationalHomeProps && recentChanges ? (
      <OperationalHome
        key={operationalHomeScope}
        {...operationalHomeProps}
        activity={recentChanges}
      />
    ) : null;
  const multiCompanySummary = operationalSummary && (
    <MultiCompanySummary
      key={`multi-company:${homeScope}`}
      actor={access.actor}
      identity={identity}
      onWorkspaceAccessRejected={rejectWorkspaceAccess}
      onCancelNavigation={retireMultiCompanyNavigation}
      onContinue={async ({ companyId, kind }) => {
        const requestId = ++multiCompanyNavigation.current;
        const continued = await selectCompanyAndContinue({
          companyId,
          isCurrent: () => multiCompanyNavigation.current === requestId,
          onSelected: (actor) => {
            setRequestedCompanySummary({
              actor,
              sessionGeneration: access.sessionGeneration,
              clientAuthorityGeneration,
              requestId,
              kind,
            });
          },
        });
        return continued ? 'opened' : 'not-opened';
      }}
    />
  );
  const operationalHome = (
    <>
      {operationalSummary}
      {multiCompanySummary}
      <ProfitabilityDecisionQueue
        key={`profitability-queue:${access.sessionGeneration}`}
        actor={access.actor}
        identity={identity}
        onActorRevalidated={acceptRevalidatedActor}
        onCompanyContextRejected={rejectCompanyContext}
        onWorkspaceAccessRejected={rejectWorkspaceAccess}
      />
      <OfferDecisionQueue
        key={`offer-queue:${access.sessionGeneration}`}
        actor={access.actor}
        identity={identity}
        onActorRevalidated={acceptRevalidatedActor}
        onCompanyContextRejected={rejectCompanyContext}
        onWorkspaceAccessRejected={rejectWorkspaceAccess}
      />
      <ContractDecisionQueue
        key={`contract-queue:${access.sessionGeneration}`}
        actor={access.actor}
        identity={identity}
        onActorRevalidated={acceptRevalidatedActor}
        onCompanyContextRejected={rejectCompanyContext}
        onWorkspaceAccessRejected={rejectWorkspaceAccess}
      />
    </>
  );

  const sections: ApplicationSection[] = [];
  const paymentText = paymentCopy[locale];
  // Clarity's Finance shows payment proofs as their own view; the current
  // interface keeps them inside Documents until the switch-over (#1548).
  const offersPaymentProofs =
    interfacePreference === 'clarity' &&
    paymentEvidenceAuthority(access.actor) !== undefined;
  const openPaymentProof = offersPaymentProofs
    ? (target: DocumentOpenTarget, versionId: string) => {
        documentRequests.current += 1;
        setRequestedProof({
          documentsContext,
          documentId: typeof target === 'string' ? target : target.documentId,
          versionId,
          requestId: documentRequests.current,
        });
        navigateToSection('payment-proofs');
      }
    : undefined;
  if (paymentAuthority(access.actor)) {
    const paymentProps = {
      actor: access.actor,
      identity,
      projectionAuthority: JSON.stringify([
        clientAuthorityGeneration,
        clientIdentityGeneration,
        grantOf(access.actor.activeCompany, 'company_director_client_access')
          ?.assignmentId,
        grantOf(access.actor.activeCompany, 'company_director_client_access')
          ?.permissionSetVersion,
      ]),
      onActorRevalidated: acceptRevalidatedActor,
      onCompanyContextRejected: rejectCompanyContext,
      onWorkspaceAccessRejected: rejectWorkspaceAccess,
      onProtectedWorkChange: reportProtectedPayment,
      onOpenClient: canReadCompanyClients ? openClientDossier : undefined,
    };
    sections.push({
      id: 'payments',
      label:
        interfacePreference === 'clarity'
          ? financeCopy.text('collectionsLabel')
          : paymentText.title,
      description: paymentText.manualNotice,
      retainAfterSelection: true,
      content: (
        <PaymentWorkspace
          {...paymentProps}
          onOpenDocument={
            openDocument
              ? (target, versionId) => openDocument(target, versionId)
              : undefined
          }
        />
      ),
      clarityContent: (
        <ClarityPaymentObservations
          {...paymentProps}
          onOpenDocument={
            openPaymentProof ??
            (openDocument
              ? (target, versionId) => openDocument(target, versionId)
              : undefined)
          }
        />
      ),
    });
  }
  if (invoiceRecordAuthority(access.actor)) {
    const invoiceProps = {
      actor: access.actor,
      identity,
      projectionAuthority: JSON.stringify([
        clientAuthorityGeneration,
        clientIdentityGeneration,
        invoiceRecordProjectionAuthority(access.actor),
      ]),
      onActorRevalidated: acceptRevalidatedActor,
      onCompanyContextRejected: rejectCompanyContext,
      onWorkspaceAccessRejected: rejectWorkspaceAccess,
      onOpenClient: canReadCompanyClients ? openClientDossier : undefined,
      onOpenContract: openRequest
        ? (target: InvoiceContractTarget) =>
            openRequest(target.clientRequestId, {
              type: 'contract_version',
              contractId: target.contractId,
              contractVersionId: target.contractVersionId,
              kind: 'CONTRACT',
            })
        : undefined,
    };
    sections.push({
      id: 'invoice-records',
      label:
        interfacePreference === 'clarity'
          ? financeCopy.text('invoicesLabel')
          : invoiceCopy.title,
      description: invoiceCopy.description,
      retainAfterSelection: true,
      content: <InvoiceRecordsWorkspace {...invoiceProps} />,
      clarityContent: <ClarityInvoiceRecords {...invoiceProps} />,
    });
  }
  if (offersPaymentProofs)
    sections.push({
      id: 'payment-proofs',
      label: financeCopy.text('proofsLabel'),
      description: paymentEvidenceCopy('description'),
      mountWhenSelected: true,
      content: null,
      clarityContent: (
        <ClarityPaymentProofs
          key={`payment-proofs:${documentsContext}`}
          actor={access.actor}
          identity={identity}
          onProtectedWorkChange={reportProtectedProof}
          onActivityRecorded={refreshActivityLog}
          onActorRevalidated={acceptRevalidatedActor}
          onCompanyContextRejected={rejectCompanyContext}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
          requested={
            requestedProof?.documentsContext === documentsContext
              ? requestedProof
              : undefined
          }
          onRequestConsumed={(requestId) =>
            setRequestedProof((current) =>
              current?.requestId === requestId ? undefined : current,
            )
          }
        />
      ),
    });

  if (knowledgeAuthority(access.actor)) {
    const knowledge: KnowledgeEvidenceProps = {
      actor: access.actor,
      identity,
      authorityGeneration: `${access.sessionGeneration}:${companySelectionGeneration}:${clientAuthorityGeneration}:${clientIdentityGeneration}`,
      onActorRevalidated: acceptRevalidatedActor,
      onCompanyContextRejected: rejectCompanyContext,
      onWorkspaceAccessRejected: rejectWorkspaceAccess,
    };
    sections.push({
      id: 'knowledge-evidence',
      label:
        interfacePreference === 'clarity'
          ? clarityDocumentsCopy.knowledgeTab
          : knowledgeCopy('title'),
      description: knowledgeCopy('help'),
      mountWhenSelected: true,
      content: <KnowledgeEvidenceWorkspace {...knowledge} />,
      clarityContent: <ClarityKnowledge {...knowledge} />,
    });
  }
  if (canReadInternalTasks(access.actor))
    sections.push({
      id: 'internal-tasks',
      label: internalTaskCopy('title'),
      description: internalTaskCopy('help'),
      content: (
        <InternalTaskWorkspace
          key={`internal-tasks:${access.sessionGeneration}:${companySelectionGeneration}:${internalTaskAuthority(access.actor)}`}
          actor={access.actor}
          identity={identity}
          companyGeneration={companySelectionGeneration}
          onActorRevalidated={acceptRevalidatedActor}
          onCompanyContextRejected={rejectCompanyContext}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
        />
      ),
      clarityContent: (
        <ClarityInternalTasks
          key={`internal-tasks:${access.sessionGeneration}:${companySelectionGeneration}:${internalTaskAuthority(access.actor)}`}
          actor={access.actor}
          identity={identity}
          companyGeneration={companySelectionGeneration}
          onActorRevalidated={acceptRevalidatedActor}
          onCompanyContextRejected={rejectCompanyContext}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
        />
      ),
    });
  if (ideasAuthority(access.actor).read) {
    const ideas = {
      actor: access.actor,
      identity,
      onActorRevalidated: acceptRevalidatedActor,
      onCompanyContextRejected: rejectCompanyContext,
      onWorkspaceAccessRejected: rejectWorkspaceAccess,
    };
    const ideasKey = `ideas:${access.sessionGeneration}:${ideasContextKey(access.actor)}`;
    sections.push({
      id: 'ideas',
      label: ideasCopy('label'),
      description: ideasCopy('introduction'),
      content: <IdeasWorkspace key={ideasKey} {...ideas} />,
      clarityContent: <ClarityIdeas key={ideasKey} {...ideas} />,
    });
  }
  if (canReadOperationalRisks(access.actor) && access.actor.activeCompany) {
    const risks = {
      actor: access.actor,
      identity,
      onActorRevalidated: acceptRevalidatedActor,
      onCompanyContextRejected: rejectCompanyContext,
      onWorkspaceAccessRejected: rejectWorkspaceAccess,
    };
    const risksKey = `operational-risks:${access.sessionGeneration}:${access.actor.workspaceMembershipId}:${access.actor.activeCompany.id}:${JSON.stringify([grantOf(access.actor.activeCompany, 'company_operational_risk_reader') ?? null, grantOf(access.actor.activeCompany, 'company_operational_risk_recorder') ?? null])}`;
    sections.push({
      id: 'operational-risks',
      ...prismeCopy.sections.risks,
      content: <OperationalRiskWorkspace key={risksKey} {...risks} />,
      clarityContent: <ClarityOperationalRisks key={risksKey} {...risks} />,
    });
  }
  if (canAccessCommercial && access.actor.activeCompany)
    sections.push({
      id: 'requests',
      ...prismeCopy.sections.requests,
      content: (
        <CommercialIntakeWorkspace
          onOpenProject={
            openProject && ((projectId) => openProject({ projectId }))
          }
          key={`commercial-intake:${requestsMount}`}
          actor={access.actor}
          identity={identity}
          onCompanyContextRejected={rejectCompanyContext}
          onActorRevalidated={acceptRevalidatedActor}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
          onActivityRecorded={refreshActivityLog}
          clientRestriction={
            requestClientFilter?.navigationContext === requestNavigationContext
              ? requestClientFilter
              : undefined
          }
          clientIdentityRevision={clientIdentityGeneration}
          clientAuthorityRevision={clientAuthorityGeneration}
          onOpenClientDossier={
            canReadCompanyClients ? openClientDossier : undefined
          }
          requestedRequest={
            requestedRequest?.requestsMount === requestsMount
              ? requestedRequest
              : undefined
          }
        />
      ),
      clarityContent: (
        <ClarityDeals
          key={`clarity-deals:${requestsMount}`}
          actor={access.actor}
          identity={identity}
          onCompanyContextRejected={rejectCompanyContext}
          onActorRevalidated={acceptRevalidatedActor}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
          onActivityRecorded={refreshActivityLog}
          clientRestriction={
            requestClientFilter?.navigationContext === requestNavigationContext
              ? requestClientFilter
              : undefined
          }
          clientIdentityRevision={clientIdentityGeneration}
          clientAuthorityRevision={clientAuthorityGeneration}
          onOpenClientDossier={
            canReadCompanyClients ? openClientDossier : undefined
          }
          onOpenProject={
            openProject && ((projectId) => openProject({ projectId }))
          }
          financeDestination={
            invoiceRecordAuthority(access.actor)
              ? 'invoice-records'
              : paymentAuthority(access.actor)
                ? 'payments'
                : undefined
          }
          requestedRequest={
            requestedRequest?.requestsMount === requestsMount
              ? requestedRequest
              : undefined
          }
        />
      ),
    });
  if (canAccessCatalogue && access.actor.activeCompany) {
    const catalogueKey = `service-catalogue:${access.sessionGeneration}:${access.actor.activeCompany.id}:${JSON.stringify(grantOf(access.actor.activeCompany, 'company_service_catalogue') ?? null)}`;
    const catalogue = {
      actor: access.actor,
      identity,
      onCompanyContextRejected: rejectCompanyContext,
      onActorRevalidated: acceptRevalidatedActor,
      onWorkspaceAccessRejected: rejectWorkspaceAccess,
    };
    sections.push({
      id: 'catalogue',
      ...prismeCopy.sections.catalogue,
      content: <ServiceCatalogueWorkspace key={catalogueKey} {...catalogue} />,
      clarityContent: (
        <ClarityServiceCatalogue key={catalogueKey} {...catalogue} />
      ),
    });
  }
  // Any change of session, membership, Company, captured assignment or
  // permission of either bundle remounts both pricing panels, clearing drafts
  // and dropping late replies.
  if (canReadPricingConfiguration && access.actor.activeCompany) {
    const pricingKey = `pricing-configuration:${access.sessionGeneration}:${access.actor.workspaceMembershipId}:${access.actor.activeCompany.id}:${JSON.stringify([grantOf(access.actor.activeCompany, 'company_pricing_configuration') ?? null, grantOf(access.actor.activeCompany, 'company_pricing_user') ?? null])}`;
    const pricing = {
      actor: access.actor,
      identity,
      onCompanyContextRejected: rejectCompanyContext,
      onActorRevalidated: acceptRevalidatedActor,
      onWorkspaceAccessRejected: rejectWorkspaceAccess,
    };
    sections.push({
      id: 'pricing',
      ...prismeCopy.sections.pricing,
      content: (
        <Fragment key={pricingKey}>
          <PricingConfigurationWorkspace {...pricing} />
          <TariffVersionPanel {...pricing} />
        </Fragment>
      ),
      clarityContent: <ClarityPricing key={pricingKey} {...pricing} />,
    });
  }
  const companyModel = {
    actor: access.actor,
    identity,
    onActorRevalidated: acceptRevalidatedActor,
    onCompanyContextRejected: rejectCompanyContext,
    onWorkspaceAccessRejected: rejectWorkspaceAccess,
  };
  if (offerModelAuthority(access.actor))
    sections.push({
      id: 'offer-models',
      label: modelCopy('title'),
      description: modelCopy('description'),
      content: (
        <OfferModelWorkspace
          key={`offer-model:${access.sessionGeneration}`}
          {...companyModel}
        />
      ),
      clarityContent: (
        <ClarityCompanyModel
          key={`offer-model:${access.sessionGeneration}`}
          kind={OFFER_MODEL}
          {...companyModel}
        />
      ),
    });
  if (contractModelAuthority(access.actor))
    sections.push({
      id: 'contract-models',
      label: contractModelCopy('title'),
      description: contractModelCopy('description'),
      content: (
        <ContractModelWorkspace
          key={`contract-model:${access.sessionGeneration}`}
          {...companyModel}
        />
      ),
      clarityContent: (
        <ClarityCompanyModel
          key={`contract-model:${access.sessionGeneration}`}
          kind={CONTRACT_MODEL}
          {...companyModel}
        />
      ),
    });
  // Clarity gathers configuration the current interface keeps inside
  // Requests and Certification Cases into Settings sections, with the same
  // gates (#1547).
  if (
    interfacePreference === 'clarity' &&
    canAccessCommercial &&
    access.actor.activeCompany
  )
    sections.push({
      id: 'sales-stages',
      label: settingsConfigCopy.salesStagesLabel,
      description: settingsConfigCopy.salesStagesDescription,
      content: null,
      clarityContent: (
        <ClaritySalesStages
          key={`sales-stages:${requestsMount}`}
          actor={access.actor}
          identity={identity}
          onActivityRecorded={refreshActivityLog}
          onActorRevalidated={acceptRevalidatedActor}
          onCompanyContextRejected={rejectCompanyContext}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
        />
      ),
      mountWhenSelected: true,
      retainAfterSelection: true,
    });
  if (
    interfacePreference === 'clarity' &&
    access.actor.activeCompany &&
    access.actor.workspacePermissions.includes('company.assignment.manage')
  )
    sections.push({
      id: 'procedure-deadlines',
      label: settingsConfigCopy.deadlinesLabel,
      description: settingsConfigCopy.deadlinesDescription,
      content: null,
      clarityContent: (
        <ClarityProcedureDeadlines
          key={`procedure-deadlines:${access.sessionGeneration}:${access.actor.activeCompany.id}`}
          actor={access.actor}
          identity={identity}
          onActorRevalidated={acceptRevalidatedActor}
          onCompanyContextRejected={rejectCompanyContext}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
        />
      ),
      mountWhenSelected: true,
      retainAfterSelection: true,
    });
  if (access.actor.activeCompany && canAccessClients) {
    const documentsKey = `documents:${access.sessionGeneration}:${access.actor.activeCompany.id}`;
    const documents: Parameters<typeof DocumentsSection>[0] = {
      clientKey: `documents:${access.sessionGeneration}:${clientAuthorityGeneration}:${access.actor.activeCompany.id}`,
      actor: access.actor,
      identity,
      onActivityRecorded: refreshActivityLog,
      clientFilter:
        documentClientFilter?.navigationContext === navigationContext
          ? documentClientFilter
          : undefined,
      clientIdentityRevision: clientIdentityGeneration,
      onOpenClientDossier: openClientDossier,
      requestedDocument: currentRequestedDocument?.paymentEvidenceVersionId
        ? undefined
        : currentRequestedDocument,
      requestedPaymentEvidence:
        currentRequestedDocument?.paymentEvidenceVersionId
          ? currentRequestedDocument
          : undefined,
      onProtectedSourceWorkChange: reportProtectedSource,
      onOpenProject: openProject && ((projectId) => openProject({ projectId })),
      onCompanyContextRejected: rejectCompanyContext,
      onActorRevalidated: acceptRevalidatedActor,
      onWorkspaceAccessRejected: rejectWorkspaceAccess,
    };
    sections.push({
      id: 'documents',
      ...prismeCopy.sections.documents,
      label:
        interfacePreference === 'clarity'
          ? clarityDocumentsCopy.registerTab
          : prismeCopy.sections.documents.label,
      content: <DocumentsSection key={documentsKey} {...documents} />,
      clarityContent: (
        <DocumentsSection
          key={documentsKey}
          {...documents}
          workspace={ClarityDocumentWorkspace}
        />
      ),
    });
  }
  if (canAccessClients) {
    const clientsKey = `client:${access.sessionGeneration}:${clientAuthorityGeneration}:${access.actor.activeCompany?.id ?? 'no-company'}:${grantOf(access.actor.activeCompany, 'company_director_client_access')?.assignmentId ?? 'no-assignment'}:${grantOf(access.actor.activeCompany, 'company_director_client_access')?.permissionSetVersion ?? 'no-version'}`;
    const clients: ClientWorkspaceProps = {
      actor: access.actor,
      identity,
      onCompanyContextRejected: rejectCompanyContext,
      onActorRevalidated: acceptRevalidatedActor,
      onWorkspaceAccessRejected: rejectWorkspaceAccess,
      onActivityRecorded: refreshActivityLog,
      requestedClientDossierRequest,
      renderCommercialWork:
        canReadCompanyClients && openRequest
          ? (clientDossierId) => (
              <ClientCommercialOverview
                actor={access.actor}
                identity={identity}
                clientDossierId={clientDossierId}
                clientIdentityRevision={clientIdentityGeneration}
                onOpenRequest={(clientRequestId, sourceSignal) =>
                  openRequest(clientRequestId, undefined, {
                    focusTarget: 'request-detail',
                    sourceSignal,
                  })
                }
                onCompanyContextRejected={rejectCompanyContext}
                onActorRevalidated={acceptRevalidatedActor}
                onWorkspaceAccessRejected={rejectWorkspaceAccess}
              />
            )
          : undefined,
      onOpenProjects:
        canAccessProjects && activeCompanyId
          ? (client) => {
              projectNavigation.navigate({
                kind: 'directory',
                client: {
                  clientDossierId: client.id,
                  displayName: client.displayName,
                },
              });
              navigateToSection('projects');
            }
          : undefined,
      renderMissionWork:
        canReadCompanyClients && openProject
          ? (clientDossierId) => (
              <ClientMissionOverview
                actor={access.actor}
                identity={identity}
                clientDossierId={clientDossierId}
                clientIdentityRevision={clientIdentityGeneration}
                onOpenProject={(target, sourceSignal) =>
                  openProject({ ...target, sourceSignal })
                }
                onCompanyContextRejected={rejectCompanyContext}
                onActorRevalidated={acceptRevalidatedActor}
                onWorkspaceAccessRejected={rejectWorkspaceAccess}
              />
            )
          : undefined,
      onOpenDocuments:
        canReadDocuments && activeCompanyId
          ? (client) => {
              documentRequests.current += 1;
              setDocumentClientFilter({
                navigationContext,
                clientDossierId: client.id,
                displayName: client.displayName,
                requestId: documentRequests.current,
              });
              navigateToSection('documents');
            }
          : undefined,
      renderDocumentWork: openDocument
        ? (clientDossierId) => (
            <ClientDocumentOverview
              actor={access.actor}
              identity={identity}
              clientDossierId={clientDossierId}
              clientIdentityRevision={clientIdentityGeneration}
              onOpenDocument={openDocument}
              onCompanyContextRejected={rejectCompanyContext}
              onActorRevalidated={acceptRevalidatedActor}
              onWorkspaceAccessRejected={rejectWorkspaceAccess}
            />
          )
        : undefined,
      onOpenRequests:
        canAccessCommercial && canReadCompanyClients
          ? (client) => {
              setRequestClientFilter({
                navigationContext: requestNavigationContext,
                clientDossierId: client.id,
                displayName: client.displayName,
              });
              navigateToSection('requests');
            }
          : undefined,
      onClientIdentityChanged: () =>
        setClientIdentityGeneration((generation) => generation + 1),
    };
    sections.push({
      id: 'clients',
      ...prismeCopy.sections.clients,
      content: <ClientWorkspace key={clientsKey} {...clients} />,
      clarityContent: (
        <ClarityClients
          key={clientsKey}
          {...clients}
          renderDocumentWork={
            canReadDocuments ? clients.renderDocumentWork : undefined
          }
        />
      ),
    });
  }
  // Clarity shows Mission Plans and Project templates in Settings (#1547);
  // the current interface keeps them below the Projects.
  const configurationInSettings = interfacePreference === 'clarity';
  const configuresProjects =
    canReadProjectTemplateCatalogue(access.actor) ||
    missionPlanAuthority(access.actor, 'configure') !== null;
  if (
    (canAccessProjects || (configuresProjects && !configurationInSettings)) &&
    access.actor.activeCompany
  ) {
    const projectsKey = `project:${access.sessionGeneration}:${clientAuthorityGeneration}:${companySelectionGeneration}:${access.actor.activeCompany.id}`;
    const projects = {
      onActorRevalidated: acceptRevalidatedActor,
      onCompanyContextRejected: rejectCompanyContext,
      onWorkspaceAccessRejected: rejectWorkspaceAccess,
      catalogueRevision: templateCatalogueRevision,
      onOpenContract: openRequest,
      actor: access.actor,
      identity,
      onActivityRecorded: refreshActivityLog,
      clientIdentityRevision: clientIdentityGeneration,
      onOpenClientDossier: openClientDossier,
      onOpenDocument: openDocument,
      navigation: projectNavigation.request,
    } satisfies ProjectWorkspaceProps;
    const projectConfiguration = (
      <>
        <div
          id={
            !canAccessProjects && !canReadProjectTemplateCatalogue(access.actor)
              ? 'projects'
              : undefined
          }
          tabIndex={-1}
        >
          <MissionPlanWorkspace
            actor={access.actor}
            identity={identity}
            onActivityRecorded={refreshActivityLog}
            onActorRevalidated={acceptRevalidatedActor}
            onCompanyContextRejected={rejectCompanyContext}
            onWorkspaceAccessRejected={rejectWorkspaceAccess}
          />
        </div>
        {canReadProjectTemplateCatalogue(access.actor) && (
          <div
            id={canAccessProjects ? undefined : 'projects'}
            tabIndex={canAccessProjects ? undefined : -1}
          >
            <ProjectTemplateConfiguration
              key={`template-configuration:${access.sessionGeneration}`}
              actor={access.actor}
              identity={identity}
              onCatalogueChanged={() =>
                setTemplateCatalogueRevision((value) => value + 1)
              }
              onActivityRecorded={refreshActivityLog}
              onActorRevalidated={acceptRevalidatedActor}
              onCompanyContextRejected={rejectCompanyContext}
              onWorkspaceAccessRejected={rejectWorkspaceAccess}
            />
          </div>
        )}
      </>
    );
    sections.push({
      id: 'projects',
      ...prismeCopy.sections.projects,
      content: (
        <>
          {canAccessProjects && (
            <ProjectWorkspace key={projectsKey} {...projects} />
          )}
          {projectConfiguration}
        </>
      ),
      // Clarity shows Template and Mission Plan configuration in Settings
      // (#1547), so its Projects section exists only with Project access.
      clarityContent: (
        <ClarityMissions
          key={projectsKey}
          {...projects}
          onOpenLinkedContract={
            openRequest &&
            ((target) => openRequest(target.clientRequestId, target))
          }
          analysisWriteHeld={analysisProtected}
          onAnalysisWriteHold={reportProtectedAnalysis}
        />
      ),
    });
  }
  if (
    configurationInSettings &&
    configuresProjects &&
    access.actor.activeCompany
  )
    sections.push({
      id: 'project-templates',
      label: settingsConfigCopy.projectTemplatesLabel,
      description: settingsConfigCopy.projectTemplatesDescription,
      content: null,
      clarityContent: (
        <ClarityProjectTemplates
          key={`project-templates:${access.sessionGeneration}`}
          actor={access.actor}
          identity={identity}
          onCatalogueChanged={() =>
            setTemplateCatalogueRevision((value) => value + 1)
          }
          onActivityRecorded={refreshActivityLog}
          onActorRevalidated={acceptRevalidatedActor}
          onCompanyContextRejected={rejectCompanyContext}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
        />
      ),
      mountWhenSelected: true,
      retainAfterSelection: true,
    });
  if (canReadTasks(access.actor))
    sections.push({
      id: 'my-tasks',
      ...prismeCopy.sections.myTasks,
      content: (
        <MyTasks
          key={`my-tasks:${access.sessionGeneration}:${clientAuthorityGeneration}:${activeCompanyId ?? 'no-company'}`}
          actor={access.actor}
          identity={identity}
          onOpenTask={openProject}
        />
      ),
      clarityContent: (
        <ClarityMyTasks
          key={`my-tasks:${access.sessionGeneration}:${clientAuthorityGeneration}:${activeCompanyId ?? 'no-company'}`}
          actor={access.actor}
          identity={identity}
          onOpenTask={openProject}
          onActivityRecorded={refreshActivityLog}
        />
      ),
    });
  if (canReadTasks(access.actor))
    sections.push({
      id: 'unassigned-tasks',
      label: unassignedCopy('title'),
      description: unassignedCopy('description'),
      mountWhenSelected: true,
      content: (
        <UnassignedTasks
          key={`unassigned-tasks:${access.sessionGeneration}:${clientAuthorityGeneration}:${activeCompanyId ?? 'no-company'}`}
          actor={access.actor}
          identity={identity}
          onOpenTask={openProject}
        />
      ),
      clarityContent: (
        <ClarityUnassignedTasks
          key={`unassigned-tasks:${access.sessionGeneration}:${clientAuthorityGeneration}:${activeCompanyId ?? 'no-company'}`}
          actor={access.actor}
          identity={identity}
          onOpenTask={openProject}
          onActivityRecorded={refreshActivityLog}
        />
      ),
    });
  if (canReadTasks(access.actor))
    sections.push({
      id: 'blocked-tasks',
      label: blockedCopy('title'),
      description: blockedCopy('description'),
      mountWhenSelected: true,
      content: (
        <BlockedTasks
          key={`blocked-tasks:${access.sessionGeneration}:${clientAuthorityGeneration}:${activeCompanyId ?? 'no-company'}`}
          actor={access.actor}
          identity={identity}
          onOpenTask={openProject}
        />
      ),
      clarityContent: (
        <ClarityBlockedTasks
          key={`blocked-tasks:${access.sessionGeneration}:${clientAuthorityGeneration}:${activeCompanyId ?? 'no-company'}`}
          actor={access.actor}
          identity={identity}
          onOpenTask={openProject}
          onActivityRecorded={refreshActivityLog}
        />
      ),
    });
  if (canReadTasks(access.actor))
    sections.push({
      id: 'team-tasks',
      label: teamCopy('title'),
      description: teamCopy('description'),
      mountWhenSelected: true,
      retainAfterSelection: true,
      content: (
        <TeamTasks
          key={`team:${access.sessionGeneration}:${clientAuthorityGeneration}:${clientIdentityGeneration}:${activeCompanyId}`}
          actor={access.actor}
          identity={identity}
          onOpenTask={openProject}
          onActorRevalidated={acceptRevalidatedActor}
          onCompanyContextRejected={rejectCompanyContext}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
        />
      ),
      clarityContent: (
        <ClarityTeamTasks
          key={`team:${access.sessionGeneration}:${clientAuthorityGeneration}:${clientIdentityGeneration}:${activeCompanyId}`}
          actor={access.actor}
          identity={identity}
          onOpenTask={openProject}
          onActivityRecorded={refreshActivityLog}
          onActorRevalidated={acceptRevalidatedActor}
          onCompanyContextRejected={rejectCompanyContext}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
        />
      ),
    });
  if (access.actor.workspacePermissions.includes('company.assignment.manage'))
    sections.push({
      id: 'access',
      ...prismeCopy.sections.access,
      content: (
        <CompanyContextAccess
          key={`access:${access.sessionGeneration}`}
          actor={access.actor}
          identity={identity}
          onActorRevalidated={acceptRevalidatedActor}
          onCompanyContextRejected={rejectCompanyContextAndRefreshActivity}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
          onActivityRecorded={refreshActivityLog}
          onClientAuthorityChanged={() =>
            setClientAuthorityGeneration((generation) => generation + 1)
          }
        />
      ),
      clarityContent: (
        <ClarityTeamAccess
          key={`access:${access.sessionGeneration}`}
          actor={access.actor}
          identity={identity}
          onActorRevalidated={acceptRevalidatedActor}
          onCompanyContextRejected={rejectCompanyContextAndRefreshActivity}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
          onActivityRecorded={refreshActivityLog}
          onClientAuthorityChanged={() =>
            setClientAuthorityGeneration((generation) => generation + 1)
          }
        />
      ),
    });
  if (access.actor.workspacePermissions.includes('company.manage'))
    sections.push({
      id: 'companies',
      ...prismeCopy.sections.companies,
      content: (
        <CompanyRegistration
          key={`company-registration:${access.sessionGeneration}:${access.actor.activeCompany?.id ?? 'no-company'}`}
          actor={access.actor}
          identity={identity}
          onCompanyContextRejected={rejectCompanyContext}
          onActorRevalidated={acceptRevalidatedActor}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
          onCompanyRegistered={includeCompany}
        />
      ),
      clarityContent: (
        <ClarityCompanies
          key={`company-registration:${access.sessionGeneration}:${access.actor.activeCompany?.id ?? 'no-company'}`}
          actor={access.actor}
          identity={identity}
          onCompanyContextRejected={rejectCompanyContext}
          onActorRevalidated={acceptRevalidatedActor}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
          onCompanyRegistered={includeCompany}
        />
      ),
    });
  sections.push({
    id: 'activity',
    ...prismeCopy.sections.activity,
    content: (
      <ActivityLog
        state={access.activityLog}
        activeCompanyId={activeCompanyId}
        onOpenRequest={openRequest}
      />
    ),
    clarityContent: (
      <ClarityActivityLog
        state={access.activityLog}
        activeCompanyId={activeCompanyId}
        onOpenRequest={openRequest}
      />
    ),
  });
  if (access.actor.workspacePermissions.includes('member.invite'))
    sections.push({
      id: 'invitations',
      ...prismeCopy.sections.invitations,
      content: (
        <WorkspaceInvitations
          key={`invitations:${access.sessionGeneration}`}
          actor={access.actor}
          identity={identity}
          onActivityRecorded={refreshActivityLog}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
        />
      ),
      clarityContent: (
        <ClarityInvitations
          key={`invitations:${access.sessionGeneration}`}
          actor={access.actor}
          identity={identity}
          onActivityRecorded={refreshActivityLog}
          onWorkspaceAccessRejected={rejectWorkspaceAccess}
        />
      ),
    });

  const workingEvidenceResolver = (
    <WorkingEvidenceResolver
      actor={access.actor}
      identity={identity}
      onActorRevalidated={acceptRevalidatedActor}
      onCompanyContextRejected={rejectCompanyContext}
      onWorkspaceAccessRejected={rejectWorkspaceAccess}
    />
  );
  const companyContext = (
    <CompanyContextSelector
      actor={access.actor}
      state={access.companyContext}
      onSelect={selectCompany}
      disabled={navigationProtected}
    />
  );
  if (interfacePreference === 'clarity')
    return (
      <ClarityFrame
        context={{
          actorName: access.actor.displayName,
          workspaceName: access.actor.workspaceName,
          companyName: access.actor.activeCompany?.displayName,
        }}
        sections={sections}
        clarityScreens={settingsScreens}
        onNavigate={retireMultiCompanyNavigation}
        navigationProtected={navigationProtected}
        companyContext={companyContext}
        user={{
          name: access.actor.displayName,
          email: access.actor.email,
          onSignOut: () => void identity.signOut(),
        }}
        overview={
          <>
            {workingEvidenceResolver}
            {operationalHome}
          </>
        }
        clarityOverview={
          <>
            <ClarityEvidenceLink
              actor={access.actor}
              identity={identity}
              onActorRevalidated={acceptRevalidatedActor}
              onCompanyContextRejected={rejectCompanyContext}
              onWorkspaceAccessRejected={rejectWorkspaceAccess}
            />
            <ClarityToday
              actor={access.actor}
              identity={identity}
              sessionGeneration={access.sessionGeneration}
              onActorRevalidated={acceptRevalidatedActor}
              onCompanyContextRejected={rejectCompanyContext}
              onWorkspaceAccessRejected={rejectWorkspaceAccess}
              onProtectedWorkChange={reportProtectedOverview}
              summary={
                operationalHomeProps && {
                  ...operationalHomeProps,
                  scope: operationalHomeScope,
                }
              }
              companies={multiCompanySummary}
              capture={
                canAccessCommercial
                  ? {
                      render: (presentation) => (
                        <CommercialIntakeWorkspace
                          key={`commercial-intake-capture:${requestsMount}`}
                          actor={access.actor}
                          identity={identity}
                          onCompanyContextRejected={rejectCompanyContext}
                          onActorRevalidated={acceptRevalidatedActor}
                          onWorkspaceAccessRejected={rejectWorkspaceAccess}
                          onActivityRecorded={refreshActivityLog}
                          clientIdentityRevision={clientIdentityGeneration}
                          clientAuthorityRevision={clientAuthorityGeneration}
                          requestCapture={presentation}
                        />
                      ),
                      onOpenRequest: openRequest && ((id) => openRequest(id)),
                    }
                  : undefined
              }
              directContract={
                activeCompany && offersDirectContract(access.actor)
                  ? {
                      identity,
                      companyId: activeCompany.id,
                      workspaceMembershipId: access.actor.workspaceMembershipId,
                      render: (target, reportProtectedWork) => (
                        <ContractPanel
                          key={JSON.stringify([
                            access.sessionGeneration,
                            target.opportunityId,
                            target.currentClientId,
                          ])}
                          actor={access.actor}
                          identity={identity}
                          opportunityId={target.opportunityId}
                          opportunityTitle={target.opportunityTitle}
                          currentClientId={target.currentClientId}
                          onOpenProject={
                            openProject &&
                            ((projectId) => openProject({ projectId }))
                          }
                          onCompanyContextRejected={rejectCompanyContext}
                          onActorRevalidated={acceptRevalidatedActor}
                          onWorkspaceAccessRejected={rejectWorkspaceAccess}
                          onProtectedWorkChange={reportProtectedWork}
                        />
                      ),
                    }
                  : undefined
              }
            />
          </>
        }
        recentChanges={recentChanges}
      />
    );
  return (
    <ApplicationShell
      context={{
        actorName: access.actor.displayName,
        workspaceName: access.actor.workspaceName,
        companyName: access.actor.activeCompany?.displayName,
      }}
      sections={sections}
      onNavigate={retireMultiCompanyNavigation}
      navigationProtected={navigationProtected}
      companyContext={companyContext}
      userArea={
        <span>
          <strong>{access.actor.displayName}</strong>
          <small>{access.actor.email}</small>
          <button type="button" onClick={() => void identity.signOut()}>
            {copy.signOut}
          </button>
        </span>
      }
      overviewSummary={
        <>
          {workingEvidenceResolver}
          {operationalHome}
        </>
      }
    />
  );
}
/** Every authority the Company summary was read under. */
function operationalHomeAuthority(actor: ActorContext): string {
  return JSON.stringify([
    actor.internalUserId,
    actor.workspaceId,
    actor.workspaceMembershipId,
    actor.workspacePermissions,
    actor.activeCompany,
  ]);
}
/** The Projects section needs an active Company with Project and Client read. */
function canAccessProjectsSection(actor: ActorContext): boolean {
  const company = actor.activeCompany;
  return (
    holds(company, 'company_project_access', 'project.read') &&
    (actor.workspacePermissions.includes('client.manage') ||
      holds(company, 'company_director_client_access', 'client.read'))
  );
}
/**
 * The Requests authority a dossier restriction was requested under: the
 * Commercial Intake assignment the workspace is mounted for and Company Client
 * read, without which rows carry no dossier identity to compare.
 */
function requestNavigationAuthority(actor: ActorContext): string {
  const company = actor.activeCompany;
  return [
    grantOf(company, 'company_commercial_intake')?.assignmentId ??
      'no-assignment',
    grantOf(company, 'company_commercial_intake')?.permissionSetVersion ??
      'no-version',
    holds(company, 'company_director_client_access', 'client.read')
      ? 'client-read'
      : 'no-client-read',
  ].join(':');
}

/** The delivered Requests section predicate in the active Company. */
function canAccessCommercialIntake(actor: ActorContext): boolean {
  const permissions: readonly string[] =
    grantOf(actor.activeCompany, 'company_commercial_intake')?.permissions ??
    [];
  return (
    actor.activeCompany !== undefined &&
    permissions.includes('commercial.request.read') &&
    permissions.includes('commercial.request.create') &&
    permissions.includes('commercial.opportunity.read') &&
    permissions.includes('commercial.opportunity.create')
  );
}

function requestsMountOf(sessionGeneration: number, actor: ActorContext) {
  const company = actor.activeCompany;
  return [
    sessionGeneration,
    company?.id ?? 'no-company',
    grantOf(company, 'company_commercial_intake')?.assignmentId ??
      'no-assignment',
    grantOf(company, 'company_commercial_intake')?.permissionSetVersion ??
      'no-version',
  ].join(':');
}
