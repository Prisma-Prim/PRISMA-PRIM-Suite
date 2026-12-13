import type { ReactNode } from 'react';
import {
  ArrowLeftRight,
  Bot,
  CalendarClock,
  FileCheck2,
  ListChecks,
  FileText,
  History,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import type { CertificationCaseView } from '../../certification/certification-command';
import type { CertificationMessageKey } from '../../certification/certification.copy';
import type { ConsistencyMessageKey } from '../../certification/certification-consistency.copy';
import type { ExchangeMessageKey } from '../../certification/certification-exchanges.copy';
import { findingBlocks } from '../../certification/certification-findings';
import type {
  CaseDetail,
  CertificationNextStep,
} from '../../certification/certification-response';
import { approvedTeam } from '../../certification/certification-stages';
import {
  TimelineView,
  type CaseStepStates,
} from '../../certification/CertificationViews';
import type { CertificationRegistry } from '../../certification/use-certification-registry';
import { DossierChecklistView } from '../../certification/CertificationDecisionViews';
import { clarityFindingPresentation } from './ClarityFindings';
import { ClarityAuditPreparation } from './ClarityAuditPreparation';
import { ClarityClosing } from './ClarityClosing';
import { ClarityCaseDocuments } from './ClarityCaseDocuments';
import { ClarityApplicationStep } from './ClarityApplicationStep';
import { ClarityTeamStep } from './ClarityTeamStep';
import { useClarityCertificationCopy } from './clarity-certification.copy';
import { OpenDossierAnalysis } from '../verification/ClarityAnalysisLayout';
import type { AgentReviewMessageKey } from '../agent-review/agent-review.copy';
import { ClarityAgentPieces } from '../agent-review/ClarityAgentPieces';
import { ClarityAgentProposals } from '../agent-review/ClarityAgentProposals';
import type { FormFamily } from '../agent-review/agent-review-response';
import type { AgentReviewAccess } from '../agent-review/use-agent-review-transport';

/** What a step or register renderer receives: the Case owner and its read Case. */
export type CaseStepContext = Readonly<{
  registry: CertificationRegistry;
  view: CertificationCaseView;
  busy: boolean;
  reload: () => void;
  projectSources: ReactNode;
  /** The actor, identity and access recoveries App gave the Certification owner. */
  access: AgentReviewAccess;
  /**
   * Shows a step of this Case, as its step rail does; opened from an agent
   * proposal, the step keeps that proposal's reviewed values in view.
   */
  openStep: (id: NativeFormStepId, prefill?: NativeFormPrefill) => void;
}>;

/** The agent proposal whose reviewed values a native form step shows. */
export type NativeFormPrefill = Readonly<{
  draftId: string;
  family: FormFamily;
}>;

/** The steps holding a native form an agent can draft. */
type NativeFormStepId =
  'application' | 'agreement' | 'stage1' | 'stage2' | 'certificateData';

/** The Case step holding each agent-draftable family's native form. */
const NATIVE_FORM_STEP = {
  'certification-application': 'application',
  'stage-1-plan': 'stage1',
  'stage-1-report': 'stage1',
  'stage-2-plan': 'stage2',
  'stage-2-report': 'stage2',
  'certificate-data': 'certificateData',
  'certification-agreement': 'agreement',
} as const satisfies Record<FormFamily, NativeFormStepId>;

/**
 * Renders the body of one step or register under the page's own heading.
 * Null means the step is not open yet: the page then says it waits for the
 * earlier steps.
 */
export type CaseStepRenderer = (context: CaseStepContext) => ReactNode;

/** One step of the procedure, in the server's next-step order. */
export type CaseStep = Readonly<{
  id: string;
  /** Its name, from the Certification catalogue both interfaces share. */
  label: CertificationMessageKey;
  /** The next steps of the read Case this step carries. */
  covers: readonly NonNullable<CertificationNextStep>[];
  /** Whether its record exists, which marks it done on a closed Case. */
  recorded: (detail: CaseDetail) => boolean;
  /** Its plain-language state, as the step rail of the Case says it. */
  state: (states: CaseStepStates, detail: CaseDetail) => string;
  render: CaseStepRenderer;
}>;

/**
 * The steps of a Certification Case, from the application to the Certificate.
 */
export const caseSteps = [
  {
    id: 'application',
    label: 'stepApplication',
    covers: ['application'],
    recorded: (detail) => detail.application !== null,
    state: (states) => states.application,
    render: ({ registry, view, busy }) => (
      <ClarityApplicationStep registry={registry} view={view} busy={busy} />
    ),
  },
  {
    id: 'review',
    label: 'stepReview',
    covers: ['application_review'],
    recorded: (detail) => detail.applicationReview !== null,
    state: (states) => states.review,
    render: ({ registry, busy }) => registry.intake.render(busy, 'review'),
  },
  {
    id: 'duration',
    label: 'stepDuration',
    covers: ['duration'],
    recorded: (detail) => detail.duration !== null,
    state: (states) => states.duration,
    render: ({ registry, busy }) => registry.intake.render(busy, 'duration'),
  },
  {
    id: 'agreement',
    label: 'stepAgreement',
    covers: ['agreement'],
    recorded: (detail) => detail.agreement !== null,
    state: (states) => states.agreement,
    render: ({ registry, busy }) => registry.intake.render(busy, 'agreement'),
  },
  {
    id: 'team',
    label: 'stepTeam',
    covers: ['team', 'team_decision'],
    recorded: (detail) => approvedTeam(detail) !== undefined,
    state: (states, detail) =>
      detail.team === null ? states.team : states.teamDecision,
    render: ({ registry, view, busy }) =>
      view.caseDetail.agreement === null &&
      view.caseDetail.team === null ? null : (
        <ClarityTeamStep
          registry={registry}
          detail={view.caseDetail}
          busy={busy}
        />
      ),
  },
  {
    id: 'stage1',
    label: 'stepStage1',
    covers: ['stage_1_plan', 'stage_1_report'],
    recorded: (detail) => detail.stage1Report !== null,
    state: (states) => states.stage1,
    render: ({ registry, view, busy, reload }) => {
      const stage = registry.stages.renderStage(busy, 'stage_1', (stage) =>
        registry.findings.render(
          stage,
          busy,
          clarityFindingPresentation(reload),
        ),
      );
      if (stage === null) return null;
      return (
        <>
          {view.caseDetail.status === 'open' &&
            view.caseDetail.stage1Plan !== null &&
            !registry.authority.manage && <PlanRestriction />}
          {stage}
        </>
      );
    },
  },
  {
    id: 'stage2',
    label: 'stepStage2',
    covers: ['stage_2_plan', 'stage_2_report'],
    recorded: (detail) => detail.stage2Report !== null,
    state: (states) => states.stage2,
    render: ({ registry, busy, reload }) =>
      registry.stages.renderStage(busy, 'stage_2', (stage) =>
        registry.findings.render(
          stage,
          busy,
          clarityFindingPresentation(reload),
        ),
      ),
  },
  {
    id: 'findings',
    label: 'stepFindings',
    covers: ['findings_follow_up'],
    recorded: (detail) =>
      detail.stage2Report !== null && !detail.findings.some(findingBlocks),
    state: (states) => states.findings,
    render: ({ registry, view, busy, reload }) =>
      view.caseDetail.stage1Plan === null ? null : (
        <>
          {view.caseDetail.nextStep === 'findings_follow_up' && (
            <p className="certification-note">
              {registry.copy('nextFindingsFollowUpPending')}
            </p>
          )}
          {registry.findings.render(
            'stage_1',
            busy,
            clarityFindingPresentation(reload),
          )}
          {view.caseDetail.stage2Plan !== null &&
            registry.findings.render(
              'stage_2',
              busy,
              clarityFindingPresentation(reload),
            )}
        </>
      ),
  },
  {
    id: 'recommendation',
    label: 'stepRecommendation',
    covers: ['recommendation'],
    recorded: (detail) => detail.recommendation !== null,
    state: (states) => states.recommendation,
    render: ({ registry, view, busy }) =>
      view.caseDetail.stage2Report === null ? null : (
        <ClarityClosing registry={registry} busy={busy} step="recommendation" />
      ),
  },
  {
    id: 'certificateData',
    label: 'stepCertificateData',
    covers: ['certificate_data'],
    recorded: (detail) => detail.certificateData !== null,
    state: (states) => states.certificateData,
    render: ({ registry, view, busy }) =>
      view.caseDetail.stage2Report === null &&
      view.caseDetail.certificateData === null ? null : (
        <ClarityClosing
          registry={registry}
          busy={busy}
          step="certificateData"
        />
      ),
  },
  {
    id: 'dossierReview',
    label: 'stepDossierReview',
    covers: ['dossier_review'],
    recorded: (detail) => detail.dossierReview !== null,
    state: (states) => states.dossierReview,
    render: ({ registry, view, busy }) => {
      const { dossierChecklist, orderReference, recommendation } =
        view.caseDetail;
      const review = recommendation ? (
        <ClarityClosing registry={registry} busy={busy} step="dossierReview" />
      ) : (
        dossierChecklist && (
          <DossierChecklistView
            checklist={dossierChecklist}
            review={null}
            register={view.register}
          />
        )
      );
      if (!dossierChecklist) return review;
      return (
        <>
          <ClarityAuditPreparation
            orderReference={orderReference}
            checklist={dossierChecklist}
            discrepancies={view.caseDetail.consistency.open}
          />
          {review}
        </>
      );
    },
  },
  {
    id: 'decision',
    label: 'stepCertificationDecision',
    covers: ['decision'],
    recorded: (detail) => detail.decision !== null,
    state: (states) => states.decision,
    render: ({ registry, view, busy }) =>
      view.caseDetail.recommendation === null ? null : (
        <ClarityClosing registry={registry} busy={busy} step="decision" />
      ),
  },
  {
    id: 'certificate',
    label: 'stepCertificate',
    covers: ['certificate'],
    recorded: (detail) => detail.certificate !== null,
    state: (states) => states.certificate,
    render: ({ registry, busy }) => (
      <ClarityClosing registry={registry} busy={busy} step="certificate" />
    ),
  },
] as const satisfies readonly CaseStep[];

export type CaseStepId = (typeof caseSteps)[number]['id'];

/** Where a register's name comes from: the catalogue that owns that register. */
export type CaseRegisterLabel =
  | { catalogue: 'certification'; key: CertificationMessageKey }
  | { catalogue: 'exchanges'; key: ExchangeMessageKey }
  | { catalogue: 'consistency'; key: ConsistencyMessageKey }
  | { catalogue: 'agentReview'; key: AgentReviewMessageKey };

/** A register of the whole Case, beside the steps. */
export type CaseRegister = Readonly<{
  id: string;
  label: CaseRegisterLabel;
  icon: LucideIcon;
  render: CaseStepRenderer;
}>;

/** The Case's registers, independent of the active procedure step. */
export const caseRegisters = [
  {
    id: 'documents',
    label: { catalogue: 'certification', key: 'documentsTitle' },
    icon: FileText,
    render: ({ registry, busy, projectSources }) => (
      <ClarityCaseDocuments
        registry={registry}
        busy={busy}
        projectSources={projectSources}
      />
    ),
  },
  {
    id: 'exchanges',
    label: { catalogue: 'exchanges', key: 'registerTitle' },
    icon: ArrowLeftRight,
    render: ({ registry, busy }) => registry.dossier.render(busy, 'exchanges'),
  },
  {
    id: 'deadlines',
    label: { catalogue: 'exchanges', key: 'deadlinesTitle' },
    icon: CalendarClock,
    render: ({ registry, busy }) => registry.dossier.render(busy, 'deadlines'),
  },
  {
    id: 'reverification',
    label: { catalogue: 'exchanges', key: 'reverificationTitle' },
    icon: ListChecks,
    render: ({ registry, busy }) =>
      registry.dossier.render(busy, 'reverification'),
  },
  {
    id: 'consistency',
    label: { catalogue: 'consistency', key: 'title' },
    icon: ShieldCheck,
    render: ({ registry, view, busy }) => (
      <>
        {registry.openDossierAnalysis && (
          <OpenDossierAnalysis
            open={registry.openDossierAnalysis}
            disabled={busy}
          />
        )}
        {registry.dossier.render(busy, 'consistency', {
          download: registry.documents.registerDownload(view, busy),
        })}
        {registry.documents.downloadFeedback()}
      </>
    ),
  },
  {
    id: 'agentProposals',
    label: { catalogue: 'agentReview', key: 'registerTitle' },
    icon: Bot,
    render: ({ access, view, busy, reload, openStep }) => (
      <ClarityAgentProposals
        access={access}
        caseId={view.caseDetail.id}
        busy={busy}
        onApplied={reload}
        onOpenNativeForm={(family, draftId) =>
          openStep(NATIVE_FORM_STEP[family], { draftId, family })
        }
      />
    ),
  },
  {
    id: 'agentPieces',
    label: { catalogue: 'agentReview', key: 'piecesTitle' },
    icon: FileCheck2,
    render: ({ access, view }) => (
      <ClarityAgentPieces access={access} caseId={view.caseDetail.id} />
    ),
  },
  {
    id: 'timeline',
    label: { catalogue: 'certification', key: 'timelineTitle' },
    icon: History,
    render: ({ registry, view }) => (
      <section aria-label={registry.copy('timelineTitle')}>
        <TimelineView
          timeline={view.timeline}
          findings={view.caseDetail.findings}
          certificate={view.caseDetail.certificate}
          register={view.register}
          people={registry.team.knownPeople(view)}
        />
      </section>
    ),
  },
] as const satisfies readonly CaseRegister[];

export type CaseRegisterId = (typeof caseRegisters)[number]['id'];

/** How a step stands on the read Case. */
export type CaseStepStatus = 'done' | 'current' | 'upcoming' | 'notReached';

/**
 * Done, current or upcoming by the server's next step on an open Case; on a
 * closed Case, done when recorded and otherwise never reached.
 */
export function caseStepStatuses(
  detail: CaseDetail,
): ReadonlyMap<CaseStepId, CaseStepStatus> {
  const next = detail.nextStep;
  const currentIndex =
    next === null
      ? -1
      : caseSteps.findIndex((step) =>
          step.covers.some((covered) => covered === next),
        );
  return new Map(
    caseSteps.map((step, index): [CaseStepId, CaseStepStatus] => {
      if (currentIndex < 0)
        return [step.id, step.recorded(detail) ? 'done' : 'notReached'];
      if (index < currentIndex) return [step.id, 'done'];
      return [step.id, index === currentIndex ? 'current' : 'upcoming'];
    }),
  );
}

/** The step a Case opens on: its current step, or its last recorded one when closed. */
export function landingStep(detail: CaseDetail): CaseStepId {
  const next = detail.nextStep;
  const current = caseSteps.find((step) =>
    step.covers.some((covered) => covered === next),
  );
  if (current) return current.id;
  const recorded = caseSteps.filter((step) => step.recorded(detail)).at(-1);
  return recorded?.id ?? 'application';
}

function PlanRestriction() {
  const copy = useClarityCertificationCopy();
  return (
    <p className="certification-note clarity-certification-plan-note">
      {copy('planRestriction')}
    </p>
  );
}
