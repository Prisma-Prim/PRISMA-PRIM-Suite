import { useCallback, useEffect, useState } from 'react';
import { useAuthorityLifetime } from '../../access/use-authority-lifetime';
import {
  useActorObservation,
  useRequestLifetime,
} from '../../api/use-actor-requests';
import { runLatestAuthenticatedRequest } from '../../api/latest-authenticated-request';
import { useScopedOperation } from '../../api/use-scoped-operation';
import { formatMessage } from '../../localization/messages';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { projectTemplateAuthority } from '../../project/ProjectTemplate';
import type { ProjectTemplateConfigurationProps } from '../../project/ProjectTemplateConfiguration';
import {
  illustrativeTemplateKey,
  pilotTemplateKey,
  readTemplateCataloguePage,
  type IllustrativeTemplateVersion,
  type SelectableTemplateVersion,
  type TemplateCataloguePage,
} from '../../project/project-template-response';
import { useProjectTemplateCopy } from '../../project/project-template.copy';
import { useProjectTemplateVersionCopy } from '../../project/project-template-version.copy';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClaritySidePanel } from '../components/ClaritySidePanel';
import {
  ClarityErrorState,
  ClarityLoadingState,
} from '../components/ClarityState';
import { ConfigDetailRow } from './ConfigDetailRow';
import { useSettingsConfigCopy } from './settings-config.copy';

type TemplateAccess = Pick<
  ProjectTemplateConfigurationProps,
  'actor' | 'identity'
>;
type PageRead =
  | { kind: 'loading' | 'error' | 'denied' }
  | { kind: 'ready'; page: TemplateCataloguePage };

function useTemplatePage(
  { actor, identity }: TemplateAccess,
  templateKey: SelectableTemplateVersion['templateKey'],
  before?: number,
) {
  const companyId = actor.activeCompany?.id;
  const [state, setState] = useState<PageRead>({ kind: 'loading' });
  const scope = useRequestLifetime(identity, projectTemplateAuthority(actor));
  const operation = useScopedOperation(String(scope));
  const captureRecovery = useAuthorityLifetime(
    String(useActorObservation(actor)),
    identity,
  );
  const load = useCallback(() => {
    const signal = operation.begin();
    if (!signal) return;
    const recoveryCurrent = captureRecovery();
    setState({ kind: 'loading' });
    const path =
      templateKey === pilotTemplateKey
        ? '/project-templates?templateKey=' + pilotTemplateKey
        : '/project-templates' +
          (before === undefined ? '' : '?beforeVersion=' + before);
    void runLatestAuthenticatedRequest({
      identity,
      signal,
      execute: (api, signal) =>
        api.request(path, { companyContextId: companyId, signal }),
      onResult: (result) => {
        if (result.status === 'unauthorized' || result.status === 'forbidden') {
          setState({ kind: 'denied' });
          if (result.status === 'unauthorized' && recoveryCurrent())
            return identity.rejectSession();
          return;
        }
        if (result.status !== 'ok')
          throw new Error('Template catalogue unavailable.');
        const page = readTemplateCataloguePage(result.value);
        if (
          !page ||
          page.templates.some(
            (entry) =>
              entry.templateKey !== templateKey ||
              (before !== undefined && entry.version >= before),
          )
        )
          throw new Error('Unexpected template catalogue page.');
        setState({ kind: 'ready', page });
      },
      onError: () => setState({ kind: 'error' }),
    });
  }, [before, captureRecovery, companyId, identity, operation, templateKey]);
  useEffect(load, [load]);
  return { state, load };
}

function PageStatus({
  state,
  retry,
}: {
  state: PageRead['kind'];
  retry: () => void;
}) {
  const copy = useProjectTemplateVersionCopy();
  if (state === 'loading')
    return <ClarityLoadingState label={copy('loading')} />;
  if (state === 'ready') return null;
  return (
    <ClarityErrorState
      title={copy(state)}
      action={<ClarityButton onClick={retry}>{copy('reload')}</ClarityButton>}
    />
  );
}

function TemplateContent({ version }: { version: SelectableTemplateVersion }) {
  const copy = useProjectTemplateCopy();
  const { formatNumber } = useInterfaceLocale();
  if (version.templateKey === pilotTemplateKey)
    return (
      <>
        <p className="clarity-settings-hint">{copy('pilotWarning')}</p>
        <ol className="clarity-config-steps">
          {version.activities.map((activity, index) => (
            <li key={activity.key}>
              <span className="clarity-config-step-dot" aria-hidden="true">
                {formatNumber(index + 1)}
              </span>
              <div className="clarity-config-entry-text">
                <strong>{activity.title}</strong>
                <span>{activity.activity}</span>
                <span>{activity.intendedResult}</span>
              </div>
            </li>
          ))}
        </ol>
        <p className="clarity-settings-hint">{copy('pilotNotice')}</p>
      </>
    );
  return (
    <ol className="clarity-config-steps">
      {version.stages
        .flatMap((stage) => stage.tasks)
        .map((task, index) => (
          <li key={task.key}>
            <span className="clarity-config-step-dot" aria-hidden="true">
              {formatNumber(index + 1)}
            </span>
            <strong>{task.title}</strong>
          </li>
        ))}
    </ol>
  );
}

export function PilotTemplateRow(props: TemplateAccess) {
  const { state, load } = useTemplatePage(props, pilotTemplateKey);
  const [open, setOpen] = useState(false);
  const config = useSettingsConfigCopy();
  const copy = useProjectTemplateVersionCopy();
  const { formatNumber } = useInterfaceLocale();
  const pilot =
    state.kind === 'ready'
      ? state.page.templates.find(
          (version) => version.version === state.page.headVersion,
        )
      : undefined;
  if (!pilot)
    return (
      <PageStatus
        state={state.kind === 'ready' ? 'error' : state.kind}
        retry={load}
      />
    );
  const version = formatMessage(copy('source'), {
    version: formatNumber(pilot.version),
  });
  return (
    <>
      <ConfigDetailRow
        title={pilot.title}
        version={version}
        marker={config.inUse}
        onOpen={() => setOpen(true)}
      />
      {open && (
        <ClaritySidePanel
          title={pilot.title}
          description={version}
          onClose={() => setOpen(false)}
        >
          <p className="clarity-settings-hint">{copy('readOnly')}</p>
          <TemplateContent version={pilot} />
          <h3>{config.versions}</h3>
          <p>
            {version} <ClarityBadge tone="success">{config.inUse}</ClarityBadge>
          </p>
        </ClaritySidePanel>
      )}
    </>
  );
}

export function PublishedTemplateVersions({
  current,
  ...access
}: TemplateAccess & { current: IllustrativeTemplateVersion }) {
  const config = useSettingsConfigCopy();
  const copy = useProjectTemplateVersionCopy();
  const { formatNumber } = useInterfaceLocale();
  const [history, setHistory] = useState(false);
  const [selected, setSelected] = useState<SelectableTemplateVersion | null>(
    null,
  );
  const version = selected ?? current;
  return (
    <>
      <h3>
        {formatMessage(copy('source'), {
          version: formatNumber(version.version),
        })}
      </h3>
      <TemplateContent version={version} />
      <ClarityButton
        aria-expanded={history}
        onClick={() => setHistory(!history)}
      >
        {config.versions}
      </ClarityButton>
      {history && <TemplateHistory {...access} onSelect={setSelected} />}
    </>
  );
}

function TemplateHistory({
  onSelect,
  ...props
}: TemplateAccess & {
  onSelect: (version: SelectableTemplateVersion) => void;
}) {
  const [before, setBefore] = useState<number>();
  const { state, load } = useTemplatePage(
    props,
    illustrativeTemplateKey,
    before,
  );
  const copy = useProjectTemplateVersionCopy();
  const config = useSettingsConfigCopy();
  const { formatNumber } = useInterfaceLocale();
  return (
    <>
      <PageStatus state={state.kind} retry={load} />
      {state.kind === 'ready' && (
        <>
          {state.page.templates.map((version) => (
            <ConfigDetailRow
              key={version.version}
              title={version.title}
              version={formatMessage(copy('source'), {
                version: formatNumber(version.version),
              })}
              marker={
                version.version === state.page.headVersion
                  ? config.inUse
                  : undefined
              }
              onOpen={() => onSelect(version)}
            />
          ))}
          {before !== undefined && (
            <ClarityButton onClick={() => setBefore(undefined)}>
              {copy('latest')}
            </ClarityButton>
          )}
          {state.page.nextBeforeVersion !== null && (
            <ClarityButton
              onClick={() =>
                setBefore(state.page.nextBeforeVersion ?? undefined)
              }
            >
              {copy('more')}
            </ClarityButton>
          )}
        </>
      )}
    </>
  );
}
