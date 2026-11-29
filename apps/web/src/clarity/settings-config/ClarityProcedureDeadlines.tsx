import { Pencil } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BrowserIdentity } from '../../access-composition';
import type { ActorContext } from '../../access-types';
import { createAuthenticatedApiClient } from '../../api/authenticated-api-client';
import { handleAuthenticatedAccessRejection } from '../../api/latest-authenticated-request';
import {
  useActorObservation,
  useRequestLifetime,
} from '../../api/use-actor-requests';
import { useAuthorityLifetime } from '../../access/use-authority-lifetime';
import { useScopedOperation } from '../../api/use-scoped-operation';
import {
  DEADLINE_KINDS,
  wrongDeadlineDay,
  type DeadlineSetVersion,
} from '../../certification/certification-exchanges';
import { useExchangeCopy } from '../../certification/certification-exchanges.copy';
import { deadlineLabel } from '../../certification/CertificationExchanges';
import {
  useDeadlineAdministration,
  type DeadlineQuery,
} from '../../certification/use-deadline-administration';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import { ClarityField } from '../components/ClarityField';
import { ClaritySidePanel } from '../components/ClaritySidePanel';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { useSettingsConfigCopy } from './settings-config.copy';
import './settings-config.css';

type Props = Readonly<{
  actor: ActorContext;
  identity: BrowserIdentity;
  onActorRevalidated: (actor: ActorContext) => Promise<void> | void;
  onCompanyContextRejected: (companyId: string) => void;
  onWorkspaceAccessRejected: () => Promise<void> | void;
}>;

/**
 * Procedure deadlines in the Settings console (EX-233): the active
 * Company's certification procedure deadlines in calendar days, their next
 * version saved from a side panel and the history of versions, through the
 * Case dossier's deadline administration. A refusal rechecks the actor;
 * once a newer Actor is observed, that recovery forwards nothing.
 */
export function ClarityProcedureDeadlines({
  actor,
  identity,
  ...handlers
}: Props) {
  const t = useExchangeCopy();
  const copy = useSettingsConfigCopy();
  const { formatDateTime } = useInterfaceLocale();
  const companyId = actor.activeCompany?.id;
  const scope = String(
    useRequestLifetime(
      identity,
      JSON.stringify([
        actor.workspaceId,
        actor.workspaceMembershipId,
        companyId,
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
  const query: DeadlineQuery = async (_slot, signal, path, post) => {
    const recoveryCurrent = captureRecovery();
    const api = await createAuthenticatedApiClient(identity);
    signal.throwIfAborted();
    const result = await api.request(
      path,
      post
        ? {
            companyContextId: companyId,
            signal,
            method: 'POST',
            body: post.body,
            headers: {
              'idempotency-key': post.key,
              'content-type': 'application/json',
            },
          }
        : { companyContextId: companyId, signal, cache: 'no-store' },
    );
    if (
      !signal.aborted &&
      (result.status === 'unauthorized' || result.status === 'forbidden')
    ) {
      const recoverySignal = recovery.begin();
      if (recoverySignal)
        void handleAuthenticatedAccessRejection({
          result,
          identity,
          companyContextId: companyId,
          signal: recoverySignal,
          onActorRevalidated: (next) =>
            callbacks.current.onActorRevalidated(next),
          onCompanyContextRejected: (id) =>
            callbacks.current.onCompanyContextRejected(id),
          onWorkspaceAccessRejected: () =>
            callbacks.current.onWorkspaceAccessRejected(),
          isCurrent: () => !recoverySignal.aborted && recoveryCurrent(),
        }).catch(() => undefined);
    }
    return result;
  };
  const deadlines = useDeadlineAdministration({
    scope,
    enabled: true,
    query,
    onSaved: () => undefined,
  });
  const { view, feedback, draft } = deadlines;
  const [editing, setEditing] = useState(false);
  // Each access scope reads the set once; its own operation retires the last.
  useEffect(() => {
    void deadlines.load();
  }, [scope]);
  // A saved version closes the form.
  const [seen, setSeen] = useState(feedback);
  if (feedback !== seen) {
    setSeen(feedback);
    if (feedback.status === 'saved') setEditing(false);
  }
  const saving = feedback.status === 'saving';
  const days = (
    set: DeadlineSetVersion,
    kind: (typeof DEADLINE_KINDS)[number],
  ) => {
    const value = set.days[kind];
    return value === null
      ? t('adminNotConfigured')
      : formatMessage(t('adminDayCount'), { days: value });
  };
  const message = (() => {
    switch (feedback.status) {
      case 'saved':
        return (
          <p className="clarity-settings-status" role="status">
            {formatMessage(t('adminSaved'), { version: feedback.version })}
          </p>
        );
      case 'invalid':
      case 'unchanged':
        return (
          <p className="clarity-settings-alert" role="alert">
            {t(
              feedback.status === 'invalid' ? 'adminInvalid' : 'adminUnchanged',
            )}
          </p>
        );
      case 'stale':
        return (
          <div className="clarity-settings-alert" role="alert">
            <p>{t('adminStale')}</p>
            <ClarityButton onClick={() => void deadlines.load()}>
              {t('adminReload')}
            </ClarityButton>
          </div>
        );
      case 'uncertain':
        return (
          <div className="clarity-settings-alert" role="alert">
            <p>{t('adminUncertain')}</p>
            <ClarityButton
              onClick={() => void deadlines.save({ retry: true, busy: false })}
            >
              {t('adminRetry')}
            </ClarityButton>
          </div>
        );
      case 'saving':
      case 'idle':
        return null;
    }
  })();
  if (view.status !== 'ready')
    return view.status === 'denied' ? (
      <ClarityErrorState title={t('adminDenied')} />
    ) : view.status === 'unavailable' ? (
      <ClarityErrorState
        title={t('adminUnavailable')}
        action={
          <ClarityButton onClick={() => void deadlines.load()}>
            {t('adminRetry')}
          </ClarityButton>
        }
      />
    ) : (
      <ClarityLoadingState label={t('adminLoading')} />
    );
  const current = view.history.current;
  return (
    <div className="clarity-config">
      <ClarityCard
        title={t('adminTitle')}
        actions={
          <ClarityButton
            variant="quiet"
            size="small"
            className="clarity-config-soft"
            onClick={() => setEditing(true)}
          >
            <Pencil aria-hidden="true" />
            {copy.edit}
          </ClarityButton>
        }
      >
        {!editing && message}
        <div className="clarity-table-wrap">
          <table className="clarity-table clarity-config-table">
            <thead>
              <tr>
                <th scope="col">{copy.columnDeadline}</th>
                <th scope="col">{copy.columnDays}</th>
              </tr>
            </thead>
            <tbody>
              {DEADLINE_KINDS.map((kind) => (
                <tr key={kind}>
                  <td data-label={copy.columnDeadline}>
                    {t(deadlineLabel(kind))}
                  </td>
                  <td data-label={copy.columnDays}>
                    {current ? days(current, kind) : t('adminNotConfigured')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="clarity-settings-hint">
          {current
            ? formatMessage(copy.deadlineVersion, {
                version: current.version,
                by: current.configuredBy.displayName,
                at: formatDateTime(current.configuredAt),
              })
            : copy.noDeadlineVersion}
        </p>
      </ClarityCard>
      <ClarityCard title={t('adminHistoryTitle')}>
        {view.history.history.length === 0 ? (
          <ClarityEmptyState title={copy.noDeadlineVersion} />
        ) : (
          <ol
            className="clarity-config-timeline"
            aria-label={t('adminHistoryTitle')}
          >
            {view.history.history.map((set) => (
              <li key={set.version}>
                <strong>
                  {DEADLINE_KINDS.map(
                    (kind) => `${t(deadlineLabel(kind))}: ${days(set, kind)}`,
                  ).join(' · ')}
                </strong>
                <small>
                  {formatMessage(copy.deadlineVersion, {
                    version: set.version,
                    by: set.configuredBy.displayName,
                    at: formatDateTime(set.configuredAt),
                  })}
                </small>
              </li>
            ))}
          </ol>
        )}
      </ClarityCard>
      {editing && (
        <ClaritySidePanel
          title={t('adminTitle')}
          description={t('adminHelp')}
          dismissible={!saving && feedback.status !== 'uncertain'}
          onClose={() => setEditing(false)}
        >
          <form
            className="clarity-settings-form"
            aria-label={t('adminTitle')}
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void deadlines.save({ retry: false, busy: false });
            }}
          >
            {message}
            {DEADLINE_KINDS.map((kind) => (
              <ClarityField
                key={kind}
                label={formatMessage(t('adminDays'), {
                  name: t(deadlineLabel(kind)),
                })}
              >
                {(control) => (
                  <input
                    {...control}
                    className="clarity-input"
                    inputMode="numeric"
                    value={draft[kind]}
                    disabled={saving}
                    aria-invalid={
                      feedback.status === 'invalid' &&
                      wrongDeadlineDay(draft[kind])
                        ? true
                        : undefined
                    }
                    onChange={(event) =>
                      deadlines.editDraft({
                        ...draft,
                        [kind]: event.target.value,
                      })
                    }
                  />
                )}
              </ClarityField>
            ))}
            <div className="clarity-settings-actions">
              <ClarityButton type="submit" variant="primary" disabled={saving}>
                {saving ? t('saving') : t('adminSubmit')}
              </ClarityButton>
            </div>
          </form>
        </ClaritySidePanel>
      )}
    </div>
  );
}
