import { ArrowUpRight, ListChecks, Plus, RotateCw } from 'lucide-react';
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { BrowserIdentity } from '../../access-composition';
import type { ActorContext } from '../../access-types';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { TaskPlanning } from '../../project/TaskPlanning';
import {
  TaskCalendarDate,
  TaskDeclarationFacts,
  TaskFieldsForm,
  TaskHistory,
  TaskReasonForm,
  formatTime,
} from '../../project/TaskPresentation';
import { TaskResults } from '../../project/TaskResults';
import type { ProjectStatus } from '../../project/project-lifecycle-response';
import { useProjectTaskCopy } from '../../project/task.copy';
import { isOpenTaskState, taskMoves } from '../../project/task-response';
import {
  projectTaskOwnerAuthority,
  useProjectTaskOwner,
  type ProjectTaskOwner,
} from '../../project/use-project-task-owner';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClaritySidePanel } from '../components/ClaritySidePanel';
import {
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { clarityTaskStateTone, type OpenTaskInProject } from './ClarityTaskRow';
import { useClarityTasksCopy } from './clarity-tasks.copy';

/** The Task a view row opened, with the labels its read returned. */
export type ClarityTaskPanelTarget = Readonly<{
  projectId: string;
  taskId: string;
  title: string;
  projectTitle: string;
  clientDisplayName: string;
}>;

type Props = Readonly<{
  actor: ActorContext;
  identity: BrowserIdentity;
  target: ClarityTaskPanelTarget;
  onClose: () => void;
  onOpenTask?: OpenTaskInProject;
  /** After a confirmed Task command or grouped planning. */
  onActivityRecorded?: () => void | Promise<void>;
  /** After any change the view's list should show again. */
  onTasksChanged: () => void;
}>;

/**
 * The side panel of one Task (#1542). It mounts the Project's Task owner the
 * current interface uses in the Project, opened on this Task: the same
 * reads, drafts, commands, exact retries, access recovery, results and
 * grouped planning. Any authority change remounts it.
 */
export function ClarityTaskPanel(props: Props) {
  return (
    <TaskPanelOwner
      key={JSON.stringify([
        projectTaskOwnerAuthority(props.actor),
        props.target.projectId,
        props.target.taskId,
      ])}
      {...props}
    />
  );
}

function TaskPanelOwner({
  actor,
  identity,
  target,
  onClose,
  onOpenTask,
  onActivityRecorded,
  onTasksChanged,
}: Props) {
  // One requested open per mounted panel; the owner consumes it once.
  const [requestedTask] = useState({ taskId: target.taskId, requestId: 1 });
  const owner = useProjectTaskOwner({
    active: true,
    actor,
    identity,
    projectId: target.projectId,
    projectStatus: null,
    requestedTask,
    onActivityRecorded: async () => {
      onTasksChanged();
      await onActivityRecorded?.();
    },
  });
  return (
    <ClarityTaskPanelView
      actor={actor}
      identity={identity}
      target={target}
      owner={owner}
      onClose={onClose}
      onOpenTask={onOpenTask}
      onActivityRecorded={onActivityRecorded}
      onTasksChanged={onTasksChanged}
    />
  );
}

/** The mission space can present its existing Project Task owner in the same panel. */
export function ClarityTaskPanelView({
  actor,
  identity,
  target,
  owner,
  onClose,
  onOpenTask,
  onActivityRecorded,
  onTasksChanged,
  projectStatus = null,
  open = true,
  active = true,
}: Omit<Props, 'onTasksChanged'> & {
  owner: ProjectTaskOwner;
  projectStatus?: ProjectStatus | null;
  open?: boolean;
  active?: boolean;
  /** The standalone Task views also show the Project commands in the panel. */
  onTasksChanged?: () => void;
}) {
  const copy = useProjectTaskCopy();
  const text = useClarityTasksCopy();
  const [creating, setCreating] = useState(false);
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const [resultHeld, setResultHeld] = useState(false);
  const { current, load, detail, mutation } = owner;
  const showCreate = creating && owner.selected === null;
  const id = useId();
  const [part, setPart] = useState<PanelPart>('task');
  // An open Task shows its parts as tabs, which stay mounted while the Task
  // is read again after a command, as the current interface keeps them; a
  // create form or a refusal shows only its state and the Project part.
  const tabbed =
    !showCreate &&
    owner.selected !== null &&
    load.kind !== 'denied' &&
    detail?.kind !== 'missing';
  const tab = (name: PanelPart) =>
    tabbed ? { selected: part === name, tabId: `${id}-${name}-tab` } : null;
  const title = showCreate
    ? text('newTaskTitle')
    : detail?.kind === 'missing'
      ? copy.title
      : (current?.task.title ?? target.title);
  // The panel owns its commands: it stays open, and keeps the Task it shows,
  // while a Task command, a result command or the grouped planning is
  // pending or uncertain, so each exact retry is kept.
  const settled =
    mutation.kind !== 'pending' &&
    mutation.kind !== 'uncertain' &&
    !owner.planningProtected &&
    !resultHeld;
  return (
    <ClaritySidePanel
      title={title}
      description={`${target.projectTitle} · ${target.clientDisplayName}`}
      icon={<ListChecks />}
      open={open}
      titleRef={owner.taskHeading}
      dismissible={settled}
      onClose={onClose}
    >
      <div className="clarity-task-panel">
        {tabbed && (
          <PartTabs
            id={id}
            label={text('panelParts')}
            part={part}
            onPart={setPart}
            includeProject={onTasksChanged !== undefined}
          />
        )}
        {owner.feedback && (
          <p className="clarity-task-feedback" role="status">
            {copy[owner.feedback]}
          </p>
        )}
        {mutation.kind === 'uncertain' && (
          <ClarityButton onClick={() => void owner.run(mutation.command)}>
            {copy.retry}
          </ClarityButton>
        )}
        {load.kind === 'denied' && <ClarityErrorState title={copy.denied} />}
        {load.kind === 'error' && detail === null && (
          <ClarityErrorState title={copy.error} />
        )}
        {detail?.kind === 'loading' && (
          <ClarityLoadingState label={copy.loading} />
        )}
        {detail?.kind === 'error' && <ClarityErrorState title={copy.error} />}
        {detail?.kind === 'missing' && (
          <ClarityErrorState title={copy.missing} />
        )}
        {showCreate && (
          <CreateTask
            owner={owner}
            onBack={() => {
              setCreating(false);
              void owner.open(returnTo ?? target.taskId);
            }}
          />
        )}
        {tabbed && owner.selected !== null && (
          <>
            <TaskPart
              id={`${id}-task`}
              title={text('taskPart')}
              tab={tab('task')}
            >
              <TaskFacts owner={owner} />
              <TaskCommands owner={owner} />
            </TaskPart>
            <TaskPart
              id={`${id}-result`}
              title={text('resultPart')}
              tab={tab('result')}
            >
              <TaskResults
                active={active}
                actor={actor}
                identity={identity}
                taskId={owner.selected}
                projectId={target.projectId}
                observedProjectStatus={projectStatus}
                observedTaskVersion={current?.task.version}
                onProtectionChange={setResultHeld}
              />
            </TaskPart>
            <TaskPart
              id={`${id}-history`}
              title={text('historyPart')}
              tab={tab('history')}
            >
              {current && <TaskHistory events={current.events} />}
            </TaskPart>
          </>
        )}
        {onTasksChanged && (
          <TaskPart
            id={`${id}-project`}
            title={text('projectPart')}
            tab={tab('project')}
          >
            <p className="clarity-task-project-name">
              {target.projectTitle} · {target.clientDisplayName}
            </p>
            <div className="clarity-task-actions">
              {onOpenTask && (
                <ClarityButton
                  disabled={!settled}
                  onClick={() => {
                    const open = {
                      projectId: target.projectId,
                      taskId: owner.selected ?? target.taskId,
                    };
                    onClose();
                    onOpenTask(open);
                  }}
                >
                  <ArrowUpRight aria-hidden="true" />
                  {text('openInProject')}
                </ClarityButton>
              )}
              {owner.canManage &&
                owner.mutable &&
                load.kind === 'ready' &&
                !showCreate && (
                  <ClarityButton
                    disabled={owner.busy || resultHeld}
                    onClick={() => {
                      setReturnTo(owner.selected);
                      setCreating(true);
                      void owner.open(null);
                    }}
                  >
                    <Plus aria-hidden="true" />
                    {text('newTaskInProject')}
                  </ClarityButton>
                )}
              <ClarityButton
                variant="quiet"
                disabled={owner.busy}
                onClick={() =>
                  void owner.open(owner.selected, { reload: true })
                }
              >
                <RotateCw aria-hidden="true" />
                {owner.selected ? copy.reloadDetail : copy.reload}
              </ClarityButton>
            </div>
            {owner.canManage && load.kind !== 'denied' && (
              <div className="clarity-task-planning">
                <p>{text('planningLead')}</p>
                <TaskPlanning
                  active
                  captureRecovery={owner.captureActiveRecovery}
                  disabled={
                    mutation.kind === 'pending' || mutation.kind === 'uncertain'
                  }
                  projectClosed={owner.projectClosed}
                  taskReads={owner.taskReads}
                  nativeReadOnly={owner.readOnlyRevision === 0}
                  onProtectionChange={owner.setPlanningProtected}
                  onDenied={owner.deny}
                  onReloaded={async (mode) => {
                    onTasksChanged();
                    if (mode !== 'confirmed')
                      await owner.refreshNativeAfterPlanning();
                  }}
                  onConfirmed={async () => {
                    onTasksChanged();
                    await Promise.all([
                      owner.refreshNativeAfterPlanning(),
                      onActivityRecorded?.(),
                    ]);
                  }}
                />
              </div>
            )}
          </TaskPart>
        )}
      </div>
    </ClaritySidePanel>
  );
}

type PanelPart = 'task' | 'result' | 'history' | 'project';
const allParts: readonly PanelPart[] = ['task', 'result', 'history', 'project'];
const partLabel = {
  task: 'taskPart',
  result: 'resultPart',
  history: 'historyPart',
  project: 'projectPart',
} as const satisfies Record<PanelPart, string>;

/** The parts of an open Task as tabs; arrow keys, Home and End move between them. */
function PartTabs({
  id,
  label,
  part,
  onPart,
  includeProject,
}: Readonly<{
  id: string;
  label: string;
  part: PanelPart;
  onPart: (part: PanelPart) => void;
  includeProject: boolean;
}>) {
  const text = useClarityTasksCopy();
  const panelParts = includeProject
    ? allParts
    : allParts.filter((name) => name !== 'project');
  function move(event: KeyboardEvent<HTMLDivElement>) {
    const index = panelParts.indexOf(part);
    const next =
      event.key === 'ArrowRight'
        ? panelParts[(index + 1) % panelParts.length]
        : event.key === 'ArrowLeft'
          ? panelParts[(index + panelParts.length - 1) % panelParts.length]
          : event.key === 'Home'
            ? panelParts[0]
            : event.key === 'End'
              ? panelParts[panelParts.length - 1]
              : undefined;
    if (!next) return;
    event.preventDefault();
    onPart(next);
    document.getElementById(`${id}-${next}-tab`)?.focus();
  }
  return (
    <div
      className="clarity-task-parts"
      role="tablist"
      aria-label={label}
      onKeyDown={move}
    >
      {panelParts.map((name) => (
        <button
          key={name}
          type="button"
          role="tab"
          id={`${id}-${name}-tab`}
          aria-selected={part === name}
          aria-controls={`${id}-${name}`}
          tabIndex={part === name ? 0 : -1}
          onClick={() => onPart(name)}
        >
          {text(partLabel[name])}
        </button>
      ))}
    </div>
  );
}

/**
 * One part of the panel: a tab panel of an open Task, or a titled section
 * beside a create form, a refusal or a failed read.
 */
function TaskPart({
  id,
  title,
  tab,
  children,
}: Readonly<{
  id: string;
  title: string;
  tab: { selected: boolean; tabId: string } | null;
  children: ReactNode;
}>) {
  const headingId = `${id}-title`;
  // One structure in both modes, so a part's owners stay mounted when the
  // tabs appear or step aside.
  return (
    <section
      id={id}
      className="clarity-task-part"
      role={tab ? 'tabpanel' : undefined}
      aria-labelledby={tab ? tab.tabId : headingId}
      hidden={tab ? !tab.selected : undefined}
    >
      <h3
        id={headingId}
        className={tab ? 'clarity-visually-hidden' : undefined}
      >
        {title}
      </h3>
      {children}
    </section>
  );
}

function TaskFacts({ owner }: Readonly<{ owner: ProjectTaskOwner }>) {
  const copy = useProjectTaskCopy();
  const { locale } = useInterfaceLocale();
  const current = owner.current;
  if (!current) return null;
  const { task } = current;
  return (
    <>
      <dl className="clarity-task-panel-facts">
        <div>
          <dt>{copy.assignee}</dt>
          <dd>{task.assignee?.displayLabel ?? copy.unassigned}</dd>
        </div>
        <div>
          <dt>{copy.dueDate}</dt>
          <dd>
            <TaskCalendarDate value={task.dueDate} />
          </dd>
        </div>
        <div>
          <dt>{copy.status}</dt>
          <dd>
            <ClarityBadge tone={clarityTaskStateTone[task.status]}>
              {copy.states[task.status]}
            </ClarityBadge>
          </dd>
        </div>
        <div>
          <dt>{copy.priority}</dt>
          <dd>{copy.priorities[task.priority]}</dd>
        </div>
        <div>
          <dt>{copy.createdBy}</dt>
          <dd>{task.createdBy.displayName}</dd>
        </div>
      </dl>
      <InstructionsCard text={task.description ?? copy.noDescription} />
      {task.status === 'done' && (
        <p>
          {copy.completion} {task.completion.actor.displayName} {copy.at}{' '}
          <time dateTime={task.completion.occurredAt}>
            {formatTime(task.completion.occurredAt, locale)}
          </time>
        </p>
      )}
      {task.status === 'blocked' && (
        <div className="clarity-task-declaration">
          <TaskDeclarationFacts kind="blocked" declaration={task.blockage} />
        </div>
      )}
      {task.status === 'cancelled' && (
        <div className="clarity-task-declaration">
          <TaskDeclarationFacts
            kind="cancelled"
            declaration={task.cancellation}
          />
        </div>
      )}
      {!owner.mutable && (
        <p className="clarity-task-notice">
          {owner.projectClosed ? copy.closedReadOnly : copy.immutable}
        </p>
      )}
    </>
  );
}

/** The Task's recorded instructions, in their own card. */
function InstructionsCard({ text }: Readonly<{ text: string }>) {
  const copy = useProjectTaskCopy();
  const headingId = useId();
  return (
    <section
      className="clarity-task-instructions-card"
      aria-labelledby={headingId}
    >
      <h4 id={headingId}>{copy.description}</h4>
      <p className="clarity-task-instructions">{text}</p>
    </section>
  );
}

/** State moves, the required reason, and the edit form of an open Task. */
function TaskCommands({ owner }: Readonly<{ owner: ProjectTaskOwner }>) {
  const copy = useProjectTaskCopy();
  const text = useClarityTasksCopy();
  const [editing, setEditing] = useState(false);
  const current = owner.current;
  if (!current || !owner.canManage || !owner.mutable) return null;
  const { task } = current;
  return (
    <>
      {owner.reasonDraft ? (
        <div className="clarity-task-form">
          <TaskReasonForm
            draft={owner.reasonDraft}
            onChange={(next) =>
              owner.setReasonDraft((previous) =>
                previous ? { ...previous, ...next } : null,
              )
            }
            onSubmit={owner.declare}
            onDismiss={() => owner.setReasonDraft(null)}
          />
        </div>
      ) : (
        <div
          className="clarity-task-actions"
          role="group"
          aria-label={copy.actions}
        >
          {taskMoves(task.status).map((move) => (
            <ClarityButton
              key={move}
              variant={move === 'done' ? 'primary' : 'secondary'}
              size="small"
              disabled={
                owner.mutation.kind !== 'idle' || owner.planningProtected
              }
              onClick={() => owner.choose(task, move)}
            >
              {copy.moves[move]}
            </ClarityButton>
          ))}
        </div>
      )}
      {isOpenTaskState(task.status) && (
        <>
          <ClarityButton
            variant="quiet"
            size="small"
            aria-expanded={editing}
            onClick={() => setEditing(!editing)}
          >
            {editing ? text('closeEdit') : text('editTask')}
          </ClarityButton>
          {editing && (
            <div className="clarity-task-form">
              <TaskFieldsForm
                draft={owner.draft}
                descriptionInvalid={owner.feedback === 'descriptionValidation'}
                members={owner.members}
                current={task}
                disabled={!owner.editable}
                editing
                onChange={owner.updateDraft}
                onSubmit={owner.save}
              />
            </div>
          )}
        </>
      )}
    </>
  );
}

function CreateTask({
  owner,
  onBack,
}: Readonly<{ owner: ProjectTaskOwner; onBack: () => void }>) {
  const text = useClarityTasksCopy();
  return (
    <section className="clarity-task-part" aria-label={text('newTaskTitle')}>
      {owner.canManage && owner.mutable && (
        <div className="clarity-task-form">
          <TaskFieldsForm
            draft={owner.draft}
            descriptionInvalid={owner.feedback === 'descriptionValidation'}
            members={owner.members}
            current={null}
            disabled={!owner.editable}
            editing={false}
            onChange={owner.updateDraft}
            onSubmit={owner.save}
          />
        </div>
      )}
      <ClarityButton
        variant="quiet"
        size="small"
        disabled={owner.busy}
        onClick={onBack}
      >
        {text('backToTask')}
      </ClarityButton>
    </section>
  );
}
