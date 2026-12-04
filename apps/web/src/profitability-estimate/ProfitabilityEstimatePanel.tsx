import { useRequestLifetime } from '../api/use-actor-requests';
import { useScopedOperationGroup } from '../api/use-scoped-operation';
import { useCapturedAccessRejection } from '../api/use-captured-access-rejection';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { BrowserIdentity } from '../access-composition';
import type { ActorContext } from '../access-types';
import {
  createAuthenticatedApiClient,
  type ApiResult,
} from '../api/authenticated-api-client';
import { useInterfaceLocale } from '../localization/interface-locale';
import type { VersionOpening } from '../presentation/version-opening';
import { ProfitabilityForm } from './ProfitabilityForm';
import { ProfitabilityVersionDetail } from './ProfitabilityVersionDetail';
import {
  parseEstimateHistory,
  parseEstimateVersion,
  profitabilityAuthority,
  profitabilityContextKey,
  type DecisionCode,
  type EstimateHistory,
  type EstimateInputs,
  type EstimateVersion,
} from './profitability-contract';
import { useProfitabilityCopy } from './profitability.copy';
import './profitability-estimate.css';

type Props = {
  actor: ActorContext;
  identity: BrowserIdentity;
  opportunityId: string;
  /** Lays the decision out beside the exact version it decides. */
  besideVersion?: boolean;
  /** After a confirmed version or decision. */
  onChanged?: () => void;
  onProtectedWorkChange?: (protectedWork: boolean) => void;
  onVersionOpenBlocked?: (blocked: boolean) => void;
  onProtectedAccessRejected?: () => void;
  onCompanyContextRejected: (companyContextId: string) => void;
  onActorRevalidated?: (actor: ActorContext) => Promise<void> | void;
  onWorkspaceAccessRejected?: () => Promise<void> | void;
} & (
  | {
      requestedVersionId?: never;
      /** Opens the latest version once the history is read. */
      openLatest?: boolean;
      /**
       * Opens an exact version in place, as the history does, with the
       * history and editor available. The version on screen stays untouched.
       */
      openVersion?: VersionOpening;
    }
  | { requestedVersionId: string; openLatest?: never; openVersion?: never }
);
type View =
  | { kind: 'loading' | 'error' | 'denied' }
  | { kind: 'ready'; history: EstimateHistory };
type Command = { path: string; payload: string; key: string } & (
  | { kind: 'submit' }
  | {
      kind: 'decision';
      versionId: string;
      versionNumber: number;
      code: DecisionCode;
    }
);
type Mutation =
  | { kind: 'idle' | 'invalid' | 'stale' | 'saved' | 'decided' }
  | { kind: 'sending' | 'uncertain'; command: Command };

export function ProfitabilityEstimatePanel(props: Props) {
  const authority = profitabilityAuthority(props.actor);
  const identityGeneration = useRequestLifetime(props.identity, 'estimate');

  if (
    !authority.read ||
    !props.identity.loaded ||
    !props.identity.signedIn ||
    !props.actor.activeCompany
  )
    return null;
  return (
    <ProfitabilityEstimateOwner
      key={`${profitabilityContextKey(props.actor)}:${props.opportunityId}:${props.requestedVersionId ?? 'history'}:${identityGeneration}`}
      {...props}
      company={props.actor.activeCompany}
      authority={authority}
    />
  );
}

function ProfitabilityEstimateOwner({
  actor,
  identity,
  opportunityId,
  requestedVersionId,
  besideVersion = false,
  openLatest = false,
  openVersion,
  onChanged,
  onProtectedWorkChange,
  onVersionOpenBlocked,
  onProtectedAccessRejected,
  company,
  authority,
  onCompanyContextRejected,
  onActorRevalidated = () => undefined,
  onWorkspaceAccessRejected = () => undefined,
}: Props & {
  company: NonNullable<ActorContext['activeCompany']>;
  authority: ReturnType<typeof profitabilityAuthority>;
}) {
  const copy = useProfitabilityCopy();
  const { formatDateTime } = useInterfaceLocale();
  const fieldId = useId();
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [mutation, setMutation] = useState<Mutation>({ kind: 'idle' });
  const [selected, setSelected] = useState<EstimateVersion>();
  const [correction, setCorrection] = useState<EstimateVersion>();
  const [editorGeneration, setEditorGeneration] = useState(0);
  const [confirmationRevision, setConfirmationRevision] = useState(0);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState(false);
  const reads = useScopedOperationGroup('history-source');
  const histories = useScopedOperationGroup('older-history');
  const details = useScopedOperationGroup('exact-version');
  const writes = useScopedOperationGroup('estimate-command');
  const callbacks = useRef({
    onProtectedAccessRejected,
    onCompanyContextRejected,
    onActorRevalidated,
    onWorkspaceAccessRejected,
  });
  useLayoutEffect(() => {
    callbacks.current = {
      onProtectedAccessRejected,
      onCompanyContextRejected,
      onActorRevalidated,
      onWorkspaceAccessRejected,
    };
  });
  const capturedAccess = useCapturedAccessRejection({
    actor,
    identity,
    companyContextId: company.id,
    scope: `${opportunityId}:${requestedVersionId ?? 'history'}`,
    onCompanyContextRejected,
    onActorRevalidated,
    onWorkspaceAccessRejected,
  });
  const rejection = useRef(capturedAccess);
  useLayoutEffect(() => {
    rejection.current = capturedAccess;
  });

  const basePath = `/opportunities/${encodeURIComponent(opportunityId)}/profitability-estimates`;
  const scope = {
    workspaceId: actor.workspaceId,
    companyId: company.id,
    opportunityId,
  };
  const busy = reading || mutation.kind === 'sending';
  const locked =
    busy || mutation.kind === 'uncertain' || mutation.kind === 'stale';
  const writeProtected =
    mutation.kind === 'sending' || mutation.kind === 'uncertain';
  const decisionProtected =
    writeProtected && mutation.command.kind === 'decision';
  useLayoutEffect(() => {
    onProtectedWorkChange?.(decisionProtected);
    return () => onProtectedWorkChange?.(false);
  }, [decisionProtected, onProtectedWorkChange]);
  useLayoutEffect(() => {
    onVersionOpenBlocked?.(writeProtected);
    return () => onVersionOpenBlocked?.(false);
  }, [writeProtected, onVersionOpenBlocked]);

  const request = useCallback(
    async (
      path: string,
      signal: AbortSignal,
      command?: Command,
    ): Promise<ApiResult<unknown> | undefined> => {
      const api = await createAuthenticatedApiClient(identity);
      if (signal.aborted) return undefined;
      return api.request(path, {
        companyContextId: company.id,
        signal,
        ...(command
          ? {
              method: 'POST',
              body: command.payload,
              headers: {
                'content-type': 'application/json',
                'idempotency-key': command.key,
              },
            }
          : {}),
      });
    },
    [company.id, identity],
  );

  const reject = useCallback(
    async (
      result: ApiResult<unknown>,
      signal: AbortSignal,
      recover: ReturnType<typeof useCapturedAccessRejection>,
    ) => {
      if (signal.aborted) return true;
      if (
        result.status !== 'unauthorized' &&
        result.status !== 'forbidden' &&
        result.status !== 'notFound'
      )
        return false;
      // Close the protected projection before any asynchronous actor refresh.
      setView({ kind: 'denied' });
      setSelected(undefined);
      setCorrection(undefined);
      setMutation({ kind: 'idle' });
      callbacks.current.onProtectedAccessRejected?.();
      await recover(result, signal);
      return true;
    },
    [company.id, identity],
  );

  const load = useCallback(
    async (exactVersionId = requestedVersionId) => {
      const controller = reads.beginLatest();
      if (!controller) return;
      histories.retire();
      details.retire();
      const recover = rejection.current;
      setView({ kind: 'loading' });
      setSelected(undefined);
      setConfirmationRevision((current) => current + 1);
      setMutation({ kind: 'idle' });
      setReadError(false);
      try {
        const result = await request(basePath, controller.signal);
        if (
          !result ||
          controller.signal.aborted ||
          (await reject(result, controller.signal, recover))
        )
          return;
        if (result.status !== 'ok') {
          setView({ kind: 'error' });
          return;
        }
        const history = parseEstimateHistory(result.value, {
          workspaceId: actor.workspaceId,
          companyId: company.id,
          opportunityId,
        });
        if (exactVersionId) {
          const exact = await request(
            `${basePath}/versions/${encodeURIComponent(exactVersionId)}`,
            controller.signal,
          );
          if (
            !exact ||
            controller.signal.aborted ||
            (await reject(exact, controller.signal, recover))
          )
            return;
          if (exact.status !== 'ok')
            throw new Error('Exact estimate unavailable.');
          const version = parseEstimateVersion(exact.value, {
            workspaceId: actor.workspaceId,
            companyId: company.id,
            opportunityId,
          });
          if (version.id !== exactVersionId)
            throw new Error('Unexpected exact profitability Version.');
          setSelected(version);
        } else if (openLatest) setSelected(history.items[0]);
        setView({ kind: 'ready', history });
      } catch {
        if (!controller.signal.aborted) setView({ kind: 'error' });
      } finally {
        controller.release();
        if (!controller.signal.aborted)
          setReading(histories.isPending() || details.isPending());
      }
    },
    [
      actor.workspaceId,
      basePath,
      company.id,
      opportunityId,
      requestedVersionId,
      openLatest,
      reject,
      request,
    ],
  );

  const latestOpening = useRef(openVersion);
  const startedOpening = useRef<VersionOpening | undefined>(undefined);
  useLayoutEffect(() => {
    latestOpening.current = openVersion;
  });
  useEffect(() => {
    const opening = latestOpening.current;
    startedOpening.current = opening;
    void load(opening?.versionId);
    return () => {
      reads.retire();
      histories.retire();
      details.retire();
      writes.retire();
    };
  }, [load]);
  useEffect(() => {
    if (!openVersion || view.kind === 'loading' || reading) return;
    // The request never waits for a write: later, it could replace newer work.
    if (
      selected?.id === openVersion.versionId ||
      startedOpening.current === openVersion ||
      writeProtected
    ) {
      openVersion.end();
      return;
    }
    startedOpening.current = openVersion;
    const { versionId } = openVersion;
    // A stale or failed history needs the full reload its own button makes.
    if (view.kind !== 'ready' || mutation.kind === 'stale')
      void load(versionId);
    else
      void read(
        `${basePath}/versions/${encodeURIComponent(versionId)}`,
        'detail',
        versionId,
      );
  }, [
    openVersion,
    view.kind,
    reading,
    selected?.id,
    mutation.kind,
    writeProtected,
    basePath,
    load,
  ]);

  async function read(
    path: string,
    kind: 'older' | 'detail',
    versionId?: string,
  ) {
    if (view.kind !== 'ready' || locked) return;
    const controller = (kind === 'older' ? histories : details).beginLatest();
    if (!controller) return;
    const recover = rejection.current;
    setReading(true);
    setReadError(false);
    try {
      const result = await request(path, controller.signal);
      if (
        !result ||
        controller.signal.aborted ||
        (await reject(result, controller.signal, recover))
      )
        return;
      if (controller.signal.aborted) return;
      if (result.status !== 'ok') {
        setReadError(true);
        return;
      }
      if (kind === 'detail') {
        const detail = parseEstimateVersion(result.value, scope);
        if (detail.id !== versionId)
          throw new Error('Unexpected exact profitability version.');
        setSelected(detail);
        setView((current) =>
          current.kind === 'ready'
            ? {
                ...current,
                history: {
                  ...current.history,
                  items: current.history.items.map((item) =>
                    item.id === detail.id ? detail : item,
                  ),
                },
              }
            : current,
        );
      } else {
        const page = parseEstimateHistory(result.value, scope);
        const last = view.history.items.at(-1);
        if (
          page.items.some(
            (item) => item.versionNumber >= (last?.versionNumber ?? Infinity),
          ) ||
          page.items.some((item) =>
            view.history.items.some((existing) => existing.id === item.id),
          )
        )
          throw new Error('Invalid continued profitability history.');
        setView((current) =>
          current.kind === 'ready'
            ? {
                ...current,
                history: {
                  ...page,
                  items: [...current.history.items, ...page.items],
                },
              }
            : current,
        );
      }
    } catch {
      if (!controller.signal.aborted) setReadError(true);
    } finally {
      controller.release();
      if (!controller.signal.aborted)
        setReading(histories.isPending() || details.isPending());
    }
  }

  async function execute(command: Command) {
    if (view.kind !== 'ready' || busy || writes.isPending()) return;
    const controller = writes.beginLatest();
    if (!controller) return;
    reads.retire();
    histories.retire();
    details.retire();
    const recover = rejection.current;
    const current = writes.capture();
    let timedOut = false;
    const timeout = window.setTimeout(() => {
      timedOut = true;
      controller.retire();
    }, 15_000);
    setMutation({ kind: 'sending', command });
    // Aborting our local wait cannot prove a rollback. The exact command remains retryable.
    try {
      const result = await request(command.path, controller.signal, command);
      if (!current()) return;
      if (!result || controller.signal.aborted) {
        setMutation({ kind: 'uncertain', command });
        return;
      }
      if (await reject(result, controller.signal, recover)) return;
      if (result.status === 'validation') {
        setMutation({ kind: 'invalid' });
        return;
      }
      if (result.status === 'conflict') {
        setMutation({ kind: 'stale' });
        return;
      }
      if (result.status !== 'ok') {
        setMutation({ kind: 'uncertain', command });
        return;
      }
      const version = parseEstimateVersion(result.value, scope);
      if (
        command.kind === 'decision' &&
        (version.id !== command.versionId ||
          version.versionNumber !== command.versionNumber ||
          version.decision?.code !== command.code)
      )
        throw new Error('Unexpected Director decision response.');
      if (
        command.kind === 'submit' &&
        version.versionNumber !== (view.history.latestVersionNumber ?? 0) + 1
      )
        throw new Error('Unexpected profitability successor.');
      setView({
        kind: 'ready',
        history: {
          ...view.history,
          latestVersionNumber:
            command.kind === 'submit'
              ? version.versionNumber
              : view.history.latestVersionNumber,
          items:
            command.kind === 'submit'
              ? [version, ...view.history.items]
              : view.history.items.map((item) =>
                  item.id === version.id ? version : item,
                ),
        },
      });
      setSelected(version);
      if (command.kind === 'submit') setCorrection(version);
      setMutation({ kind: command.kind === 'submit' ? 'saved' : 'decided' });
      onChanged?.();
    } catch {
      if (current() && (!controller.signal.aborted || timedOut))
        setMutation({ kind: 'uncertain', command });
    } finally {
      window.clearTimeout(timeout);
      controller.release();
    }
  }

  function submit(inputs: EstimateInputs) {
    if (view.kind !== 'ready' || locked || !authority.create) return;
    void execute({
      kind: 'submit',
      path: basePath,
      payload: JSON.stringify({
        expectedLatestVersionNumber: view.history.latestVersionNumber,
        ...inputs,
      }),
      key: crypto.randomUUID(),
    });
  }
  function decide(version: EstimateVersion, code: DecisionCode) {
    if (!authority.decide || locked || version.decision !== null) return;
    void execute({
      kind: 'decision',
      versionId: version.id,
      versionNumber: version.versionNumber,
      code,
      path: `${basePath}/versions/${encodeURIComponent(version.id)}/decision`,
      payload: JSON.stringify({
        expectedVersionNumber: version.versionNumber,
        expectedDecision: null,
        code,
      }),
      key: crypto.randomUUID(),
    });
  }
  const versionDetail = selected ? (
    <ProfitabilityVersionDetail
      version={selected}
      besideVersion={besideVersion}
      disabled={locked}
      mayDecide={authority.decide}
      mayCreate={authority.create && !requestedVersionId}
      onDecide={(code) => decide(selected, code)}
      onCorrection={() => {
        setCorrection(selected);
        setEditorGeneration((current) => current + 1);
        setMutation({ kind: 'idle' });
      }}
    />
  ) : null;
  return (
    <section
      className="profitability-estimate"
      aria-labelledby={`${fieldId}-title`}
    >
      <h3 id={`${fieldId}-title`}>{copy('title')}</h3>
      <p>
        {copy('company')}: <strong>{company.displayName}</strong>
      </p>
      <p>{copy('boundary')}</p>
      {view.kind === 'loading' ? <p role="status">{copy('loading')}</p> : null}
      {view.kind === 'error' || view.kind === 'denied' ? (
        <p role="alert">{copy(view.kind === 'error' ? 'error' : 'denied')}</p>
      ) : null}
      {view.kind !== 'loading' ? (
        <button type="button" onClick={() => void load()} disabled={busy}>
          {copy('reload')}
        </button>
      ) : null}
      {view.kind === 'ready' ? (
        <>
          {mutation.kind === 'invalid' ? (
            <p id={`${fieldId}-error`} role="alert">
              {copy('validation')}
            </p>
          ) : null}
          {mutation.kind === 'stale' ? (
            <p role="alert">{copy('stale')}</p>
          ) : null}
          {mutation.kind === 'sending' ? (
            <p role="status">{copy('saving')}</p>
          ) : null}
          {mutation.kind === 'saved' || mutation.kind === 'decided' ? (
            <p role="status">{copy(mutation.kind)}</p>
          ) : null}
          {mutation.kind === 'uncertain' ? (
            <div role="alert">
              <p>{copy('uncertain')}</p>
              <button
                type="button"
                onClick={() => void execute(mutation.command)}
              >
                {copy('retry')}
              </button>
            </div>
          ) : null}
          <p>
            {copy('latest')}: {view.history.latestVersionNumber ?? '—'}
          </p>
          {/* Beside its decision, the version to decide comes first. */}
          {besideVersion ? versionDetail : null}
        </>
      ) : null}
      {authority.create && !requestedVersionId && view.kind !== 'denied' ? (
        <div hidden={view.kind !== 'ready'}>
          <ProfitabilityForm
            key={`${correction?.id ?? 'first'}:${editorGeneration}`}
            initialInputs={correction?.inputs}
            confirmationRevision={confirmationRevision}
            disabled={locked || view.kind !== 'ready'}
            invalid={mutation.kind === 'invalid'}
            errorId={`${fieldId}-error`}
            onInvalid={() => setMutation({ kind: 'invalid' })}
            onSubmit={submit}
          />
        </div>
      ) : null}
      {view.kind === 'ready' ? (
        <>
          {!requestedVersionId ? (
            <>
              <h4>{copy('history')}</h4>
              {view.history.items.length === 0 ? (
                <p>{copy('empty')}</p>
              ) : (
                <ol className="profitability-history">
                  {view.history.items.map((version) => (
                    <li key={version.id}>
                      <strong>
                        {copy('version')} {version.versionNumber}
                      </strong>
                      <p>
                        {copy('decision')}:{' '}
                        {copy(version.decision?.code ?? 'awaiting')}
                      </p>
                      <p>
                        {copy('author')}:{' '}
                        <span className="profitability-reference">
                          {version.createdByWorkspaceMembershipId}
                        </span>{' '}
                        — {formatDateTime(version.createdAt)}
                      </p>
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() =>
                          void read(
                            `${basePath}/versions/${encodeURIComponent(version.id)}`,
                            'detail',
                            version.id,
                          )
                        }
                      >
                        {copy('open')} {version.versionNumber}
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              {readError ? <p role="alert">{copy('error')}</p> : null}
              {reading ? <p role="status">{copy('loading')}</p> : null}
              {view.history.nextCursor ? (
                <button
                  type="button"
                  disabled={locked}
                  onClick={() =>
                    void read(
                      `${basePath}?cursor=${encodeURIComponent(view.history.nextCursor ?? '')}`,
                      'older',
                    )
                  }
                >
                  {copy('more')}
                </button>
              ) : null}
            </>
          ) : null}
          {besideVersion ? null : versionDetail}
        </>
      ) : null}
    </section>
  );
}
