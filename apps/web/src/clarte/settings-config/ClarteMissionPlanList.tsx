import { Pencil, Plus, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { MissionPlanContent } from '../../mission-plan/MissionPlanContent';
import { MissionPlanForm } from '../../mission-plan/MissionPlanForm';
import { PlanReadStatus } from '../../mission-plan/MissionPlanPicker';
import {
  MissionPlanCommandStatus,
  publishMissionPlan,
  type MissionPlanProps,
} from '../../mission-plan/MissionPlanWorkspace';
import type { PlanAuthority } from '../../mission-plan/mission-plan-authority';
import {
  catalogue,
  history,
  readVersion,
  type PlanVersion,
} from '../../mission-plan/mission-plan-response';
import { useMissionPlanCopy } from '../../mission-plan/mission-plan.copy';
import {
  useMissionPlanCommand,
  useMissionPlanRead,
  type PlanContext,
} from '../../mission-plan/use-mission-plan-io';
import { ClarteButton } from '../components/ClarteButton';
import { ClarteCard } from '../components/ClarteCard';
import { ClarteSidePanel } from '../components/ClarteSidePanel';
import { ConfigDetailRow } from './ConfigDetailRow';

type PlanLink = Pick<PlanVersion, 'planId' | 'id' | 'title' | 'versionNumber'>;

export function ClarteMissionPlanList({
  authority,
  onActivityRecorded,
  ...props
}: MissionPlanProps & { authority: PlanAuthority }) {
  const context = { ...props, authority };
  const copy = useMissionPlanCopy();
  const [selected, setSelected] = useState<PlanLink | null>(null);
  const [editor, setEditor] = useState<{ basis: PlanVersion | null } | null>(
    null,
  );
  const [revision, setRevision] = useState(0);
  const command = useMissionPlanCommand<PlanVersion>(
    context,
    () => {
      setSelected(null);
      setEditor(null);
      setRevision((n) => n + 1);
      void onActivityRecorded?.();
    },
    'saved',
  );
  return (
    <>
      <ClarteCard
        title={copy('heading')}
        actions={
          authority.canPublish && (
            <ClarteButton
              variant="quiet"
              size="small"
              className="clarte-config-soft"
              disabled={command.blocked}
              onClick={() => setEditor({ basis: null })}
            >
              <Plus aria-hidden="true" />
              {copy('new')}
            </ClarteButton>
          )
        }
      >
        {!editor && <MissionPlanCommandStatus command={command} />}
        <PlanRows key={revision} context={context} onOpen={setSelected} />
      </ClarteCard>
      {selected && !editor && (
        <PlanDetails
          key={selected.id}
          context={context}
          head={selected}
          onClose={() => setSelected(null)}
          onEdit={
            authority.canPublish ? (basis) => setEditor({ basis }) : undefined
          }
        />
      )}
      {editor && (
        <ClarteSidePanel
          title={editor.basis ? copy('edit') : copy('new')}
          description={editor.basis?.title}
          dismissible={!command.blocked}
          onClose={() => setEditor(null)}
        >
          <div className="clarte-config-plan-form">
            <MissionPlanCommandStatus command={command} />
            <MissionPlanForm
              key={editor.basis?.id ?? 'new'}
              initial={editor.basis}
              disabled={command.blocked}
              onCancel={() => setEditor(null)}
              onPublish={(content) =>
                publishMissionPlan({
                  command,
                  authority,
                  basis: editor.basis,
                  content,
                })
              }
            />
          </div>
        </ClarteSidePanel>
      )}
    </>
  );
}

function PlanRows({
  context,
  onOpen,
}: {
  context: PlanContext;
  onOpen: (plan: PlanLink) => void;
}) {
  const copy = useMissionPlanCopy();
  const { formatNumber } = useInterfaceLocale();
  const [cursor, setCursor] = useState<string | null>(null);
  const read = useMissionPlanRead(
    context,
    '/mission-plans' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''),
    (value) => catalogue(value, context.authority),
  );
  return (
    <>
      <PlanReadStatus state={read.state.kind} />
      {read.state.kind === 'ready' && read.state.value.items.length === 0 && (
        <p className="clarte-settings-hint">{copy('empty')}</p>
      )}
      {read.state.kind === 'ready' &&
        read.state.value.items.map(({ head }) => (
          <ConfigDetailRow
            key={head.planId}
            title={head.title}
            version={copy('version') + ' ' + formatNumber(head.versionNumber)}
            onOpen={() => onOpen(head)}
          />
        ))}
      <div className="clarte-config-row-actions">
        <ClarteButton
          variant="quiet"
          size="small"
          onClick={read.load}
          disabled={read.state.kind === 'loading'}
        >
          <RefreshCw aria-hidden="true" />
          {copy('refresh')}
        </ClarteButton>
        {cursor && (
          <ClarteButton size="small" onClick={() => setCursor(null)}>
            {copy('first')}
          </ClarteButton>
        )}
        {read.state.kind === 'ready' && read.state.value.next && (
          <ClarteButton
            size="small"
            onClick={() => {
              if (read.state.kind === 'ready') setCursor(read.state.value.next);
            }}
          >
            {copy('next')}
          </ClarteButton>
        )}
      </div>
    </>
  );
}

function PlanDetails({
  context,
  head,
  onClose,
  onEdit,
}: {
  context: PlanContext;
  head: PlanLink;
  onClose: () => void;
  onEdit?: (version: PlanVersion) => void;
}) {
  const copy = useMissionPlanCopy();
  const [selected, setSelected] = useState(head);
  const [showHistory, setShowHistory] = useState(false);
  return (
    <ClarteSidePanel title={head.title} onClose={onClose}>
      <PlanVersionDetail
        key={selected.id}
        context={context}
        selected={selected}
        onEdit={onEdit}
      />
      <ClarteButton
        aria-expanded={showHistory}
        onClick={() => setShowHistory(!showHistory)}
      >
        {copy('history')}
      </ClarteButton>
      {showHistory && (
        <PlanHistory
          context={context}
          planId={head.planId}
          onSelect={setSelected}
        />
      )}
    </ClarteSidePanel>
  );
}

function PlanVersionDetail({
  context,
  selected,
  onEdit,
}: {
  context: PlanContext;
  selected: PlanLink;
  onEdit?: (version: PlanVersion) => void;
}) {
  const copy = useMissionPlanCopy();
  const read = useMissionPlanRead(
    context,
    '/mission-plans/' + selected.planId + '/versions/' + selected.id,
    (value) => {
      const version = readVersion(value, context.authority);
      if (
        version.id !== selected.id ||
        version.planId !== selected.planId ||
        version.versionNumber !== selected.versionNumber
      )
        throw new Error('Unexpected selected Mission Plan Version.');
      return version;
    },
  );
  if (read.state.kind === 'ready') {
    const version = read.state.value;
    return (
      <>
        {onEdit && (
          <ClarteButton
            className="clarte-config-soft"
            variant="quiet"
            onClick={() => onEdit(version)}
          >
            <Pencil aria-hidden="true" />
            {copy('edit')}
          </ClarteButton>
        )}
        <div className="clarte-config-embedded">
          <MissionPlanContent version={version} />
        </div>
      </>
    );
  }
  return (
    <>
      <PlanReadStatus state={read.state.kind} />
      {read.state.kind !== 'loading' && (
        <ClarteButton onClick={read.load}>{copy('retryVersion')}</ClarteButton>
      )}
    </>
  );
}

function PlanHistory({
  context,
  planId,
  onSelect,
}: {
  context: PlanContext;
  planId: string;
  onSelect: (version: PlanLink) => void;
}) {
  const copy = useMissionPlanCopy();
  const { formatNumber } = useInterfaceLocale();
  const [before, setBefore] = useState<string>();
  const read = useMissionPlanRead(
    context,
    '/mission-plans/' +
      planId +
      '/versions' +
      (before ? '?beforeVersion=' + before : ''),
    (value) => history(value, context.authority, planId, before),
  );
  return (
    <>
      <PlanReadStatus state={read.state.kind} />
      {read.state.kind === 'ready' && read.state.value.items.length === 0 && (
        <p>{copy('empty')}</p>
      )}
      {read.state.kind === 'ready' &&
        read.state.value.items.map((version) => (
          <ConfigDetailRow
            key={version.id}
            title={version.title}
            version={
              copy('version') + ' ' + formatNumber(version.versionNumber)
            }
            onOpen={() => onSelect(version)}
          />
        ))}
      <div className="clarte-config-row-actions">
        <ClarteButton
          variant="quiet"
          size="small"
          disabled={read.state.kind === 'loading'}
          onClick={() => {
            if (before) setBefore(undefined);
            else read.load();
          }}
        >
          {copy('refresh')}
        </ClarteButton>
        {read.state.kind === 'ready' && read.state.value.next && (
          <ClarteButton
            size="small"
            onClick={() => {
              if (read.state.kind === 'ready')
                setBefore(read.state.value.next ?? undefined);
            }}
          >
            {copy('next')}
          </ClarteButton>
        )}
      </div>
    </>
  );
}
