import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { runLatestAuthenticatedRequest } from '../../api/latest-authenticated-request';
import { useRequestLifetime } from '../../api/use-actor-requests';
import { useScopedOperation } from '../../api/use-scoped-operation';
import type {
  CompanyModelContentBase,
  CompanyModelDraftBase,
} from '../../company-model/company-model-kind';
import {
  readExactModelVersion,
  readModelHistory,
  type CompanyModel,
  type CompanyModelHistory,
  type CompanyModelVersion as Version,
} from '../../company-model/company-model-response';
import { useModelAccessRejection } from '../../company-model/ModelAccessLifetime';
import { CompanyModelVersion } from '../../company-model/CompanyModelVersion';
import type { CompanyModelBodyProps } from '../../company-model/CompanyModelWorkspace';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { ClarityBadge, type ClarityTone } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClaritySidePanel } from '../components/ClaritySidePanel';
import {
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { useSettingsConfigCopy } from './settings-config.copy';

type OfferProps<
  Content extends CompanyModelContentBase,
  Draft extends CompanyModelDraftBase,
> = CompanyModelBodyProps<Content, Draft> & {
  current: CompanyModel<Content>;
  epoch: { current: number };
};

type Read<T> =
  { kind: 'loading' | 'error' | 'unavailable' } | { kind: 'ready'; value: T };

function useOfferRead<
  T,
  Content extends CompanyModelContentBase,
  Draft extends CompanyModelDraftBase,
>({
  identity,
  kind,
  authority,
  captureRecovery,
  epoch,
  current,
}: OfferProps<Content, Draft>) {
  const [state, setState] = useState<Read<T>>({ kind: 'loading' });
  const lifetime = useRequestLifetime(
    identity,
    JSON.stringify([kind.path, authority.key, current.revision]),
  );
  const operation = useScopedOperation(String(lifetime));
  const rejectAccess = useModelAccessRejection();
  const load = useCallback(
    (path: string, decode: (value: unknown) => T) => {
      const signal = operation.begin();
      if (!signal) return;
      const revision = epoch.current;
      const recoveryCurrent = captureRecovery();
      setState({ kind: 'loading' });
      void runLatestAuthenticatedRequest({
        identity,
        signal,
        execute: (api, signal) =>
          api.request(path, { companyContextId: authority.companyId, signal }),
        onResult: (result) => {
          if (epoch.current !== revision) return;
          if (result.status === 'ok') {
            setState({ kind: 'ready', value: decode(result.value) });
          } else if (
            result.status === 'unauthorized' ||
            result.status === 'forbidden'
          ) {
            setState({ kind: 'unavailable' });
            if (recoveryCurrent()) rejectAccess(result);
          } else {
            setState({
              kind: result.status === 'notFound' ? 'unavailable' : 'error',
            });
          }
        },
        onError: () => {
          if (epoch.current === revision) setState({ kind: 'error' });
        },
      });
    },
    [
      authority.companyId,
      captureRecovery,
      epoch,
      identity,
      operation,
      rejectAccess,
    ],
  );
  return { state, load };
}

type HistoryRow = CompanyModelHistory['versions'][number];

export function OfferModelVersions<
  Content extends CompanyModelContentBase,
  Draft extends CompanyModelDraftBase,
>(
  props: OfferProps<Content, Draft> & {
    blocked: boolean;
    onOpen: (id: string) => void;
    onDecide: (outcome: 'APPROVE' | 'REJECT') => void;
    onWithdraw: () => void;
    onCopyHead: () => void;
  },
) {
  const {
    kind,
    authority,
    current,
    blocked,
    onOpen,
    onDecide,
    onWithdraw,
    onCopyHead,
  } = props;
  const { head, activeVersion } = current;
  const copy = kind.useCopy();
  const config = useSettingsConfigCopy();
  const { formatNumber, formatDateTime } = useInterfaceLocale();
  const { state, load } = useOfferRead<CompanyModelHistory, Content, Draft>(
    props,
  );
  const historyPath = kind.path + '/versions';
  const fetchHistory = useCallback(
    (previous?: CompanyModelHistory) => {
      const after = previous?.versions.at(-1)?.versionNumber;
      load(
        previous?.nextCursor
          ? historyPath + '?cursor=' + encodeURIComponent(previous.nextCursor)
          : historyPath,
        (value) => {
          const page = readModelHistory(value);
          if (
            page.versions.some(
              (row) =>
                row.versionNumber > head.versionNumber ||
                (after !== undefined && row.versionNumber >= after),
            )
          )
            throw new Error('Unexpected Offer model history order.');
          return {
            versions: [...(previous?.versions ?? []), ...page.versions],
            nextCursor: page.nextCursor,
          };
        },
      );
    },
    [head.versionNumber, historyPath, load],
  );
  useEffect(() => {
    if (!blocked) fetchHistory();
  }, [blocked, fetchHistory]);

  type Row = Pick<
    HistoryRow,
    'id' | 'versionNumber' | 'serviceTitle' | 'decision'
  > &
    Partial<Pick<HistoryRow, 'actor' | 'recordedAt'>>;
  const latest: Row = { ...head, serviceTitle: head.content.serviceTitle };
  const previous =
    state.kind === 'ready'
      ? state.value.versions.filter(
          (row) => row.id !== head.id && row.id !== activeVersion?.id,
        )
      : [];
  const active =
    activeVersion && activeVersion.id !== head.id
      ? state.kind === 'ready'
        ? (state.value.versions.find((row) => row.id === activeVersion.id) ?? {
            ...activeVersion,
            decision: null,
          })
        : { ...activeVersion, decision: null }
      : null;
  const rows: Row[] = [...(active ? [active] : []), latest, ...previous];
  return (
    <>
      <div className="clarity-table-wrap">
        <table className="clarity-table clarity-config-table">
          <thead>
            <tr>
              <th scope="col">{config.columnVersion}</th>
              <th scope="col">{config.columnCreatedBy}</th>
              <th scope="col">{config.columnState}</th>
              <th scope="col">
                <span className="clarity-visually-hidden">
                  {config.actions}
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const isHead = row.id === head.id;
              const isActive = row.id === activeVersion?.id;
              let status: { label: string; tone: ClarityTone };
              if (isActive) status = { label: config.inUse, tone: 'success' };
              else if (isHead && head.withdrawal)
                status = { label: copy('withdrawn'), tone: 'neutral' };
              else if (row.decision?.outcome === 'REJECT')
                status = { label: copy('rejected'), tone: 'danger' };
              else if (isHead && !head.decision)
                status = { label: copy('pending'), tone: 'warning' };
              else
                status = { label: config.historicalVersion, tone: 'neutral' };
              return (
                <tr key={row.id}>
                  <td data-label={config.columnVersion}>
                    <span className="clarity-settings-cell-stack">
                      <strong>
                        {formatMessage(copy('version'), {
                          number: formatNumber(row.versionNumber),
                        })}
                      </strong>
                      <small className="clarity-config-literal">
                        {row.serviceTitle}
                      </small>
                    </span>
                  </td>
                  <td data-label={config.columnCreatedBy}>
                    {row.actor && row.recordedAt && (
                      <span className="clarity-settings-cell-stack">
                        <span>{row.actor.displayName}</span>
                        <small>{formatDateTime(row.recordedAt)}</small>
                      </span>
                    )}
                  </td>
                  <td data-label={config.columnState}>
                    <ClarityBadge tone={status.tone}>
                      {status.label}
                    </ClarityBadge>
                  </td>
                  <td>
                    <div className="clarity-config-row-actions">
                      {(!isActive || !isHead) && (
                        <ClarityButton
                          size="small"
                          disabled={blocked}
                          onClick={() => onOpen(row.id)}
                        >
                          {formatMessage(copy('openVersion'), {
                            number: formatNumber(row.versionNumber),
                          })}
                        </ClarityButton>
                      )}
                      {isHead && !head.decision && authority.canDecide && (
                        <>
                          <ClarityButton
                            size="small"
                            variant="quiet"
                            className="clarity-config-soft"
                            disabled={blocked}
                            onClick={() => onDecide('APPROVE')}
                          >
                            {copy('approve')}
                          </ClarityButton>
                          <ClarityButton
                            size="small"
                            disabled={blocked}
                            onClick={() => onDecide('REJECT')}
                          >
                            {copy('reject')}
                          </ClarityButton>
                        </>
                      )}
                      {isActive && authority.canDecide && (
                        <ClarityButton
                          size="small"
                          disabled={blocked}
                          onClick={onWithdraw}
                        >
                          {copy('withdraw')}
                        </ClarityButton>
                      )}
                      {isHead && authority.canEdit && (
                        <ClarityButton
                          size="small"
                          variant="quiet"
                          disabled={blocked}
                          onClick={onCopyHead}
                        >
                          {isActive
                            ? copy('copyHead')
                            : config.copyLatestVersion}
                        </ClarityButton>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!blocked && state.kind === 'loading' && (
        <ClarityLoadingState label={copy('loading')} />
      )}
      {!blocked && (state.kind === 'error' || state.kind === 'unavailable') && (
        <ClarityErrorState
          title={copy(state.kind)}
          action={
            <ClarityButton onClick={() => fetchHistory()}>
              {config.retry}
            </ClarityButton>
          }
        />
      )}
      {state.kind === 'ready' && state.value.nextCursor && (
        <ClarityButton
          variant="quiet"
          size="small"
          disabled={blocked}
          onClick={() => fetchHistory(state.value)}
        >
          {copy('more')}
        </ClarityButton>
      )}
    </>
  );
}

export function OfferVersionReader<
  Content extends CompanyModelContentBase,
  Draft extends CompanyModelDraftBase,
>(
  props: OfferProps<Content, Draft> & {
    versionId: string;
    onClose: () => void;
    onCopy?: (content: Content) => void;
  },
) {
  const { kind, current, versionId, onClose, onCopy } = props;
  const copy = kind.useCopy();
  const versionKind = kind.useVersionKind();
  const config = useSettingsConfigCopy();
  const { formatNumber } = useInterfaceLocale();
  const { state, load } = useOfferRead<Version<Content>, Content, Draft>(props);
  const head = current.head.id === versionId ? current.head : null;
  const active =
    current.activeVersion?.id === versionId ? current.activeVersion : null;
  const fetchVersion = useCallback(() => {
    load(kind.path + '/versions/' + versionId, (value) => {
      const { version, currentSelection } = readExactModelVersion(kind, value);
      if (
        version.id !== versionId ||
        (active &&
          (currentSelection.activeVersionId !== versionId ||
            version.versionNumber !== active.versionNumber ||
            version.content.sourceKind !== active.sourceKind ||
            version.content.serviceTitle !== active.serviceTitle ||
            version.decision?.outcome !== 'APPROVE' ||
            version.withdrawal))
      )
        throw new Error('Unexpected Offer model version.');
      return version;
    });
  }, [active, kind, load, versionId]);
  useEffect(() => {
    if (!head) fetchVersion();
  }, [fetchVersion, head]);
  const version = head ?? (state.kind === 'ready' ? state.value : null);
  const versionNumber = version?.versionNumber ?? active?.versionNumber;
  let content: ReactNode;
  if (version) {
    content = (
      <div className="clarity-config-version">
        {!active && !head && <p>{copy('historical')}</p>}
        <CompanyModelVersion kind={kind} version={version} />
        {onCopy && (
          <ClarityButton onClick={() => onCopy(version.content)}>
            {copy('copyVersion')}
          </ClarityButton>
        )}
      </div>
    );
  } else if (state.kind === 'loading') {
    content = <ClarityLoadingState label={copy('loading')} />;
  } else if (state.kind !== 'ready') {
    content = (
      <ClarityErrorState
        title={copy(state.kind)}
        action={
          <ClarityButton onClick={fetchVersion}>{config.retry}</ClarityButton>
        }
      />
    );
  }
  return (
    <ClaritySidePanel
      title={
        head && !active
          ? copy('head')
          : versionNumber
            ? formatMessage(copy('version'), {
                number: formatNumber(versionNumber),
              })
            : config.readVersion
      }
      description={versionKind}
      onClose={onClose}
    >
      {content}
    </ClaritySidePanel>
  );
}
