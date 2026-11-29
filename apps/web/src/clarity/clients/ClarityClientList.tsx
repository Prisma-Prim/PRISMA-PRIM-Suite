import { ArrowRight, Plus } from 'lucide-react';
import { useClientDirectoryCopy } from '../../client/client-directory.copy';
import type { ClientAccountView } from '../../client/client-account-response';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityButton } from '../components/ClarityButton';
import { clientInitials } from './client-initials';

/**
 * Clients as cards: initials, name and the relationship with the active
 * Company, then the one action the member may take on each: open the
 * dossier of a Company Client, or add a shared Client to the Company. A
 * Company Client's whole card opens its dossier to a pointer; its button
 * stays the one control for the keyboard and assistive technology.
 */
export function ClarityClientList({
  clients,
  companyName,
  onOpenDossier,
  onAttach,
  attachingClientId,
  showCount = true,
}: Readonly<{
  clients: readonly ClientAccountView[];
  companyName: string;
  onOpenDossier?: (clientId: string) => void;
  onAttach?: (clientId: string) => void;
  attachingClientId: string | undefined;
  /** Whether the list says how many Clients it shows below itself. */
  showCount?: boolean;
}>) {
  const copy = useClientDirectoryCopy();
  return (
    <div className="clarity-clients-list">
      <ul className="clarity-clients-grid">
        {clients.map((client) => {
          const opens =
            client.relatedToActiveCompany && onOpenDossier !== undefined;
          return (
            <li
              key={client.id}
              className="clarity-client-card"
              data-client-card={client.id}
              data-opens={opens || undefined}
              onClick={(event) => {
                if (!opens) return;
                // The card's own controls keep their own action.
                if (
                  event.target instanceof Element &&
                  event.target.closest('button, a')
                )
                  return;
                onOpenDossier(client.id);
              }}
            >
              <div className="clarity-client-card-top">
                <span className="clarity-client-initials" aria-hidden="true">
                  {clientInitials(client.displayName)}
                </span>
                <div className="clarity-client-card-name">
                  <h3>{client.displayName}</h3>
                  <p>{copy.clientId(client.id)}</p>
                </div>
              </div>
              <div className="clarity-client-card-foot">
                {client.relatedToActiveCompany ? (
                  <ClarityBadge tone="success">
                    {copy.availableInCompany(companyName)}
                  </ClarityBadge>
                ) : (
                  <ClarityBadge tone={onAttach ? 'warning' : 'neutral'}>
                    {onAttach
                      ? copy.notYetLinkedToCompany(companyName)
                      : copy.notAvailableInCompany}
                  </ClarityBadge>
                )}
                {client.relatedToActiveCompany
                  ? onOpenDossier && (
                      <ClarityButton
                        size="small"
                        onClick={() => onOpenDossier(client.id)}
                      >
                        {copy.openDossier}
                        <ArrowRight aria-hidden="true" />
                      </ClarityButton>
                    )
                  : onAttach && (
                      <ClarityButton
                        size="small"
                        disabled={attachingClientId !== undefined}
                        onClick={() => onAttach(client.id)}
                      >
                        <Plus aria-hidden="true" />
                        {attachingClientId === client.id
                          ? copy.addingToCompany(companyName)
                          : copy.addToCompany(companyName)}
                      </ClarityButton>
                    )}
              </div>
            </li>
          );
        })}
      </ul>
      {showCount && (
        <p className="clarity-clients-count">
          {copy.resultsShown(clients.length)}
        </p>
      )}
    </div>
  );
}
