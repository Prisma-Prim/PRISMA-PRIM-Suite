import type { AssignmentBundle } from '../access/assignment-bundles';
import { changeCompanyRight, navigateIn } from './task-views-interface';
import { renderInInterface } from './app-interface';
import type { InterfacePreference } from '../clarity/interface-preference';
import { StrictMode } from 'react';
import { App } from '../App';
import {
  deterministicBrowserIdentity,
  type BrowserIdentity,
} from '../access-composition';
import { InterfaceLocaleSelect } from '../localization/InterfaceLocaleSelect';
import {
  screen,
  fireEvent,
  within,
  waitFor,
} from './render-with-interface-locale';
import { changeValue } from './select-option';
import {
  installParentServer,
  companyId,
} from './mission-applicability-app-fixture';
import {
  nextActionActor,
  nextActionPath,
  emptyNextAction,
} from './project-next-action-app';
import {
  withCompanyGrants,
  withoutCompanyGrants,
} from '../access/company-grants.test-fixture';
import { isCompanyGrants } from '../access/company-grants';
export const internalTaskId = '80000000-0000-4000-8000-000000001006';
export const internalTaskActor = {
  ...nextActionActor,
  activeCompany: {
    ...nextActionActor.activeCompany,
    grants: withCompanyGrants(nextActionActor.activeCompany.grants, {
      bundle: 'company_internal_task_manager',
      version: 'v1',
      assignmentId: '90000000-0000-4000-8000-000000001006',
    }),
  },
};
export function internalSnapshot(title = 'Internal inventory DEMO') {
  return {
    format: 'company-internal-task-v1',
    id: internalTaskId,
    workspaceId: internalTaskActor.workspaceId,
    companyId,
    version: 1,
    title,
    description: null,
    assignee: null,
    dueDate: null,
    priority: 'normal',
    status: 'todo',
    createdByMembershipId: internalTaskActor.workspaceMembershipId,
    createdAt: '2026-10-31T12:00:00.000Z',
    updatedAt: '2026-10-31T12:00:00.000Z',
    completion: null,
    reason: null,
  };
}
export function internalReceipt(title = 'Internal inventory DEMO') {
  const task = internalSnapshot(title);
  return {
    format: 'company-internal-task-command-v1',
    task,
    changed: true,
    history: {
      format: 'company-internal-task-history-v1',
      workspaceId: task.workspaceId,
      companyId,
      taskId: task.id,
      version: 1,
      kind: 'CREATE',
      actorMembershipId: task.createdByMembershipId,
      recordedAt: task.createdAt,
      before: null,
      after: task,
    },
  };
}
export function internalDetail(title = 'Internal inventory DEMO') {
  const receipt = internalReceipt(title);
  return {
    format: 'company-internal-task-detail-v1',
    task: receipt.task,
    history: [receipt.history],
    nextBeforeVersion: null,
  };
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected synthetic actor.');
  return Object.fromEntries(Object.entries(value));
}
export function installInternalTaskApp(
  override: Parameters<typeof installParentServer>[1] = async () => undefined,
  initial: unknown = internalTaskActor,
) {
  let current: unknown = initial,
    next: unknown = {
      ...internalTaskActor,
      displayName: 'Fresh internal Actor DEMO',
      activeCompany: {
        ...internalTaskActor.activeCompany,
        grants: withCompanyGrants(internalTaskActor.activeCompany.grants, {
          bundle: 'company_internal_task_manager',
          version: 'v1',
          assignmentId: '90000000-0000-4000-8000-000000001007',
        }),
      },
    },
    internalGranted = true,
    reviewGranted = false;
  const requests: Array<{
    path: string;
    method: string;
    body: BodyInit | null | undefined;
    key: string | null;
  }> = [];
  installParentServer(
    () => current,
    async (path, init, url) => {
      requests.push({
        path,
        method: init?.method ?? 'GET',
        body: init?.body,
        key: new Headers(init?.headers).get('idempotency-key'),
      });
      const response = await override(path, init, url);
      if (response) return response;
      if (path === nextActionPath) return Response.json(emptyNextAction());
      if (path === '/api/company-context-assignments/administration')
        return Response.json({
          members: [
            {
              workspaceMembershipId: internalTaskActor.workspaceMembershipId,
              displayName: internalTaskActor.displayName,
              email: internalTaskActor.email,
            },
          ],
          companies: [{ id: companyId, displayName: 'Company DEMO' }],
          assignments: [
            ...(internalGranted ? [assignment(true)] : []),
            ...(reviewGranted
              ? [assignment(true, 'Company Mission Result Reviewer')]
              : []),
          ],
        });
      if (path.startsWith('/api/company-internal-task-manager-assignments')) {
        internalGranted = init?.method === 'POST';
        if (internalGranted) current = next;
        else {
          const value = object(current),
            company = object(value.activeCompany);
          current = {
            ...value,
            activeCompany: {
              ...company,
              grants: isCompanyGrants(company.grants)
                ? withoutCompanyGrants(
                    company.grants,
                    'company_internal_task_manager',
                  )
                : company.grants,
            },
          };
        }
        return Response.json(assignment(internalGranted), {
          status: internalGranted ? 201 : 200,
        });
      }
      if (
        path === '/api/company-mission-result-reviewer-assignments' &&
        init?.method === 'POST'
      ) {
        current = next;
        reviewGranted = true;
        return Response.json(
          assignment(true, 'Company Mission Result Reviewer'),
          { status: 201 },
        );
      }
      if (path === '/api/company-internal-tasks/eligible-assignees')
        return Response.json({
          format: 'company-internal-task-assignees-v1',
          members: [],
          nextAfterMembershipId: null,
        });
      if (path === '/api/company-internal-tasks' && init?.method !== 'POST')
        return Response.json({
          format: 'company-internal-task-page-v1',
          tasks: [internalSnapshot()],
          nextBeforeTaskId: null,
        });
      if (path === '/api/company-internal-tasks/' + internalTaskId)
        return Response.json(internalDetail());
      return undefined;
    },
  );
  function assignment(
    active: boolean,
    bundle = 'Company Internal Task Manager',
  ) {
    return {
      id: '90000000-0000-4000-8000-000000001006',
      workspaceMembershipId: internalTaskActor.workspaceMembershipId,
      companyId,
      bundle,
      permissionSetVersion: 'v1',
      active,
    };
  }
  return {
    requests,
    setNextActor(value: unknown) {
      next = value;
    },
    counts() {
      return {
        actor: requests.filter((r) => r.path === '/api/access/current-actor')
          .length,
        activity: requests.filter((r) => r.path === '/api/activity-log').length,
      };
    },
  };
}
export async function openInternalTaskApp(
  appInterface: InterfacePreference,
  identity: BrowserIdentity = deterministicBrowserIdentity(),
) {
  const view = renderInInterface(
    appInterface,
    <StrictMode>
      <InterfaceLocaleSelect />
      <App identity={identity} />
    </StrictMode>,
  );
  await screen.findByRole('navigation', { name: 'Primary navigation' });
  navigateIn(appInterface, 'Internal Tasks');
  const panel = await screen.findByRole('region', { name: 'Internal Tasks' });
  return { view, panel };
}

export async function openInternalTaskCreation(
  appInterface: InterfacePreference,
  view: HTMLElement,
) {
  let panel = view;
  if (appInterface === 'clarity') {
    const name = 'Create internal Task';
    if (!within(view).queryByRole('dialog', { name }))
      fireEvent.click(await within(view).findByRole('button', { name }));
    panel = await within(view).findByRole('dialog', { name });
  }
  await within(panel).findByText(
    'No eligible member. Unassigned work remains available.',
  );
  const create = within(panel).getByRole('form', {
    name: 'Create internal Task',
  });
  const title = within(create).getByRole('textbox', { name: 'Task title' });
  return { panel, create, title };
}

/** Selects the row and returns its detail scope, including while its read is pending. */
export async function openInternalTaskDetail(
  appInterface: InterfacePreference,
  view: HTMLElement,
  title: string,
) {
  fireEvent.click(await within(view).findByRole('button', { name: title }));
  return appInterface === 'clarity'
    ? within(view).findByRole('dialog', { name: title })
    : view;
}

export function publishInternalActor(
  operation: 'grant' | 'revoke' = 'grant',
  bundle: AssignmentBundle = 'internal-task-manager',
) {
  return publishInternalActorIn('current', operation, bundle);
}

export async function publishInternalActorIn(
  appInterface: InterfacePreference,
  operation: 'grant' | 'revoke' = 'grant',
  bundle: AssignmentBundle = 'internal-task-manager',
) {
  if (appInterface === 'clarity') {
    return changeCompanyRight({
      member: internalTaskActor.displayName,
      company: 'Company DEMO',
      bundle,
      operation,
    });
  }
  navigateIn(appInterface, 'Team & access');
  const panel = await screen.findByRole('region', { name: 'Company access' });
  changeValue(
    await within(panel).findByRole('combobox', { name: 'Workspace member' }),
    internalTaskActor.workspaceMembershipId,
  );
  changeValue(
    within(panel).getByRole('combobox', { name: 'Company' }),
    companyId,
  );
  changeValue(
    within(panel).getByRole('combobox', { name: 'Access bundle' }),
    bundle,
  );
  const button = within(panel).getByRole('button', {
    name: operation === 'grant' ? 'Grant access' : 'Revoke access',
  });
  await waitFor(() => {
    if (button.hasAttribute('disabled'))
      throw new Error('Waiting for native administration.');
  });
  fireEvent.click(button);
  await within(panel).findByText(
    operation === 'grant'
      ? 'Access granted. Server state refreshed.'
      : 'Access revoked. Server state refreshed.',
  );
  return panel;
}
