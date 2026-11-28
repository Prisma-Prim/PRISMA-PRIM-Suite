import type { ComponentProps } from 'react';
import { WorkingEvidenceResolver } from '../../working-evidence/WorkingEvidenceResolver';
import { ClarteCard } from '../components/ClarteCard';
import './mission-work.css';

export function ClarteEvidenceLink(
  props: ComponentProps<typeof WorkingEvidenceResolver>,
) {
  return (
    <WorkingEvidenceResolver
      {...props}
      present={(content) => (
        <div className="clarte-mission-work-view">
          <ClarteCard>{content}</ClarteCard>
        </div>
      )}
    />
  );
}
