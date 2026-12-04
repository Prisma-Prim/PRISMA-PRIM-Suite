import type { ActorContext } from '../../access-types';
import { profitabilityAuthority } from '../../profitability-estimate/profitability-contract';
import type { DealDetail } from './deal-response';

/**
 * Whether a deal read refuses the estimate fact that the actor read earlier
 * still grants: a Profitability grant was lost after that actor read. Owners
 * gated by the old grants, such as the Offer's estimate-source line, keep
 * showing until the actor is read again.
 */
export function showsLostStage(deal: DealDetail, actor: ActorContext) {
  if (!profitabilityAuthority(actor).read) return false;
  return deal.stages.some(
    (view) =>
      view.stage === 'costing' &&
      (view.marker === 'not_available' || !view.profitabilityEstimate.readable),
  );
}
