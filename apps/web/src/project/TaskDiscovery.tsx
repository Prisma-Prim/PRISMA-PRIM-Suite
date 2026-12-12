import { useAuthorityLifetime } from '../access/use-authority-lifetime';
import {
  useActorObservation,
  useRequestLifetime,
} from '../api/use-actor-requests';
import { useScopedOperation } from '../api/use-scoped-operation';
import { useLayoutEffect, useState } from 'react';
import type { ActorContext } from '../access-types';
import type { BrowserIdentity } from '../access-composition';
import { runLatestAuthenticatedRequest } from '../api/latest-authenticated-request';
import { canReadTasks } from './MyTasks';
import { readUnassignedTasks } from './unassigned-tasks-response';
import { readBlockedTasks } from './blocked-tasks-response';

type Page =
  ReturnType<typeof readUnassignedTasks> | ReturnType<typeof readBlockedTasks>;
export type TaskDiscoveryLoad =
  | { kind: 'loading' | 'denied' | 'error' | 'malformed'; offset: number }
  | { kind: 'ready'; page: Page };

export type TaskDiscoveryKind = 'unassigned' | 'blocked';
/** App and this authority key retire the read on navigation or access changes. */
export function taskDiscoveryAuthority(
  kind: TaskDiscoveryKind,
  actor: ActorContext,
): string {
  return JSON.stringify([
    kind,
    actor.internalUserId,
    actor.workspaceId,
    actor.workspaceMembershipId,
    actor.active,
    actor.workspacePermissions,
    actor.activeCompany,
  ]);
}
/** Read one page when a Task view opens. A newer read retires its predecessor. */
export function useTaskDiscovery({
  actor,
  identity,
  kind,
}: {
  actor: ActorContext;
  identity: BrowserIdentity;
  kind: TaskDiscoveryKind;
}) {
  const [load, setLoad] = useState<TaskDiscoveryLoad>({
    kind: 'loading',
    offset: 0,
  });
  const operationScope = String(useRequestLifetime(identity, 'tasks'));
  const latest = useScopedOperation(operationScope);
  const observation = useActorObservation(actor);
  const captureRecovery = useAuthorityLifetime(String(observation), identity);
  const companyId = actor.activeCompany?.id;
  function read(offset: number) {
    if (!companyId || !canReadTasks(actor)) {
      latest.retire();
      setLoad({ kind: 'denied', offset });
      return;
    }
    const requestSignal = latest.begin();
    if (!requestSignal) return;
    const recoveryCurrent = captureRecovery();
    setLoad({ kind: 'loading', offset });
    void runLatestAuthenticatedRequest({
      signal: requestSignal,
      identity,
      execute: (api, signal) =>
        api.request(`/${kind}-tasks?offset=${offset}`, {
          companyContextId: companyId,
          signal,
        }),
      onResult: async (result, signal) => {
        if (result.status === 'unauthorized') {
          if (recoveryCurrent()) await identity.rejectSession();
          if (!signal.aborted) setLoad({ kind: 'denied', offset });
        } else if (result.status === 'forbidden')
          setLoad({ kind: 'denied', offset });
        else if (result.status !== 'ok') setLoad({ kind: 'error', offset });
        else {
          try {
            setLoad({
              kind: 'ready',
              page: (kind === 'blocked'
                ? readBlockedTasks
                : readUnassignedTasks)(result.value, { companyId, offset }),
            });
          } catch {
            setLoad({ kind: 'malformed', offset });
          }
        }
      },
      onError: () => setLoad({ kind: 'error', offset }),
    });
  }
  useLayoutEffect(() => {
    read(0);
  }, [operationScope]);
  const offset = load.kind === 'ready' ? load.page.offset : load.offset;
  return { load, offset, read };
}
