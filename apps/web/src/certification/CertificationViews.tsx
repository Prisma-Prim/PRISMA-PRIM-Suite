import type { ReactNode } from 'react';
import { useInterfaceLocale } from '../localization/interface-locale';
import { formatMessage } from '../localization/messages';
import { useCertificationCopy } from './certification.copy';
import { ActingRow, VersionAttribution } from './CertificationAttribution';
import { AgreementView } from './CertificationDocumentViews';
import { DurationView } from './CertificationDurationViews';
import {
  FindingTimelineItem,
  findingTimelineEntries,
} from './CertificationFindingViews';
import { findingBlocks, type Finding } from './certification-findings';
import {
  Stage1ReportView,
  Stage2ReportView,
  StagePlanView,
  conclusionLabel,
} from './CertificationStageViews';
import { approvedTeam } from './certification-stages';
import {
  DecisionView,
  TeamView,
  decisionLabel,
  type KnownPeople,
} from './CertificationTeamViews';
import {
  REVIEW_CRITERIA,
  type ApplicationFacts,
  type ApplicationReview,
  type CaseDetail,
  type CaseStatus,
  type CaseTimeline,
  type CertificationNextStep,
  type DocumentRegister,
  type StepVersion,
} from './certification-response';
import {
  CertificateDataView,
  CertificationDecisionView,
  DossierReviewView,
  RecommendationView,
  outcomeLabel,
  recommendationLabel,
} from './CertificationDecisionViews';
import { dossierComplete, type Certificate } from './certification-decision';
import type { CertificationMessageKey } from './certification.copy';

/** The label of a Case status: open, or how it was closed. */
export function statusLabel(status: CaseStatus): CertificationMessageKey {
  switch (status) {
    case 'open':
      return 'statusOpen';
    case 'rejected':
      return 'statusRejected';
    case 'refused':
      return 'statusRefused';
    case 'certified':
      return 'statusCertified';
  }
  return unexpected(status);
}

/** Every recorded application fact, missing optional values stated as such. */
export function FactsView({ facts }: { facts: ApplicationFacts }) {
  const copy = useCertificationCopy();
  const { formatDate, formatNumber } = useInterfaceLocale();
  const optional = (value: string | null) => value ?? copy('notProvided');
  return (
    <dl className="certification-facts">
      <dt>{copy('applicationSubmittedOn')}</dt>
      <dd>
        {facts.submittedOn === null ? (
          copy('notProvided')
        ) : (
          <time dateTime={facts.submittedOn}>
            {formatDate(facts.submittedOn)}
          </time>
        )}
      </dd>
      <dt>{copy('declaredLegalName')}</dt>
      <dd>{facts.declaredLegalName}</dd>
      <dt>{copy('declaredAddress')}</dt>
      <dd>{facts.declaredAddress}</dd>
      <dt>{copy('sites')}</dt>
      <dd>
        <ol>
          {facts.sites.map((site, index) => (
            <li key={index}>
              {site.address} — {site.activity}
            </li>
          ))}
        </ol>
      </dd>
      <dt>{copy('requestedScope')}</dt>
      <dd>{facts.requestedScope}</dd>
      <dt>{copy('foodChainSubcategories')}</dt>
      <dd>{facts.foodChainSubcategories.join(', ')}</dd>
      <dt>{copy('haccpStudyCount')}</dt>
      <dd>{formatNumber(facts.haccpStudyCount)}</dd>
      <dt>{copy('totalHeadcount')}</dt>
      <dd>{formatNumber(facts.totalHeadcount)}</dd>
      <dt>{copy('effectiveFte')}</dt>
      <dd>{formatNumber(facts.effectiveFte)}</dd>
      <dt>{copy('shiftCount')}</dt>
      <dd>{formatNumber(facts.shiftCount)}</dd>
      <dt>{copy('seasonalActivity')}</dt>
      <dd>{optional(facts.seasonalActivity)}</dd>
      <dt>{copy('otherCertifiedSystems')}</dt>
      <dd>{optional(facts.otherCertifiedSystems)}</dd>
      <dt>{copy('outsourcedProcesses')}</dt>
      <dd>{optional(facts.outsourcedProcesses)}</dd>
      <dt>{copy('consultant')}</dt>
      <dd>
        {facts.consultant.used ? facts.consultant.name : copy('consultantNone')}
      </dd>
      <dt>{copy('auditLanguages')}</dt>
      <dd>{facts.auditLanguages.join(', ')}</dd>
      <dt>{copy('preferredAuditPeriod')}</dt>
      <dd>{optional(facts.preferredAuditPeriod)}</dd>
    </dl>
  );
}

/**
 * The four explicit answers with their notes, the outcome, and who reviewed
 * on behalf of the certification body when the review was recorded so.
 */
export function ReviewView({
  review,
  register,
}: {
  review: ApplicationReview;
  register: DocumentRegister;
}) {
  const copy = useCertificationCopy();
  return (
    <dl className="certification-facts">
      {REVIEW_CRITERIA.map((criterion) => (
        <div key={criterion}>
          <dt>{copy(criterion)}</dt>
          <dd>
            <strong>
              {copy(review.criteria[criterion].answer === 'yes' ? 'yes' : 'no')}
            </strong>{' '}
            — {review.criteria[criterion].note}
          </dd>
        </div>
      ))}
      <div>
        <dt>{copy('outcome')}</dt>
        <dd>
          <span
            className={`certification-status certification-status-${review.outcome}`}
          >
            {copy(review.outcome)}
          </span>
        </dd>
      </div>
      {review.outcome === 'rejected' && (
        <div>
          <dt>{copy('rejectionReason')}</dt>
          <dd>{review.rejectionReason}</dd>
        </div>
      )}
      <ActingRow
        label="actingReviewView"
        act={review.onBehalf}
        register={register}
      />
    </dl>
  );
}

/** The state of each step of this slice, derived only from the read Case. */
export function StepRail({ detail }: { detail: CaseDetail }) {
  const copy = useCertificationCopy();
  const state = caseStepStates(detail, copy);
  return (
    <ol className="certification-steps" aria-label={copy('steps')}>
      <li data-current={detail.nextStep === 'application'}>
        <strong>{copy('stepApplication')}</strong> {state.application}
      </li>
      <li data-current={detail.nextStep === 'application_review'}>
        <strong>{copy('stepReview')}</strong> {state.review}
      </li>
      <li data-current={detail.nextStep === 'duration'}>
        <strong>{copy('stepDuration')}</strong> {state.duration}
      </li>
      <li data-current={detail.nextStep === 'agreement'}>
        <strong>{copy('stepAgreement')}</strong> {state.agreement}
      </li>
      <li data-current={detail.nextStep === 'team'}>
        <strong>{copy('stepTeam')}</strong> {state.team}
      </li>
      <li data-current={detail.nextStep === 'team_decision'}>
        <strong>{copy('stepTeamDecision')}</strong> {state.teamDecision}
      </li>
      <li
        data-current={
          detail.nextStep === 'stage_1_plan' ||
          detail.nextStep === 'stage_1_report'
        }
      >
        <strong>{copy('stepStage1')}</strong> {state.stage1}
      </li>
      <li
        data-current={
          detail.nextStep === 'stage_2_plan' ||
          detail.nextStep === 'stage_2_report'
        }
      >
        <strong>{copy('stepStage2')}</strong> {state.stage2}
      </li>
      <li data-current={detail.nextStep === 'findings_follow_up'}>
        <strong>{copy('stepFindings')}</strong> {state.findings}
      </li>
      <li data-current={detail.nextStep === 'recommendation'}>
        <strong>{copy('stepRecommendation')}</strong> {state.recommendation}
      </li>
      <li data-current={detail.nextStep === 'certificate_data'}>
        <strong>{copy('stepCertificateData')}</strong> {state.certificateData}
      </li>
      <li data-current={detail.nextStep === 'dossier_review'}>
        <strong>{copy('stepDossierReview')}</strong> {state.dossierReview}
      </li>
      <li data-current={detail.nextStep === 'decision'}>
        <strong>{copy('stepCertificationDecision')}</strong> {state.decision}
      </li>
      <li data-current={detail.nextStep === 'certificate'}>
        <strong>{copy('stepCertificate')}</strong> {state.certificate}
      </li>
    </ol>
  );
}

/** The plain-language state of every step of the Case, as the step rail says it. */
export type CaseStepStates = Readonly<{
  application: string;
  review: string;
  duration: string;
  agreement: string;
  team: string;
  teamDecision: string;
  stage1: string;
  stage2: string;
  findings: string;
  recommendation: string;
  certificateData: string;
  dossierReview: string;
  decision: string;
  certificate: string;
}>;

/** The state of each step, derived only from the read Case. */
export function caseStepStates(
  detail: CaseDetail,
  copy: ReturnType<typeof useCertificationCopy>,
): CaseStepStates {
  const closed = detail.status === 'rejected';
  const application = detail.application
    ? formatMessage(copy('stepRecorded'), {
        version: detail.application.version,
      })
    : closed
      ? copy('stepClosed')
      : copy('stepToRecord');
  const review = detail.applicationReview
    ? copy(
        detail.applicationReview.value.outcome === 'accepted'
          ? 'stepAccepted'
          : 'stepRejected',
      )
    : detail.application
      ? copy('stepToRecord')
      : copy('stepWaiting');
  const duration = closed
    ? copy('stepClosed')
    : detail.duration
      ? formatMessage(copy('stepRecorded'), {
          version: detail.duration.version,
        })
      : detail.applicationReview?.value.outcome === 'accepted'
        ? copy('stepToRecord')
        : copy('stepWaitingReview');
  const agreement = closed
    ? copy('stepClosed')
    : detail.agreement
      ? formatMessage(copy('stepRecorded'), {
          version: detail.agreement.version,
        })
      : detail.duration
        ? copy('stepToRecord')
        : copy('stepWaitingDuration');
  const team = closed
    ? copy('stepClosed')
    : detail.team
      ? formatMessage(copy('stepRecorded'), { version: detail.team.version })
      : detail.agreement
        ? copy('stepToRecord')
        : copy('stepWaitingAgreement');
  return {
    application,
    review,
    duration,
    agreement,
    team,
    teamDecision: teamDecisionState(detail),
    stage1: stage1State(detail),
    stage2: stage2State(detail),
    findings: findingsState(detail),
    recommendation: recommendationState(detail),
    certificateData: certificateDataState(detail),
    dossierReview: dossierReviewState(detail),
    decision: decisionState(detail),
    certificate: certificateState(detail),
  };

  /** The latest recommendation, or what it waits for. */
  function recommendationState(current: CaseDetail): string {
    if (current.recommendation)
      return formatMessage(copy('stepRecommended'), {
        recommendation: copy(
          recommendationLabel(current.recommendation.value.recommendation),
        ),
        version: current.recommendation.version,
      });
    if (closed) return copy('stepClosed');
    if (!current.stage2Report) return copy('stepWaitingStage2Report');
    return current.findings.some(findingBlocks)
      ? copy('stepWaitingFollowUp')
      : copy('stepToRecord');
  }

  /** The latest review, complete or not, or what it waits for. */
  function dossierReviewState(current: CaseDetail): string {
    const review = current.dossierReview;
    if (review)
      return formatMessage(
        copy(
          !dossierComplete(review.value)
            ? 'stepDossierIncomplete'
            : current.dossierChecklist
              ? 'stepDossierRecorded'
              : 'stepDossierComplete',
        ),
        { version: review.version },
      );
    if (closed) return copy('stepClosed');
    return current.recommendation
      ? copy('stepToRecord')
      : copy('stepWaitingRecommendation');
  }

  /** The immutable decision, or what it waits for. */
  function decisionState(current: CaseDetail): string {
    if (current.decision)
      return copy(outcomeLabel(current.decision.value.decision));
    if (closed) return copy('stepClosed');
    return current.dossierReview
      ? copy('stepToRecord')
      : copy('stepWaitingDossierReview');
  }

  /** The latest agreed data; a closed Case without them needs none. */
  function certificateDataState(current: CaseDetail): string {
    if (current.certificateData)
      return formatMessage(copy('stepRecorded'), {
        version: current.certificateData.version,
      });
    if (closed || current.status === 'refused') return copy('stepClosed');
    return current.stage2Report
      ? copy('stepToRecord')
      : copy('stepWaitingStage2Report');
  }

  /** The recorded Certificate, or the grant and data it waits for. */
  function certificateState(current: CaseDetail): string {
    if (current.certificate)
      return formatMessage(copy('stepCertificateRecorded'), {
        number: current.certificate.number,
      });
    if (closed || current.status === 'refused') return copy('stepClosed');
    if (current.decision?.value.decision !== 'granted')
      return copy('stepWaitingGrant');
    return current.certificateData
      ? copy('stepToRecord')
      : copy('stepWaitingCertificateData');
  }

  /**
   * Once Stage 2 is reported: the nonconformities that still hold the
   * recommendation, by the server's rule, or completed.
   */
  function findingsState(current: CaseDetail): string {
    if (closed) return copy('stepClosed');
    if (!current.stage2Report) return copy('stepWaitingStage2Report');
    const open = current.findings.filter(findingBlocks).length;
    return open > 0
      ? formatMessage(copy('stepFindingsOpen'), { count: open })
      : copy('stepFindingsDone');
  }

  /** The latest Stage 1 report's conclusion, its plan, or what it waits for. */
  function stage1State(current: CaseDetail): string {
    if (closed) return copy('stepClosed');
    const { stage1Plan: plan, stage1Report: report } = current;
    if (report)
      return formatMessage(
        copy(
          report.value.conclusion === 'ready'
            ? 'stepStageReady'
            : 'stepStageNotReady',
        ),
        { version: report.version },
      );
    if (plan)
      return formatMessage(copy('stepPlanned'), { version: plan.version });
    return approvedTeam(current)
      ? copy('stepToRecord')
      : copy('stepWaitingTeamApproval');
  }

  /** The latest Stage 2 report, its plan, or what it waits for. */
  function stage2State(current: CaseDetail): string {
    if (closed) return copy('stepClosed');
    const { stage2Plan: plan, stage2Report: report } = current;
    if (report)
      return formatMessage(copy('stepReported'), { version: report.version });
    if (plan)
      return formatMessage(copy('stepPlanned'), { version: plan.version });
    return current.stage1Report?.value.conclusion === 'ready'
      ? copy('stepToRecord')
      : copy('stepWaitingStage1Ready');
  }

  /** The decision on the latest team version, or what it waits for. */
  function teamDecisionState(current: CaseDetail): string {
    if (closed) return copy('stepClosed');
    const { team: proposed, teamDecision: decided } = current;
    if (!proposed) return copy('stepWaitingTeam');
    const version = { version: proposed.version };
    if (decided?.value.teamVersion !== proposed.version)
      return formatMessage(copy('stepToDecide'), version);
    return formatMessage(
      copy(
        decided.value.decision === 'approved' ? 'stepApproved' : 'stepReturned',
      ),
      version,
    );
  }
}

export function NextStepLabel({ step }: { step: CertificationNextStep }) {
  const copy = useCertificationCopy();
  switch (step) {
    case 'application':
      return <>{copy('nextApplication')}</>;
    case 'application_review':
      return <>{copy('nextApplicationReview')}</>;
    case 'duration':
      return <>{copy('nextDuration')}</>;
    case 'agreement':
      return <>{copy('nextAgreement')}</>;
    case 'team':
      return <>{copy('nextTeam')}</>;
    case 'team_decision':
      return <>{copy('nextTeamDecision')}</>;
    case 'stage_1_plan':
      return <>{copy('nextStage1Plan')}</>;
    case 'stage_1_report':
      return <>{copy('nextStage1Report')}</>;
    case 'stage_2_plan':
      return <>{copy('nextStage2Plan')}</>;
    case 'stage_2_report':
      return <>{copy('nextStage2Report')}</>;
    case 'findings_follow_up':
      return <>{copy('nextFindingsFollowUp')}</>;
    case 'recommendation':
      return <>{copy('nextRecommendation')}</>;
    case 'dossier_review':
      return <>{copy('nextDossierReview')}</>;
    case 'decision':
      return <>{copy('nextCertificationDecision')}</>;
    case 'certificate_data':
      return <>{copy('nextCertificateData')}</>;
    case 'certificate':
      return <>{copy('nextCertificate')}</>;
    case null:
      return <>{copy('nextNone')}</>;
  }
  return unexpected(step);
}

/**
 * Every recorded version in Case order, each with its exact values: the step
 * versions of the timeline and the Finding records of the Case read, one
 * line per command, and the recorded Certificate last, which closes the
 * Case. Agreements, Stage records, Findings and the decision name their PDFs
 * from the Case's register; a team names the Workspace members known in the
 * Case.
 */
export function TimelineView({
  timeline,
  findings,
  certificate,
  register,
  people,
}: {
  timeline: CaseTimeline;
  findings: readonly Finding[];
  certificate: Certificate | null;
  register: DocumentRegister;
  people: KnownPeople;
}) {
  const copy = useCertificationCopy();
  const { formatDateTime } = useInterfaceLocale();
  const lines = [
    ...timeline.entries.map((entry) => ({
      key: entry.id,
      caseRevision: entry.caseRevision,
      line: <TimelineEntry entry={entry} register={register} people={people} />,
    })),
    ...findingTimelineEntries(findings).map((entry) => ({
      key: entry.key,
      caseRevision: entry.caseRevision,
      line: <FindingTimelineItem entry={entry} register={register} />,
    })),
  ].sort((left, right) => left.caseRevision - right.caseRevision);
  if (lines.length === 0) return <p>{copy('timelineEmpty')}</p>;
  return (
    <ol className="certification-timeline">
      {lines.map(({ key, line }) => (
        <li key={key}>{line}</li>
      ))}
      {certificate && (
        <li>
          <strong>
            {formatMessage(copy('timelineCertificate'), {
              number: certificate.number,
            })}
          </strong>
          <p className="certification-attribution">
            {copy('recordedBy')}: {certificate.recordedBy.displayName} ·{' '}
            {copy('recordedAt')}:{' '}
            <time dateTime={certificate.recordedAt}>
              {formatDateTime(certificate.recordedAt)}
            </time>
          </p>
        </li>
      )}
    </ol>
  );
}

function TimelineEntry({
  entry,
  register,
  people,
}: {
  entry: StepVersion;
  register: DocumentRegister;
  people: KnownPeople;
}) {
  const copy = useCertificationCopy();
  const values = (title: string, recorded: ReactNode) => (
    <>
      <strong>{title}</strong>
      <VersionAttribution version={entry} />
      <details>
        <summary>{copy('showValues')}</summary>
        {recorded}
      </details>
    </>
  );
  switch (entry.step) {
    case 'application':
      return values(
        formatMessage(copy('timelineApplication'), { version: entry.version }),
        <FactsView facts={entry.value} />,
      );
    case 'application_review':
      return values(
        formatMessage(copy('timelineReview'), {
          outcome: copy(entry.value.outcome),
        }),
        <ReviewView review={entry.value} register={register} />,
      );
    case 'duration':
      return values(
        formatMessage(copy('timelineDuration'), { version: entry.version }),
        <DurationView determination={entry.value} register={register} />,
      );
    case 'agreement':
      return values(
        formatMessage(copy('timelineAgreement'), { version: entry.version }),
        <AgreementView agreement={entry.value} register={register} />,
      );
    case 'team':
      return values(
        formatMessage(copy('timelineTeam'), { version: entry.version }),
        <TeamView team={entry.value} people={people} register={register} />,
      );
    case 'team_decision':
      return values(
        formatMessage(copy('timelineTeamDecision'), {
          decision: copy(decisionLabel(entry.value.decision)),
          version: entry.value.teamVersion,
        }),
        <DecisionView decision={entry.value} register={register} />,
      );
    case 'stage_1_plan':
      return values(
        formatMessage(copy('timelineStage1Plan'), { version: entry.version }),
        <StagePlanView plan={entry.value} register={register} />,
      );
    case 'stage_1_report':
      return values(
        formatMessage(copy('timelineStage1Report'), {
          conclusion: copy(conclusionLabel(entry.value.conclusion)),
          version: entry.version,
        }),
        <Stage1ReportView report={entry.value} register={register} />,
      );
    case 'stage_2_plan':
      return values(
        formatMessage(copy('timelineStage2Plan'), { version: entry.version }),
        <StagePlanView plan={entry.value} register={register} />,
      );
    case 'stage_2_report':
      return values(
        formatMessage(copy('timelineStage2Report'), {
          version: entry.version,
        }),
        <Stage2ReportView report={entry.value} register={register} />,
      );
    case 'recommendation':
      return values(
        formatMessage(copy('timelineRecommendation'), {
          recommendation: copy(recommendationLabel(entry.value.recommendation)),
          version: entry.version,
        }),
        <RecommendationView recommendation={entry.value} />,
      );
    case 'dossier_review':
      return values(
        formatMessage(copy('timelineDossierReview'), {
          version: entry.version,
        }),
        <DossierReviewView review={entry.value} register={register} />,
      );
    case 'decision':
      return values(
        entry.version === 1
          ? formatMessage(copy('timelineCertificationDecision'), {
              decision: copy(outcomeLabel(entry.value.decision)),
            })
          : formatMessage(copy('timelineCertificationDecisionVersion'), {
              decision: copy(outcomeLabel(entry.value.decision)),
              version: entry.version,
            }),
        <CertificationDecisionView
          decision={entry.value}
          register={register}
        />,
      );
    case 'certificate_draft':
      return values(
        formatMessage(copy('releaseDraftTimeline'), { version: entry.version }),
        <p>
          {entry.value.number} · {entry.value.draftedOn}
        </p>,
      );
    case 'client_opinion':
      return values(
        formatMessage(copy('releaseOpinionTimeline'), {
          version: entry.version,
        }),
        <p>{entry.value.businessDate}</p>,
      );
    case 'certificate_draft_approval':
      return values(
        formatMessage(copy('releaseApprovalTimeline'), {
          version: entry.version,
        }),
        <p>{entry.value.approvedOn}</p>,
      );
    case 'certificate_data':
      return values(
        formatMessage(copy('timelineCertificateData'), {
          version: entry.version,
        }),
        <CertificateDataView data={entry.value} register={register} />,
      );
  }
  return unexpected(entry);
}

function unexpected(value: never): never {
  throw new Error(`Unexpected Certification step: ${String(value)}`);
}
