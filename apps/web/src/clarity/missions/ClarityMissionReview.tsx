import { ClipboardCheck, Plus } from 'lucide-react';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { MissionResultReview } from '../../project/MissionResultReview';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import { ClaritySidePanel } from '../components/ClaritySidePanel';
import { useMissionWorkCopy } from './mission-work.copy';
import './mission-work.css';

export function ClarityMissionReview(
  props: ComponentProps<typeof MissionResultReview>,
) {
  const copy = useMissionWorkCopy();
  return (
    <div className="clarity-mission-work-view">
      <ClarityCard>
        <MissionResultReview
          {...props}
          renderReviewForm={(form) => <ReviewPanel {...form} />}
          renderActivities={(activities) => (
            <details className="clarity-mission-review-activities">
              <summary>{copy('reviewActivities')}</summary>
              {activities}
            </details>
          )}
        />
      </ClarityCard>
    </div>
  );
}

function ReviewPanel({
  locked,
  children,
}: Readonly<{ locked: boolean; children: ReactNode }>) {
  const copy = useMissionWorkCopy();
  const [open, setOpen] = useState(false);
  const title = copy('recordReview');
  return (
    <>
      <ClarityButton
        variant="primary"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Plus aria-hidden="true" />
        {title}
      </ClarityButton>
      <ClaritySidePanel
        title={title}
        icon={<ClipboardCheck />}
        open={open}
        dismissible={!locked}
        onClose={() => setOpen(false)}
      >
        {children}
      </ClaritySidePanel>
    </>
  );
}
