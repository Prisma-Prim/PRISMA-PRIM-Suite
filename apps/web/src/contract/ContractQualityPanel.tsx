import { useRequestLifetime } from '../api/use-actor-requests';
import { useScopedOperationGroup } from '../api/use-scoped-operation';
import {
  useContractQualityCopy,
  useContractQualityRuleLabel,
} from './contract-quality.copy';
import { useInterfaceLocale } from '../localization/interface-locale';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BrowserIdentity } from '../access-composition';
import {
  createAuthenticatedApiClient,
  conflictCode,
  type ApiResult,
} from '../api/authenticated-api-client';
import {
  readContractQualityRun,
  readContractQualityHistory,
  type ContractQualityRunBinding,
  type ContractQualityRunView,
} from './contract-quality-response';
type State =
  | 'idle'
  | 'running'
  | 'uncertain'
  | 'denied'
  | 'unavailable'
  | 'superseded'
  | 'conflict'
  | 'invalid'
  | 'error'
  | 'loading';
export function ContractQualityPanel({
  identity,
  companyId,
  opportunityId,
  agreementId,
  binding,
  initialRun,
  mayRun,
  reject,
  onProtectionChange,
  onRun,
  protectedDecision = false,
}: {
  identity: BrowserIdentity;
  companyId: string;
  opportunityId: string;
  agreementId?: string;
  binding: ContractQualityRunBinding;
  initialRun: ContractQualityRunView | null;
  mayRun: boolean;
  protectedDecision?: boolean;
  onRun?: (run: ContractQualityRunView, action: 'run' | 'reopen') => void;
  onProtectionChange: (protectedCommand: boolean) => void;
  reject: (
    result: ApiResult<unknown>,
    signal: AbortSignal,
  ) => Promise<'unauthorized' | 'forbidden' | undefined>;
}) {
  const lifetime = useRequestLifetime(
    identity,
    JSON.stringify([
      identity.loaded,
      identity.signedIn,
      companyId,
      opportunityId,
      agreementId,
      binding.versionId,
    ]),
  );
  const operations = useScopedOperationGroup(String(lifetime));
  const callbacks = useRef({ reject, onRun });
  useLayoutEffect(() => {
    callbacks.current = { reject, onRun };
  });
  const copy = useContractQualityCopy();
  const ruleLabel = useContractQualityRuleLabel();
  const { locale } = useInterfaceLocale();
  const formatInstant = (value: string) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'medium',
      timeZone: 'UTC',
    }).format(new Date(value));
  const [run, setRun] = useState(initialRun);
  const [history, setHistory] = useState<{
    items: ContractQualityRunView[];
    nextCursor: string | null;
  } | null>(null);
  const [state, setState] = useState<State>('idle');
  const attempt = useRef<{ body: string; key: string } | undefined>(undefined);
  useEffect(() => {
    onProtectionChange(state === 'running' || state === 'uncertain');
  }, [state, onProtectionChange]);
  useEffect(
    () => () => {
      onProtectionChange(false);
    },
    [onProtectionChange],
  );
  const base = `/contracts/opportunities/${encodeURIComponent(opportunityId)}${agreementId ? '/agreements/' + encodeURIComponent(agreementId) : ''}/versions/${encodeURIComponent(binding.versionId)}/quality-checks`;
  async function execute(
    action:
      | { kind: 'run' }
      | { kind: 'history'; cursor: string | null }
      | { kind: 'reopen'; id: string },
  ) {
    if (
      operations.isPending() ||
      protectedDecision ||
      state === 'running' ||
      state === 'loading' ||
      (state === 'uncertain' && action.kind !== 'run')
    )
      return;
    if (action.kind === 'run' && !mayRun) return;
    const command =
      action.kind === 'run'
        ? (attempt.current ?? { body: '{}', key: crypto.randomUUID() })
        : null;
    if (command) attempt.current = command;
    const request = operations.beginLatest();
    if (!request) return;
    const rejected = callbacks.current.reject;
    setState(action.kind === 'run' ? 'running' : 'loading');
    try {
      const api = await createAuthenticatedApiClient(identity);
      if (request.signal.aborted) return;
      const path =
        action.kind === 'history' && action.cursor
          ? base + '?cursor=' + encodeURIComponent(action.cursor)
          : action.kind === 'reopen'
            ? base + '/' + encodeURIComponent(action.id)
            : base;
      const result = await api.request(path, {
        companyContextId: companyId,
        signal: request.signal,
        ...(command
          ? {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                'idempotency-key': command.key,
              },
              body: command.body,
            }
          : {}),
      });
      if (request.signal.aborted) return;
      const denied = await rejected(result, request.signal);
      if (request.signal.aborted) return;
      if (denied) {
        attempt.current = undefined;
        setRun(null);
        setHistory(null);
        setState('denied');
      } else if (result.status === 'ok') {
        if (action.kind === 'history')
          setHistory(readContractQualityHistory(result.value, binding));
        else {
          const recorded = readContractQualityRun(result.value, binding);
          if (action.kind === 'reopen' && recorded.id !== action.id)
            throw new Error('Mismatched Contract run.');
          setRun(recorded);
          request.release();
          callbacks.current.onRun?.(recorded, action.kind);
        }
        attempt.current = undefined;
        setState('idle');
      } else if (result.status === 'notFound') {
        attempt.current = undefined;
        setRun(null);
        setHistory(null);
        setState('unavailable');
      } else if (result.status === 'conflict') {
        attempt.current = undefined;
        setRun(null);
        setHistory(null);
        setState(
          conflictCode(result) === 'CONTRACT_VERSION_SUPERSEDED'
            ? 'superseded'
            : 'conflict',
        );
      } else if (result.status === 'validation') {
        attempt.current = undefined;
        setState('invalid');
      } else setState(command ? 'uncertain' : 'error');
    } catch {
      if (!request.signal.aborted) {
        setRun(null);
        setHistory(null);
        setState(command ? 'uncertain' : 'error');
      }
    } finally {
      request.release();
    }
  }
  const busy =
    protectedDecision ||
    state === 'running' ||
    state === 'loading' ||
    state === 'uncertain';
  const denied =
    state === 'denied' || state === 'unavailable' || state === 'superseded';
  const outcome = run?.results.some((item) => item.status === 'ERROR')
    ? 'errors'
    : run?.results.some((item) => item.status === 'WARNING')
      ? 'warnings'
      : 'success';
  return (
    <section className="contract-quality" aria-label={copy('title')}>
      <h5>{copy('title')}</h5>
      {!run && state === 'idle' && <p>{copy('empty')}</p>}
      {state !== 'idle' && (
        <p
          role={state === 'running' || state === 'loading' ? 'status' : 'alert'}
        >
          {copy(state)}
        </p>
      )}
      {run && (
        <>
          <p role="status">{copy(outcome)}</p>
          <dl>
            <dt>{copy('version')}</dt>
            <dd>
              <code>{run.contractVersionId}</code>
            </dd>
            <dt>{copy('ruleSet')}</dt>
            <dd>
              {run.ruleSet} v{run.ruleSetVersion}
            </dd>
            <dt>{copy('evaluatedAt')}</dt>
            <dd>
              <time dateTime={run.evaluatedAt}>
                {formatInstant(run.evaluatedAt)}
              </time>
            </dd>
            <dt>{copy('actor')}</dt>
            <dd>
              <code>{run.actorWorkspaceMembershipId}</code>
            </dd>
          </dl>
          <ul>
            {run.results.map((item) => (
              <li key={item.code}>
                <span>{ruleLabel(item.code)}</span>{' '}
                <strong>{copy(item.status)}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
      {mayRun && !denied && (
        <button
          type="button"
          disabled={state === 'running' || state === 'loading'}
          onClick={() => void execute({ kind: 'run' })}
        >
          {state === 'uncertain'
            ? copy('retry')
            : state === 'running'
              ? copy('running')
              : copy('run')}
        </button>
      )}
      {!denied && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void execute({ kind: 'history', cursor: null })}
        >
          {copy('history')}
        </button>
      )}
      {history && (
        <>
          <ul>
            {history.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void execute({ kind: 'reopen', id: item.id })}
                >
                  {copy('reopen')} ·{' '}
                  <time dateTime={item.evaluatedAt}>
                    {formatInstant(item.evaluatedAt)} (UTC)
                  </time>
                </button>
              </li>
            ))}
          </ul>
          {history.nextCursor && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void execute({ kind: 'history', cursor: history.nextCursor })
              }
            >
              {copy('next')}
            </button>
          )}
        </>
      )}
    </section>
  );
}
