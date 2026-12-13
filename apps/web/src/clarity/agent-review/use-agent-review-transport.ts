import { useLayoutEffect, useRef } from 'react';
import type { BrowserIdentity } from '../../access-composition';
import type { ActorContext } from '../../access-types';
import { grantOf } from '../../access/company-grants';
import { useAuthorityLifetime } from '../../access/use-authority-lifetime';
import {
  createAuthenticatedApiClient,
  type ApiResult,
} from '../../api/authenticated-api-client';
import { handleAuthenticatedAccessRejection } from '../../api/latest-authenticated-request';
import {
  useActorObservation,
  useRequestLifetime,
} from '../../api/use-actor-requests';
import { useScopedOperation } from '../../api/use-scoped-operation';
import { certificationContextKey } from '../../certification/certification-access';
import { documentFamilyCaptureKey } from '../../documents/document-family-access';

/** Retire late bytes on a source grant change. The server authorizes each request. */
export function reviewDownloadScope(
  owner: string,
  actor: ActorContext,
  target: 'audio' | 'dossier',
) {
  const company = actor.activeCompany;
  return JSON.stringify([
    owner,
    actor.workspacePermissions.includes('client.manage'),
    grantOf(company, 'company_director_client_access'),
    grantOf(company, 'company_document_registrar'),
    grantOf(company, 'company_document_content_reader'),
    documentFamilyCaptureKey(company, 'received-audit-source'),
    ...(target === 'dossier'
      ? [
          documentFamilyCaptureKey(company, 'mission-deliverable'),
          documentFamilyCaptureKey(company, 'received-contract'),
        ]
      : []),
  ]);
}

/** What App hands an agent review screen: the actor, its identity and the access recoveries. */
export type AgentReviewAccess = Readonly<{
  actor: ActorContext;
  identity: BrowserIdentity;
  onActorRevalidated?: (actor: ActorContext) => Promise<void> | void;
  onCompanyContextRejected?: (companyId: string) => void;
  onWorkspaceAccessRejected?: () => Promise<void> | void;
}>;

export type AgentReviewTransport = Readonly<{
  /** Changes with identity, Company or a captured grant; owners key their reads by it. */
  scope: string;
  read: (signal: AbortSignal, path: string) => Promise<ApiResult<unknown>>;
  write: (
    signal: AbortSignal,
    path: string,
    command: Readonly<{ body: string; key: string }>,
  ) => Promise<ApiResult<unknown>>;
  download: (
    signal: AbortSignal,
    path: string,
    selection?: Readonly<{ jsonBody?: string; maximumBytes: number }>,
  ) => Promise<ApiResult<Blob>>;
}>;

/**
 * The authenticated human channel of agent audit assistance for one actor:
 * reads, idempotent writes and original downloads in the active Company. A
 * 401 or 403 rechecks the actor through App's recoveries; once a newer Actor
 * is observed, that recovery forwards nothing.
 */
export function useAgentReviewTransport({
  actor,
  identity,
  ...handlers
}: AgentReviewAccess): AgentReviewTransport {
  const companyId = actor.activeCompany?.id;
  const scope = String(
    useRequestLifetime(
      identity,
      JSON.stringify([
        certificationContextKey(actor),
        actor.workspacePermissions.includes('company.assignment.manage'),
      ]),
    ),
  );
  const recovery = useScopedOperation(`${scope}:recovery`);
  const observation = useActorObservation(actor);
  const captureRecovery = useAuthorityLifetime(String(observation), identity);
  const callbacks = useRef(handlers);
  useLayoutEffect(() => {
    callbacks.current = handlers;
  });
  function recover(
    result: ApiResult<unknown>,
    signal: AbortSignal,
    recoveryCurrent: () => boolean,
  ) {
    if (
      signal.aborted ||
      (result.status !== 'unauthorized' && result.status !== 'forbidden')
    )
      return;
    const recoverySignal = recovery.begin();
    if (!recoverySignal) return;
    void handleAuthenticatedAccessRejection({
      result,
      identity,
      companyContextId: companyId,
      signal: recoverySignal,
      onActorRevalidated: (next) =>
        callbacks.current.onActorRevalidated?.(next),
      onCompanyContextRejected: (id) =>
        callbacks.current.onCompanyContextRejected?.(id),
      onWorkspaceAccessRejected: () =>
        callbacks.current.onWorkspaceAccessRejected?.(),
      isCurrent: () => !recoverySignal.aborted && recoveryCurrent(),
    }).catch(() => undefined);
  }
  return {
    scope,
    async read(signal, path) {
      const recoveryCurrent = captureRecovery();
      const api = await createAuthenticatedApiClient(identity);
      signal.throwIfAborted();
      const result = await api.request(path, {
        companyContextId: companyId,
        signal,
        cache: 'no-store',
      });
      recover(result, signal, recoveryCurrent);
      return result;
    },
    async write(signal, path, command) {
      const recoveryCurrent = captureRecovery();
      const api = await createAuthenticatedApiClient(identity);
      signal.throwIfAborted();
      const result = await api.request(path, {
        companyContextId: companyId,
        signal,
        method: 'POST',
        body: command.body,
        headers: {
          'idempotency-key': command.key,
          'content-type': 'application/json',
        },
      });
      recover(result, signal, recoveryCurrent);
      return result;
    },
    async download(signal, path, selection) {
      const recoveryCurrent = captureRecovery();
      const api = await createAuthenticatedApiClient(identity);
      signal.throwIfAborted();
      const result = await api.download(path, {
        companyContextId: companyId,
        signal,
        cache: 'no-store',
        maximumBytes: 25 * 1024 * 1024,
        ...selection,
      });
      recover(result, signal, recoveryCurrent);
      return result;
    },
  };
}
