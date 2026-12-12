import { useCallback, useLayoutEffect, useRef } from 'react';
import type { BrowserIdentity } from '../access-composition';
import type { ActorContext } from '../access-types';
import { grantOf, holds } from '../access/company-grants';
import { selectedWorkspaceId } from '../access/workspace-selection';
import { useRequestLifetime } from '../api/use-actor-requests';
import { useCapturedAccessRejection } from '../api/use-captured-access-rejection';

export type PricingWorkspaceProps = {
  actor: ActorContext;
  identity: BrowserIdentity;
  onCompanyContextRejected: (companyContextId: string) => void;
  onActorRevalidated?: (actor: ActorContext) => Promise<void> | void;
  onWorkspaceAccessRejected?: () => Promise<void> | void;
};

type PricingRequest = {
  path: string;
  companyContextId: string;
  signal: AbortSignal;
} & (
  { method?: 'GET' } | { method: 'POST'; body: string; idempotencyKey: string }
);

// The native status and body distinguish a definite refusal (including its
// field or new head) from a publication that must keep its exact key.
export type PricingResponse =
  { status: number; body: unknown } | { status: 'network' };

/** Pricing Rules and Tariffs each own their requests and their drafts. */
export function usePricingRequests(
  {
    actor,
    identity,
    onCompanyContextRejected,
    onActorRevalidated = () => undefined,
    onWorkspaceAccessRejected = () => undefined,
  }: PricingWorkspaceProps,
  onForbidden: () => void,
) {
  const companyId = actor.activeCompany?.id;
  const lifetime = useRequestLifetime(
    identity,
    JSON.stringify([
      actor.active,
      actor.workspaceId,
      actor.internalUserId,
      actor.workspaceMembershipId,
      companyId,
      identity.loaded,
      identity.signedIn,
      grantOf(actor.activeCompany, 'company_pricing_configuration') ?? null,
      grantOf(actor.activeCompany, 'company_pricing_user') ?? null,
    ]),
  );
  const recover = useCapturedAccessRejection({
    actor,
    identity,
    companyContextId: companyId,
    scope: String(lifetime),
    onCompanyContextRejected,
    onActorRevalidated,
    onWorkspaceAccessRejected,
  });
  const access = useRef({ recover, onForbidden });
  useLayoutEffect(() => {
    access.current = { recover, onForbidden };
  });

  const request = useCallback(
    async (input: PricingRequest): Promise<PricingResponse | undefined> => {
      // Capture the complete Actor before the first await. Replacing it can
      // retire recovery without retiring the pricing projection.
      const captured = access.current;
      const { signal, path, companyContextId } = input;
      let response: Response;
      let body: unknown;
      try {
        const token = identity.requestHeaders
          ? null
          : await identity.getToken();
        if (signal.aborted) return;
        const workspaceId = selectedWorkspaceId();
        const publication = input.method === 'POST' ? input : undefined;
        response = await fetch(
          `${import.meta.env.VITE_API_URL ?? '/api'}${path}`,
          {
            method: input.method ?? 'GET',
            credentials: 'include',
            headers: {
              ...(identity.requestHeaders ??
                (token ? { Authorization: `Bearer ${token}` } : {})),
              ...(workspaceId ? { 'x-workspace-context-id': workspaceId } : {}),
              'x-company-context-id': companyContextId,
              ...(publication
                ? {
                    'content-type': 'application/json',
                    'idempotency-key': publication.idempotencyKey,
                  }
                : {}),
            },
            body: publication?.body,
            signal,
          },
        );
        if (signal.aborted) return;
        try {
          body = await response.json();
        } catch {
          body = undefined;
        }
      } catch (error: unknown) {
        if (signal.aborted) return;
        if (error instanceof DOMException && error.name === 'AbortError')
          throw error;
        return { status: 'network' };
      }
      if (signal.aborted) return;
      if (response.status === 401) {
        await captured.recover({ status: 'unauthorized' }, signal);
        return;
      }
      if (response.status !== 403) return { status: response.status, body };
      try {
        await captured.recover({ status: 'forbidden' }, signal);
      } finally {
        if (!signal.aborted) captured.onForbidden();
      }
    },
    [identity, lifetime],
  );

  return {
    request,
    lifetime,
    companyId,
    companyName: actor.activeCompany?.displayName ?? actor.workspaceName,
    canPublish: holds(
      actor.activeCompany,
      'company_pricing_configuration',
      'commercial.pricing.configuration.manage',
    ),
  };
}
