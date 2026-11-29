import { useId, useState } from 'react';
import {
  declaresConflict,
  IMPARTIALITY_DECLARATIONS,
  type TeamMember,
} from '../../certification/certification-team';
import { teamRoleLabel } from '../../certification/CertificationTeamViews';
import type { CertificationRegistry } from '../../certification/use-certification-registry';
import type { CaseDetail } from '../../certification/certification-response';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { ClarityCard } from '../components/ClarityCard';
import { useClarityCertificationCopy } from './clarity-certification.copy';

export function ClarityTeamStep({
  registry,
  detail,
  busy,
}: {
  registry: CertificationRegistry;
  detail: CaseDetail;
  busy: boolean;
}) {
  const [showDetails, setShowDetails] = useState(false);
  const detailsId = useId();
  const copy = useClarityCertificationCopy();
  const { copy: certificationCopy } = registry;
  const { formatDateTime } = useInterfaceLocale();
  const { team, teamDecision } = detail;
  const currentDecision =
    teamDecision?.value.teamVersion === team?.version ? teamDecision : null;
  const decision = currentDecision?.value.decision;
  return (
    <ClarityCard>
      {team && (
        <div className="clarity-certification-team-summary">
          <p className="clarity-certification-meta">
            <ClarityBadge
              tone={
                decision === 'approved'
                  ? 'success'
                  : decision === 'returned'
                    ? 'danger'
                    : 'info'
              }
            >
              {certificationCopy(
                decision === 'approved'
                  ? 'teamStatusApproved'
                  : decision === 'returned'
                    ? 'teamStatusReturned'
                    : 'teamStatusPending',
              )}
            </ClarityBadge>
            {currentDecision && (
              <span>
                {formatMessage(copy('teamDecisionRecorded'), {
                  name: currentDecision.recordedBy.displayName,
                  date: formatDateTime(currentDecision.recordedAt),
                })}
              </span>
            )}
          </p>
          <div className="clarity-table-wrap">
            <table
              className="clarity-table clarity-certification-team-table"
              aria-label={copy('teamMembers')}
            >
              <thead>
                <tr>
                  <th scope="col">{copy('teamMember')}</th>
                  <th scope="col">{certificationCopy('teamMemberRole')}</th>
                  <th scope="col">{copy('teamCompetence')}</th>
                  <th scope="col">{copy('teamImpartiality')}</th>
                </tr>
              </thead>
              <tbody>
                {team.value.members.map((member, index) => (
                  <tr key={index}>
                    <th scope="row">{member.name}</th>
                    <td data-label={certificationCopy('teamMemberRole')}>
                      {certificationCopy(teamRoleLabel(member.role))}
                    </td>
                    <td data-label={copy('teamCompetence')}>
                      {member.competenceNote}
                      <small>
                        {certificationCopy('holdsCategory')}:{' '}
                        {certificationCopy(member.holdsCategory ? 'yes' : 'no')}
                      </small>
                    </td>
                    <td data-label={copy('teamImpartiality')}>
                      <ImpartialitySummary
                        member={member}
                        certificationCopy={certificationCopy}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ClarityButton
            size="small"
            variant="quiet"
            aria-expanded={showDetails}
            aria-controls={detailsId}
            onClick={() => setShowDetails((shown) => !shown)}
          >
            {copy('teamDetails')}
          </ClarityButton>
        </div>
      )}
      <div
        id={detailsId}
        className="clarity-certification-team-content"
        data-details={team && !showDetails ? 'collapsed' : undefined}
      >
        {registry.team.render(busy)}
      </div>
    </ClarityCard>
  );
}

function ImpartialitySummary({
  member,
  certificationCopy,
}: {
  member: TeamMember;
  certificationCopy: CertificationRegistry['copy'];
}) {
  const copy = useClarityCertificationCopy();
  if (!declaresConflict(member))
    return (
      <ClarityBadge tone="success">
        {copy('teamDeclarationsConfirmed')}
      </ClarityBadge>
    );
  return (
    <>
      {IMPARTIALITY_DECLARATIONS.some(
        (key) => member.declarations[key] === 'conflict',
      ) && (
        <ClarityBadge tone="danger">
          {certificationCopy('conflictDeclared')}
        </ClarityBadge>
      )}
      {IMPARTIALITY_DECLARATIONS.some(
        (key) => member.declarations[key] === 'to_verify',
      ) && (
        <ClarityBadge tone="warning">
          {certificationCopy('declarationsToVerify')}
        </ClarityBadge>
      )}
    </>
  );
}
