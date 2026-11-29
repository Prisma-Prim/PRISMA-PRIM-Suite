import { MissionPlanProjectCopy } from '../../mission-plan/MissionPlanProject';
import { missionPlanAuthority } from '../../mission-plan/mission-plan-authority';
import { pilotTemplateKey } from '../../project/project-template-response';
import { useProjectTemplateCopy } from '../../project/project-template.copy';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { useClarityMissionsCopy } from './clarity-missions.copy';
import type { MissionTabContext } from './mission-tabs';

/**
 * The plan copied into the opened Project: a Template plan as a table whose
 * pilot activities open their Task, and a Mission Plan copy through its
 * existing owner. Neither is shown when the Project has none.
 */
export function ClarityMissionPlan(context: MissionTabContext) {
  const copy = useClarityMissionsCopy();
  const templateCopy = useProjectTemplateCopy();
  const read = context.templatePlan;
  const template = read?.kind === 'ready' ? read.template : null;
  const mayBeEmpty =
    read === undefined || (read.kind === 'ready' && read.template === null);
  return (
    <div className="clarity-mission-plan">
      {read !== undefined && read.kind !== 'ready' && (
        <ClarityCard title={templateCopy('plan')}>
          {read.kind === 'loading' && <ClarityLoadingState />}
          {read.kind === 'error' && (
            <ClarityErrorState
              title={templateCopy('planError')}
              action={
                <ClarityButton onClick={context.retryTemplatePlan}>
                  {templateCopy('retry')}
                </ClarityButton>
              }
            />
          )}
          {read.kind === 'denied' && (
            <ClarityErrorState title={templateCopy('denied')} />
          )}
        </ClarityCard>
      )}
      {template && (
        <ClarityCard title={templateCopy('plan')}>
          <p className="clarity-mission-plan-source">
            {copy.planCopied(template.title, template.version)}
          </p>
          <p className="clarity-mission-notice">
            {templateCopy(
              template.templateKey === pilotTemplateKey
                ? 'pilotWarning'
                : 'warning',
            )}
          </p>
          <p className="clarity-mission-plan-help">
            {templateCopy(
              template.templateKey === pilotTemplateKey
                ? 'pilotNotice'
                : 'planNotice',
            )}
          </p>
          <div className="clarity-table-wrap">
            {template.templateKey === pilotTemplateKey ? (
              <table className="clarity-table clarity-mission-table">
                <thead>
                  <tr>
                    <th scope="col">{templateCopy('activity')}</th>
                    <th scope="col">{templateCopy('intendedResult')}</th>
                    <th scope="col">{copy.text('planTask')}</th>
                  </tr>
                </thead>
                <tbody>
                  {template.activities.map((row) => (
                    <tr key={row.taskId}>
                      <td data-label={templateCopy('activity')}>
                        <strong>
                          {row.key} — {row.title}
                        </strong>
                        <small>{row.activity}</small>
                      </td>
                      <td data-label={templateCopy('intendedResult')}>
                        {row.intendedResult}
                      </td>
                      <td data-label={copy.text('planTask')}>
                        <ClarityButton
                          size="small"
                          onClick={() => context.openTask(row.taskId)}
                        >
                          {templateCopy('openTask')} — {row.key}
                        </ClarityButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="clarity-table clarity-mission-table">
                <thead>
                  <tr>
                    <th scope="col">{copy.text('planStage')}</th>
                    <th scope="col">{copy.text('planTask')}</th>
                    <th scope="col">
                      <span className="clarity-visually-hidden">
                        {templateCopy('required')}
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {template.stages.flatMap((stage) =>
                    stage.tasks.map((task) => (
                      <tr key={task.taskId}>
                        <td data-label={copy.text('planStage')}>
                          <strong>{stage.title}</strong>
                        </td>
                        <td data-label={copy.text('planTask')}>{task.title}</td>
                        <td>
                          <ClarityBadge>
                            {templateCopy('required')}
                          </ClarityBadge>
                        </td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            )}
          </div>
        </ClarityCard>
      )}
      {missionPlanAuthority(context.actor, 'copy') !== null && (
        <div className="clarity-mission-plan-copy">
          <MissionPlanProjectCopy
            actor={context.actor}
            identity={context.identity}
            projectId={context.project.id}
            onActorRevalidated={context.onActorRevalidated}
            onCompanyContextRejected={context.onCompanyContextRejected}
            onWorkspaceAccessRejected={context.onWorkspaceAccessRejected}
            onOpenTask={context.openTask}
          />
        </div>
      )}
      {mayBeEmpty && (
        <div className="clarity-mission-plan-empty">
          <ClarityEmptyState title={copy.text('planEmpty')} />
        </div>
      )}
    </div>
  );
}
