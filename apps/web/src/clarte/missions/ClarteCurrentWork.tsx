import { MissionPlanCurrentWork } from '../../mission-plan/MissionPlanCurrentWork';
import { MissionReadiness } from '../../project/MissionReadiness';
import { ProjectStage } from '../../project/ProjectStage';
import { useProjectTaskCopy } from '../../project/task.copy';
import type { CopiedPilotTemplatePlan } from '../../project/project-template-response';
import { ClarteBadge } from '../components/ClarteBadge';
import { ClarteCard } from '../components/ClarteCard';
import { clarteTaskStateTone } from '../tasks/ClarteTaskRow';
import type { MissionTabContext } from './mission-tabs';
import './mission-work.css';

export function ClarteCurrentWork({
  actor,
  identity,
  project,
  openTask,
  templatePlan,
  pilotPlan,
  onActivityRecorded,
  onActorRevalidated,
  onCompanyContextRejected,
  onWorkspaceAccessRejected,
}: MissionTabContext & { pilotPlan?: CopiedPilotTemplatePlan }) {
  const taskCopy = useProjectTaskCopy();
  return (
    <div className="clarte-mission-work-view">
      <ClarteCard>
        <MissionPlanCurrentWork
          actor={actor}
          identity={identity}
          projectId={project.id}
          clientAccountId={project.clientAccountId}
          onOpenTask={openTask}
          onActorRevalidated={onActorRevalidated}
          onCompanyContextRejected={onCompanyContextRejected}
          onWorkspaceAccessRejected={onWorkspaceAccessRejected}
          renderTaskStatus={(status) => (
            <ClarteBadge tone={clarteTaskStateTone[status]}>
              {taskCopy.states[status]}
            </ClarteBadge>
          )}
        />
      </ClarteCard>
      {pilotPlan && (
        <ClarteCard>
          <MissionReadiness
            actor={actor}
            identity={identity}
            projectId={project.id}
            plan={pilotPlan}
            onOpenTask={openTask}
          />
        </ClarteCard>
      )}
      {templatePlan !== undefined && (
        <div className="clarte-mission-work">
          <ProjectStage
            actor={actor}
            identity={identity}
            projectId={project.id}
            onActivityRecorded={onActivityRecorded}
          />
        </div>
      )}
    </div>
  );
}
