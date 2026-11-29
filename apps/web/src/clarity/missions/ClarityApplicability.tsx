import { useId, type ComponentProps } from 'react';
import { MissionApplicability } from '../../project/MissionApplicability';
import { useMissionApplicabilityCopy } from '../../project/mission-applicability.copy';
import { useProjectTaskCopy } from '../../project/task.copy';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import { useMissionWorkCopy } from './mission-work.copy';
import './mission-work.css';

type Props = ComponentProps<typeof MissionApplicability>;
type Activities = Parameters<NonNullable<Props['renderActivities']>>[0];

export function ClarityApplicability(props: Props) {
  return (
    <div className="clarity-mission-work-view">
      <ClarityCard>
        <MissionApplicability
          {...props}
          renderActivities={(view) => <ActivityTable {...view} />}
        />
      </ClarityCard>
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
    <div className="clarity-table-wrap">
      <table
        className="clarity-table clarity-mission-work-table"
        aria-labelledby={caption}
      >
        <caption id={caption} className="clarity-visually-hidden">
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
                <ClarityButton
                  variant="quiet"
                  size="small"
                  aria-expanded={selected === row.task.id}
                  disabled={disabled}
                  onClick={() =>
                    onSelect(selected === row.task.id ? '' : row.task.id)
                  }
                >
                  {row.title}
                </ClarityButton>
              </th>
              <td>{row.intendedResult}</td>
              <td>{taskCopy.states[row.task.status]}</td>
              <td>
                <ClarityBadge
                  tone={
                    row.activeApproval
                      ? 'neutral'
                      : row.pendingProposal
                        ? 'warning'
                        : 'success'
                  }
                >
                  {copy(row.applicability)}
                </ClarityBadge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
