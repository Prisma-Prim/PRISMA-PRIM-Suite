import { useScopedOperationGroup } from '../api/use-scoped-operation';
import { useActorObservation } from '../api/use-actor-requests';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { ActorContext } from '../access-types';
import { grantOf, holds } from '../access/company-grants';
import type { BrowserIdentity } from '../access-composition';
import { createAuthenticatedApiClient } from '../api/authenticated-api-client';
import type { CopiedPilotTemplatePlan } from './project-template-response';
import {
  readMissionReview,
  readReviewHistory,
  type MissionReviewJudgment,
} from './mission-result-review-response';
import { useMissionReviewCopy } from './mission-result-review.copy';
import {
  MissionResultReviewForm,
  type ReviewAuthorityRefusal,
} from './MissionResultReviewForm';

interface Props {
  actor: ActorContext;
  identity: BrowserIdentity;
  projectId: string;
  plan: CopiedPilotTemplatePlan;
  onOpenTask?: (taskId: string) => void;
  renderReviewForm?: (view: {
    locked: boolean;
    children: ReactNode;
  }) => ReactNode;
  renderActivities?: (children: ReactNode) => ReactNode;
}
type Snapshot = ReturnType<typeof readMissionReview>;
type History = Extract<
  NonNullable<ReturnType<typeof readReviewHistory>>,
  { kind: 'available' }
>;
type Load =
  | { kind: 'loading' | 'error' | 'malformed' | 'denied' }
  | { kind: 'ready'; snapshot: Snapshot };

/** Only consumed read captures retire this protected region; Reviewer changes retire its form. */
export function MissionResultReview(props: Props) {
  const [session, setSession] = useState({
    identity: props.identity,
    generation: 0,
  });
  if (session.identity !== props.identity)
    setSession({
      identity: props.identity,
      generation: session.generation + 1,
    });
  const { actor } = props,
    c = actor.activeCompany;
  const key = JSON.stringify([
    session.generation,
    props.projectId,
    props.plan,
    actor.internalUserId,
    actor.workspaceId,
    actor.workspaceMembershipId,
    actor.active,
    actor.workspacePermissions.includes('client.manage'),
    c?.id,
    grantOf(c, 'company_project_access'),
    grantOf(c, 'company_task_manager'),
    grantOf(c, 'company_director_client_access'),
    grantOf(c, 'company_project_template_user'),
    grantOf(c, 'company_document_registrar'),
    grantOf(c, 'company_document_content_reader'),
    grantOf(c, 'company_mission_deliverable_access'),
  ]);
  return <MissionReviewScope key={key} {...props} />;
}
type ReadScope =
  | { kind: 'fresh'; generation: number }
  | { kind: 'writeRefused'; generation: number; reviewerKey: string }
  | { kind: 'sessionRefused'; generation: number };
interface ReaderProps extends Props {
  reviewerKey: string;
  deniedReviewerKey: string | null;
  onAuthorizationRefused: (status: ReviewAuthorityRefusal) => void;
}

/** A command refusal retires every held read before independently revalidating readable history. */
function MissionReviewScope(props: Props) {
  const copy = useMissionReviewCopy();
  const [scope, setScope] = useState<ReadScope>({
    kind: 'fresh',
    generation: 0,
  });
  const company = props.actor.activeCompany;
  const reviewerKey = JSON.stringify([
    grantOf(company, 'company_mission_result_reviewer'),
  ]);
  if (scope.kind === 'sessionRefused')
    return (
      <section
        className="project-template-plan mission-result-review"
        aria-label={copy('title')}
      >
        <h4>{copy('title')}</h4>
        <p role="alert">{copy('denied')}</p>
      </section>
    );
  return (
    <MissionReviewReader
      key={scope.generation}
      {...props}
      reviewerKey={reviewerKey}
      deniedReviewerKey={
        scope.kind === 'writeRefused' ? scope.reviewerKey : null
      }
      onAuthorizationRefused={(status) =>
        setScope((current) =>
          status === 'unauthorized'
            ? { kind: 'sessionRefused', generation: current.generation + 1 }
            : {
                kind: 'writeRefused',
                generation: current.generation + 1,
                reviewerKey,
              },
        )
      }
    />
  );
}

function MissionReviewReader({
  actor,
  identity,
  projectId,
  plan,
  onOpenTask,
  renderReviewForm,
  renderActivities,
  reviewerKey,
  deniedReviewerKey,
  onAuthorizationRefused,
}: ReaderProps) {
  const copy = useMissionReviewCopy();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [history, setHistory] = useState<History | null>(null);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [pending, setPending] = useState(false),
    [reload, setReload] = useState(0);
  const [older, setOlder] = useState<number | null>(null);
  const company = actor.activeCompany;
  const companyId = company?.id;
  const readOperations = useScopedOperationGroup('snapshot');
  const historyOperations = useScopedOperationGroup('older-history');
  const actorObservation = useActorObservation(actor);
  const sessions = useScopedOperationGroup(String(actorObservation));

  const retireProtectedRead = useCallback(() => {
    setLoad({ kind: 'denied' });
    setHistory(null);
  }, []);
  useEffect(() => {
    const operation = readOperations.beginLatest();
    if (!operation) return;
    const currentActor = sessions.capture();
    setPending(true);
    void (async () => {
      try {
        const api = await createAuthenticatedApiClient(identity);
        if (operation.signal.aborted) return;
        const response = await api.request(
          `/projects/${projectId}/mission-result-reviews`,
          { companyContextId: companyId, signal: operation.signal },
        );
        if (operation.signal.aborted) return;
        if (response.status === 'unauthorized') {
          retireProtectedRead();
          if (currentActor()) await identity.rejectSession();
          return;
        }
        if (response.status === 'forbidden' || response.status === 'notFound') {
          retireProtectedRead();
          return;
        }
        if (response.status !== 'ok') {
          setLoad({ kind: 'error' });
          return;
        }
        let snapshot: Snapshot;
        try {
          snapshot = readMissionReview(response.value, { projectId, plan });
        } catch {
          setLoad({ kind: 'malformed' });
          return;
        }
        setLoad({ kind: 'ready', snapshot });
        if (snapshot?.kind !== 'available') {
          setHistory(null);
          return;
        }
        const historyResponse = await api.request(
          `/projects/${projectId}/mission-result-reviews/history`,
          { companyContextId: companyId, signal: operation.signal },
        );
        if (operation.signal.aborted) return;
        if (historyResponse.status === 'unauthorized') {
          retireProtectedRead();
          if (currentActor()) await identity.rejectSession();
          return;
        }
        try {
          if (
            historyResponse.status === 'forbidden' ||
            historyResponse.status === 'notFound'
          ) {
            retireProtectedRead();
            return;
          }
          if (historyResponse.status !== 'ok')
            throw new Error('History unavailable');
          const page = readReviewHistory(historyResponse.value, plan);
          if (!page || page.kind === 'unavailable') {
            setLoad(
              page ? { kind: 'ready', snapshot: page } : { kind: 'error' },
            );
            setHistory(null);
            return;
          }
          setHistory(page);
          setHistoryFailed(false);
        } catch {
          setHistoryFailed(true);
          setHistory(null);
        }
      } catch {
        if (!operation.signal.aborted) setLoad({ kind: 'error' });
      } finally {
        operation.release();
        if (!operation.signal.aborted) setPending(false);
      }
    })();
    return operation.retire;
  }, [companyId, identity, projectId, plan, reload, retireProtectedRead]);
  useEffect(() => {
    if (older === null) return;
    const operation = historyOperations.beginLatest();
    if (!operation) return;
    const currentActor = sessions.capture();
    setPending(true);
    void (async () => {
      try {
        const api = await createAuthenticatedApiClient(identity);
        if (operation.signal.aborted) return;
        const response = await api.request(
          `/projects/${projectId}/mission-result-reviews/history?beforeRevision=${older}`,
          { companyContextId: companyId, signal: operation.signal },
        );
        if (operation.signal.aborted) return;
        if (response.status === 'unauthorized') {
          retireProtectedRead();
          if (currentActor()) await identity.rejectSession();
          return;
        }
        if (response.status === 'forbidden' || response.status === 'notFound') {
          retireProtectedRead();
          return;
        }
        if (response.status !== 'ok') throw new Error('History unavailable');
        const page = readReviewHistory(response.value, plan);
        if (!page || page.kind === 'unavailable') {
          setLoad(page ? { kind: 'ready', snapshot: page } : { kind: 'error' });
          setHistory(null);
          return;
        }
        if (page.batches.some((row) => row.reviewRevision >= older))
          throw new Error('Invalid history cursor');
        setHistory((current) => ({
          ...page,
          batches: [...(current?.batches ?? []), ...page.batches],
        }));
        setHistoryFailed(false);
      } catch {
        if (!operation.signal.aborted) setHistoryFailed(true);
      } finally {
        operation.release();
        if (!operation.signal.aborted) {
          setPending(false);
          setOlder(null);
        }
      }
    })();
    return operation.retire;
  }, [older, companyId, identity, projectId, plan, retireProtectedRead]);
  const snapshot = load.kind === 'ready' ? load.snapshot : null;
  const canWrite =
    deniedReviewerKey !== reviewerKey &&
    actor.active &&
    holds(
      company,
      'company_mission_result_reviewer',
      'project.mission_result.review',
    ) &&
    holds(
      company,
      'company_project_template_user',
      'project.template.pilot.read',
    ) &&
    holds(company, 'company_task_manager', 'task.read') &&
    holds(company, 'company_project_access', 'project.read');
  return (
    <section
      className="project-template-plan mission-result-review"
      aria-label={copy('title')}
    >
      <h4>{copy('title')}</h4>
      <p>{copy('notice')}</p>
      <button
        type="button"
        disabled={pending}
        onClick={() => setReload((n) => n + 1)}
      >
        {copy('reload')}
      </button>
      {pending && <p role="status">{copy('loading')}</p>}
      {load.kind !== 'ready' ? (
        <p role="alert">{copy(load.kind)}</p>
      ) : !snapshot ? (
        <p>{copy('empty')}</p>
      ) : snapshot.kind === 'unavailable' ? (
        <p>{copy('unavailable')}</p>
      ) : (
        <>
          {!snapshot.mutable && <p>{copy('closed')}</p>}
          {(() => {
            const activities = (
              <ol>
                {snapshot.activities.map((row) => (
                  <li key={row.taskId}>
                    <h5>
                      {row.key} — {row.title}
                    </h5>
                    <p>{row.activity}</p>
                    <p>{row.intendedResult}</p>
                    <p>{row.task.title}</p>
                    {row.result.current && (
                      <p>{row.result.current.declaration}</p>
                    )}
                    {row.latest ? (
                      <ReviewJudgment
                        judgment={row.latest}
                        current={row.latest.current}
                      />
                    ) : (
                      <p>{copy('none')}</p>
                    )}
                    {onOpenTask && (
                      <button
                        type="button"
                        onClick={() => onOpenTask(row.taskId)}
                      >
                        {copy('openTask')} — {row.key}
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            );
            return renderActivities ? renderActivities(activities) : activities;
          })()}
          {canWrite && (
            <MissionResultReviewForm
              captureSession={sessions.capture}
              key={reviewerKey}
              snapshot={snapshot}
              fresh={!pending}
              identity={identity}
              projectId={projectId}
              companyId={companyId}
              onAuthorizationRefused={onAuthorizationRefused}
              onConfirmed={() => setReload((n) => n + 1)}
              present={renderReviewForm}
            />
          )}
          <h5>{copy('history')}</h5>
          {historyFailed && <p role="alert">{copy('historyFailed')}</p>}
          {history?.batches.map((batch) => (
            <article key={batch.id}>
              <p>{batch.reviewRevision}</p>
              {batch.items.map((item) => (
                <ReviewJudgment key={item.id} judgment={item} />
              ))}
            </article>
          ))}
          {history?.hasMore && (
            <button
              type="button"
              disabled={pending}
              onClick={() => setOlder(history.nextBeforeRevision)}
            >
              {copy('older')}
            </button>
          )}
        </>
      )}
    </section>
  );
}
function ReviewJudgment({
  judgment,
  current,
}: {
  judgment: MissionReviewJudgment;
  current?: boolean;
}) {
  const copy = useMissionReviewCopy();
  return (
    <div>
      <p>
        {judgment.observedTask.title} — {copy(judgment.outcome)}
      </p>
      <p>{judgment.basis}</p>
      <p>
        {judgment.actor.displayName} — {judgment.occurredAt}
      </p>
      {current !== undefined && <p>{copy(current ? 'current' : 'stale')}</p>}
      {judgment.evidence.kind === 'EXTERNAL_REPORTED' ? (
        <>
          <p>{copy('EXTERNAL_REPORTED')}</p>
          <p>{judgment.evidence.reference}</p>
          <p>{copy('externalNotice')}</p>
        </>
      ) : (
        <>
          <p>{copy('DECLARED_RESULT')}</p>
          <p>{judgment.evidence.result.declaration}</p>
          <p>
            {judgment.evidence.result.reference.title} —{' '}
            {judgment.evidence.result.reference.versionNumber}
          </p>
        </>
      )}
    </div>
  );
}
