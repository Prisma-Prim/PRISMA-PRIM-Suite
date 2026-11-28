import { ClipboardCheck, Plus } from 'lucide-react';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { MissionResultReview } from '../../project/MissionResultReview';
import { ClarteButton } from '../components/ClarteButton';
import { ClarteCard } from '../components/ClarteCard';
import { ClarteSidePanel } from '../components/ClarteSidePanel';
import { useMissionWorkCopy } from './mission-work.copy';
import './mission-work.css';

export function ClarteMissionReview(
  props: ComponentProps<typeof MissionResultReview>,
) {
  const copy = useMissionWorkCopy();
  return (
    <div className="clarte-mission-work-view">
      <ClarteCard>
        <MissionResultReview
          {...props}
          renderReviewForm={(form) => <ReviewPanel {...form} />}
          renderActivities={(activities) => (
            <details className="clarte-mission-review-activities">
              <summary>{copy('reviewActivities')}</summary>
              {activities}
            </details>
          )}
        />
      </ClarteCard>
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
      <ClarteButton
        variant="primary"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Plus aria-hidden="true" />
        {title}
      </ClarteButton>
      <ClarteSidePanel
        title={title}
        icon={<ClipboardCheck />}
        open={open}
        dismissible={!locked}
        onClose={() => setOpen(false)}
      >
        {children}
      </ClarteSidePanel>
    </>
  );
}
