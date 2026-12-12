import { ruleLabel } from '../../certification/CertificationConsistency';
import {
  dossierAnswerLabel,
  dossierItemLabel,
} from '../../certification/CertificationDecisionViews';
import { useCertificationCopy } from '../../certification/certification.copy';
import type { Discrepancy } from '../../certification/certification-consistency';
import { useConsistencyCopy } from '../../certification/certification-consistency.copy';
import type {
  DossierAnswerValue,
  DossierItem,
} from '../../certification/certification-decision';
import type { DossierChecklist } from '../../certification/certification-response';
import { formatMessage, useMessages } from '../../localization/messages';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityCard } from '../components/ClarityCard';
import { auditPreparationMessages } from './audit-preparation.copy';

/** Only the server's open discrepancies call for comparison. A resolution stays resolved. */
export function ClarityAuditPreparation({
  orderReference,
  checklist,
  discrepancies,
}: {
  orderReference: string;
  checklist: DossierChecklist;
  discrepancies: readonly Discrepancy[];
}) {
  const copy = useMessages(auditPreparationMessages);
  const certification = useCertificationCopy();
  const consistency = useConsistencyCopy();
  const {
    missing,
    unrecorded,
    pending,
    present,
    not_applicable: notApplicable,
  } = groupItems(checklist);

  function discrepancyTitle(entry: Discrepancy) {
    if (entry.origin === 'manual')
      return formatMessage(consistency('manualHeading'), {
        sequence: entry.sequence,
        subject: entry.subject,
      });
    const title = `${entry.rule} — ${consistency(ruleLabel(entry.rule))}`;
    return entry.subject.kind === 'dossier_item'
      ? `${title} · ${certification(dossierItemLabel(entry.subject.item))}`
      : title;
  }

  function questions(label: string, items: DossierItem[], expanded: boolean) {
    if (!items.length) return null;
    return (
      <details className="clarity-audit-questions" open={expanded}>
        <summary>
          <strong>{label}</strong>{' '}
          <ClarityBadge tone="info">{items.length}</ClarityBadge>
        </summary>
        <ul className="clarity-list">
          {items.map((item) => (
            <li key={item}>
              <div>
                <strong>{certification(dossierItemLabel(item))}</strong>
                <p>{copy(item)}</p>
              </div>
            </li>
          ))}
        </ul>
      </details>
    );
  }

  return (
    <ClarityCard
      title={formatMessage(copy('title'), { reference: orderReference })}
    >
      <p className="certification-note">{copy('scope')}</p>
      {discrepancies.length > 0 && (
        <details className="clarity-audit-questions" open>
          <summary>
            <strong>{consistency('openTitle')}</strong>{' '}
            <ClarityBadge tone="warning">{discrepancies.length}</ClarityBadge>
          </summary>
          <p>
            {formatMessage(copy('compare'), { register: consistency('title') })}
          </p>
          <ul className="clarity-list">
            {discrepancies.map((entry) => (
              <li key={entry.id}>{discrepancyTitle(entry)}</li>
            ))}
          </ul>
        </details>
      )}
      {questions(copy('markedMissing'), missing, true)}
      {questions(copy('unrecorded'), unrecorded, true)}
      {questions(copy('pending'), pending, !unrecorded.length)}
      {(present.length > 0 || notApplicable.length > 0) && (
        <div className="clarity-audit-answers">
          {certification('dossierChecklistAnswerColumn')}
          {present.length > 0 && (
            <ClarityBadge>
              {certification(dossierAnswerLabel('present'))} · {present.length}
            </ClarityBadge>
          )}
          {notApplicable.length > 0 && (
            <ClarityBadge>
              {certification(dossierAnswerLabel('not_applicable'))} ·{' '}
              {notApplicable.length}
            </ClarityBadge>
          )}
        </div>
      )}
    </ClarityCard>
  );
}

/** Only an unanswered row needs a prompt based on the presence of a Case record. */
function groupItems(checklist: DossierChecklist) {
  const groups: Record<
    DossierAnswerValue | 'unrecorded' | 'pending',
    DossierItem[]
  > = {
    missing: [],
    not_applicable: [],
    present: [],
    unrecorded: [],
    pending: [],
  };
  for (const { item, recordedAnswer, recordState } of checklist.items) {
    const group =
      recordedAnswer ?? (recordState === 'recorded' ? 'pending' : 'unrecorded');
    groups[group].push(item);
  }
  return groups;
}
