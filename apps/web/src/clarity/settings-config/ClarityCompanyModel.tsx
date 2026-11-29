import { BookOpen, Copy, Plus, RefreshCw, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useAuthorityLifetime } from '../../access/use-authority-lifetime';
import { useActorObservation } from '../../api/use-actor-requests';
import { companyModelAuthority } from '../../company-model/company-model-authority';
import type {
  CompanyModelContentBase,
  CompanyModelDraftBase,
  CompanyModelKind,
} from '../../company-model/company-model-kind';
import type { CompanyModelVersion as Version } from '../../company-model/company-model-response';
import { CompanyModelForm } from '../../company-model/CompanyModelForm';
import { CompanyModelHistory } from '../../company-model/CompanyModelHistory';
import { CompanyModelVersion } from '../../company-model/CompanyModelVersion';
import {
  useCompanyModel,
  type CompanyModelBodyProps,
  type CompanyModelWorkspaceProps,
} from '../../company-model/CompanyModelWorkspace';
import { ModelAccessLifetime } from '../../company-model/ModelAccessLifetime';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { ClarityBadge, type ClarityTone } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import { ClarityField } from '../components/ClarityField';
import { ClaritySidePanel } from '../components/ClaritySidePanel';
import {
  ClarityEmptyState,
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { OfferModelVersions, OfferVersionReader } from './OfferModelVersions';
import { useSettingsConfigCopy } from './settings-config.copy';
import './settings-config.css';

type Kind<
  Content extends CompanyModelContentBase,
  Draft extends CompanyModelDraftBase,
> = { kind: CompanyModelKind<Content, Draft> };

/**
 * An Offer or Contract model in the Settings console (EX-096 to EX-099,
 * EX-116 to EX-118): the version available for new use, the latest
 * submitted version with its decision, the history with any exact version
 * reopened and copied into a draft, and a complete new version proposed
 * from a side panel. Lost access shows the existing message and reload.
 */
export function ClarityCompanyModel<
  Content extends CompanyModelContentBase,
  Draft extends CompanyModelDraftBase,
>({
  kind,
  actor,
  identity,
  ...handlers
}: CompanyModelWorkspaceProps & Kind<Content, Draft>) {
  const copy = kind.useCopy();
  const authority = companyModelAuthority(actor, kind.grants);
  const observation = useActorObservation(actor);
  const captureRecovery = useAuthorityLifetime(String(observation), identity);
  if (!authority) return null;
  return (
    <div className={`clarity-config ${kind.rootClass}`}>
      <ModelAccessLifetime
        identity={identity}
        actor={actor}
        authority={authority}
        {...handlers}
        denied={(retry) => (
          <ClarityErrorState
            title={copy('denied')}
            action={
              <ClarityButton onClick={retry}>{copy('refresh')}</ClarityButton>
            }
          />
        )}
      >
        <CompanyModelScreen
          kind={kind}
          identity={identity}
          authority={authority}
          captureRecovery={captureRecovery}
        />
      </ModelAccessLifetime>
    </div>
  );
}

type Panel =
  | 'read'
  | 'decide'
  | 'withdraw'
  | { kind: 'version'; id: string }
  | { kind: 'decision'; outcome: 'APPROVE' | 'REJECT' }
  | null;

function statusOf(version: Version<CompanyModelContentBase>): {
  key: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  tone: ClarityTone;
} {
  if (version.withdrawal) return { key: 'withdrawn', tone: 'neutral' };
  if (!version.decision) return { key: 'pending', tone: 'warning' };
  return version.decision.outcome === 'APPROVE'
    ? { key: 'approved', tone: 'success' }
    : { key: 'rejected', tone: 'danger' };
}

function CompanyModelScreen<
  Content extends CompanyModelContentBase,
  Draft extends CompanyModelDraftBase,
>(props: CompanyModelBodyProps<Content, Draft>) {
  const { kind, identity, authority, captureRecovery } = props;
  const copy = kind.useCopy();
  const versionKind = kind.useVersionKind();
  const config = useSettingsConfigCopy();
  const { formatNumber, formatDateTime } = useInterfaceLocale();
  const model = useCompanyModel(props);
  const { read, command, draft, setDraft, invalidDecision } = model;
  const isOffer = kind.grants.editor.bundle === 'company_offer_model_editor';
  const [panel, setPanel] = useState<Panel>(null);
  // A confirmed decision or withdrawal closes its panel.
  const [generation, setGeneration] = useState(model.historyGeneration);
  if (generation !== model.historyGeneration) {
    setGeneration(model.historyGeneration);
    setPanel(null);
  }
  const number = (value: number) =>
    formatMessage(copy('version'), { number: formatNumber(value) });
  const status = (
    <>
      {command.state.kind === 'pending' && (
        <p className="clarity-settings-status" role="status">
          {copy('saving')}
        </p>
      )}
      {command.state.kind === 'uncertain' && (
        <div className="clarity-settings-alert" role="alert">
          <p>{copy('uncertain')}</p>
          <ClarityButton onClick={command.retry}>{copy('retry')}</ClarityButton>
        </div>
      )}
      {command.state.kind === 'idle' && command.state.error && (
        <p className="clarity-settings-alert" role="alert">
          {copy(command.state.error)}
        </p>
      )}
      {command.state.kind === 'idle' && command.state.notice && (
        <p className="clarity-settings-status" role="status">
          {formatMessage(copy(command.state.notice.key), {
            number: formatNumber(command.state.notice.number),
          })}
        </p>
      )}
    </>
  );
  const canEdit = authority.canEdit && read.kind === 'ready' && !draft;
  const propose = canEdit && (
    <ClarityButton
      variant="quiet"
      size="small"
      className="clarity-config-soft"
      disabled={command.blocked}
      onClick={() => setDraft({ initial: null })}
    >
      <Plus aria-hidden="true" />
      {copy('newVersion')}
    </ClarityButton>
  );
  const editActions = (
    <>
      {propose}
      {!isOffer && canEdit && read.model && (
        <ClarityButton
          size="small"
          disabled={command.blocked}
          onClick={() => {
            if (read.model) setDraft({ initial: read.model.head.content });
          }}
        >
          <Copy aria-hidden="true" />
          {copy('copyHead')}
        </ClarityButton>
      )}
    </>
  );
  const reload = (
    <ClarityButton
      variant="quiet"
      size="small"
      disabled={read.kind === 'loading' || command.blocked}
      onClick={() => {
        if (isOffer) setPanel(null);
        model.reload();
      }}
    >
      <RefreshCw aria-hidden="true" />
      {copy('refresh')}
    </ClarityButton>
  );
  if (read.kind !== 'ready')
    return (
      <>
        {status}
        {read.kind === 'loading' ? (
          <ClarityLoadingState label={copy('loading')} />
        ) : (
          <ClarityErrorState title={copy('error')} action={reload} />
        )}
      </>
    );
  const current = read.model;
  // A form or decision panel shows the command's outcome beside its fields.
  const statusBeside =
    draft !== null ||
    panel === 'decide' ||
    panel === 'withdraw' ||
    (typeof panel === 'object' && panel?.kind === 'decision');
  const offerVersionId =
    typeof panel === 'object' && panel?.kind === 'version' ? panel.id : null;
  const outcome =
    typeof panel === 'object' && panel?.kind === 'decision'
      ? panel.outcome
      : null;
  return (
    <>
      {!statusBeside && status}
      {!current ? (
        <ClarityCard>
          <ClarityEmptyState
            title={copy('empty')}
            action={
              <div className="clarity-settings-actions">{editActions}</div>
            }
          />
        </ClarityCard>
      ) : (
        <>
          {isOffer ? (
            <>
              <div className="clarity-config-offer-summary">
                <ClarityCard
                  title={
                    current.activeVersion
                      ? formatMessage(copy('active'), {
                          number: formatNumber(
                            current.activeVersion.versionNumber,
                          ),
                        })
                      : copy('noActive')
                  }
                >
                  {current.activeVersion && (
                    <p className="clarity-config-literal">
                      {current.activeVersion.serviceTitle} · {versionKind} ·{' '}
                      {copy(current.activeVersion.sourceKind)}
                    </p>
                  )}
                  <div className="clarity-settings-actions">
                    {current.activeVersion && (
                      <ClarityButton
                        variant="quiet"
                        size="small"
                        className="clarity-config-soft"
                        onClick={() => {
                          if (current.activeVersion)
                            setPanel({
                              kind: 'version',
                              id: current.activeVersion.id,
                            });
                        }}
                      >
                        <BookOpen aria-hidden="true" />
                        {config.readVersion}
                      </ClarityButton>
                    )}
                    {propose}
                  </div>
                </ClarityCard>
              </div>
              <ClarityCard title={config.versions} actions={reload}>
                <OfferModelVersions
                  {...props}
                  current={current}
                  epoch={model.epoch}
                  blocked={command.blocked || draft !== null}
                  onOpen={(id) => setPanel({ kind: 'version', id })}
                  onDecide={(outcome) =>
                    setPanel({ kind: 'decision', outcome })
                  }
                  onWithdraw={() => setPanel('withdraw')}
                  onCopyHead={() => setDraft({ initial: current.head.content })}
                />
              </ClarityCard>
            </>
          ) : (
            <>
              <ClarityCard
                title={
                  current.activeVersion
                    ? formatMessage(copy('active'), {
                        number: formatNumber(
                          current.activeVersion.versionNumber,
                        ),
                      })
                    : copy('noActive')
                }
                actions={
                  <>
                    <ClarityButton
                      variant="quiet"
                      size="small"
                      className="clarity-config-soft"
                      onClick={() => setPanel('read')}
                    >
                      <BookOpen aria-hidden="true" />
                      {config.readVersion}
                    </ClarityButton>
                    {editActions}
                  </>
                }
              >
                {current.activeVersion && (
                  <p className="clarity-config-literal">
                    {current.activeVersion.serviceTitle} —{' '}
                    {copy(current.activeVersion.sourceKind)}
                  </p>
                )}
                <p className="clarity-settings-hint">{versionKind}</p>
                {authority.canDecide && current.activeVersion && (
                  <div className="clarity-settings-actions">
                    <ClarityButton
                      size="small"
                      disabled={command.blocked || draft !== null}
                      onClick={() => setPanel('withdraw')}
                    >
                      <Undo2 aria-hidden="true" />
                      {copy('withdraw')}
                    </ClarityButton>
                  </div>
                )}
              </ClarityCard>
              <ClarityCard title={config.versions} actions={reload}>
                <h3>{copy('head')}</h3>
                <div className="clarity-table-wrap">
                  <table className="clarity-table clarity-config-table">
                    <thead>
                      <tr>
                        <th scope="col">{config.columnVersion}</th>
                        <th scope="col">{config.columnCreatedBy}</th>
                        <th scope="col">{config.columnState}</th>
                        <th scope="col">
                          <span className="clarity-visually-hidden">
                            {config.decide}
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td data-label={config.columnVersion}>
                          <span className="clarity-settings-cell-stack">
                            <strong>
                              {number(current.head.versionNumber)}
                            </strong>
                            <small className="clarity-config-literal">
                              {current.head.content.serviceTitle}
                            </small>
                          </span>
                        </td>
                        <td data-label={config.columnCreatedBy}>
                          <span className="clarity-settings-cell-stack">
                            <span>{current.head.actor.displayName}</span>
                            <small>
                              {formatDateTime(current.head.recordedAt)}
                            </small>
                          </span>
                        </td>
                        <td data-label={config.columnState}>
                          <ClarityBadge tone={statusOf(current.head).tone}>
                            {copy(statusOf(current.head).key)}
                          </ClarityBadge>
                        </td>
                        <td>
                          {authority.canDecide &&
                            current.head.decision === null && (
                              <ClarityButton
                                size="small"
                                variant="quiet"
                                className="clarity-config-soft"
                                disabled={command.blocked || draft !== null}
                                onClick={() => setPanel('decide')}
                              >
                                {config.decide}
                              </ClarityButton>
                            )}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div className="clarity-config-history">
                  <CompanyModelHistory
                    captureRecovery={captureRecovery}
                    key={model.historyGeneration}
                    kind={kind}
                    identity={identity}
                    model={current}
                    blocked={command.blocked || draft !== null}
                    epoch={model.epoch}
                    onDenied={model.rejectAccess}
                    onCopy={
                      authority.canEdit
                        ? (content) => {
                            if (!command.blocked && !draft)
                              setDraft({ initial: content });
                          }
                        : undefined
                    }
                  />
                </div>
              </ClarityCard>
            </>
          )}
        </>
      )}
      {panel === 'read' && current && (
        <ClaritySidePanel
          title={copy('head')}
          description={versionKind}
          onClose={() => setPanel(null)}
        >
          <div className="clarity-config-version">
            <CompanyModelVersion kind={kind} version={current.head} />
          </div>
        </ClaritySidePanel>
      )}
      {offerVersionId && current && (
        <OfferVersionReader
          key={offerVersionId}
          {...props}
          current={current}
          versionId={offerVersionId}
          epoch={model.epoch}
          onClose={() => setPanel(null)}
          onCopy={
            canEdit && !command.blocked
              ? (content) => {
                  setPanel(null);
                  setDraft({ initial: content });
                }
              : undefined
          }
        />
      )}
      {(panel === 'decide' || outcome) && current && (
        <ClaritySidePanel
          title={copy(
            outcome === 'APPROVE'
              ? 'approve'
              : outcome === 'REJECT'
                ? 'reject'
                : 'pending',
          )}
          description={`${number(current.head.versionNumber)}: ${current.head.content.serviceTitle}`}
          dismissible={!command.blocked}
          onClose={() => setPanel(null)}
        >
          <div className="clarity-settings-form">
            {status}
            <ClarityField
              label={copy('basis')}
              error={invalidDecision ? copy('invalid') : undefined}
            >
              {(control) => (
                <textarea
                  {...control}
                  className="clarity-input"
                  value={model.basis}
                  maxLength={2000}
                  required
                  disabled={command.blocked}
                  onChange={(event) => model.setBasis(event.target.value)}
                />
              )}
            </ClarityField>
            <div className="clarity-settings-actions">
              {outcome !== 'REJECT' && (
                <ClarityButton
                  variant="primary"
                  disabled={command.blocked}
                  onClick={() => model.decide('APPROVE')}
                >
                  {copy('approve')}
                </ClarityButton>
              )}
              {outcome !== 'APPROVE' && (
                <ClarityButton
                  variant="danger"
                  disabled={command.blocked}
                  onClick={() => model.decide('REJECT')}
                >
                  {copy('reject')}
                </ClarityButton>
              )}
            </div>
          </div>
        </ClaritySidePanel>
      )}
      {panel === 'withdraw' && current?.activeVersion && (
        <ClaritySidePanel
          title={copy('withdraw')}
          description={`${number(current.activeVersion.versionNumber)}: ${current.activeVersion.serviceTitle}`}
          dismissible={!command.blocked}
          onClose={() => setPanel(null)}
        >
          <div className="clarity-settings-form">
            {status}
            <ClarityField
              label={copy('withdrawReason')}
              error={invalidDecision ? copy('invalid') : undefined}
            >
              {(control) => (
                <textarea
                  {...control}
                  className="clarity-input"
                  value={model.reason}
                  maxLength={2000}
                  required
                  disabled={command.blocked}
                  onChange={(event) => model.setReason(event.target.value)}
                />
              )}
            </ClarityField>
            <div className="clarity-settings-actions">
              <ClarityButton
                variant="danger"
                disabled={command.blocked}
                onClick={model.withdraw}
              >
                {copy('withdraw')}
              </ClarityButton>
            </div>
          </div>
        </ClaritySidePanel>
      )}
      {draft && (
        <ClaritySidePanel
          title={copy('newVersion')}
          description={copy('formHelp')}
          dismissible={!command.blocked}
          onClose={() => setDraft(null)}
        >
          <div className="clarity-config-model-form">
            {status}
            <CompanyModelForm
              kind={kind}
              initial={draft.initial}
              disabled={command.blocked || read.kind !== 'ready'}
              onCancel={() => setDraft(null)}
              onSubmit={model.create}
            />
          </div>
        </ClaritySidePanel>
      )}
    </>
  );
}
