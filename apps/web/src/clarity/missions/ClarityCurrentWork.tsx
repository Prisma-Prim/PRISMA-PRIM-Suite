import { MissionPlanCurrentWork } from '../../mission-plan/MissionPlanCurrentWork';
import { MissionReadiness } from '../../project/MissionReadiness';
import { ProjectStage } from '../../project/ProjectStage';
import { useProjectTaskCopy } from '../../project/task.copy';
import type { CopiedPilotTemplatePlan } from '../../project/project-template-response';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityCard } from '../components/ClarityCard';
import { clarityTaskStateTone } from '../tasks/ClarityTaskRow';
import type { MissionTabContext } from './mission-tabs';
import './mission-work.css';

export function ClarityCurrentWork({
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
    <div className="clarity-mission-work-view">
      <ClarityCard>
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
            <ClarityBadge tone={clarityTaskStateTone[status]}>
              {taskCopy.states[status]}
            </ClarityBadge>
          )}
        />
      </ClarityCard>
      {pilotPlan && (
        <ClarityCard>
          <MissionReadiness
            actor={actor}
            identity={identity}
            projectId={project.id}
            plan={pilotPlan}
            onOpenTask={openTask}
          />
        </ClarityCard>
      )}
      {templatePlan !== undefined && (
        <div className="clarity-mission-work">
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
