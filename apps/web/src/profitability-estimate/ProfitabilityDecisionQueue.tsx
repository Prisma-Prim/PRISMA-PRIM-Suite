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
  type ComponentProps,
  type ReactNode,
} from 'react';
import type { DecisionQueueState } from '../commercial-decision-queue/PendingDecisionQueue';
import { createAuthenticatedApiClient } from '../api/authenticated-api-client';
import { useInterfaceLocale } from '../localization/interface-locale';
import { ProfitabilityEstimatePanel } from './ProfitabilityEstimatePanel';
import {
  profitabilityAuthority,
  profitabilityContextKey,
} from './profitability-contract';
import {
  parseDecisionQueue,
  type DecisionQueuePage,
  type DecisionQueueItem,
} from './profitability-decision-queue-response';
import { useDecisionQueueCopy } from './profitability-decision-queue.copy';
import './profitability-estimate.css';

type Props = Pick<
  ComponentProps<typeof ProfitabilityEstimatePanel>,
  | 'actor'
  | 'identity'
  | 'onCompanyContextRejected'
  | 'onActorRevalidated'
  | 'onWorkspaceAccessRejected'
>;
type View =
  | { kind: 'loading' | 'error' | 'denied' }
  | { kind: 'ready'; page: DecisionQueuePage };
/** The Clarity Today presentation of this same owner (#1532). */
type Presentation = (queue: DecisionQueueState<DecisionQueueItem>) => ReactNode;

export function ProfitabilityDecisionQueue({
  present,
  ...props
}: Props & { present?: Presentation }) {
  const generation = useRequestLifetime(props.identity, 'decision-queue');

  if (
    !props.identity.loaded ||
    !props.identity.signedIn ||
    !props.actor.activeCompany ||
    !profitabilityAuthority(props.actor).decide
  )
    return null;
  return (
    <QueueOwner
      key={`${profitabilityContextKey(props.actor)}:${generation}`}
      {...props}
      company={props.actor.activeCompany}
      present={present}
    />
  );
}
function QueueOwner({
  present,
  ...props
}: Props & {
  company: NonNullable<Props['actor']['activeCompany']>;
  present?: Presentation;
}) {
  const copy = useDecisionQueueCopy();
  const { formatDateTime } = useInterfaceLocale();
  const id = useId();
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [selected, setSelected] = useState<DecisionQueueItem>();
  const [protectedWork, setProtectedWork] = useState(false);
  const reads = useScopedOperationGroup('queue-page');
  const heading = useRef<HTMLHeadingElement>(null);
  const callbacks = useRef(props);
  useLayoutEffect(() => {
    callbacks.current = props;
  });
  const capturedAccess = useCapturedAccessRejection({
    ...props,
    onActorRevalidated: props.onActorRevalidated ?? (() => undefined),
    companyContextId: props.company.id,
    scope: 'decision-queue',
  });
  const rejection = useRef(capturedAccess);
  useLayoutEffect(() => {
    rejection.current = capturedAccess;
  });
  const retire = useCallback(() => {
    reads.retire();
    setView({ kind: 'denied' });
    setSelected(undefined);
  }, [reads]);
  const load = useCallback(
    async (cursor: string | undefined, focus = false) => {
      reads.retire();
      const controller = reads.beginLatest();
      if (!controller) return;
      const recover = rejection.current;
      setView({ kind: 'loading' });
      setSelected(undefined);
      try {
        const api = await createAuthenticatedApiClient(
          callbacks.current.identity,
        );
        if (controller.signal.aborted) return;
        const result = await api.request(
          `/profitability-estimate-decision-queue${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
          { companyContextId: props.company.id, signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        if (
          result.status === 'unauthorized' ||
          result.status === 'forbidden' ||
          result.status === 'notFound'
        ) {
          setView({ kind: 'denied' });
          await recover(result, controller.signal);
          return;
        }
        if (result.status !== 'ok') {
          setView({ kind: 'error' });
          return;
        }
        setView({
          kind: 'ready',
          page: parseDecisionQueue(result.value, {
            workspaceId: props.actor.workspaceId,
            companyId: props.company.id,
          }),
        });
      } catch {
        if (!controller.signal.aborted) setView({ kind: 'error' });
      } finally {
        if (!controller.signal.aborted && focus) heading.current?.focus();
        controller.release();
      }
    },
    [props.actor.workspaceId, props.company.id, reads],
  );
  const cursor = cursors.at(-1);
  useEffect(() => {
    void load(undefined);
    return () => reads.retire();
  }, [load]);
  function move(next: (string | undefined)[]) {
    setCursors(next);
    void load(next.at(-1), true);
  }
  if (present)
    return present({
      view,
      page: cursors.length,
      heading,
      refresh: () => move([undefined]),
      previous: () => {
        if (cursors.length > 1) move(cursors.slice(0, -1));
      },
      next: () => {
        if (view.kind === 'ready' && view.page.nextCursor)
          move([...cursors, view.page.nextCursor]);
      },
      retry: () => void load(cursor, true),
      renderReview: (item, controls) => (
        <ProfitabilityEstimatePanel
          {...props}
          opportunityId={item.opportunityId}
          requestedVersionId={item.versionId}
          onProtectedWorkChange={controls.reportProtectedWork}
          onProtectedAccessRejected={() => {
            retire();
            controls.close();
          }}
        />
      ),
    });
  return (
    <section
      className="profitability-decision-queue"
      aria-labelledby={`${id}-title`}
    >
      <h2 id={`${id}-title`} tabIndex={-1} ref={heading}>
        {copy.title}
      </h2>
      <p>{props.company.displayName}</p>
      <p>{copy.introduction}</p>
      {selected ? (
        <>
          <button
            type="button"
            disabled={protectedWork}
            onClick={() => void load(cursor, true)}
          >
            {copy.back}
          </button>
          <p>
            {selected.opportunityTitle} — {copy.version}{' '}
            {selected.versionNumber}
          </p>
          <ProfitabilityEstimatePanel
            {...props}
            opportunityId={selected.opportunityId}
            requestedVersionId={selected.versionId}
            onProtectedWorkChange={setProtectedWork}
            onProtectedAccessRejected={retire}
          />
        </>
      ) : (
        <>
          <button
            type="button"
            disabled={view.kind === 'loading'}
            onClick={() => move([undefined])}
          >
            {copy.refresh}
          </button>
          <p role="status">
            {copy.page} {cursors.length}
            {view.kind === 'loading' ? ` — ${copy.loading}` : ''}
          </p>
          {view.kind === 'error' || view.kind === 'denied' ? (
            <>
              <p role="alert">
                {view.kind === 'error' ? copy.error : copy.denied}
              </p>
              <button type="button" onClick={() => void load(cursor, true)}>
                {copy.retry}
              </button>
            </>
          ) : null}
          {view.kind === 'ready' ? (
            <>
              <p>{copy.loaded}</p>
              {view.page.items.length === 0 ? (
                <p>{copy.empty}</p>
              ) : (
                <ol className="profitability-history">
                  {view.page.items.map((item) => (
                    <li key={item.versionId}>
                      <strong>{item.opportunityTitle}</strong>
                      <p>
                        {copy.version} {item.versionNumber} —{' '}
                        {item.versionNumber === item.latestVersionNumber
                          ? copy.latest
                          : copy.earlier}
                      </p>
                      <p>
                        {copy.submitted}: {formatDateTime(item.createdAt)}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          heading.current?.focus();
                          setSelected(item);
                        }}
                      >
                        {copy.open} {item.versionNumber}
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              <div className="profitability-queue-pages">
                <button
                  type="button"
                  disabled={cursors.length < 2}
                  onClick={() => move(cursors.slice(0, -1))}
                >
                  {copy.previous}
                </button>
                <button
                  type="button"
                  disabled={!view.page.nextCursor}
                  onClick={() => {
                    if (view.page.nextCursor)
                      move([...cursors, view.page.nextCursor]);
                  }}
                >
                  {copy.next}
                </button>
              </div>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
