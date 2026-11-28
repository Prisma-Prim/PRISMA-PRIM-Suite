import { useContractPreparationCopy } from './contract-preparation.copy';
import { ContractDirectEditor } from './ContractDirectEditor';
import { ContractPrecontractEditor } from './ContractPrecontractEditor';
import { useContractPrecontractCopy } from './contract-precontract.copy';
import { useContractDirectCopy } from './contract-direct.copy';
import { ContractAddendumEditor } from './ContractAddendumEditor';
import { useContractAddendumCopy } from './contract-addendum.copy';
import { contractQualityRunBinding } from './contract-response';
import { useContractRuleSetCopy } from './contract-rule-set.copy';
import { useContractVersionCopy } from './contract-version.copy';
import { ContractVersionPanel } from './ContractVersionPanel';
import { ContractVersionHistory } from './ContractVersionHistory';
import { ContractDecisionPanel } from './ContractDecisionPanel';
import { ContractSignaturePanel } from './ContractSignaturePanel';
import { ContractProjectsPanel } from './ContractProjectsPanel';
import { useContractSignatureCopy } from './contract-signature.copy';
import { useContractDecisionCopy } from './contract-decision.copy';
import { ContractQualityPanel } from './ContractQualityPanel';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { useRequestLifetime } from '../api/use-actor-requests';
import { useScopedOperationGroup } from '../api/use-scoped-operation';
import type { BrowserIdentity } from '../access-composition';
import type { ActorContext } from '../access-types';
import {
  createAuthenticatedApiClient,
  type ApiResult,
} from '../api/authenticated-api-client';
import { useContractAccessRecovery } from './use-contract-access-recovery';
import { useContractRecordedValues } from './contract-recorded-values';
import { useContractCopy } from './contract.copy';
import { grantOf, holds } from '../access/company-grants';
import {
  holdsContractRead,
  holdsOfferRead,
  holdsPricingSnapshotRead,
} from './contract-grants';
import {
  readAcceptedOfferSource,
  readContractPreparationSource,
  type ContractPreparationSource,
  readContract,
  readContractDetail,
  readOpportunityContracts,
  type ContractView,
  type PrecontractSummary,
} from './contract-response';
import './contract.css';
import { ContractStageContent } from './ContractStageContent';
import type { LinkedContractTarget } from './contract-projects-response';
import { ContractRepresentationViewer } from './ContractRepresentationViewer';
type View =
  | { kind: 'loading' }
  | {
      kind: 'empty';
      acceptedVersionId: string | null;
      pendingSource: ContractPreparationSource | null;
      precontract: PrecontractSummary | null;
    }
  | {
      kind: 'ready';
      contract: ContractView;
      stamp: string;
      identity: BrowserIdentity;
    }
  | { kind: 'denied' | 'error' };
type Feedback =
  | 'invalid'
  | 'unavailable'
  | 'conflict'
  | 'uncertain'
  | 'success'
  | 'denied'
  | null;
const ignoreActor = () => undefined;
/** The exact Contract Version a link opens, superseded or not. */
type RequestedContractVersion = {
  contractId: string;
  contractVersionId: string;
  kind: 'CONTRACT' | 'PRECONTRACT' | 'ADDENDUM';
};
/** The main Contract opens without an agreement; any other kind names it. */
function requestedAgreementOf(
  requested: RequestedContractVersion | undefined,
): string | null {
  return requested && requested.kind !== 'CONTRACT'
    ? requested.contractId
    : null;
}
export type ContractPanelProps = {
  actor: ActorContext;
  identity: BrowserIdentity;
  opportunityId: string;
  /**
   * Opens this exact Contract Version instead of the head until the reader
   * opens another version or agreement. The Contract read decides what is
   * shown; nothing else is requested.
   */
  requestedVersion?: RequestedContractVersion;
  opportunityTitle?: string;
  currentClientId?: string;
  onCompanyContextRejected: (companyId: string) => void;
  onActorRevalidated?: (actor: ActorContext) => Promise<void> | void;
  onWorkspaceAccessRejected?: () => Promise<void> | void;
  onOpenProject?: (projectId: string) => void;
  /** Keeps the same agreement owner while the deal shows either stage. */
  dealStage?: 'contract' | 'delivery';
  /** Opens the head of a linked agreement from a Project. */
  requestedAgreement?: LinkedContractTarget;
  /** A command returned a validated receipt. */
  onChanged?: () => void;
  /** Reports native pending/uncertain work without exposing its intent or key. */
  onProtectedWorkChange?: (locked: boolean) => void;
};
export function IllustrativeContractPanel({
  initialRead,
  actor,
  identity,
  opportunityId,
  opportunityTitle = '',
  currentClientId,
  onCompanyContextRejected,
  onActorRevalidated = ignoreActor,
  onWorkspaceAccessRejected = ignoreActor,
  onOpenProject,
  requestedVersion,
  requestedAgreement,
  dealStage,
  onChanged,
  onProtectedWorkChange,
}: ContractPanelProps & {
  initialRead?: { contract: unknown; offer?: unknown };
}) {
  const { formatNumber } = useContractRecordedValues();
  const copy = useContractCopy();
  const preparationCopy = useContractPreparationCopy();
  const addendumCopy = useContractAddendumCopy();
  const precontractCopy = useContractPrecontractCopy();
  const decisionCopy = useContractDecisionCopy();
  const signatureCopy = useContractSignatureCopy();
  const versionCopy = useContractVersionCopy();
  const initial = useRef(initialRead);
  const requested = useRef(requestedVersion);
  const requestedPrecontractId =
    requestedAgreement?.kind === 'PRECONTRACT' ? requestedAgreement.id : null;
  const [agreementId, setAgreementId] = useState<string | null>(
    requestedAgreementOf(requestedVersion) ?? requestedPrecontractId ?? null,
  );
  const [addendumSuccessId, setAddendumSuccessId] = useState<string | null>(
    null,
  );
  const [precontractSuccessId, setPrecontractSuccessId] = useState<
    string | null
  >(null);
  const companyId = actor.activeCompany?.id;
  const context = actor.activeCompany;
  const contractPrepare = holds(
    context,
    'company_contract_preparer',
    'commercial.contract.prepare',
  );
  const clientRead = holds(
    context,
    'company_director_client_access',
    'client.read',
  );
  const mayRead =
    holdsContractRead(context) &&
    holds(context, 'company_commercial_intake', 'commercial.opportunity.read');
  const mayPrepare =
    mayRead && contractPrepare && holdsOfferRead(context) && clientRead;
  const mayPrepareEarly =
    mayRead &&
    contractPrepare &&
    holds(
      context,
      'company_contract_early_preparation',
      'commercial.contract.prepare_pending_offer',
    ) &&
    clientRead &&
    holdsOfferRead(context);
  const mayPrepareDirect =
    mayRead &&
    contractPrepare &&
    clientRead &&
    holdsPricingSnapshotRead(context);
  const pricingKey = JSON.stringify(grantOf(context, 'company_pricing_user'));
  const stamp = JSON.stringify([
    currentClientId,
    opportunityId,
    agreementId,
    actor.internalUserId,
    actor.workspaceId,
    actor.workspaceMembershipId,
    companyId,
    grantOf(context, 'company_contract_preparer'),
    grantOf(context, 'company_contract_early_preparation'),
    grantOf(context, 'company_contract_approver'),
    grantOf(context, 'company_commercial_intake'),
    grantOf(context, 'company_director_client_access'),
    grantOf(context, 'company_offer_preparer'),
    grantOf(context, 'company_offer_approver'),
    grantOf(context, 'company_project_access')?.permissions,
    actor.workspacePermissions,
  ]);
  const [savedEarlyRevision, setSavedEarlyRevision] = useState<{
    stamp: string;
    opportunityId: string;
    identity: BrowserIdentity;
  } | null>(null);
  const [view, setView] = useState<View>({ kind: 'loading' }),
    [feedback, setFeedback] = useState<Feedback>(null),
    [running, setRunning] = useState(false),
    [qualityProtected, setQualityProtected] = useState(false),
    [decisionProtected, setDecisionProtected] = useState(false),
    [signatureProtected, setSignatureProtected] = useState(false),
    [projectLinkProtected, setProjectLinkProtected] = useState(false),
    [versionProtected, setVersionProtected] = useState(false),
    [addendumProtected, setAddendumProtected] = useState(false),
    [precontractProtected, setPrecontractProtected] = useState(false),
    [termStartsOn, setStart] = useState(''),
    [termEndsOn, setEnd] = useState(''),
    [specialConditions, setConditions] = useState('');
  const attempt = useRef<{ body: string; key: string } | undefined>(undefined);
  const lifetime = useRequestLifetime(
    identity,
    JSON.stringify([identity.loaded, identity.signedIn, stamp]),
  );
  const reads = useScopedOperationGroup(String(lifetime));
  const writes = useScopedOperationGroup(String(lifetime));
  const locked =
    running ||
    addendumProtected ||
    precontractProtected ||
    versionProtected ||
    decisionProtected ||
    signatureProtected ||
    projectLinkProtected ||
    feedback === 'uncertain' ||
    qualityProtected;
  useEffect(() => {
    onProtectedWorkChange?.(locked);
    return () => onProtectedWorkChange?.(false);
  }, [locked, onProtectedWorkChange]);
  const reject = useContractAccessRecovery({
    actor,
    identity,
    onCompanyContextRejected,
    onActorRevalidated,
    onWorkspaceAccessRejected,
  });
  const callbacks = useRef({ reject });
  useLayoutEffect(() => {
    callbacks.current = { reject };
  });
  async function load(versionId?: string, wanted?: RequestedContractVersion) {
    // Any other read, a chosen version or the head after a command, is newer
    // than the requested version and retires it.
    if (wanted === undefined) requested.current = undefined;
    if (!mayRead || !companyId) {
      setView({ kind: 'denied' });
      return;
    }
    const request = reads.beginLatest();
    if (!request) return;
    const { signal } = request;
    const rejected = callbacks.current.reject;
    setView({ kind: 'loading' });
    try {
      const api = await createAuthenticatedApiClient(identity);
      if (signal.aborted) return;
      const bootstrap = initial.current;
      initial.current = undefined;
      const result: ApiResult<unknown> = bootstrap
        ? { status: 'ok', value: bootstrap.contract }
        : await api.request(
            `/contracts/opportunities/${encodeURIComponent(opportunityId)}${agreementId ? '/agreements/' + encodeURIComponent(agreementId) : ''}${versionId ? '/versions/' + encodeURIComponent(versionId) : ''}`,
            { companyContextId: companyId, signal },
          );
      if (signal.aborted) return;
      if (await rejected(result, signal)) {
        if (!signal.aborted) setView({ kind: 'denied' });
        return;
      }
      if (signal.aborted) return;
      if (result.status !== 'ok') {
        setView({ kind: 'error' });
        return;
      }
      // The Opportunity read also names its Precontract; exact reads name one agreement.
      const opened =
        agreementId === null && versionId === undefined
          ? readOpportunityContracts(result.value)
          : { contract: readContractDetail(result.value), precontract: null };
      const contract = opened.contract;
      if (contract) {
        if (
          contract.companyId !== companyId ||
          contract.opportunityId !== opportunityId ||
          (agreementId !== null && contract.id !== agreementId) ||
          // A requested version is shown only as exactly that version.
          (wanted !== undefined &&
            (contract.id !== wanted.contractId ||
              contract.version.id !== wanted.contractVersionId))
        )
          throw new Error('Mismatched Contract.');
        setView({ kind: 'ready', contract, stamp, identity });
        setSavedEarlyRevision(null);
        return;
      }
      let acceptedVersionId: string | null = null;
      let pendingSource: ContractPreparationSource | null = null;
      if (mayPrepare || mayPrepareEarly) {
        const source: ApiResult<unknown> =
          bootstrap && bootstrap.offer !== undefined
            ? { status: 'ok', value: bootstrap.offer }
            : await api.request(
                `/offers/opportunities/${encodeURIComponent(opportunityId)}`,
                { companyContextId: companyId, signal },
              );
        if (signal.aborted) return;
        if (await rejected(source, signal)) {
          if (!signal.aborted) setView({ kind: 'denied' });
          return;
        }
        if (signal.aborted) return;
        if (source.status !== 'ok') {
          setView({ kind: 'error' });
          return;
        }
        acceptedVersionId = mayPrepare
          ? readAcceptedOfferSource(source.value)
          : null;
        pendingSource = mayPrepareEarly
          ? readContractPreparationSource(source.value)
          : null;
      }
      setView({
        kind: 'empty',
        pendingSource,
        acceptedVersionId,
        precontract: opened.precontract,
      });
    } catch {
      if (!signal.aborted) setView({ kind: 'error' });
    } finally {
      request.release();
    }
  }
  useEffect(() => {
    attempt.current = undefined;
    setFeedback(null);
    setRunning(false);
    setAddendumProtected(false);
    setStart('');
    setEnd('');
    setConditions('');
    // A requested version applies only inside its own agreement; opening
    // another agreement retires it.
    if (requestedAgreementOf(requested.current) !== agreementId)
      requested.current = undefined;
    const wanted = requested.current;
    void load(wanted?.contractVersionId, wanted);
    return () => {
      reads.retire();
      writes.retire();
    };
    // This authority key captures every input which can invalidate business state.
  }, [stamp, opportunityId, identity, reads, writes]);
  useEffect(() => {
    setAgreementId(
      requestedAgreementOf(requested.current) ?? requestedPrecontractId ?? null,
    );
    setAddendumSuccessId(null);
    setPrecontractSuccessId(null);
  }, [
    opportunityId,
    companyId,
    actor.workspaceId,
    identity,
    requestedPrecontractId,
  ]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (
      writes.isPending() ||
      running ||
      precontractProtected ||
      (!mayPrepare && !mayPrepareEarly) ||
      !companyId ||
      view.kind !== 'empty' ||
      (!view.acceptedVersionId && !view.pendingSource)
    )
      return;
    if (
      !attempt.current &&
      ((termStartsOn && termEndsOn && termEndsOn < termStartsOn) ||
        specialConditions.length > 4000)
    ) {
      setFeedback('invalid');
      return;
    }
    const command = attempt.current ?? {
      key: crypto.randomUUID(),
      body: JSON.stringify({
        ...(view.pendingSource && !view.acceptedVersionId
          ? { sourceOfferVersionId: view.pendingSource.id }
          : { acceptedOfferVersionId: view.acceptedVersionId }),
        termStartsOn: termStartsOn || null,
        termEndsOn: termEndsOn || null,
        specialConditions: specialConditions || null,
      }),
    };
    attempt.current = command;
    reads.retire();
    const controller = writes.begin();
    if (!controller) return;
    const rejected = callbacks.current.reject;
    setRunning(true);
    setFeedback(null);
    try {
      const api = await createAuthenticatedApiClient(identity);
      if (controller.signal.aborted) return;
      const result = await api.request(
        `/contracts/opportunities/${encodeURIComponent(opportunityId)}${view.pendingSource && !view.acceptedVersionId ? '/preparation' : ''}`,
        {
          method: 'POST',
          companyContextId: companyId,
          headers: {
            'content-type': 'application/json',
            'idempotency-key': command.key,
          },
          body: command.body,
          signal: controller.signal,
        },
      );
      if (controller.signal.aborted) return;
      const denied = await rejected(result, controller.signal);
      if (controller.signal.aborted) return;
      if (denied) {
        attempt.current = undefined;
        setFeedback('denied');
        setView({ kind: 'denied' });
      } else if (result.status === 'ok') {
        const contract = readContract(result.value);
        if (
          contract.companyId !== companyId ||
          contract.opportunityId !== opportunityId ||
          contract.sourceOfferVersionId !==
            (view.acceptedVersionId ?? view.pendingSource?.id)
        )
          throw new Error('Mismatched Contract result.');
        attempt.current = undefined;
        setView({ kind: 'ready', contract, stamp, identity });
        setFeedback('success');
        onChanged?.();
      } else if (result.status === 'validation') {
        attempt.current = undefined;
        setFeedback('invalid');
      } else if (result.status === 'conflict') {
        attempt.current = undefined;
        setFeedback('conflict');
      } else if (result.status === 'notFound') {
        attempt.current = undefined;
        setFeedback('unavailable');
      } else setFeedback('uncertain');
    } catch {
      if (!controller.signal.aborted) setFeedback('uncertain');
    } finally {
      if (!controller.signal.aborted) setRunning(false);
      controller.release();
    }
  }

  function representation(contract: ContractView, companyId: string) {
    return (
      <ContractRepresentationViewer
        key={stamp + opportunityId + contract.version.id}
        identity={identity}
        companyId={companyId}
        opportunityId={opportunityId}
        contractId={contract.id}
        kind={contract.kind}
        versionId={contract.version.id}
        preparation={contract.origin === 'OFFER_PREPARATION'}
        versionState={contract.version}
        reject={reject}
        autoOpen={dealStage === 'contract'}
        review={
          dealStage
            ? {
                checks: checks(contract, companyId),
                decision: internalDecision(contract, companyId),
              }
            : undefined
        }
      />
    );
  }

  function internalDecision(contract: ContractView, companyId: string) {
    return (
      <ContractDecisionPanel
        key={stamp + ':decision:' + contract.version.id}
        identity={identity}
        companyId={companyId}
        opportunityId={opportunityId}
        contract={contract}
        mayDecide={
          !contract.version.supersededByVersionId &&
          holds(
            context,
            'company_contract_approver',
            'commercial.contract.approve',
          )
        }
        protectedChecks={
          addendumProtected ||
          versionProtected ||
          qualityProtected ||
          signatureProtected ||
          projectLinkProtected
        }
        reject={reject}
        onProtectionChange={setDecisionProtected}
        onDecision={(decision) => {
          setView((current) =>
            current.kind === 'ready'
              ? {
                  ...current,
                  contract: {
                    ...current.contract,
                    revision: decision.revision,
                    version: {
                      ...current.contract.version,
                      decision,
                      decisionState:
                        decision.kind === 'APPROVE' ? 'APPROVED' : 'REJECTED',
                      latestQualityRun:
                        decision.kind === 'APPROVE'
                          ? decision.qualityRun
                          : current.contract.version.latestQualityRun,
                    },
                  },
                }
              : current,
          );
          onChanged?.();
        }}
      />
    );
  }

  function checks(contract: ContractView, companyId: string) {
    return (
      <ContractQualityPanel
        key={
          stamp +
          ':' +
          opportunityId +
          ':' +
          contract.version.id +
          ':' +
          (contract.version.decision?.kind === 'APPROVE'
            ? contract.version.decision.qualityRun.id
            : 'review')
        }
        identity={identity}
        companyId={companyId}
        opportunityId={opportunityId}
        agreementId={contract.kind === 'CONTRACT' ? undefined : contract.id}
        binding={contractQualityRunBinding(contract)}
        initialRun={contract.version.latestQualityRun}
        mayRun={
          !contract.version.supersededByVersionId &&
          !addendumProtected &&
          !versionProtected &&
          !decisionProtected &&
          !signatureProtected &&
          !projectLinkProtected &&
          (contractPrepare ||
            holds(
              context,
              'company_contract_approver',
              'commercial.contract.approve',
            ))
        }
        protectedDecision={
          addendumProtected ||
          versionProtected ||
          decisionProtected ||
          signatureProtected ||
          projectLinkProtected
        }
        onRun={(run, action) => {
          setView((current) =>
            current.kind === 'ready'
              ? {
                  ...current,
                  contract: {
                    ...current.contract,
                    version: {
                      ...current.contract.version,
                      latestQualityRun: run,
                    },
                  },
                }
              : current,
          );
          if (action === 'run') onChanged?.();
        }}
        reject={reject}
        onProtectionChange={setQualityProtected}
      />
    );
  }
  if (!mayRead) return null;
  // The Precontract a ready main Contract records, or the Opportunity's listed one.
  const linkedPrecontractId =
    view.kind === 'ready'
      ? view.contract.kind === 'CONTRACT'
        ? (view.contract.precontract?.id ?? null)
        : null
      : view.kind === 'empty'
        ? (view.precontract?.id ?? null)
        : null;
  const contractVisible = dealStage ? dealStage === 'contract' : undefined;
  const deliveryVisible = dealStage ? dealStage === 'delivery' : undefined;
  return (
    <section className="contract-panel" aria-label={copy('title')}>
      <h4>{copy('title')}</h4>
      <p className="contract-banner">{copy('banner')}</p>
      {savedEarlyRevision?.stamp === stamp &&
        savedEarlyRevision.opportunityId === opportunityId &&
        savedEarlyRevision.identity === identity && (
          <p role="status">{versionCopy('success')}</p>
        )}
      {view.kind === 'loading' && <p role="status">{copy('loading')}</p>}
      {(view.kind === 'error' || view.kind === 'denied') && (
        <p role="alert">{copy(view.kind)}</p>
      )}
      {view.kind === 'empty' && (
        <>
          <p>{copy('empty')}</p>
          {view.precontract && (
            <section
              className="contract-precontract"
              aria-label={precontractCopy('section')}
            >
              <h5>{precontractCopy('section')}</h5>
              <p>
                {precontractCopy('reference')}{' '}
                {formatNumber(view.precontract.illustrativeReference)} ·{' '}
                {versionCopy('versionLabel')}{' '}
                {formatNumber(view.precontract.versionNumber)} ·{' '}
                {decisionCopy(
                  view.precontract.decisionState === 'APPROVED'
                    ? 'approved'
                    : view.precontract.decisionState === 'REJECTED'
                      ? 'rejected'
                      : 'pending',
                )}{' '}
                ·{' '}
                {view.precontract.executionState === 'EXECUTED'
                  ? signatureCopy('executed')
                  : signatureCopy('pending')}
              </p>
              <button
                type="button"
                disabled={locked}
                onClick={() => setAgreementId(linkedPrecontractId)}
              >
                {precontractCopy('open')}
              </button>
            </section>
          )}
          <ContractStageContent visible={contractVisible}>
            {!view.precontract &&
              view.acceptedVersionId &&
              mayPrepare &&
              companyId && (
                <ContractPrecontractEditor
                  key={stamp + ':precontract-create'}
                  identity={identity}
                  companyId={companyId}
                  opportunityId={opportunityId}
                  acceptedVersionId={view.acceptedVersionId}
                  protectedCommand={
                    running ||
                    feedback === 'uncertain' ||
                    qualityProtected ||
                    decisionProtected ||
                    signatureProtected ||
                    projectLinkProtected ||
                    addendumProtected ||
                    versionProtected
                  }
                  reject={reject}
                  onProtectionChange={setPrecontractProtected}
                  onCreated={(id) => {
                    setPrecontractSuccessId(id);
                    setAgreementId(id);
                    onChanged?.();
                  }}
                />
              )}
            {!view.acceptedVersionId &&
              (dealStage ? !view.pendingSource : !mayPrepareDirect) && (
                <p>{copy('awaiting')}</p>
              )}
            {dealStage === undefined &&
              !view.acceptedVersionId &&
              mayPrepareDirect &&
              companyId &&
              currentClientId && (
                <ContractDirectEditor
                  key={stamp + pricingKey + ':direct-create'}
                  identity={identity}
                  companyId={companyId}
                  opportunityId={opportunityId}
                  mode={{ kind: 'create', clientId: currentClientId }}
                  protectedCommand={
                    running ||
                    qualityProtected ||
                    decisionProtected ||
                    signatureProtected ||
                    projectLinkProtected ||
                    addendumProtected
                  }
                  reject={reject}
                  onProtectionChange={setVersionProtected}
                  onCreated={(contract) => {
                    if (contract) {
                      setView({ kind: 'ready', contract, stamp, identity });
                      onChanged?.();
                    }
                  }}
                />
              )}
          </ContractStageContent>
        </>
      )}
      {view.kind === 'ready' &&
        view.stamp === stamp &&
        view.identity === identity &&
        view.contract.companyId === companyId &&
        view.contract.opportunityId === opportunityId &&
        companyId && (
          <>
            {view.contract.origin === 'OFFER_PREPARATION' && (
              <p>
                {preparationCopy('banner')}{' '}
                {preparationCopy(
                  view.contract.sourceOffer.eligibility.current &&
                    view.contract.sourceOffer.eligibility.response ===
                      'ACCEPTED'
                    ? 'accepted'
                    : view.contract.sourceOffer.eligibility.current &&
                        view.contract.sourceOffer.eligibility.response ===
                          'PENDING' &&
                        !view.contract.sourceOffer.eligibility
                          .pendingValidityElapsed
                      ? 'pending'
                      : 'unavailable',
                )}
              </p>
            )}
            {view.contract.kind === 'ADDENDUM' && (
              <button
                type="button"
                disabled={locked}
                onClick={() => {
                  setAddendumSuccessId(null);
                  setAgreementId(
                    view.contract.parent?.kind === 'PRECONTRACT'
                      ? view.contract.parent.id
                      : null,
                  );
                }}
              >
                {addendumCopy('back')}
              </button>
            )}
            {view.contract.kind === 'PRECONTRACT' && (
              <button
                type="button"
                disabled={locked}
                onClick={() => {
                  setPrecontractSuccessId(null);
                  setAgreementId(null);
                }}
              >
                {precontractCopy('back')}
              </button>
            )}
            {addendumSuccessId === view.contract.id && (
              <p role="status">{addendumCopy('success')}</p>
            )}
            {precontractSuccessId === view.contract.id && (
              <p role="status">{precontractCopy('success')}</p>
            )}
            {dealStage === undefined && (
              <ContractSummary contract={view.contract} />
            )}
            {linkedPrecontractId && (
              <button
                type="button"
                disabled={locked}
                onClick={() => setAgreementId(linkedPrecontractId)}
              >
                {precontractCopy('open')}
              </button>
            )}
            {dealStage && (
              <ContractStageContent visible={contractVisible}>
                {representation(view.contract, companyId)}
                <ContractSummary contract={view.contract} />
              </ContractStageContent>
            )}
            <ContractStageContent visible={contractVisible}>
              {view.contract.kind !== 'ADDENDUM' &&
                view.contract.version.executionState === 'EXECUTED' && (
                  <section aria-label={addendumCopy('title')}>
                    <h5>{addendumCopy('title')}</h5>
                    <ol>
                      {view.contract.addenda.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            disabled={locked}
                            onClick={() => {
                              setAddendumSuccessId(null);
                              setAgreementId(item.id);
                            }}
                          >
                            {addendumCopy('open')}{' '}
                            {formatNumber(item.addendumOrdinal)}
                          </button>{' '}
                          ·{' '}
                          {decisionCopy(
                            item.decisionState === 'APPROVED'
                              ? 'approved'
                              : item.decisionState === 'REJECTED'
                                ? 'rejected'
                                : 'pending',
                          )}{' '}
                          ·{' '}
                          {signatureCopy(
                            item.executionState === 'EXECUTED'
                              ? 'executed'
                              : 'pending',
                          )}
                        </li>
                      ))}
                    </ol>
                  </section>
                )}
              {contractPrepare &&
                clientRead &&
                !view.contract.version.supersededByVersionId &&
                (view.contract.kind === 'ADDENDUM'
                  ? view.contract.version.executionState !== 'EXECUTED'
                  : view.contract.version.executionState === 'EXECUTED') && (
                  <ContractAddendumEditor
                    key={
                      stamp +
                      pricingKey +
                      ':addendum:' +
                      view.contract.id +
                      ':' +
                      view.contract.revision
                    }
                    identity={identity}
                    companyId={companyId}
                    opportunityId={opportunityId}
                    contract={view.contract}
                    maySelectSnapshot={holdsPricingSnapshotRead(context)}
                    protectedCommand={
                      versionProtected ||
                      qualityProtected ||
                      decisionProtected ||
                      signatureProtected ||
                      projectLinkProtected
                    }
                    reject={reject}
                    onProtectionChange={setAddendumProtected}
                    onCreated={(id) => {
                      setAddendumSuccessId(id);
                      onChanged?.();
                      if (agreementId === id) {
                        void load();
                      } else setAgreementId(id);
                    }}
                  />
                )}

              <ContractVersionHistory
                key={stamp + ':history'}
                identity={identity}
                companyId={companyId}
                opportunityId={opportunityId}
                contract={view.contract}
                locked={locked || qualityProtected}
                reject={reject}
                onOpen={(versionId) => {
                  void load(versionId);
                }}
              />
              {(view.contract.origin === 'ACCEPTED_OFFER' ||
                view.contract.origin === 'OFFER_PREPARATION') && (
                <ContractVersionPanel
                  key={
                    stamp +
                    ':revision:' +
                    view.contract.version.id +
                    ':' +
                    view.contract.revision
                  }
                  identity={identity}
                  companyId={companyId}
                  opportunityId={opportunityId}
                  contract={view.contract}
                  mayRevise={
                    (view.contract.origin !== 'OFFER_PREPARATION' ||
                      mayPrepareEarly) &&
                    contractPrepare &&
                    (view.contract.origin === 'OFFER_PREPARATION' || clientRead)
                  }
                  protectedCommand={
                    qualityProtected ||
                    decisionProtected ||
                    signatureProtected ||
                    projectLinkProtected
                  }
                  reject={reject}
                  onProtectionChange={setVersionProtected}
                  onCreated={() => {
                    onChanged?.();
                    if (view.contract.origin === 'OFFER_PREPARATION')
                      setSavedEarlyRevision({ stamp, opportunityId, identity });
                    void load();
                  }}
                />
              )}

              {view.contract.origin === 'DIRECT' &&
                mayPrepareDirect &&
                !view.contract.version.supersededByVersionId &&
                view.contract.version.executionState !== 'EXECUTED' && (
                  <ContractDirectEditor
                    key={
                      stamp +
                      pricingKey +
                      ':direct-revise:' +
                      view.contract.version.id +
                      ':' +
                      view.contract.revision
                    }
                    identity={identity}
                    companyId={companyId}
                    opportunityId={opportunityId}
                    mode={{ kind: 'revise', contract: view.contract }}
                    protectedCommand={
                      qualityProtected ||
                      decisionProtected ||
                      signatureProtected ||
                      projectLinkProtected ||
                      addendumProtected
                    }
                    reject={reject}
                    onProtectionChange={setVersionProtected}
                    onCreated={() => {
                      onChanged?.();
                      void load();
                    }}
                  />
                )}
            </ContractStageContent>
            <ContractStageContent visible={contractVisible}>
              {!dealStage && (
                <>
                  {representation(view.contract, companyId)}
                  {internalDecision(view.contract, companyId)}
                </>
              )}
              <ContractSignaturePanel
                key={stamp + ':signature:' + view.contract.version.id}
                identity={identity}
                companyId={companyId}
                opportunityId={opportunityId}
                contract={view.contract}
                mayRecord={
                  !view.contract.version.supersededByVersionId &&
                  holds(
                    context,
                    'company_contract_approver',
                    'commercial.contract.signature.record',
                  )
                }
                protectedChecks={
                  addendumProtected ||
                  versionProtected ||
                  qualityProtected ||
                  decisionProtected ||
                  projectLinkProtected
                }
                reject={reject}
                onProtectionChange={setSignatureProtected}
                onSignature={(signature) => {
                  setView((current) =>
                    current.kind === 'ready'
                      ? {
                          ...current,
                          contract: {
                            ...current.contract,
                            revision: signature.revision,
                            version: {
                              ...current.contract.version,
                              executionState: 'EXECUTED',
                              signature,
                              latestQualityRun: signature.qualityRun,
                            },
                          },
                        }
                      : current,
                  );
                  onChanged?.();
                }}
              />
            </ContractStageContent>
            <ContractStageContent visible={deliveryVisible}>
              {view.contract.kind !== 'ADDENDUM' && (
                <ContractProjectsPanel
                  key={stamp + ':projects:' + view.contract.id}
                  missionPlan={{
                    actor,
                    onActorRevalidated,
                    onCompanyContextRejected,
                    onWorkspaceAccessRejected,
                  }}
                  identity={identity}
                  companyId={companyId}
                  opportunityId={opportunityId}
                  contract={view.contract}
                  opportunityTitle={opportunityTitle}
                  mayCreate={holds(
                    context,
                    'company_project_access',
                    'project.create',
                  )}
                  mayLink={
                    holds(
                      context,
                      'company_contract_preparer',
                      'commercial.contract.project.link',
                    ) &&
                    holds(context, 'company_project_access', 'project.read') &&
                    (clientRead ||
                      actor.workspacePermissions.includes('client.manage'))
                  }
                  protectedCommand={
                    addendumProtected ||
                    versionProtected ||
                    qualityProtected ||
                    decisionProtected ||
                    signatureProtected
                  }
                  reject={reject}
                  onProtectionChange={setProjectLinkProtected}
                  hideLinkedProjects={dealStage !== undefined}
                  onOpenProject={onOpenProject}
                  onReload={() => {
                    void load();
                  }}
                  onLinked={(link, project) => {
                    setView((current) =>
                      current.kind === 'ready'
                        ? {
                            ...current,
                            contract: {
                              ...current.contract,
                              revision: link.revision,
                              linkedProjects: [
                                {
                                  id: project.id,
                                  title: project.title,
                                  status: project.status,
                                  createdAt: project.createdAt,
                                  link,
                                },
                                ...current.contract.linkedProjects,
                              ],
                            },
                          }
                        : current,
                    );
                    onChanged?.();
                  }}
                />
              )}
            </ContractStageContent>
            {dealStage === undefined && checks(view.contract, companyId)}
          </>
        )}
      {view.kind === 'empty' &&
        ((view.acceptedVersionId && mayPrepare) ||
          (view.pendingSource && mayPrepareEarly)) && (
          <ContractStageContent visible={contractVisible}>
            <form onSubmit={(event) => void submit(event)}>
              {view.pendingSource && !view.acceptedVersionId && (
                <>
                  <p>{preparationCopy('banner')}</p>
                  <p>
                    {preparationCopy('source')}: {preparationCopy('offer')}{' '}
                    {formatNumber(view.pendingSource.illustrativeReference)} ·{' '}
                    {preparationCopy('version')}{' '}
                    {formatNumber(view.pendingSource.versionNumber)} ·{' '}
                    {preparationCopy('pending')}
                  </p>
                </>
              )}

              <label>
                {copy('start')}
                <input
                  type="date"
                  value={termStartsOn}
                  disabled={locked}
                  onChange={(event) => setStart(event.target.value)}
                />
              </label>
              <label>
                {copy('end')}
                <input
                  type="date"
                  value={termEndsOn}
                  disabled={locked}
                  onChange={(event) => setEnd(event.target.value)}
                />
              </label>
              <label>
                {copy('conditions')}
                <textarea
                  maxLength={4000}
                  value={specialConditions}
                  disabled={locked}
                  onChange={(event) => setConditions(event.target.value)}
                />
              </label>
              <button type="submit" disabled={running || precontractProtected}>
                {running
                  ? copy('running')
                  : feedback === 'uncertain'
                    ? copy('retry')
                    : view.pendingSource && !view.acceptedVersionId
                      ? preparationCopy('create')
                      : copy('create')}
              </button>
            </form>
          </ContractStageContent>
        )}
      {feedback && (
        <p role={feedback === 'success' ? 'status' : 'alert'}>
          {copy(feedback)}
        </p>
      )}
      <button
        type="button"
        disabled={locked || view.kind === 'loading'}
        onClick={() => {
          setFeedback(null);
          void load();
        }}
      >
        {copy('refresh')}
      </button>
    </section>
  );
}
function ContractSummary({ contract }: { contract: ContractView }) {
  const { version } = contract;
  const {
    formatCalendarDate: formatDate,
    formatNumber,
    formatDecimal,
  } = useContractRecordedValues();
  const directCopy = useContractDirectCopy();
  const copy = useContractCopy();
  const preparationCopy = useContractPreparationCopy();
  const addendumCopy = useContractAddendumCopy();
  const precontractCopy = useContractPrecontractCopy();
  const versionCopy = useContractVersionCopy();
  const decisionCopy = useContractDecisionCopy();
  const signatureCopy = useContractSignatureCopy();
  const ruleSetCopy = useContractRuleSetCopy();
  const source = contract.sourceOffer ?? contract.parent;
  return (
    <>
      {contract.kind === 'PRECONTRACT' && <h5>{precontractCopy('title')}</h5>}
      {contract.kind === 'ADDENDUM' && (
        <>
          <h5>
            {addendumCopy('itemTitle')} {formatNumber(contract.addendumOrdinal)}
          </h5>
          <p>
            {addendumCopy('parent')}:{' '}
            {formatNumber(contract.parent.illustrativeReference)}
          </p>
          <dl>
            <dt>{addendumCopy('summary')}</dt>
            <dd>{version.changeSummary}</dd>
          </dl>
        </>
      )}
      <p>
        {copy('reference')} {formatNumber(contract.illustrativeReference)} ·{' '}
        {versionCopy('versionLabel')} {formatNumber(version.versionNumber)}
      </p>
      <p>
        {decisionCopy(
          version.decisionState === 'APPROVED'
            ? 'approved'
            : version.decisionState === 'REJECTED'
              ? 'rejected'
              : 'pending',
        )}{' '}
        ·{' '}
        {version.executionState === 'EXECUTED'
          ? signatureCopy('executed')
          : copy('execution')}
      </p>
      <dl>
        <dt>
          {contract.origin === 'DIRECT'
            ? directCopy('title')
            : contract.kind === 'ADDENDUM'
              ? addendumCopy('parent')
              : contract.origin === 'OFFER_PREPARATION'
                ? preparationCopy('source')
                : copy('source')}
        </dt>
        <dd>
          {contract.origin === 'DIRECT' ? (
            directCopy('origin')
          ) : (
            <>
              {contract.origin === 'OFFER_PREPARATION'
                ? preparationCopy('offer')
                : copy('reference')}{' '}
              {source ? formatNumber(source.illustrativeReference) : null} ·{' '}
              {contract.origin === 'OFFER_PREPARATION'
                ? preparationCopy('version')
                : copy('sourceVersion')}{' '}
              {source ? formatNumber(source.versionNumber) : null}
            </>
          )}
        </dd>
        {contract.origin === 'DIRECT' && (
          <>
            <dt>{directCopy('reason')}</dt>
            <dd>{contract.directReason}</dd>
          </>
        )}
        <dt>{copy('issuer')}</dt>
        <dd>{version.issuingCompanyLabel}</dd>
        <dt>{copy('party')}</dt>
        <dd>
          {version.recipient.legalName}
          <br />
          {version.recipient.taxId ?? copy('missing')}
          <br />
          {version.recipient.legalAddress ?? copy('missing')}
        </dd>
        {contract.kind === 'CONTRACT' && (
          <>
            <dt>{precontractCopy('reference')}</dt>
            <dd>
              {contract.precontract
                ? formatNumber(contract.precontract.illustrativeReference)
                : copy('missing')}
            </dd>
          </>
        )}
        {contract.kind !== 'ADDENDUM' && (
          <>
            <dt>
              {contract.origin === 'OFFER_PREPARATION'
                ? preparationCopy('scope')
                : contract.origin === 'DIRECT'
                  ? directCopy('scope')
                  : copy('scope')}
            </dt>
            <dd>{version.scopeNote ?? copy('missing')}</dd>
            <dt>
              {contract.origin === 'OFFER_PREPARATION'
                ? preparationCopy('commercial')
                : contract.origin === 'DIRECT'
                  ? directCopy('commercial')
                  : copy('commercial')}
            </dt>
            <dd>{version.commercialConditions ?? copy('missing')}</dd>
            <dt>{copy('start')}</dt>
            <dd>
              {version.termStartsOn === null
                ? copy('missing')
                : formatDate(version.termStartsOn)}
            </dd>
            <dt>{copy('conditions')}</dt>
            <dd>{version.specialConditions ?? copy('missing')}</dd>
          </>
        )}
        {version.preliminaryWork && (
          <>
            <dt>{precontractCopy('scope')}</dt>
            <dd>{version.preliminaryWork.scope}</dd>
            <dt>{precontractCopy('financial')}</dt>
            <dd>{version.preliminaryWork.financialConditions}</dd>
            <dt>{precontractCopy('limits')}</dt>
            <dd>{version.preliminaryWork.limits}</dd>
          </>
        )}
        <dt>
          {contract.kind === 'ADDENDUM' ? addendumCopy('end') : copy('end')}
        </dt>
        <dd>
          {version.termEndsOn === null
            ? copy('missing')
            : formatDate(version.termEndsOn)}
        </dd>
        <dt>{ruleSetCopy('ruleSet')}</dt>
        <dd>
          {version.qualityRuleSet} v{version.qualityRuleSetVersion}
        </dd>
      </dl>
      {version.qualityRuleSetVersion === 2 && (
        <p>{ruleSetCopy('adjustedSnapshot')}</p>
      )}
      {version.pricingSnapshot ? (
        <>
          <div className="contract-price">
            <table>
              <caption>
                {contract.origin === 'OFFER_PREPARATION'
                  ? preparationCopy('price')
                  : contract.origin === 'DIRECT'
                    ? directCopy('snapshot')
                    : copy('price')}{' '}
                ({version.pricingSnapshot.currency})
              </caption>
              <thead>
                <tr>
                  <th>{copy('service')}</th>
                  <th>{copy('quantity')}</th>
                  <th>{copy('net')}</th>
                  <th>{copy('lineTax')}</th>
                </tr>
              </thead>
              <tbody>
                {version.pricingSnapshot.lines.map((line, index) => (
                  <tr key={index}>
                    <td>{line.serviceName}</td>
                    <td>{formatDecimal(line.quantity)}</td>
                    <td>{formatDecimal(line.lineNet)}</td>
                    <td>{formatDecimal(line.lineTax)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            {copy('subtotal')}:{' '}
            {formatDecimal(version.pricingSnapshot.subtotal)} · {copy('tax')}:{' '}
            {formatDecimal(version.pricingSnapshot.taxTotal)} · {copy('total')}:{' '}
            {formatDecimal(version.pricingSnapshot.total)}{' '}
            {version.pricingSnapshot.currency}
          </p>
        </>
      ) : (
        <p>{addendumCopy('noSnapshot')}</p>
      )}
      {contract.kind === 'ADDENDUM' && contract.linkedProjects.length > 0 && (
        <section aria-label={addendumCopy('linkedProjects')}>
          <h5>{addendumCopy('linkedProjects')}</h5>
          <ul>
            {contract.linkedProjects.map((project) => (
              <li key={project.id}>{project.title}</li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
