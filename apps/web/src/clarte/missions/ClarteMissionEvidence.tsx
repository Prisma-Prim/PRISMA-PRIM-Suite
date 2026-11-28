import { FileText } from 'lucide-react';
import { useInterfaceLocale } from '../../localization/interface-locale';
import {
  WorkingEvidenceWorkspace,
  type WorkingEvidenceProps,
} from '../../working-evidence/WorkingEvidenceWorkspace';
import { useWorkingEvidenceCopy } from '../../working-evidence/working-evidence.copy';
import { ClarteBadge } from '../components/ClarteBadge';
import { ClarteButton } from '../components/ClarteButton';
import { ClarteCard } from '../components/ClarteCard';
import { ClarteSidePanel } from '../components/ClarteSidePanel';
import { useMissionWorkCopy } from './mission-work.copy';
import './mission-work.css';

type Presentation = NonNullable<WorkingEvidenceProps['presentation']>;

export function ClarteMissionEvidence(props: WorkingEvidenceProps) {
  return (
    <div className="clarte-mission-work-view">
      <ClarteCard>
        <WorkingEvidenceWorkspace {...props} presentation={presentation} />
      </ClarteCard>
    </div>
  );
}

const presentation: Presentation = {
  list: (view) => <EvidenceTable {...view} />,
  revision: ({ title, open, onClose, children }) => (
    <ClarteSidePanel
      title={title}
      icon={<FileText />}
      open={open}
      onClose={onClose}
    >
      {children}
    </ClarteSidePanel>
  ),
  editor: ({ title, pending, onCancel, children }) => (
    <ClarteSidePanel
      title={title}
      icon={<FileText />}
      dismissible={!pending}
      onClose={onCancel}
    >
      {children}
    </ClarteSidePanel>
  ),
};

function EvidenceTable({ items, onOpen }: Parameters<Presentation['list']>[0]) {
  const text = useMissionWorkCopy();
  const copy = useWorkingEvidenceCopy();
  const { formatDateTime, formatNumber } = useInterfaceLocale();
  if (items.length === 0) return null;
  return (
    <div className="clarte-table-wrap">
      <table
        className="clarte-table clarte-mission-evidence-table"
        aria-label={copy('title')}
      >
        <thead>
          <tr>
            <th scope="col">{text('observation')}</th>
            <th scope="col">{copy('revision')}</th>
            <th scope="col">{text('lastUpdated')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.caseId}>
              <th scope="row">
                <ClarteButton
                  variant="quiet"
                  size="small"
                  aria-haspopup="dialog"
                  onClick={() => onOpen(item.caseId)}
                >
                  {item.title}
                </ClarteButton>
              </th>
              <td>
                <ClarteBadge tone="neutral">
                  {formatNumber(item.revisionNumber)}
                </ClarteBadge>
              </td>
              <td>
                <time dateTime={item.recordedAt}>
                  {formatDateTime(item.recordedAt)}
                </time>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
