import {
  useCommercialPdfDisplayed,
  type CommercialPdfCallbacks,
} from '../commercial-pdf/CommercialPdfDownload';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createAuthenticatedApiClient } from '../api/authenticated-api-client';
import { useContractAccessRecovery } from './use-contract-access-recovery';
import { useRequestLifetime } from '../api/use-actor-requests';
import { useScopedOperationGroup } from '../api/use-scoped-operation';
import {
  IllustrativeContractPanel,
  type ContractPanelProps,
} from './IllustrativeContractPanel';
import { ModelContractPanel } from './ModelContractPanel';
import {
  readModelContract,
  type ModelContractView,
} from './model-contract-response';
import { useContractCopy } from './contract.copy';
import { grantOf, holds } from '../access/company-grants';
import { holdsContractRead, holdsOfferRead } from './contract-grants';
import './contract.css';

/** A session/scope/captured-authority change retires the whole command owner. */
type PdfContractPanelProps = ContractPanelProps & {
  pdf?: CommercialPdfCallbacks;
};
export function ContractPanel(props: PdfContractPanelProps) {
  const generation = useRequestLifetime(
    props.identity,
    JSON.stringify([props.identity.loaded, props.identity.signedIn]),
  );
  const c = props.actor.activeCompany;
  const illustrativeKey = JSON.stringify([
    generation,
    props.actor.active,
    props.actor.workspaceId,
    props.actor.internalUserId,
    props.actor.workspaceMembershipId,
    props.actor.workspacePermissions.includes('client.manage'),
    c?.id,
    props.currentClientId,
    props.opportunityId,
    props.requestedVersion,
    props.requestedAgreement,
    grantOf(c, 'company_contract_preparer'),
    grantOf(c, 'company_contract_approver'),
    grantOf(c, 'company_contract_early_preparation')?.permissions,
    grantOf(c, 'company_commercial_intake'),
    grantOf(c, 'company_offer_preparer'),
    grantOf(c, 'company_offer_approver'),
    grantOf(c, 'company_director_client_access'),
  ]);
  const key = JSON.stringify([
    generation,
    props.actor.active,
    props.actor.workspaceId,
    props.actor.internalUserId,
    props.actor.workspaceMembershipId,
    c?.id,
    props.opportunityId,
    props.requestedVersion,
    props.requestedAgreement,
    holdsContractRead(c),
    holds(c, 'company_commercial_intake', 'commercial.opportunity.read'),
    holds(c, 'company_director_client_access', 'client.read') ||
      props.actor.workspacePermissions.includes('client.manage'),
  ]);
  return (
    <ContractJourneyOwner
      key={key}
      {...props}
      illustrativeKey={illustrativeKey}
    />
  );
}
type Route =
  | { kind: 'loading' | 'error' | 'denied' }
  | {
      kind: 'illustrative';
      initialRead: { contract: unknown; offer?: unknown };
    }
  | { kind: 'model'; contract: ModelContractView | null; offer?: unknown };
function ContractJourneyOwner(
  props: PdfContractPanelProps & { illustrativeKey: string },
) {
  const copy = useContractCopy(),
    [route, setRoute] = useState<Route>({ kind: 'loading' }),
    [reload, setReload] = useState(0);
  // The child model reader owns ready selections; this entry reader publishes absence only.
  useCommercialPdfDisplayed(
    route.kind === 'model' ? undefined : null,
    props.pdf?.select,
  );
  const company = props.actor.activeCompany,
    companyId = company?.id;
  const mayRead =
    props.actor.active &&
    holdsContractRead(company) &&
    holds(company, 'company_commercial_intake', 'commercial.opportunity.read');
  const requested = props.requestedVersion;
  const linked = props.requestedAgreement;
  const agreementId =
    requested && requested.kind !== 'CONTRACT'
      ? requested.contractId
      : linked?.kind === 'PRECONTRACT'
        ? linked.id
        : undefined;
  const reject = useContractAccessRecovery(props);
  const callbacks = useRef({ reject });
  useLayoutEffect(() => {
    callbacks.current = { reject };
  });
  const path = `/contracts/opportunities/${encodeURIComponent(props.opportunityId)}${agreementId ? '/agreements/' + encodeURIComponent(agreementId) : ''}${requested ? '/versions/' + encodeURIComponent(requested.contractVersionId) : ''}`;
  const lifetime = useRequestLifetime(
    props.identity,
    JSON.stringify([
      companyId,
      mayRead,
      path,
      grantOf(company, 'company_contract_preparer'),
      grantOf(company, 'company_contract_approver'),
      grantOf(company, 'company_commercial_intake'),
      grantOf(company, 'company_offer_preparer'),
      grantOf(company, 'company_offer_approver'),
      props.actor.workspacePermissions.includes('client.manage')
        ? 'workspace-client-read'
        : grantOf(company, 'company_director_client_access'),
    ]),
  );
  const reads = useScopedOperationGroup(String(lifetime));
  const bootstrapping = route.kind !== 'illustrative' && route.kind !== 'model';
  useEffect(() => {
    if (!companyId || !mayRead || !bootstrapping) return;
    setRoute({ kind: 'loading' });
    const request = reads.beginLatest();
    if (!request) return;
    const { signal } = request;
    const rejected = callbacks.current.reject;
    void (async () => {
      try {
        const api = await createAuthenticatedApiClient(props.identity);
        if (signal.aborted) return;
        const result = await api.request(path, {
          companyContextId: companyId,
          signal,
        });
        if (signal.aborted) return;
        if (await rejected(result, signal)) {
          if (!signal.aborted) setRoute({ kind: 'denied' });
          return;
        }
        if (signal.aborted) return;
        if (result.status !== 'ok') throw new Error('Unavailable Contract');
        const body = record(result.value),
          contract = body.contract;
        if (linked) {
          const agreement = contract === null ? null : record(contract);
          if (agreement?.id !== linked.id || agreement.kind !== linked.kind) {
            setRoute({ kind: 'denied' });
            return;
          }
        }
        if (contract !== null) {
          const mode = record(contract);
          if (!agreementId && mode.origin === 'COMPANY_MODEL_OFFER') {
            const read = readModelContract(contract);
            if (
              read.companyId !== companyId ||
              read.opportunityId !== props.opportunityId ||
              (requested &&
                (read.id !== requested.contractId ||
                  read.version.id !== requested.contractVersionId))
            )
              throw new Error('Mismatched Contract');
            setRoute({ kind: 'model', contract: read });
          } else
            setRoute({
              kind: 'illustrative',
              initialRead: { contract: result.value },
            });
          return;
        }
        if (holdsOfferRead(company) && !requested && !agreementId) {
          const source = await api.request(
            `/offers/opportunities/${encodeURIComponent(props.opportunityId)}`,
            { companyContextId: companyId, signal },
          );
          if (signal.aborted) return;
          if (await rejected(source, signal)) {
            if (!signal.aborted) setRoute({ kind: 'denied' });
            return;
          }
          if (signal.aborted) return;
          if (source.status !== 'ok') throw new Error('Unavailable source');
          const offer = record(source.value).offer;
          if (
            offer !== null &&
            record(record(offer).version).provenance ===
              'COMPANY_MODEL_ESTIMATE'
          )
            setRoute({ kind: 'model', contract: null, offer: source.value });
          else
            setRoute({
              kind: 'illustrative',
              initialRead: { contract: result.value, offer: source.value },
            });
        } else
          setRoute({
            kind: 'illustrative',
            initialRead: { contract: result.value },
          });
      } catch {
        if (!signal.aborted) setRoute({ kind: 'error' });
      } finally {
        request.release();
      }
    })();
    return request.retire;
  }, [
    props.identity,
    props.opportunityId,
    companyId,
    mayRead,
    path,
    reload,
    reads,
    bootstrapping,
  ]);
  if (!mayRead)
    return props.dealStage ? <p role="alert">{copy('denied')}</p> : null;
  if (route.kind === 'illustrative')
    return (
      <IllustrativeContractPanel
        key={props.illustrativeKey}
        {...props}
        initialRead={route.initialRead}
      />
    );
  if (route.kind === 'model')
    return (
      <ModelContractPanel
        {...props}
        initialContract={route.contract}
        initialOffer={route.offer}
      />
    );
  return (
    <section className="contract-panel" aria-label={copy('title')}>
      <h4>{copy('title')}</h4>
      <p className="contract-banner">{copy('banner')}</p>
      <p role={route.kind === 'loading' ? 'status' : 'alert'}>
        {copy(
          route.kind === 'loading'
            ? 'loading'
            : route.kind === 'denied'
              ? 'denied'
              : 'error',
        )}
      </p>
      <button
        type="button"
        disabled={route.kind === 'loading'}
        onClick={() => setReload((current) => current + 1)}
      >
        {copy('refresh')}
      </button>
    </section>
  );
}
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('Invalid Contract response.');
  return Object.fromEntries(Object.entries(value));
}
