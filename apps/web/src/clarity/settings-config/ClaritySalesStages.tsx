import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { BrowserIdentity } from '../../access-composition';
import type { ActorContext } from '../../access-types';
import { useSalesStageCopy } from '../../commercial-intake/sales-stage.copy';
import { useSalesStageTransport } from '../../commercial-intake/sales-stage-transport';
import {
  useSalesStageSettings,
  type SalesStageSettingsProps,
} from '../../commercial-intake/use-sales-stage-settings';
import { formatMessage } from '../../localization/messages';
import { useInterfaceLocale } from '../../localization/interface-locale';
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
  onActivityRecorded: () => Promise<void> | void;
  onActorRevalidated: (actor: ActorContext) => Promise<void> | void;
  onCompanyContextRejected: (companyId: string) => void;
  onWorkspaceAccessRejected: () => Promise<void> | void;
}>;

/**
 * Sales stages in the Settings console (EX-064): the active Company's stages
 * in order, and for a holder of the configuration bundle one stage added at
 * the end, through the Commercial Intake transport.
 */
export function ClaritySalesStages(props: Props) {
  const copy = useSettingsConfigCopy();
  const transport = useSalesStageTransport(props);
  if (transport.status === 'denied')
    return (
      <ClarityErrorState
        title={copy.accessLost}
        action={
          <ClarityButton onClick={transport.retry}>{copy.retry}</ClarityButton>
        }
      />
    );
  if (transport.status === 'no-company') return null;
  return (
    <SalesStagePanel
      {...transport.settings}
      companyName={props.actor.activeCompany?.displayName ?? ''}
    />
  );
}

function SalesStagePanel({
  companyName,
  onConfigured,
  ...props
}: SalesStageSettingsProps & Readonly<{ companyName: string }>) {
  const copy = useSettingsConfigCopy();
  const stageCopy = useSalesStageCopy();
  const { formatNumber } = useInterfaceLocale();
  const [adding, setAdding] = useState(false);
  const settings = useSalesStageSettings({
    ...props,
    // A confirmed stage closes the form before the Activity Log refresh.
    onConfigured: () => {
      setAdding(false);
      return onConfigured();
    },
  });
  const { list, stages, full, create, feedback } = settings;
  const feedbackRole =
    feedback === stageCopy('salesStageCreated') ? 'status' : 'alert';
  const protectedWrite = create === 'saving' || create === 'uncertain';
  if (list.kind === 'loading')
    return <ClarityLoadingState label={stageCopy('salesStagesLoading')} />;
  if (list.kind === 'error')
    return (
      <ClarityErrorState
        title={stageCopy('salesStagesError')}
        action={
          <ClarityButton onClick={() => void settings.loadList()}>
            {stageCopy('salesStagesReload')}
          </ClarityButton>
        }
      />
    );
  const canAdd = props.canConfigure && !full && create !== 'conflict';
  return (
    <div className="clarity-config-sales-stages">
      <ClarityCard
        title={`${companyName} · ${formatMessage(copy.stageCount, {
          count: formatNumber(stages.length),
        })}`}
        actions={
          canAdd && (
            <ClarityButton
              variant="quiet"
              size="small"
              className="clarity-config-soft"
              disabled={protectedWrite && !adding}
              onClick={() => setAdding(true)}
            >
              <Plus aria-hidden="true" />
              {copy.addStage}
            </ClarityButton>
          )
        }
      >
        {feedback && !adding && (
          <p className={`clarity-settings-${feedbackRole}`} role={feedbackRole}>
            {feedback}
          </p>
        )}
        {stages.length === 0 ? (
          <ClarityEmptyState title={stageCopy('salesStagesEmpty')} />
        ) : (
          <ol
            className="clarity-config-steps"
            aria-label={stageCopy('salesStageList')}
          >
            {stages.map((stage, index) => (
              <li key={stage.id}>
                <span className="clarity-config-step-dot" aria-hidden="true">
                  {formatNumber(index + 1)}
                </span>
                <strong>{stage.label}</strong>
              </li>
            ))}
          </ol>
        )}
        {props.canConfigure && create === 'conflict' && (
          <div className="clarity-settings-actions">
            <ClarityButton onClick={settings.reloadAfterConflict}>
              {stageCopy('salesStagesReload')}
            </ClarityButton>
          </div>
        )}
        {props.canConfigure && full && (
          <p className="clarity-settings-hint">
            {stageCopy('salesStageLimit')}
          </p>
        )}
        {!props.canConfigure && (
          <p className="clarity-settings-hint">
            {stageCopy('salesStageReadOnly')}
          </p>
        )}
        <p className="clarity-settings-hint">{copy.stageLimits}</p>
      </ClarityCard>
      {adding && (
        <ClaritySidePanel
          title={stageCopy('salesStageSettings')}
          description={stageCopy('salesStageSettingsHelp')}
          dismissible={!protectedWrite}
          onClose={() => setAdding(false)}
        >
          <form
            className="clarity-settings-form"
            noValidate
            onSubmit={(event) => void settings.submit(event)}
          >
            {feedback && (
              <p
                className={`clarity-settings-${feedbackRole}`}
                role={feedbackRole}
              >
                {feedback}
              </p>
            )}
            <ClarityField
              label={stageCopy('salesStageLabel')}
              error={settings.labelError || undefined}
            >
              {(control) => (
                <input
                  {...control}
                  className="clarity-input"
                  value={settings.label}
                  maxLength={80}
                  disabled={create !== 'idle'}
                  onChange={(event) => settings.editLabel(event.target.value)}
                />
              )}
            </ClarityField>
            {create === 'saving' && (
              <p className="clarity-settings-status" role="status">
                {stageCopy('salesStageSaving')}
              </p>
            )}
            {create === 'conflict' ? (
              <div className="clarity-settings-actions">
                <ClarityButton
                  onClick={() => {
                    settings.reloadAfterConflict();
                    setAdding(false);
                  }}
                >
                  {stageCopy('salesStagesReload')}
                </ClarityButton>
              </div>
            ) : (
              <div className="clarity-settings-actions">
                <ClarityButton
                  type="submit"
                  variant="primary"
                  disabled={create === 'saving'}
                >
                  {create === 'uncertain'
                    ? stageCopy('retrySalesStage')
                    : stageCopy('createSalesStage')}
                </ClarityButton>
                {create === 'uncertain' && (
                  <ClarityButton
                    variant="quiet"
                    onClick={() => {
                      settings.abandonUncertain();
                      setAdding(false);
                    }}
                  >
                    {stageCopy('cancelSalesStage')}
                  </ClarityButton>
                )}
              </div>
            )}
          </form>
        </ClaritySidePanel>
      )}
    </div>
  );
}
