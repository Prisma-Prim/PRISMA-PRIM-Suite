import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { BrowserIdentity } from '../access-composition';
import { createAuthenticatedApiClient } from '../api/authenticated-api-client';
import { useRequestLifetime } from '../api/use-actor-requests';
import { useScopedOperationGroup } from '../api/use-scoped-operation';
import type { ContractRejection } from './use-contract-access-recovery';
import { useContractCopy } from './contract.copy';
import { useContractDecisionCopy } from './contract-decision.copy';
import type { ContractView } from './contract-response';
import { useContractSignatureCopy } from './contract-signature.copy';

type ContractVersionState = Pick<
  ContractView['version'],
  'decisionState' | 'executionState'
>;
const DECISION_LABELS = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
} as const satisfies Record<ContractVersionState['decisionState'], string>;
const EXECUTION_LABELS = {
  NOT_EXECUTED: 'pending',
  EXECUTED: 'executed',
} as const satisfies Record<ContractVersionState['executionState'], string>;

type DocumentView =
  | { kind: 'closed' | 'loading' | 'denied' | 'error' }
  | { kind: 'ready'; html: string; sha256: string };

export function ContractRepresentationViewer({
  identity,
  companyId,
  opportunityId,
  contractId,
  versionId,
  versionState,
  kind,
  preparation = false,
  autoOpen = false,
  review,
  reject,
}: {
  identity: BrowserIdentity;
  companyId: string;
  opportunityId: string;
  contractId: string;
  versionId: string;
  /** The viewed version's own recorded state, shown outside the exact bytes. */
  versionState: ContractVersionState;
  kind: ContractView['kind'];
  preparation?: boolean;
  autoOpen?: boolean;
  review?: { checks: ReactNode; decision: ReactNode };
  reject: ContractRejection;
}) {
  const copy = useContractCopy();
  const decisionCopy = useContractDecisionCopy();
  const signatureCopy = useContractSignatureCopy();
  const [view, setView] = useState<DocumentView>({ kind: 'closed' });
  const [requestNumber, setRequestNumber] = useState(0);
  const lifetime = useRequestLifetime(
    identity,
    JSON.stringify([
      identity.loaded,
      identity.signedIn,
      companyId,
      opportunityId,
      contractId,
      versionId,
      kind,
      preparation,
    ]),
  );
  const reads = useScopedOperationGroup(String(lifetime));
  const callbacks = useRef({ reject });
  useLayoutEffect(() => {
    callbacks.current = { reject };
  });
  useEffect(() => {
    if (!autoOpen && requestNumber === 0) return;
    const request = reads.beginLatest();
    if (!request) return;
    const { signal } = request;
    const rejected = callbacks.current.reject;
    setView({ kind: 'loading' });
    void (async () => {
      try {
        const api = await createAuthenticatedApiClient(identity);
        if (signal.aborted) return;
        const result = await api.request(
          `/contracts/opportunities/${encodeURIComponent(opportunityId)}${kind === 'CONTRACT' ? '' : '/agreements/' + encodeURIComponent(contractId)}/versions/${encodeURIComponent(versionId)}/representation`,
          { companyContextId: companyId, signal },
        );
        if (signal.aborted) return;
        if (await rejected(result, signal)) {
          if (!signal.aborted) setView({ kind: 'denied' });
          return;
        }
        if (signal.aborted) return;
        if (result.status !== 'ok') {
          setView({ kind: result.status === 'notFound' ? 'denied' : 'error' });
          return;
        }
        setView({
          kind: 'ready',
          ...readRepresentation({
            value: result.value,
            contractId,
            versionId,
            kind,
            preparation,
          }),
        });
      } catch {
        if (!signal.aborted) setView({ kind: 'error' });
      } finally {
        request.release();
      }
    })();
    return request.retire;
  }, [
    requestNumber,
    autoOpen,
    identity,
    companyId,
    opportunityId,
    contractId,
    versionId,
    kind,
    preparation,
    reads,
  ]);
  const document = (
    <section className="contract-representation" aria-label={copy('document')}>
      <button
        type="button"
        disabled={view.kind === 'loading'}
        onClick={() => setRequestNumber((number) => number + 1)}
      >
        {requestNumber === 0 ? copy('openDocument') : copy('reloadDocument')}
      </button>
      {view.kind === 'loading' && (
        <p role="status">{copy('documentLoading')}</p>
      )}
      {(view.kind === 'denied' || view.kind === 'error') && (
        <p role="alert">
          {view.kind === 'denied' ? copy('denied') : copy('documentError')}
        </p>
      )}
      {view.kind === 'ready' && (
        <>
          <p>
            {decisionCopy(DECISION_LABELS[versionState.decisionState])} ·{' '}
            {signatureCopy(EXECUTION_LABELS[versionState.executionState])}
          </p>
          {versionState.decisionState === 'PENDING' && (
            <p>{decisionCopy('draft')}</p>
          )}
          <p>
            {copy('checksum')}: <code>{view.sha256}</code>
          </p>
          <iframe
            title={copy('document')}
            sandbox=""
            referrerPolicy="no-referrer"
            srcDoc={view.html}
          />
        </>
      )}
    </section>
  );
  if (!review) return document;
  return (
    <div className="clarity-contract-review">
      {document}
      <div className="clarity-contract-review-actions">
        {review.checks}
        <fieldset disabled={view.kind !== 'ready'}>{review.decision}</fieldset>
      </div>
    </div>
  );
}
const BINDINGS = {
  CONTRACT: {
    templateCode: 'CONTRACT_ILLUSTRATIVE',
    clauses: [
      'CL_SUBJECT',
      'CL_PRICE',
      'CL_TERM',
      'CL_CONDITIONS',
      'CL_GENERAL',
    ],
  },
  PRECONTRACT: {
    templateCode: 'PRECONTRACT_ILLUSTRATIVE',
    clauses: [
      'CL_SUBJECT',
      'CL_PRICE',
      'CL_TERM',
      'CL_CONDITIONS',
      'CL_PRELIMINARY_WORK',
      'CL_GENERAL',
    ],
  },
  ADDENDUM: {
    templateCode: 'ADDENDUM_ILLUSTRATIVE',
    clauses: [
      'CL_SUBJECT',
      'CL_PRICE',
      'CL_TERM',
      'CL_CONDITIONS',
      'CL_CHANGE',
      'CL_GENERAL',
    ],
  },
} as const satisfies Record<
  ContractView['kind'],
  { templateCode: string; clauses: readonly string[] }
>;
function readRepresentation({
  value,
  contractId,
  versionId,
  kind,
  preparation,
}: {
  value: unknown;
  contractId: string;
  versionId: string;
  kind: ContractView['kind'];
  preparation: boolean;
}) {
  const binding =
    kind === 'CONTRACT' && preparation
      ? {
          ...BINDINGS.CONTRACT,
          templateCode: 'CONTRACT_PREPARATION_ILLUSTRATIVE',
        }
      : BINDINGS[kind];
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('Invalid Contract representation.');
  if (
    !('contractId' in value) ||
    value.contractId !== contractId ||
    !('contractVersionId' in value) ||
    value.contractVersionId !== versionId ||
    !('templateCode' in value) ||
    value.templateCode !== binding.templateCode ||
    !('templateVersion' in value) ||
    value.templateVersion !== 1 ||
    !('html' in value) ||
    typeof value.html !== 'string' ||
    !value.html.length ||
    !('sha256' in value) ||
    typeof value.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(value.sha256)
  )
    throw new Error('Invalid exact Contract representation.');
  if (
    !('clauseVersions' in value) ||
    !Array.isArray(value.clauseVersions) ||
    value.clauseVersions.length !== binding.clauses.length
  )
    throw new Error('Invalid Contract clause bindings.');
  const codes: readonly string[] = binding.clauses;
  if (
    !value.clauseVersions.every(
      (entry: unknown, index) =>
        typeof entry === 'object' &&
        entry !== null &&
        !Array.isArray(entry) &&
        'code' in entry &&
        entry.code === codes[index] &&
        'version' in entry &&
        entry.version === 1 &&
        Object.keys(entry).length === 2,
    )
  )
    throw new Error('Invalid Contract clause bindings.');
  return { html: value.html, sha256: value.sha256 };
}
