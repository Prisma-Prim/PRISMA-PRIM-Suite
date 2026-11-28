import { useId, type ComponentProps } from 'react';
import { MissionApplicability } from '../../project/MissionApplicability';
import { useMissionApplicabilityCopy } from '../../project/mission-applicability.copy';
import { useProjectTaskCopy } from '../../project/task.copy';
import { ClarteBadge } from '../components/ClarteBadge';
import { ClarteButton } from '../components/ClarteButton';
import { ClarteCard } from '../components/ClarteCard';
import { useMissionWorkCopy } from './mission-work.copy';
import './mission-work.css';

type Props = ComponentProps<typeof MissionApplicability>;
type Activities = Parameters<NonNullable<Props['renderActivities']>>[0];

export function ClarteApplicability(props: Props) {
  return (
    <div className="clarte-mission-work-view">
      <ClarteCard>
        <MissionApplicability
          {...props}
          renderActivities={(view) => <ActivityTable {...view} />}
        />
      </ClarteCard>
    </div>
  );
}

function ActivityTable({
  activities,
  disabled,
  selected,
  onSelect,
}: Activities) {
  const copy = useMissionApplicabilityCopy();
  const taskCopy = useProjectTaskCopy();
  const text = useMissionWorkCopy();
  const caption = useId();
  return (
    <div className="clarte-table-wrap">
      <table
        className="clarte-table clarte-mission-work-table"
        aria-labelledby={caption}
      >
        <caption id={caption} className="clarte-visually-hidden">
          {copy('title')}
        </caption>
        <thead>
          <tr>
            <th scope="col">{text('activity')}</th>
            <th scope="col">{text('expectedResult')}</th>
            <th scope="col">{taskCopy.statusFilterLabel}</th>
            <th scope="col">{text('applicability')}</th>
          </tr>
        </thead>
        <tbody>
          {activities.map((row) => (
            <tr key={row.task.id}>
              <th scope="row">
                <ClarteButton
                  variant="quiet"
                  size="small"
                  aria-expanded={selected === row.task.id}
                  disabled={disabled}
                  onClick={() =>
                    onSelect(selected === row.task.id ? '' : row.task.id)
                  }
                >
                  {row.title}
                </ClarteButton>
              </th>
              <td>{row.intendedResult}</td>
              <td>{taskCopy.states[row.task.status]}</td>
              <td>
                <ClarteBadge
                  tone={
                    row.activeApproval
                      ? 'neutral'
                      : row.pendingProposal
                        ? 'warning'
                        : 'success'
                  }
                >
                  {copy(row.applicability)}
                </ClarteBadge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
