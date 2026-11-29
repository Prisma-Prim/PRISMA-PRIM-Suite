import type { ComponentProps } from 'react';
import { WorkingEvidenceResolver } from '../../working-evidence/WorkingEvidenceResolver';
import { ClarityCard } from '../components/ClarityCard';
import './mission-work.css';

export function ClarityEvidenceLink(
  props: ComponentProps<typeof WorkingEvidenceResolver>,
) {
  return (
    <WorkingEvidenceResolver
      {...props}
      present={(content) => (
        <div className="clarity-mission-work-view">
          <ClarityCard>{content}</ClarityCard>
        </div>
      )}
    />
  );
}
