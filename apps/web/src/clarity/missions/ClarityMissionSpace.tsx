import {
  ArrowLeft,
  ArrowRight,
  Building2,
  History,
  RefreshCw,
  UserRound,
} from 'lucide-react';
import {
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { useCertificationCopy } from '../../certification/certification.copy';
import { useDossierAnalysisTitle } from '../../dossier-analysis/DossierAnalysisWorkspace';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { SectionVisibility } from '../../production-shell/section-visibility';
import { ProjectLifecycle } from '../../project/ProjectLifecycle';
import {
  ProjectNextAction,
  canCoordinateNextAction,
} from '../../project/ProjectNextAction';
import { ProjectResponsible } from '../../project/ProjectResponsible';
import { useProjectDocumentsCopy } from '../../project/project-documents.copy';
import { useProjectLifecycleCopy } from '../../project/project-lifecycle-localized.copy';
import {
  isClosedProjectStatus,
  type ProjectStatus,
} from '../../project/project-lifecycle-response';
import { projectStatusTones } from '../../project/project-lifecycle.copy';
import { useProjectCopy } from '../../project/project-localized.copy';
import type { NextActionRecord } from '../../project/project-next-action-response';
import { useProjectTaskCopy } from '../../project/task.copy';
import type {
  ProjectDetailPanel,
  ProjectWorkspaceProps,
  ProjectWorkspaceSession,
  SelectedProject,
} from '../../project/use-project-workspace';
import { useWorkingEvidenceCopy } from '../../working-evidence/working-evidence.copy';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClaritySidePanel } from '../components/ClaritySidePanel';
import { useClarityMissionsCopy } from './clarity-missions.copy';
import type { MissionTab, MissionTabContext } from './mission-tabs';

type Panel = 'lifecycle' | 'owner' | 'next-action' | null;

/** The label of each mission space view, from the copy of its owner. */
export function useMissionTabLabels(): Record<ProjectDetailPanel, string> {
  const copy = useClarityMissionsCopy();
  const taskCopy = useProjectTaskCopy();
  const documentsCopy = useProjectDocumentsCopy();
  const evidenceCopy = useWorkingEvidenceCopy();
  const certificationCopy = useCertificationCopy();
  const analysisTitle = useDossierAnalysisTitle();
  return {
    plan: copy.text('tabPlan'),
    applicability: copy.text('tabApplicability'),
    work: copy.text('tabWork'),
    tasks: taskCopy.title,
    documents: documentsCopy.title,
    'working-evidence': evidenceCopy('title'),
    review: copy.text('tabReview'),
    certification: certificationCopy('title'),
    contracts: copy.text('tabContracts'),
    'dossier-analysis': analysisTitle,
  };
}

/** The Clarity status badge of a Project status. */
export function ClarityProjectStatus({ status }: { status: ProjectStatus }) {
  const copy = useProjectLifecycleCopy();
  return (
    <ClarityBadge tone={projectStatusTones[status]}>
      {copy.statusLabels[status]}
    </ClarityBadge>
  );
}

/**
 * The opened Project as a mission space: its header with the Client, status,
 * owner and next action, the lifecycle, owner and next action panels, and
 * the row of views. The panels keep their existing owners mounted while
 * closed, so drafts, reads and commands survive closing them.
 */
export function ClarityMissionSpace({
  props,
  session,
  selected,
  tabs,
  shown,
  context,
  hidden,
  onBack,
  analysisWriteHeld,
}: Readonly<{
  props: ProjectWorkspaceProps;
  session: ProjectWorkspaceSession;
  selected: SelectedProject;
  tabs: readonly MissionTab[];
  shown: ProjectDetailPanel;
  context: MissionTabContext;
  /** Hidden, still mounted, while a directory intent shows the list over it. */
  hidden: boolean;
  onBack: () => void;
  analysisWriteHeld?: boolean;
}>) {
  const { actor, identity, onOpenClientDossier } = props;
  const copy = useClarityMissionsCopy();
  const projectCopy = useProjectCopy();
  const labels = useMissionTabLabels();
  const { formatDateTime } = useInterfaceLocale();
  const visible = useContext(SectionVisibility) && !hidden;
  const [panel, setPanel] = useState<Panel>(null);
  const lifecycleContent = useRef<HTMLDivElement>(null);
  const nextActionId = useId();
  const [nextAction, setNextAction] = useState<NextActionRecord | undefined>();
  const { project } = selected;
  const closed = isClosedProjectStatus(project.status);
  const owner = session.responsible;
  const reloadAfterChange = () => session.reloadSelected({ refreshMine: true });

  useLayoutEffect(() => {
    if (visible && document.scrollingElement)
      document.scrollingElement.scrollTop = 0;
  }, [visible]);

  useLayoutEffect(() => {
    const content = lifecycleContent.current;
    const body = content?.closest('.clarity-side-panel-body');
    if (!visible || panel !== 'lifecycle' || !content || !body) return;

    // The existing lifecycle owns when the editor appears, including after reads.
    let previousEditor: HTMLElement | null = null;
    const findEditor = () => {
      const editor = content.querySelector<HTMLElement>(
        '.project-lifecycle-form, .project-lifecycle-confirm',
      );
      if (editor === previousEditor) return;
      previousEditor = editor;
      if (editor)
        body.scrollTop +=
          editor.getBoundingClientRect().top - body.getBoundingClientRect().top;
    };

    body.scrollTop = 0;
    findEditor();
    const observer = new MutationObserver(findEditor);
    observer.observe(content, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [visible, panel]);

  function moveTab(event: KeyboardEvent<HTMLButtonElement>) {
    if (analysisWriteHeld) return;
    const ids = tabs.map((tab) => tab.id);
    const index = ids.indexOf(shown);
    const next =
      event.key === 'ArrowRight'
        ? ids[(index + 1) % ids.length]
        : event.key === 'ArrowLeft'
          ? ids[(index + ids.length - 1) % ids.length]
          : event.key === 'Home'
            ? ids[0]
            : event.key === 'End'
              ? ids[ids.length - 1]
              : undefined;
    if (!next) return;
    event.preventDefault();
    session.setDetailPanel(next);
    event.currentTarget.parentElement
      ?.querySelector<HTMLButtonElement>(`#project-${next}-tab`)
      ?.focus();
  }

  return (
    <article
      className="clarity-mission"
      aria-labelledby="selected-project-title"
      hidden={hidden}
    >
      <div className="clarity-mission-trail">
        <ClarityButton
          variant="quiet"
          size="small"
          onClick={onBack}
          disabled={analysisWriteHeld}
        >
          <ArrowLeft aria-hidden="true" />
          {copy.text('backToProjects')}
        </ClarityButton>
        {session.dossierTarget && onOpenClientDossier && (
          <ClarityButton
            variant="quiet"
            size="small"
            disabled={analysisWriteHeld}
            onClick={() =>
              session.dossierTarget &&
              onOpenClientDossier(session.dossierTarget)
            }
          >
            <Building2 aria-hidden="true" />
            {projectCopy.openDossier}
          </ClarityButton>
        )}
      </div>
      <header className="clarity-mission-head">
        <div className="clarity-mission-identity">
          <h1
            id="selected-project-title"
            tabIndex={-1}
            ref={session.projectHeading}
          >
            {project.title}
          </h1>
          <div className="clarity-mission-meta">
            <p>
              {projectCopy.clientPrefix} {project.clientDisplayName}
            </p>
            <p>
              {projectCopy.registeredPrefix}{' '}
              <time dateTime={project.createdAt}>
                {formatDateTime(project.createdAt)}
              </time>
            </p>
            {owner !== undefined && (
              <p>
                {copy.text('owner')}:{' '}
                <strong>{owner?.displayLabel ?? copy.text('ownerNone')}</strong>
              </p>
            )}
          </div>
        </div>
        <div className="clarity-mission-commands">
          <ClarityProjectStatus status={project.status} />
          <ClarityButton
            size="small"
            aria-haspopup="dialog"
            onClick={() => setPanel('lifecycle')}
          >
            <RefreshCw aria-hidden="true" />
            {copy.text('lifecycleAction')}
          </ClarityButton>
          <ClarityButton
            size="small"
            aria-haspopup="dialog"
            onClick={() => setPanel('owner')}
          >
            <UserRound aria-hidden="true" />
            {copy.text('ownerAction')}
          </ClarityButton>
        </div>
      </header>
      {project.status === 'preparatory' && (
        <p className="clarity-mission-notice">{projectCopy.warning}</p>
      )}
      {isClosedProjectStatus(project.status) && (
        <p className="clarity-mission-notice" role="status">
          {projectCopy.closedNotice(project.status)}
        </p>
      )}
      <div
        className="clarity-card clarity-mission-next"
        role="group"
        aria-labelledby={nextActionId}
      >
        <div>
          <p className="clarity-mission-kicker" id={nextActionId}>
            <ArrowRight aria-hidden="true" />
            {copy.text('nextActionKicker')}
          </p>
          <p className="clarity-mission-next-text">
            {nextAction === undefined
              ? copy.text('nextActionUnavailable')
              : nextAction.revision === 0
                ? copy.text('nextActionNone')
                : (nextAction.text ?? copy.text('nextActionCleared'))}
          </p>
          {nextAction?.lastChange && (
            <p className="clarity-mission-next-meta">
              {nextAction.lastChange.displayName} —{' '}
              <time dateTime={nextAction.lastChange.occurredAt}>
                {formatDateTime(nextAction.lastChange.occurredAt)}
              </time>
            </p>
          )}
        </div>
        <ClarityButton
          size="small"
          aria-haspopup="dialog"
          onClick={() => setPanel('next-action')}
        >
          {canCoordinateNextAction(actor) && !closed ? (
            copy.text('nextActionChange')
          ) : (
            <>
              <History aria-hidden="true" />
              {copy.text('nextActionHistory')}
            </>
          )}
        </ClarityButton>
      </div>
      <div
        className="clarity-mission-tabs"
        role="tablist"
        aria-label={copy.text('viewsLabel')}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            id={`project-${tab.id}-tab`}
            type="button"
            role="tab"
            aria-selected={shown === tab.id}
            aria-controls={`project-${tab.id}-panel`}
            disabled={analysisWriteHeld && shown !== tab.id}
            tabIndex={shown === tab.id ? 0 : -1}
            onClick={() => session.setDetailPanel(tab.id)}
            onKeyDown={moveTab}
          >
            {labels[tab.id]}
          </button>
        ))}
      </div>
      {tabs.map((tab) =>
        tab.render === undefined ||
        (tab.mount === 'selected' && shown !== tab.id) ? null : (
          <div
            key={tab.id}
            className="clarity-mission-panel"
            id={`project-${tab.id}-panel`}
            role="tabpanel"
            aria-labelledby={`project-${tab.id}-tab`}
            hidden={shown !== tab.id}
          >
            {tab.render(context)}
          </div>
        ),
      )}
      <ClaritySidePanel
        open={panel === 'lifecycle'}
        title={copy.text('lifecyclePanelTitle')}
        description={project.title}
        icon={<RefreshCw />}
        onClose={() => setPanel(null)}
      >
        <div
          ref={lifecycleContent}
          className="clarity-mission-owner-panel clarity-mission-lifecycle"
        >
          <p className="clarity-field-hint">
            {copy.text('lifecyclePanelDescription')}
          </p>
          <ProjectLifecycle
            actor={actor}
            identity={identity}
            projectId={project.id}
            responsible={owner}
            onProjectChanged={reloadAfterChange}
            onShowTasks={() => {
              setPanel(null);
              session.showTasks();
            }}
            onActivityRecorded={props.onActivityRecorded}
          />
        </div>
      </ClaritySidePanel>
      <ClaritySidePanel
        open={panel === 'owner'}
        title={copy.text('ownerPanelTitle')}
        description={copy.text('ownerPanelDescription')}
        icon={<UserRound />}
        onClose={() => setPanel(null)}
      >
        <div className="clarity-mission-owner-panel">
          <ProjectResponsible
            actor={actor}
            identity={identity}
            projectId={project.id}
            projectStatus={project.status}
            onProjectChanged={reloadAfterChange}
            onActivityRecorded={props.onActivityRecorded}
            onResponsibleRead={session.acceptResponsibleRead}
          />
        </div>
      </ClaritySidePanel>
      <ClaritySidePanel
        open={panel === 'next-action'}
        title={copy.text('nextActionKicker')}
        description={copy.text('nextActionPanelDescription')}
        icon={<ArrowRight />}
        onClose={() => setPanel(null)}
      >
        <div className="clarity-mission-owner-panel">
          <ProjectNextAction
            actor={actor}
            identity={identity}
            projectId={project.id}
            originalClientId={project.clientAccountId}
            originalClientGeneration={context.clientIdentityRevision}
            projectStatus={project.status}
            onActorRevalidated={props.onActorRevalidated}
            onCompanyContextRejected={props.onCompanyContextRejected}
            onWorkspaceAccessRejected={props.onWorkspaceAccessRejected}
            onCurrentRead={setNextAction}
          />
        </div>
      </ClaritySidePanel>
    </article>
  );
}
