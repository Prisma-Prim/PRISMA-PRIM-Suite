import { holds } from '../../access/company-grants';
import type { ActorContext } from '../../access-types';
import { profitabilityAuthority } from '../../profitability-estimate/profitability-contract';
import type { DealDetail } from './deal-response';

/** An exact version awaiting a decision the actor may take, by its stage. */
export type PendingDecision = Readonly<{
  stage: 'costing' | 'offer';
  versionId: string;
  versionNumber: number;
}>;

/**
 * The decision the deal's current stage awaits from this actor, as the deal
 * read states it: an undecided estimate version for a Profitability
 * Director, a pending Offer version for an Offer Approver. The stage owner
 * reads the exact version and the server decides whether it can be decided.
 */
export function pendingDecision(
  deal: DealDetail,
  actor: ActorContext,
): PendingDecision | undefined {
  if (deal.thread.kind !== 'in_progress') return undefined;
  const current = deal.thread.currentStage;
  const view = deal.stages.find((stage) => stage.stage === current);
  if (!view || view.marker === 'not_available') return undefined;
  if (view.stage === 'costing') {
    const estimate = view.profitabilityEstimate;
    return estimate.readable &&
      estimate.value &&
      estimate.value.decision === null &&
      profitabilityAuthority(actor).decide
      ? {
          stage: 'costing',
          versionId: estimate.value.versionId,
          versionNumber: estimate.value.versionNumber,
        }
      : undefined;
  }
  if (view.stage === 'offer')
    return view.offer?.decisionState === 'PENDING' &&
      holds(
        actor.activeCompany,
        'company_offer_approver',
        'commercial.offer.approve',
      )
      ? {
          stage: 'offer',
          versionId: view.offer.versionId,
          versionNumber: view.offer.versionNumber,
        }
      : undefined;
  return undefined;
}
