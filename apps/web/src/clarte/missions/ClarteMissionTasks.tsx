import type { ComponentProps } from 'react';
import { ProjectTasks } from '../../project/ProjectTasks';
import { useProjectTaskCopy } from '../../project/task.copy';
import { ClarteCard } from '../components/ClarteCard';
import { ClarteTaskPanelView } from '../tasks/ClarteTaskPanel';
import { ClarteTaskRow } from '../tasks/ClarteTaskRow';
import '../tasks/clarte-tasks.css';
import './mission-work.css';

export function ClarteMissionTasks({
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
    <div className="clarte-mission-work-view">
      <ClarteCard>
        <ProjectTasks
          {...props}
          presentation={{
            visible,
            rows: ({ tasks, disabled, onOpen }) =>
              project && (
                <ul className="clarte-list clarte-mission-task-rows">
                  {tasks.map((task) => (
                    <ClarteTaskRow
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
              <ClarteTaskPanelView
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
      </ClarteCard>
    </div>
  );
}
