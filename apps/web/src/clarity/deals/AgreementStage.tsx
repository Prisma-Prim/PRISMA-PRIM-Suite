import { useCommercialPdfDownload } from '../../commercial-pdf/CommercialPdfDownload';
import { ContractPanel } from '../../contract/ContractPanel';
import { ClarityBadge, type ClarityTone } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import { ClarityEmptyState } from '../components/ClarityState';
import { formatMessage } from '../../localization/messages';
import { decisionLabelKeys, decisionTone } from './deal-labels';
import type { DealStageView, ProjectFact } from './deal-response';
import { useDealCopy, type DealMessageKey } from './deals.copy';
import { useContractStageCopy } from './contract-stages.copy';
import './commercial-stages.css';
import type { DealStagePanelProps } from './stage-panels';
import './contract-stages.css';

/**
 * The two stage entries share one owner and the same command drafts. The
 * stage changes which controls are visible while the selected agreement
 * and its confirmed revision stay in that owner.
 */
export function AgreementStagePanel({
  deal,
  view,
  context,
}: DealStagePanelProps) {
  const requested = context.requestedVersion;
  const exactVersion =
    requested?.version.type === 'contract_version'
      ? requested.version
      : undefined;
  const pdf = useCommercialPdfDownload({
    actor: context.actor,
    identity: context.identity,
    kind: 'contract',
    opportunityId: deal.opportunityId,
    navigation: exactVersion ? requested?.requestId : undefined,
    onCompanyContextRejected: context.onCompanyContextRejected,
    onActorRevalidated: context.onActorRevalidated,
    onWorkspaceAccessRejected: context.onWorkspaceAccessRejected,
  });
  if (
    (view.stage !== 'contract' && view.stage !== 'delivery') ||
    (view.marker === 'not_available' &&
      !(view.stage === 'contract' && exactVersion))
  )
    return null;
  return (
    <div className="clarity-commercial-stage clarity-contract-stage">
      {view.stage === 'delivery' && view.marker !== 'not_available' && (
        <DeliverySummary
          projects={view.projects}
          onOpenProject={context.onOpenProject}
        />
      )}
      <ClarityCard>
        <div className="clarity-commercial-owner">
          <div hidden={view.stage !== 'contract'}>{pdf.controls}</div>
          <ContractPanel
            key={`${context.clientAuthorityRevision}:${context.clientIdentityRevision}:${exactVersion ? requested?.requestId : 'head'}`}
            actor={context.actor}
            identity={context.identity}
            opportunityId={deal.opportunityId}
            opportunityTitle={deal.title}
            currentClientId={deal.client?.clientDossierId}
            requestedVersion={exactVersion}
            requestedAgreement={context.requestedAgreement}
            dealStage={view.stage}
            pdf={pdf.callbacks}
            onCompanyContextRejected={context.onCompanyContextRejected}
            onActorRevalidated={context.onActorRevalidated}
            onWorkspaceAccessRejected={context.onWorkspaceAccessRejected}
            onChanged={context.onDealChanged}
            onProtectedWorkChange={context.onAgreementProtectedChange}
          />
        </div>
      </ClarityCard>
    </div>
  );
}

function DeliverySummary({
  projects,
  onOpenProject,
}: {
  projects: readonly ProjectFact[];
  onOpenProject?: (projectId: string) => void;
}) {
  const copy = useDealCopy();
  const stageCopy = useContractStageCopy();
  if (projects.length === 0)
    return <ClarityEmptyState title={stageCopy('noProjects')} />;
  return (
    <ClarityCard title={copy('projectsTitle')}>
      <ul className="clarity-list">
        {projects.map((project) => (
          <li key={project.id} className="clarity-fact-line">
            <strong>{project.title}</strong>
            <ClarityBadge tone={projectTone(project.status)}>
              {copy(projectLabel(project.status))}
            </ClarityBadge>
            {onOpenProject ? (
              <ClarityButton
                size="small"
                variant="quiet"
                onClick={() => onOpenProject(project.id)}
              >
                {copy('openProject')}
              </ClarityButton>
            ) : null}
          </li>
        ))}
      </ul>
    </ClarityCard>
  );
}

function projectLabel(status: ProjectFact['status']) {
  const labels = {
    preparatory: 'projectPreparatory',
    active: 'projectActive',
    on_hold: 'projectOnHold',
    completed: 'projectCompleted',
    cancelled: 'projectCancelled',
  } as const satisfies Record<ProjectFact['status'], DealMessageKey>;
  return labels[status];
}

function projectTone(status: ProjectFact['status']): ClarityTone {
  return status === 'active'
    ? 'info'
    : status === 'completed'
      ? 'success'
      : status === 'on_hold'
        ? 'warning'
        : 'neutral';
}

/** The current Contract stage's head status, as the deal read reports it. */
export function ContractNextStep({ view }: { view?: DealStageView }) {
  const copy = useDealCopy();
  if (view?.stage !== 'contract' || view.marker === 'not_available')
    return null;
  const agreement =
    view.agreements.find(({ kind }) => kind === 'CONTRACT') ??
    view.agreements[0];
  if (!agreement) return null;
  const labels = {
    CONTRACT: 'agreementContract',
    PRECONTRACT: 'agreementPrecontract',
    ADDENDUM: 'agreementAddendum',
  } as const satisfies Record<typeof agreement.kind, DealMessageKey>;
  const signed = agreement.executionState === 'EXECUTED';
  return (
    <div className="clarity-next-step-meta">
      <span>
        {copy(labels[agreement.kind])}{' '}
        {formatMessage(copy('offerVersion'), {
          version: agreement.versionNumber,
        })}
      </span>
      <ClarityBadge tone={decisionTone(agreement.decisionState)}>
        {copy(decisionLabelKeys[agreement.decisionState])}
      </ClarityBadge>
      <ClarityBadge tone={signed ? 'success' : 'neutral'}>
        {copy(signed ? 'agreementSigned' : 'agreementNotSigned')}
      </ClarityBadge>
    </div>
  );
}
