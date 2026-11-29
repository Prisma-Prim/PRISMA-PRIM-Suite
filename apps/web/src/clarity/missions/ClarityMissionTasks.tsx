import type { ComponentProps } from 'react';
import { ProjectTasks } from '../../project/ProjectTasks';
import { useProjectTaskCopy } from '../../project/task.copy';
import { ClarityCard } from '../components/ClarityCard';
import { ClarityTaskPanelView } from '../tasks/ClarityTaskPanel';
import { ClarityTaskRow } from '../tasks/ClarityTaskRow';
import '../tasks/clarity-tasks.css';
import './mission-work.css';

export function ClarityMissionTasks({
  project,
  visible,
  ...props
}: ComponentProps<typeof ProjectTasks> &
  Readonly<{
    project:
      { id: string; title: string; clientDisplayName: string } | undefined;
    visible: boolean;
  }>) {
  const copy = useProjectTaskCopy();
  return (
    <div className="clarity-mission-work-view">
      <ClarityCard>
        <ProjectTasks
          {...props}
          presentation={{
            visible,
            rows: ({ tasks, disabled, onOpen }) =>
              project && (
                <ul className="clarity-list clarity-mission-task-rows">
                  {tasks.map((task) => (
                    <ClarityTaskRow
                      key={task.id}
                      task={{ ...task, project }}
                      showAssignee={false}
                      heading={false}
                      disabled={disabled}
                      onSelect={() => onOpen(task.id)}
                    />
                  ))}
                </ul>
              ),
            detail: ({
              owner,
              taskId,
              projectId,
              projectStatus,
              active,
              open,
              onClose,
            }) => (
              <ClarityTaskPanelView
                key={taskId}
                actor={props.actor}
                identity={props.identity}
                owner={owner}
                projectStatus={projectStatus}
                target={{
                  taskId,
                  projectId,
                  projectTitle: project?.id === projectId ? project.title : '',
                  clientDisplayName:
                    project?.id === projectId ? project.clientDisplayName : '',
                  title:
                    owner.visibleTasks.find((task) => task.id === taskId)
                      ?.title ?? copy.title,
                }}
                open={open}
                active={active}
                onClose={onClose}
              />
            ),
          }}
        />
      </ClarityCard>
    </div>
  );
}
