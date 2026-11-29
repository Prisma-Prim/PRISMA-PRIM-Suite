import { Building2, Plus, RotateCw } from 'lucide-react';
import { useState } from 'react';
import { InternalTaskDetail } from '../../internal-task/InternalTaskDetail';
import { TaskEditor } from '../../internal-task/InternalTaskEditor';
import {
  internalTaskFilters,
  useInternalTaskWorkspace,
  type InternalTaskProps,
  type InternalTaskWorkspaceOwner,
} from '../../internal-task/InternalTaskWorkspace';
import { useInternalTaskCopy } from '../../internal-task/internal-task.copy';
import type { Task } from '../../internal-task/internal-task-response';
import { Select } from '../../presentation/Select';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityField } from '../components/ClarityField';
import { ClaritySidePanel } from '../components/ClaritySidePanel';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import {
  ClarityDueDate,
  ClarityTaskMark,
  clarityTaskStateTone,
} from './ClarityTaskRow';
import { ClarityTaskGroup } from './ClarityTaskGroup';
import { useClarityTasksCopy } from './clarity-tasks.copy';
import { dueGroup, dueGroups, groupRows } from './task-due';
import { browserDate } from '../today/today-dates';
import './clarity-tasks.css';

/**
 * Tasks › Internal Tasks (#1542): the Company's work without a Project or
 * Client, filtered by state; one side panel creates an internal Task and
 * one shows a Task with its edit, state change and history. The internal
 * Task owner keeps every read, command, exact retry and access recovery.
 */
export function ClarityInternalTasks(props: InternalTaskProps) {
  const copy = useInternalTaskCopy();
  const text = useClarityTasksCopy();
  const owner = useInternalTaskWorkspace(props);
  const [creating, setCreating] = useState(false);
  const [panelTaskId, setPanelTaskId] = useState<string | null>(null);
  // Closing the creation panel would drop a pending command or its exact retry.
  const [createHeld, setCreateHeld] = useState(false);
  if (owner.denied)
    return (
      <section
        id="internal-tasks"
        tabIndex={-1}
        className="clarity-tasks"
        aria-label={copy('title')}
      >
        <ClarityErrorState title={copy('denied')} />
      </section>
    );
  const { page, pageState } = owner;
  // Loaded rows grouped by due date beside the browser's own day; each
  // group keeps the server's order and later pages join their groups.
  const today = browserDate();
  return (
    <section
      id="internal-tasks"
      tabIndex={-1}
      className="clarity-tasks"
      aria-label={copy('title')}
    >
      <div className="clarity-tasks-toolbar">
        <div className="clarity-tasks-toolbar-actions">
          <ClarityField label={copy('status')}>
            {(control) => (
              <Select
                id={control.id}
                value={owner.filter}
                options={internalTaskFilters.map((value) => ({
                  value,
                  label: copy(value),
                }))}
                onValueChange={owner.chooseFilter}
              />
            )}
          </ClarityField>
          <ClarityButton
            disabled={pageState === 'loading'}
            onClick={() => void owner.loadPage()}
          >
            <RotateCw aria-hidden="true" />
            {copy('reload')}
          </ClarityButton>
          <ClarityButton variant="primary" onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" />
            {copy('create')}
          </ClarityButton>
        </div>
      </div>
      {pageState === 'loading' && (
        <ClarityLoadingState label={copy('loading')} />
      )}
      {pageState !== 'ready' && pageState !== 'loading' && (
        <ClarityErrorState title={copy(pageState)} />
      )}
      {pageState === 'ready' && page.tasks.length === 0 && (
        <div className="clarity-card">
          <ClarityEmptyState title={copy('empty')} />
        </div>
      )}
      {groupRows(
        page.tasks,
        (task) => dueGroup(task.dueDate, today),
        dueGroups,
      ).map(({ key, rows }) => (
        <ClarityTaskGroup
          key={key}
          heading={text(key)}
          count={rows.length}
          late={key === 'pastDueGroup'}
        >
          <ol
            className="clarity-task-list"
            aria-label={`${copy('title')} · ${text(key)}`}
          >
            {rows.map((task) => (
              <InternalTaskRow
                key={task.id}
                task={task}
                onOpen={(opener) => {
                  setPanelTaskId(task.id);
                  owner.openTask(task.id, opener);
                }}
              />
            ))}
          </ol>
        </ClarityTaskGroup>
      ))}
      {page.nextBeforeTaskId && (
        <div className="clarity-tasks-pagination">
          <ClarityButton
            size="small"
            disabled={pageState === 'loading'}
            onClick={() =>
              void owner.loadPage(
                owner.filter,
                page.nextBeforeTaskId ?? undefined,
              )
            }
          >
            {copy('more')}
          </ClarityButton>
        </div>
      )}
      {creating && (
        <ClaritySidePanel
          title={copy('create')}
          description={copy('help')}
          icon={<Building2 />}
          dismissible={!createHeld}
          onClose={() => setCreating(false)}
        >
          <div className="clarity-task-panel clarity-internal-task-panel">
            <Assignees owner={owner} />
            <TaskEditor
              identity={props.identity}
              scope={owner.scope}
              members={owner.members}
              request={owner.request}
              capture={owner.capture}
              captureRecovery={owner.captureRecovery}
              onConfirmed={owner.created}
              onProtectionChange={setCreateHeld}
            />
          </div>
        </ClaritySidePanel>
      )}
      {/* Keep the same detail owners as the inline view. Only the open panel
          is visible, so another selection cannot discard a Task's editor. */}
      {owner.visited.map((taskId) => (
        <InternalTaskPanel
          key={taskId}
          taskId={taskId}
          selection={
            panelTaskId === taskId && owner.selected?.id === taskId
              ? owner.selected
              : undefined
          }
          owner={owner}
          identity={props.identity}
          onClose={() => setPanelTaskId(null)}
        />
      ))}
    </section>
  );
}

function InternalTaskPanel({
  taskId,
  selection,
  owner,
  identity,
  onClose,
}: Readonly<{
  taskId: string;
  selection: InternalTaskWorkspaceOwner['selected'];
  owner: InternalTaskWorkspaceOwner;
  identity: InternalTaskProps['identity'];
  onClose: () => void;
}>) {
  const copy = useInternalTaskCopy();
  const [held, setHeld] = useState(false);
  const open = selection !== undefined;
  const task = open
    ? owner.page.tasks.find((item) => item.id === taskId)
    : undefined;
  return (
    <ClaritySidePanel
      open={open}
      title={task?.title ?? copy('title')}
      description={copy('help')}
      icon={<Building2 />}
      dismissible={!held}
      onClose={onClose}
    >
      <div className="clarity-task-panel clarity-internal-task-panel">
        {open && <Assignees owner={owner} />}
        <InternalTaskDetail
          taskId={taskId}
          selected={open}
          selection={selection?.generation ?? 0}
          focusFrom={selection?.focusFrom}
          identity={identity}
          scope={owner.scope}
          members={owner.members}
          request={owner.request}
          capture={owner.capture}
          captureRecovery={owner.captureRecovery}
          onChanged={owner.loadPage}
          onProtectionChange={setHeld}
        />
      </div>
    </ClaritySidePanel>
  );
}

function InternalTaskRow({
  task,
  onOpen,
}: Readonly<{ task: Task; onOpen: (opener: HTMLElement) => void }>) {
  const copy = useInternalTaskCopy();
  return (
    <li className="clarity-task-row" data-state={task.status}>
      <ClarityTaskMark state={task.status} />
      <div className="clarity-task-main">
        <h3 className="clarity-task-title">
          <button
            type="button"
            onClick={(event) => onOpen(event.currentTarget)}
          >
            {task.title}
          </button>
        </h3>
        <p className="clarity-task-meta">
          <span>{task.assignee?.displayLabel ?? copy('unassigned')}</span>
          {task.priority !== 'normal' && (
            <span className="clarity-task-priority">{copy(task.priority)}</span>
          )}
        </p>
        {task.reason && (
          <p className="clarity-task-reason">
            {copy('reason')}: {task.reason.text}
          </p>
        )}
      </div>
      <div className="clarity-task-side">
        <dl className="clarity-task-facts">
          <div>
            <dt>{copy('date')}</dt>
            <dd>
              <ClarityDueDate value={task.dueDate} />
            </dd>
          </div>
          <div>
            <dt>{copy('status')}</dt>
            <dd>
              <ClarityBadge tone={clarityTaskStateTone[task.status]}>
                {copy(task.status)}
              </ClarityBadge>
            </dd>
          </div>
        </dl>
      </div>
    </li>
  );
}

/** The eligible assignees the editor offers, with their read state and paging. */
function Assignees({ owner }: Readonly<{ owner: InternalTaskWorkspaceOwner }>) {
  const copy = useInternalTaskCopy();
  const text = useClarityTasksCopy();
  const { memberState, members, nextMember } = owner;
  const notice =
    memberState === 'ready'
      ? members.length
        ? null
        : copy('noMembers')
      : copy(memberState);
  return (
    <div
      className="clarity-internal-assignees"
      aria-label={text('assigneesHeading')}
      role="group"
    >
      {notice && (
        <p
          role={
            memberState === 'loading' || memberState === 'ready'
              ? 'status'
              : 'alert'
          }
        >
          {notice}
        </p>
      )}
      <div className="clarity-task-actions">
        {nextMember && (
          <ClarityButton
            size="small"
            disabled={memberState === 'loading'}
            onClick={() => void owner.loadMembers(nextMember)}
          >
            {copy('more')} · {copy('assignee')}
          </ClarityButton>
        )}
        {memberState !== 'loading' && (
          <ClarityButton
            size="small"
            variant="quiet"
            onClick={() => void owner.loadMembers()}
          >
            {copy('reload')} · {copy('assignee')}
          </ClarityButton>
        )}
      </div>
    </div>
  );
}
