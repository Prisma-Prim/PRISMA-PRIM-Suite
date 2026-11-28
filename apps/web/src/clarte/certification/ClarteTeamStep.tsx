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
import { ClarteBadge } from '../components/ClarteBadge';
import { ClarteButton } from '../components/ClarteButton';
import { ClarteCard } from '../components/ClarteCard';
import { useClarteCertificationCopy } from './clarte-certification.copy';

export function ClarteTeamStep({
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
  const copy = useClarteCertificationCopy();
  const { copy: certificationCopy } = registry;
  const { formatDateTime } = useInterfaceLocale();
  const { team, teamDecision } = detail;
  const currentDecision =
    teamDecision?.value.teamVersion === team?.version ? teamDecision : null;
  const decision = currentDecision?.value.decision;
  return (
    <ClarteCard>
      {team && (
        <div className="clarte-certification-team-summary">
          <p className="clarte-certification-meta">
            <ClarteBadge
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
            </ClarteBadge>
            {currentDecision && (
              <span>
                {formatMessage(copy('teamDecisionRecorded'), {
                  name: currentDecision.recordedBy.displayName,
                  date: formatDateTime(currentDecision.recordedAt),
                })}
              </span>
            )}
          </p>
          <div className="clarte-table-wrap">
            <table
              className="clarte-table clarte-certification-team-table"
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
          <ClarteButton
            size="small"
            variant="quiet"
            aria-expanded={showDetails}
            aria-controls={detailsId}
            onClick={() => setShowDetails((shown) => !shown)}
          >
            {copy('teamDetails')}
          </ClarteButton>
        </div>
      )}
      <div
        id={detailsId}
        className="clarte-certification-team-content"
        data-details={team && !showDetails ? 'collapsed' : undefined}
      >
        {registry.team.render(busy)}
      </div>
    </ClarteCard>
  );
}

function ImpartialitySummary({
  member,
  certificationCopy,
}: {
  member: TeamMember;
  certificationCopy: CertificationRegistry['copy'];
}) {
  const copy = useClarteCertificationCopy();
  if (!declaresConflict(member))
    return (
      <ClarteBadge tone="success">
        {copy('teamDeclarationsConfirmed')}
      </ClarteBadge>
    );
  return (
    <>
      {IMPARTIALITY_DECLARATIONS.some(
        (key) => member.declarations[key] === 'conflict',
      ) && (
        <ClarteBadge tone="danger">
          {certificationCopy('conflictDeclared')}
        </ClarteBadge>
      )}
      {IMPARTIALITY_DECLARATIONS.some(
        (key) => member.declarations[key] === 'to_verify',
      ) && (
        <ClarteBadge tone="warning">
          {certificationCopy('declarationsToVerify')}
        </ClarteBadge>
      )}
    </>
  );
}
