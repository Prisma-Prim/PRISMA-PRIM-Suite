import { FileText } from 'lucide-react';
import { useInterfaceLocale } from '../../localization/interface-locale';
import {
  WorkingEvidenceWorkspace,
  type WorkingEvidenceProps,
} from '../../working-evidence/WorkingEvidenceWorkspace';
import { useWorkingEvidenceCopy } from '../../working-evidence/working-evidence.copy';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import { ClaritySidePanel } from '../components/ClaritySidePanel';
import { useMissionWorkCopy } from './mission-work.copy';
import './mission-work.css';

type Presentation = NonNullable<WorkingEvidenceProps['presentation']>;

export function ClarityMissionEvidence(props: WorkingEvidenceProps) {
  return (
    <div className="clarity-mission-work-view">
      <ClarityCard>
        <WorkingEvidenceWorkspace {...props} presentation={presentation} />
      </ClarityCard>
    </div>
  );
}

const presentation: Presentation = {
  list: (view) => <EvidenceTable {...view} />,
  revision: ({ title, open, onClose, children }) => (
    <ClaritySidePanel
      title={title}
      icon={<FileText />}
      open={open}
      onClose={onClose}
    >
      {children}
    </ClaritySidePanel>
  ),
  editor: ({ title, pending, onCancel, children }) => (
    <ClaritySidePanel
      title={title}
      icon={<FileText />}
      dismissible={!pending}
      onClose={onCancel}
    >
      {children}
    </ClaritySidePanel>
  ),
};

function EvidenceTable({ items, onOpen }: Parameters<Presentation['list']>[0]) {
  const text = useMissionWorkCopy();
  const copy = useWorkingEvidenceCopy();
  const { formatDateTime, formatNumber } = useInterfaceLocale();
  if (items.length === 0) return null;
  return (
    <div className="clarity-table-wrap">
      <table
        className="clarity-table clarity-mission-evidence-table"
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
                <ClarityButton
                  variant="quiet"
                  size="small"
                  aria-haspopup="dialog"
                  onClick={() => onOpen(item.caseId)}
                >
                  {item.title}
                </ClarityButton>
              </th>
              <td>
                <ClarityBadge tone="neutral">
                  {formatNumber(item.revisionNumber)}
                </ClarityBadge>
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
