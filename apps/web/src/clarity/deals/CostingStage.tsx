import { grantOf } from '../../access/company-grants';
import { useInterfaceLocale } from '../../localization/interface-locale';
import { formatMessage } from '../../localization/messages';
import { PricingSnapshotPanel } from '../../pricing-configuration/PricingSnapshotPanel';
import { ProfitabilityEstimatePanel } from '../../profitability-estimate/ProfitabilityEstimatePanel';
import { displayDecimal } from '../../profitability-estimate/profitability-contract';
import { ClarityBadge } from '../components/ClarityBadge';
import { ClarityCard } from '../components/ClarityCard';
import { estimateLabel, estimateTone } from './deal-labels';
import type { DealStageView } from './deal-response';
import { useDealCopy } from './deals.copy';
import { useCommercialStageCopy } from './commercial-stages.copy';
import type { DealStagePanelProps } from './stage-panels';
import './commercial-stages.css';

type CostingView = Extract<
  DealStageView,
  { stage: 'costing'; pricingSnapshot: unknown }
>;

/**
 * The Costing stage (EX-078 to EX-082): the existing Profitability Estimate
 * and pricing snapshot owners with their own drafts, retries, receipts and
 * permission states, then the stage's facts from the deal read. The Director
 * decides the opened estimate version beside its exact figures.
 */
export function CostingStagePanel({
  deal,
  view,
  context,
}: DealStagePanelProps) {
  if (view.stage !== 'costing' || view.marker === 'not_available') return null;
  const { actor } = context;
  return (
    <div className="clarity-commercial-stage clarity-costing-stage">
      <div className="clarity-commercial-owner">
        <ProfitabilityEstimatePanel
          actor={actor}
          identity={context.identity}
          opportunityId={deal.opportunityId}
          besideVersion
          openLatest
          openVersion={context.decisions?.estimateOpening}
          onChanged={context.onDealChanged}
          onVersionOpenBlocked={context.decisions?.onBlockedChange}
          onCompanyContextRejected={context.onCompanyContextRejected}
          onActorRevalidated={context.onActorRevalidated}
          onWorkspaceAccessRejected={context.onWorkspaceAccessRejected}
        />
      </div>
      <div className="clarity-commercial-owner">
        <PricingSnapshotPanel
          key={`${deal.opportunityId}:${JSON.stringify([
            grantOf(actor.activeCompany, 'company_pricing_user') ?? null,
            grantOf(actor.activeCompany, 'company_pricing_adjustment') ?? null,
          ])}`}
          actor={actor}
          identity={context.identity}
          opportunityId={deal.opportunityId}
          onChanged={context.onDealChanged}
          onCompanyContextRejected={context.onCompanyContextRejected}
          onActorRevalidated={context.onActorRevalidated}
          onWorkspaceAccessRejected={context.onWorkspaceAccessRejected}
        />
      </div>
      <CostingFacts view={view} />
    </div>
  );
}

/** The latest recorded snapshot and estimate the deal read shows. */
function CostingFacts({ view }: Readonly<{ view: CostingView }>) {
  const copy = useDealCopy();
  const stageCopy = useCommercialStageCopy();
  const { locale, formatDateTime } = useInterfaceLocale();
  // A canonical decimal reads in the interface language; any other stays literal.
  const decimal = (value: string) =>
    /^-?\d+(\.\d+)?$/u.test(value) ? displayDecimal(value, locale) : value;
  const snapshot = view.pricingSnapshot;
  const estimate = view.profitabilityEstimate;
  return (
    <ClarityCard title={stageCopy('costingSummary')}>
      <dl className="clarity-stage-facts clarity-costing-facts">
        <div>
          <dt>{copy('pricingTitle')}</dt>
          <dd>
            {!snapshot.readable ? (
              <span className="clarity-muted">{copy('notAvailable')}</span>
            ) : snapshot.value ? (
              <>
                <span className="clarity-fact-figure">
                  {formatMessage(copy('pricingValue'), {
                    total: decimal(snapshot.value.total),
                    currency: snapshot.value.currency,
                  })}
                </span>
                <span className="clarity-muted">
                  {formatMessage(copy('pricingCalculated'), {
                    date: formatDateTime(snapshot.value.calculatedAt),
                  })}
                </span>
              </>
            ) : (
              <span className="clarity-muted">{copy('pricingNone')}</span>
            )}
          </dd>
        </div>
        <div>
          <dt>{copy('estimateTitle')}</dt>
          <dd>
            {!estimate.readable ? (
              <span className="clarity-muted">{copy('notAvailable')}</span>
            ) : estimate.value ? (
              <span className="clarity-fact-line">
                <span>
                  {formatMessage(copy('estimateVersion'), {
                    version: estimate.value.versionNumber,
                  })}
                </span>
                <ClarityBadge tone={estimateTone(estimate.value.decision)}>
                  {copy(estimateLabel(estimate.value.decision))}
                </ClarityBadge>
              </span>
            ) : (
              <span className="clarity-muted">{copy('estimateNone')}</span>
            )}
          </dd>
        </div>
      </dl>
    </ClarityCard>
  );
}
