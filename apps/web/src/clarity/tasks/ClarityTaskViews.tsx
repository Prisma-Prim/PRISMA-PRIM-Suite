import { ChevronLeft, ChevronRight, RotateCw } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import type { BrowserIdentity } from '../../access-composition';
import type { ActorContext } from '../../access-types';
import { useRequestLifetime } from '../../api/use-actor-requests';
import {
  assignedTasksAuthority,
  useAssignedTasks,
} from '../../project/MyTasks';
import {
  taskDiscoveryAuthority,
  useTaskDiscovery,
  type TaskDiscoveryKind,
} from '../../project/TaskDiscovery';
import { TeamTaskCriteria } from '../../project/TeamTaskCriteria';
import {
  teamTaskAuthority,
  useTeamTasks,
  type TeamTasksProps,
} from '../../project/TeamTasks';
import { useBlockedTasksCopy } from '../../project/blocked-tasks.copy';
import { useMyTasksCopy } from '../../project/my-tasks-localized.copy';
import { useProjectTaskCopy } from '../../project/task.copy';
import { useTeamTasksCopy } from '../../project/team-tasks.copy';
import { useUnassignedTasksCopy } from '../../project/unassigned-tasks.copy';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { browserDate } from '../today/today-dates';
import {
  ClarityTaskPanel,
  type ClarityTaskPanelTarget,
} from './ClarityTaskPanel';
import {
  ClarityTaskRow,
  type ClarityTaskItem,
  type OpenTaskInProject,
} from './ClarityTaskRow';
import { ClarityTaskGroup } from './ClarityTaskGroup';
import { useClarityTasksCopy } from './clarity-tasks.copy';
import { dueGroup, dueGroups, groupRows } from './task-due';
import './clarity-tasks.css';

/** What every Clarity Tasks view receives from App, with the same gates and keys as the current one. */
export type ClarityTaskViewProps = Readonly<{
  actor: ActorContext;
  identity: BrowserIdentity;
  onOpenTask?: OpenTaskInProject;
  onActivityRecorded?: () => void | Promise<void>;
}>;

/**
 * The side panel a view opens on one of its Tasks. The view keeps which
 * Task is open; the panel owns its reads and commands.
 */
function useTaskPanel(
  props: ClarityTaskViewProps,
  onTasksChanged: () => void,
  openInProject: OpenTaskInProject | undefined = props.onOpenTask,
) {
  const [target, setTarget] = useState<ClarityTaskPanelTarget | null>(null);
  return {
    select: (task: ClarityTaskItem) =>
      setTarget({
        projectId: task.projectId,
        taskId: task.id,
        title: task.title,
        projectTitle: task.project.title,
        clientDisplayName: task.project.clientDisplayName,
      }),
    panel: target && (
      <ClarityTaskPanel
        actor={props.actor}
        identity={props.identity}
        target={target}
        onClose={() => setTarget(null)}
        onOpenTask={openInProject}
        onActivityRecorded={props.onActivityRecorded}
        onTasksChanged={onTasksChanged}
      />
    ),
  };
}

function TaskList({
  label,
  tasks,
  showAssignee,
  onSelect,
  onOpenInProject,
}: Readonly<{
  label: string;
  tasks: readonly ClarityTaskItem[];
  showAssignee: boolean;
  onSelect: (task: ClarityTaskItem) => void;
  onOpenInProject?: (task: ClarityTaskItem) => void;
}>) {
  return (
    <ol className="clarity-task-list" aria-label={label}>
      {tasks.map((task) => (
        <ClarityTaskRow
          key={task.id}
          task={task}
          showAssignee={showAssignee}
          onSelect={onSelect}
          onOpenInProject={onOpenInProject}
        />
      ))}
    </ol>
  );
}

/**
 * A view's actions. The frame states the view's description above; the
 * current interface's notes, which send the reader to the Project to act,
 * do not apply where the side panel acts.
 */
function Toolbar({
  inline = false,
  children,
}: Readonly<{ inline?: boolean; children: ReactNode }>) {
  // An inline toolbar shares the row of the first group heading below it.
  return (
    <div
      className={
        inline
          ? 'clarity-tasks-toolbar clarity-tasks-toolbar--inline'
          : 'clarity-tasks-toolbar'
      }
    >
      <div className="clarity-tasks-toolbar-actions">{children}</div>
    </div>
  );
}

/**
 * Tasks › My Tasks (#1542): the actor's open Tasks in due-date order,
 * grouped by due date. A Task opens in its side panel or in its Project.
 */
export function ClarityMyTasks(props: ClarityTaskViewProps) {
  return <MyTasksView key={assignedTasksAuthority(props.actor)} {...props} />;
}

function MyTasksView(props: ClarityTaskViewProps) {
  const copy = useMyTasksCopy();
  const text = useClarityTasksCopy();
  const { load, read } = useAssignedTasks(props);
  const panel = useTaskPanel(props, read);
  const today = browserDate();
  const groups =
    load.kind === 'ready'
      ? groupRows(
          load.tasks,
          (task) => dueGroup(task.dueDate, today),
          dueGroups,
        )
      : [];
  return (
    <section
      id="my-tasks"
      tabIndex={-1}
      className="clarity-tasks"
      aria-label={copy.title}
    >
      <Toolbar inline={groups.length > 0}>
        <ClarityButton onClick={read}>
          <RotateCw aria-hidden="true" />
          {copy.refresh}
        </ClarityButton>
      </Toolbar>
      {load.kind === 'loading' && <ClarityLoadingState label={copy.loading} />}
      {load.kind === 'denied' && <ClarityErrorState title={copy.denied} />}
      {load.kind === 'error' && (
        <ClarityErrorState
          title={copy.error}
          action={<ClarityButton onClick={read}>{copy.retry}</ClarityButton>}
        />
      )}
      {load.kind === 'ready' && load.tasks.length === 0 && (
        <ClarityCard>
          <ClarityEmptyState title={copy.empty} />
        </ClarityCard>
      )}
      {groups.map(({ key, rows }) => (
        <ClarityTaskGroup
          key={key}
          heading={text(key)}
          count={rows.length}
          late={key === 'pastDueGroup'}
        >
          <TaskList
            label={`${copy.listLabel} · ${text(key)}`}
            tasks={rows}
            showAssignee={false}
            onSelect={panel.select}
            onOpenInProject={
              props.onOpenTask &&
              ((task) =>
                props.onOpenTask?.({
                  projectId: task.projectId,
                  taskId: task.id,
                }))
            }
          />
        </ClarityTaskGroup>
      ))}
      {panel.panel}
    </section>
  );
}

/** Tasks › Unassigned Tasks (#1542): open Tasks without a responsible member. */
export function ClarityUnassignedTasks(props: ClarityTaskViewProps) {
  return (
    <DiscoveryView
      key={taskDiscoveryAuthority('unassigned', props.actor)}
      {...props}
      kind="unassigned"
    />
  );
}

/** Tasks › Blocked Tasks (#1542): blocked Tasks with their reason, owner and due date. */
export function ClarityBlockedTasks(props: ClarityTaskViewProps) {
  return (
    <DiscoveryView
      key={taskDiscoveryAuthority('blocked', props.actor)}
      {...props}
      kind="blocked"
    />
  );
}

function DiscoveryView(
  props: ClarityTaskViewProps & { kind: TaskDiscoveryKind },
) {
  const unassignedMessage = useUnassignedTasksCopy();
  const blockedMessage = useBlockedTasksCopy();
  const message = props.kind === 'blocked' ? blockedMessage : unassignedMessage;
  const { load, offset, read } = useTaskDiscovery(props);
  const panel = useTaskPanel(props, () => read(offset));
  return (
    <section
      id={`${props.kind}-tasks`}
      tabIndex={-1}
      className="clarity-tasks"
      aria-label={message('title')}
    >
      <Toolbar>
        <ClarityButton onClick={() => read(0)}>
          <RotateCw aria-hidden="true" />
          {message('refresh')}
        </ClarityButton>
      </Toolbar>
      {load.kind === 'loading' && (
        <ClarityLoadingState label={message('loading')} />
      )}
      {load.kind === 'denied' && (
        <ClarityErrorState title={message('denied')} />
      )}
      {(load.kind === 'error' || load.kind === 'malformed') && (
        <ClarityErrorState
          title={message(load.kind)}
          action={
            <ClarityButton onClick={() => read(offset)}>
              {message('retry')}
            </ClarityButton>
          }
        />
      )}
      {load.kind === 'ready' &&
        (load.page.tasks.length === 0 ? (
          <ClarityCard>
            <div role="status">
              <ClarityEmptyState
                title={message(offset === 0 ? 'empty' : 'outOfRange')}
              />
            </div>
          </ClarityCard>
        ) : (
          <div className="clarity-card clarity-task-card">
            <TaskList
              label={message('list')}
              tasks={load.page.tasks}
              showAssignee={props.kind === 'blocked'}
              onSelect={panel.select}
              onOpenInProject={
                props.onOpenTask &&
                ((task) =>
                  props.onOpenTask?.({
                    projectId: task.projectId,
                    taskId: task.id,
                  }))
              }
            />
          </div>
        ))}
      <Pagination
        previous={message('previous')}
        next={message('next')}
        previousDisabled={
          offset === 0 || load.kind === 'loading' || load.kind === 'denied'
        }
        nextDisabled={
          load.kind !== 'ready' ||
          !load.page.hasNextPage ||
          offset > Number.MAX_SAFE_INTEGER - 25
        }
        onPrevious={() => read(Math.max(0, offset - 25))}
        onNext={() => read(offset + 25)}
      />
      {panel.panel}
    </section>
  );
}

function Pagination({
  previous,
  next,
  previousDisabled,
  nextDisabled,
  onPrevious,
  onNext,
}: Readonly<{
  previous: string;
  next: string;
  previousDisabled: boolean;
  nextDisabled: boolean;
  onPrevious: () => void;
  onNext: () => void;
}>) {
  return (
    <div className="clarity-tasks-pagination">
      <ClarityButton
        size="small"
        disabled={previousDisabled}
        onClick={onPrevious}
      >
        <ChevronLeft aria-hidden="true" />
        {previous}
      </ClarityButton>
      <ClarityButton size="small" disabled={nextDisabled} onClick={onNext}>
        {next}
        <ChevronRight aria-hidden="true" />
      </ClarityButton>
    </div>
  );
}

/** The group key of Team Tasks without a responsible member; members are keyed by their UUID. */
const unassignedKey = 'unassigned';

type ClarityTeamTasksProps = ClarityTaskViewProps &
  Pick<
    TeamTasksProps,
    | 'onActorRevalidated'
    | 'onCompanyContextRejected'
    | 'onWorkspaceAccessRejected'
  >;

/**
 * Tasks › Team Tasks (#1542): the Company's accessible Tasks under the
 * existing criteria (state, responsibility, name, due dates), 25 per page.
 */
export function ClarityTeamTasks(props: ClarityTeamTasksProps) {
  const owner = useRequestLifetime(
    props.identity,
    teamTaskAuthority(props.actor),
  );
  return <TeamTasksView key={owner} {...props} />;
}

function TeamTasksView(props: ClarityTeamTasksProps) {
  const copy = useTeamTasksCopy();
  const native = useProjectTaskCopy();
  const text = useClarityTasksCopy();
  const { load, applied, busy, read, openTask } = useTeamTasks(props);
  const filters = applied.filters;
  const panel = useTaskPanel(
    props,
    () => read(filters, applied.offset),
    props.onOpenTask && openTask,
  );
  // On phone the criteria fold under their card so the Tasks come first;
  // they stay mounted, keeping their drafts, and the applied line stays.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const criteriaId = useId();
  // The page's rows grouped by responsible member, each group in the
  // server's due-date order; Unassigned comes last.
  const groups =
    load.kind === 'ready'
      ? groupRows(
          load.page.tasks,
          (task) => task.assignee?.workspaceMembershipId ?? unassignedKey,
        ).sort(
          (left, right) =>
            Number(left.key === unassignedKey) -
            Number(right.key === unassignedKey),
        )
      : [];
  return (
    <section
      id="team-tasks"
      tabIndex={-1}
      className="clarity-tasks"
      aria-label={copy('title')}
    >
      <Toolbar>
        <ClarityButton disabled={busy} onClick={() => read(filters, 0)}>
          <RotateCw aria-hidden="true" />
          {copy('refresh')}
        </ClarityButton>
      </Toolbar>
      <ClarityCard
        title={text('filtersHeading')}
        actions={
          <ClarityButton
            size="small"
            className="clarity-task-filters-toggle"
            aria-expanded={filtersOpen}
            aria-controls={criteriaId}
            onClick={() => setFiltersOpen(!filtersOpen)}
          >
            {text(filtersOpen ? 'hideFilters' : 'showFilters')}
          </ClarityButton>
        }
      >
        <div
          id={criteriaId}
          className="clarity-task-criteria"
          data-open={filtersOpen}
        >
          <TeamTaskCriteria pending={busy} onApply={(next) => read(next, 0)} />
        </div>
        <p className="clarity-task-applied" aria-label={copy('applied')}>
          <strong>{copy('applied')}: </strong>
          {filters.state === 'open' || filters.state === 'all'
            ? copy(filters.state)
            : native.states[filters.state]}{' '}
          · {copy(filters.responsibility)}
          {filters.assigneeName !== null && <> · {filters.assigneeName}</>}
          {filters.dueFrom !== null && (
            <>
              {' '}
              · {copy('dueFrom')}: {filters.dueFrom}
            </>
          )}
          {filters.dueThrough !== null && (
            <>
              {' '}
              · {copy('dueThrough')}: {filters.dueThrough}
            </>
          )}
        </p>
      </ClarityCard>
      {load.kind === 'loading' && (
        <ClarityLoadingState label={copy('loading')} />
      )}
      {load.kind === 'denied' && <ClarityErrorState title={copy('denied')} />}
      {(load.kind === 'error' || load.kind === 'malformed') && (
        <ClarityErrorState
          title={copy(load.kind)}
          action={
            <ClarityButton onClick={() => read(filters, applied.offset)}>
              {copy('retry')}
            </ClarityButton>
          }
        />
      )}
      {load.kind === 'ready' &&
        (load.page.tasks.length === 0 ? (
          <ClarityCard>
            <div role="status">
              <ClarityEmptyState
                title={copy(applied.offset === 0 ? 'empty' : 'outOfRange')}
              />
            </div>
          </ClarityCard>
        ) : (
          groups.map(({ key, rows }) => {
            const heading =
              rows[0]?.assignee?.displayLabel ?? native.unassigned;
            return (
              <ClarityTaskGroup key={key} heading={heading} count={rows.length}>
                <TaskList
                  label={`${copy('list')} · ${heading}`}
                  tasks={rows}
                  showAssignee={false}
                  onSelect={panel.select}
                  onOpenInProject={
                    props.onOpenTask &&
                    ((task) =>
                      openTask({ projectId: task.projectId, taskId: task.id }))
                  }
                />
              </ClarityTaskGroup>
            );
          })
        ))}
      <Pagination
        previous={copy('previous')}
        next={copy('next')}
        previousDisabled={busy || applied.offset === 0}
        nextDisabled={
          load.kind !== 'ready' ||
          !load.page.hasNextPage ||
          applied.offset > Number.MAX_SAFE_INTEGER - 25
        }
        onPrevious={() => read(filters, Math.max(0, applied.offset - 25))}
        onNext={() => read(filters, applied.offset + 25)}
      />
      {panel.panel}
    </section>
  );
}
