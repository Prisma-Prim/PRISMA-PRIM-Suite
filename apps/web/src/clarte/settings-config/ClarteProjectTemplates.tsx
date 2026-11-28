import { Plus, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useRequestLifetime } from '../../api/use-actor-requests';
import { formatMessage } from '../../localization/messages';
import { useInterfaceLocale } from '../../localization/interface-locale';
import type { MissionPlanProps } from '../../mission-plan/MissionPlanWorkspace';
import { MissionPlanBoundary } from '../../mission-plan/MissionPlanWorkspace';
import {
  canUsePilotTemplate,
  projectTemplateAuthority,
} from '../../project/ProjectTemplate';
import {
  canReadProjectTemplateCatalogue,
  projectTemplateConfigurationAuthority,
  useTemplateConfiguration,
  type ProjectTemplateConfigurationProps,
} from '../../project/ProjectTemplateConfiguration';
import { useProjectTemplateVersionCopy } from '../../project/project-template-version.copy';
import { ClarteButton } from '../components/ClarteButton';
import { ClarteCard } from '../components/ClarteCard';
import { ClarteField } from '../components/ClarteField';
import { ClarteSidePanel } from '../components/ClarteSidePanel';
import {
  ClarteErrorState,
  ClarteLoadingState,
} from '../components/ClarteState';
import { ConfigDetailRow } from './ConfigDetailRow';
import { ClarteMissionPlanList } from './ClarteMissionPlanList';
import { PilotTemplateRow, PublishedTemplateVersions } from './TemplateDetails';
import { useSettingsConfigCopy } from './settings-config.copy';
import './settings-config.css';

type Props = ProjectTemplateConfigurationProps & MissionPlanProps;

/**
 * Project templates and Mission Plans in the Settings console (EX-141 to
 * EX-144): the template catalogue and its versions, the next version of the
 * illustrative template published from a side panel, and the Mission Plans
 * with their history, a plan or its next version published from a side
 * panel, through the existing transports.
 */
export function ClarteProjectTemplates(props: Props) {
  const { actor } = props;
  const copy = useProjectTemplateVersionCopy();
  const configurable = canReadProjectTemplateCatalogue(actor);
  const pilot = canUsePilotTemplate(actor);
  const templateScope = useRequestLifetime(
    props.identity,
    projectTemplateConfigurationAuthority(actor),
  );
  const pilotScope = useRequestLifetime(
    props.identity,
    projectTemplateAuthority(actor),
  );
  return (
    <div className="clarte-config clarte-config--split">
      {(configurable || pilot) && (
        <ClarteCard title={copy('region')}>
          {configurable && (
            <TemplateVersions
              key={`configurable:${templateScope}`}
              {...props}
            />
          )}
          {pilot && <PilotTemplateRow key={`pilot:${pilotScope}`} {...props} />}
        </ClarteCard>
      )}
      <MissionPlanBoundary {...props} purpose="configure">
        {(authority) => (
          <ClarteMissionPlanList {...props} authority={authority} />
        )}
      </MissionPlanBoundary>
    </div>
  );
}

function TemplateVersions(props: ProjectTemplateConfigurationProps) {
  const copy = useProjectTemplateVersionCopy();
  const { formatNumber } = useInterfaceLocale();
  const template = useTemplateConfiguration(props);
  const { read, mutation, canPublish, blocked, unchanged, valid } = template;
  const config = useSettingsConfigCopy();
  const [panel, setPanel] = useState<'detail' | 'publish' | null>(null);
  // A confirmed publication closes the form.
  const [seen, setSeen] = useState(mutation);
  if (mutation !== seen) {
    setSeen(mutation);
    if (mutation.kind === 'confirmed') setPanel(null);
  }
  const outcome = (
    <>
      {mutation.kind === 'confirmed' && (
        <p className="clarte-settings-status" role="status">
          {formatMessage(copy('published'), {
            version: formatNumber(mutation.version),
          })}
        </p>
      )}
      {mutation.kind === 'pending' && (
        <p className="clarte-settings-status" role="status">
          {copy('pending')}
        </p>
      )}
      {mutation.kind === 'invalid' && (
        <p className="clarte-settings-alert" role="alert">
          {copy('invalid')}
        </p>
      )}
      {(mutation.kind === 'stale' || mutation.kind === 'keyConflict') && (
        <p className="clarte-settings-alert" role="alert">
          {copy(mutation.kind)}
        </p>
      )}
      {mutation.kind === 'uncertain' && (
        <div className="clarte-settings-alert" role="alert">
          <p>{copy('uncertain')}</p>
          <ClarteButton onClick={() => void template.publish(mutation.command)}>
            {copy('retry')}
          </ClarteButton>
        </div>
      )}
    </>
  );
  const source = read.kind === 'ready' ? read.source : null;
  return (
    <>
      {panel !== 'publish' && outcome}
      {read.kind === 'loading' && (
        <ClarteLoadingState label={copy('loading')} />
      )}
      {(read.kind === 'error' || read.kind === 'denied') && (
        <ClarteErrorState
          title={copy(read.kind)}
          action={
            <ClarteButton onClick={() => void template.load()}>
              {copy('reload')}
            </ClarteButton>
          }
        />
      )}
      {source && (
        <ConfigDetailRow
          title={source.title}
          version={formatMessage(copy('source'), {
            version: formatNumber(source.version),
          })}
          marker={config.inUse}
          onOpen={() => setPanel('detail')}
        />
      )}
      {panel === 'detail' && source && (
        <ClarteSidePanel
          title={source.title}
          description={formatMessage(copy('source'), {
            version: formatNumber(source.version),
          })}
          onClose={() => setPanel(null)}
        >
          <p className="clarte-settings-hint">{copy('notice')}</p>
          <div className="clarte-config-row-actions">
            {canPublish ? (
              <ClarteButton
                variant="primary"
                onClick={() => setPanel('publish')}
              >
                <Plus aria-hidden="true" />
                {copy('heading')}
              </ClarteButton>
            ) : (
              <p className="clarte-settings-hint">{copy('readOnly')}</p>
            )}
            <ClarteButton variant="quiet" onClick={() => void template.load()}>
              <RefreshCw aria-hidden="true" />
              {copy('reload')}
            </ClarteButton>
          </div>
          <PublishedTemplateVersions {...props} current={source} />
        </ClarteSidePanel>
      )}
      {panel === 'publish' && read.kind === 'ready' && (
        <ClarteSidePanel
          title={copy('heading')}
          description={formatMessage(copy('source'), {
            version: formatNumber(read.source.version),
          })}
          dismissible={!template.protectedCommand}
          onClose={() => setPanel('detail')}
        >
          <form
            className="clarte-settings-form"
            onSubmit={template.submit}
            aria-label={copy('heading')}
          >
            {outcome}
            <p className="clarte-settings-hint">{copy('notice')}</p>
            {read.drafts.map((title, index) => (
              <ClarteField
                key={index}
                label={formatMessage(copy('field'), {
                  number: formatNumber(index + 1),
                })}
              >
                {(control) => (
                  <input
                    {...control}
                    className="clarte-input"
                    value={title}
                    maxLength={200}
                    disabled={blocked}
                    onChange={(event) =>
                      template.editTitle(index, event.target.value)
                    }
                  />
                )}
              </ClarteField>
            ))}
            <h3>{copy('preview')}</h3>
            <ol className="clarte-config-steps" aria-label={copy('preview')}>
              {read.drafts.map((title, index) => (
                <li key={index}>
                  <span className="clarte-config-step-dot" aria-hidden="true">
                    {formatNumber(index + 1)}
                  </span>
                  <span className="clarte-config-step-label">
                    {title.trim()}
                  </span>
                </li>
              ))}
            </ol>
            {unchanged && (
              <p className="clarte-settings-hint">{copy('unchanged')}</p>
            )}
            {!valid && (
              <p className="clarte-settings-alert" role="alert">
                {copy('invalid')}
              </p>
            )}
            <div className="clarte-settings-actions">
              <ClarteButton
                type="submit"
                variant="primary"
                disabled={blocked || unchanged || !valid}
              >
                {copy('publish')}
              </ClarteButton>
            </div>
          </form>
        </ClarteSidePanel>
      )}
    </>
  );
}
