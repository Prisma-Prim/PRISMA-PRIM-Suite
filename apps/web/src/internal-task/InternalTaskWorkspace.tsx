import {
  responseState,
  formatFailure,
  type Request,
  type ViewState,
} from './internal-task-request';
import { useEffect, useRef, useState } from 'react';
import type { ActorContext } from '../access-types';
import { grantOf, holds } from '../access/company-grants';
import type { BrowserIdentity } from '../access-composition';
import { useAuthorityLifetime } from '../access/use-authority-lifetime';
import { createAuthenticatedApiClient } from '../api/authenticated-api-client';
import { handleAuthenticatedAccessRejection } from '../api/latest-authenticated-request';
import {
  isNativeUuid,
  readMembers,
  readPage,
  type Member,
  type Page,
  type Scope,
} from './internal-task-response';
import './internal-task.css';

export interface InternalTaskProps {
  actor: ActorContext;
  identity: BrowserIdentity;
  companyGeneration: number;
  onActorRevalidated?: (actor: ActorContext) => Promise<void> | void;
  onCompanyContextRejected?: (id: string) => void;
  onWorkspaceAccessRejected?: () => Promise<void> | void;
}
export function internalTaskAuthority(actor: ActorContext) {
  const company = actor.activeCompany;
  const grant = grantOf(company, 'company_internal_task_manager');
  return JSON.stringify([
    actor.active,
    actor.internalUserId,
    actor.workspaceId,
    actor.workspaceMembershipId,
    company?.id,
    canReadInternalTasks(actor)
      ? ['internal_task.read', 'internal_task.manage']
      : null,
    grant?.assignmentId,
    grant?.permissionSetVersion,
  ]);
}
export function canReadInternalTasks(actor: ActorContext) {
  const company = actor.activeCompany;
  return (
    actor.active &&
    !!company &&
    holds(company, 'company_internal_task_manager', 'internal_task.read') &&
    holds(company, 'company_internal_task_manager', 'internal_task.manage') &&
    isNativeUuid(
      grantOf(company, 'company_internal_task_manager')?.assignmentId,
    )
  );
}
/** The Company internal-Task statuses a reader can filter on, in display order. */
export const internalTaskFilters = [
  'open',
  'all',
  'todo',
  'in_progress',
  'blocked',
  'done',
  'cancelled',
] as const;
/**
 * The Company's internal Tasks: the filtered pages, the eligible assignees,
 * the authenticated request with access recovery, and which Tasks the reader
 * opened. Each opened Task keeps its own detail owner.
 */
export function useInternalTaskWorkspace(props: InternalTaskProps) {
  const scope: Scope = {
    workspaceId: props.actor.workspaceId,
    companyId: props.actor.activeCompany?.id ?? '',
  };
  const captureScope = useAuthorityLifetime(
      internalTaskAuthority(props.actor) + ':' + props.companyGeneration,
      props.identity,
    ),
    captureRecoveryActor = useAuthorityLifetime(
      JSON.stringify(props.actor),
      props.identity,
    );
  const retired = useRef(false),
    callbacks = useRef(props);
  callbacks.current = props;
  function capture() {
    const live = captureScope();
    return () => !retired.current && live();
  }
  function captureRecovery() {
    const scopeLive = captureScope(),
      actorLive = captureRecoveryActor();
    return () => scopeLive() && actorLive();
  }
  const [denied, setDenied] = useState(false),
    [filter, setFilter] = useState('open'),
    [page, setPage] = useState<Page>({ tasks: [], nextBeforeTaskId: null }),
    [pageState, setPageState] = useState<ViewState>('loading'),
    [selected, setSelected] = useState<{
      id: string;
      generation: number;
      focusFrom: HTMLElement;
    }>(),
    [visited, setVisited] = useState<string[]>([]),
    [members, setMembers] = useState<Member[]>([]),
    [nextMember, setNextMember] = useState<string | null>(null),
    [memberState, setMemberState] = useState<ViewState>('loading');
  const listRequest = useRef(0),
    memberRequest = useRef(0);
  const request: Request = async (path, options = {}) => {
    const live = options.live ?? capture(),
      recoveryLive = options.recoveryLive ?? captureRecovery(),
      recoveryScopeLive = captureScope();
    if (!live()) return;
    try {
      const api = await createAuthenticatedApiClient(props.identity);
      if (!live()) return;
      const result = await api.request(path, {
        companyContextId: scope.companyId,
        ...(options.method ? { method: options.method } : {}),
        ...(options.body ? { body: options.body } : {}),
        ...(options.key
          ? {
              headers: {
                'content-type': 'application/json',
                'idempotency-key': options.key,
              },
            }
          : {}),
      });
      if (!live()) return;
      if (result.status === 'unauthorized' || result.status === 'forbidden') {
        retired.current = true;
        setDenied(true);
        setPage({ tasks: [], nextBeforeTaskId: null });
        setMembers([]);
        await handleAuthenticatedAccessRejection({
          result,
          identity: props.identity,
          companyContextId: scope.companyId,
          isCurrent: () => recoveryScopeLive() && recoveryLive(),
          onActorRevalidated:
            callbacks.current.onActorRevalidated ?? (() => undefined),
          onCompanyContextRejected:
            callbacks.current.onCompanyContextRejected ?? (() => undefined),
          onWorkspaceAccessRejected:
            callbacks.current.onWorkspaceAccessRejected,
        });
        if (!live()) return;
      }
      return result;
    } catch {
      return live() ? { status: 'error' } : undefined;
    }
  };
  async function loadPage(chosen = filter, before?: string) {
    const serial = ++listRequest.current,
      live = capture();
    setPageState('loading');
    const result = await request(
      '/company-internal-tasks?status=' +
        chosen +
        (before ? '&beforeTaskId=' + before : ''),
      { live },
    );
    if (!live() || serial !== listRequest.current || !result) return;
    if (result.status !== 'ok') {
      setPageState(responseState(result, 'unavailable'));
      return;
    }
    try {
      const next = readPage(result.value, scope);
      setPage((current) => ({
        tasks: before ? [...current.tasks, ...next.tasks] : next.tasks,
        nextBeforeTaskId: next.nextBeforeTaskId,
      }));
      setPageState('ready');
    } catch (error) {
      setPageState(formatFailure(error));
    }
  }
  async function loadMembers(after?: string) {
    const serial = ++memberRequest.current,
      live = capture();
    setMemberState('loading');
    const result = await request(
      '/company-internal-tasks/eligible-assignees' +
        (after ? '?afterMembershipId=' + after : ''),
      { live },
    );
    if (!live() || serial !== memberRequest.current || !result) return;
    if (result.status !== 'ok') {
      setMemberState(responseState(result, 'unavailable'));
      return;
    }
    try {
      const next = readMembers(result.value);
      setMembers((current) =>
        after ? [...current, ...next.members] : next.members,
      );
      setNextMember(next.nextAfterMembershipId);
      setMemberState('ready');
    } catch (error) {
      setMemberState(formatFailure(error));
    }
  }
  useEffect(() => {
    void loadPage();
    void loadMembers();
  }, []);
  async function created() {
    await loadPage();
  }
  function openTask(id: string, focusFrom: HTMLElement) {
    setVisited((previous) =>
      previous.includes(id) ? previous : [...previous, id],
    );
    setSelected((previous) => ({
      id,
      generation: (previous?.generation ?? 0) + 1,
      focusFrom,
    }));
  }
  function chooseFilter(value: string) {
    setFilter(value);
    setPage({ tasks: [], nextBeforeTaskId: null });
    void loadPage(value);
  }
  return {
    scope,
    denied,
    filter,
    chooseFilter,
    page,
    pageState,
    loadPage,
    members,
    memberState,
    nextMember,
    loadMembers,
    request,
    capture,
    captureRecovery,
    selected,
    visited,
    openTask,
    created,
  };
}
export type InternalTaskWorkspaceOwner = ReturnType<
  typeof useInternalTaskWorkspace
>;
