import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { deterministicBrowserIdentity } from './access-composition';
import type { ActorContext } from './access-types';
import {
  commercialActor,
  commercialRequest,
  createDealCommercialApi,
} from './clarity/deals/commercial-stages.test-fixture';
import { modelOfferEconomicFixture } from './offer/model-offer.fixture';
import { renderInInterface } from './test/app-interface';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from './test/render-with-interface-locale';

const dealTitle = commercialRequest.initialOpportunity.title;

/**
 * The fictional deal, until `revokeProfitability` withdraws the
 * Profitability grants on the server: from then on the deal read shows the
 * Costing stage as not available and the estimate reads are refused, while
 * the browser still holds the actor it read before.
 */
function serve() {
  const api = createDealCommercialApi({ initial: 'costed' });
  let revoked = false;
  const actorReads: string[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://application.test');
    const method = init?.method ?? 'GET';
    if (url.pathname === '/api/access/current-actor')
      actorReads.push(url.search);
    if (revoked && url.pathname.includes('/profitability-estimates'))
      return Response.json({}, { status: 403 });
    const reply = api.reply({
      method,
      url,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    const json: unknown =
      revoked && /^\/api\/deals\/[^/]+$/u.test(url.pathname)
        ? withoutCosting(reply.json)
        : reply.json;
    return Response.json(json, { status: reply.status });
  });
  vi.stubGlobal('fetch', fetch);
  return {
    ...api,
    actorReads: () => actorReads.length,
    revokeProfitability() {
      revoked = true;
      api.setActor(withoutProfitability(commercialActor()));
    },
  };
}

function withoutProfitability(actor: ActorContext): ActorContext {
  const company = actor.activeCompany;
  if (!company) throw new Error('Expected an active Company.');
  return {
    ...actor,
    activeCompany: {
      ...company,
      grants: company.grants.filter(
        (grant) =>
          grant.bundle !== 'company_profitability_contributor' &&
          grant.bundle !== 'company_profitability_director',
      ),
    },
  };
}

/** The deal as the server reads it once neither Costing fact is readable. */
function withoutCosting(deal: unknown): unknown {
  if (typeof deal !== 'object' || deal === null) return deal;
  const stages: unknown = Reflect.get(deal, 'stages');
  if (!Array.isArray(stages)) return deal;
  return {
    ...deal,
    stages: stages.map((view: unknown) =>
      typeof view === 'object' &&
      view !== null &&
      Reflect.get(view, 'stage') === 'costing'
        ? { stage: 'costing', marker: 'not_available' }
        : view,
    ),
  };
}

async function openDeal() {
  const row = await screen.findByRole('button', { name: dealTitle });
  await act(async () => {
    fireEvent.click(row);
  });
  await screen.findByRole('heading', { level: 2, name: dealTitle });
}

async function openOffer() {
  fireEvent.click(
    within(screen.getByRole('list', { name: 'Deal stages' })).getByRole(
      'button',
      { name: /Offer/u },
    ),
  );
  return screen.findByRole('region', { name: 'Offer' });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal('crypto', webcrypto);
  window.history.replaceState(null, '', '/#requests');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('Profitability grant loss on a Clarity deal', () => {
  it('retires the Offer estimate-source line once a deal read shows the Costing stage lost', async () => {
    const api = serve();
    renderInInterface(
      'clarity',
      <App identity={deterministicBrowserIdentity()} />,
    );
    await openDeal();
    let offer = await openOffer();
    fireEvent.click(
      await within(offer).findByRole('button', {
        name: 'Prepare from an approved estimate',
      }),
    );
    fireEvent.change(
      await within(offer).findByLabelText('Approved estimate version'),
      { target: { value: modelOfferEconomicFixture().id } },
    );
    fireEvent.click(
      within(offer).getByRole('button', { name: 'Create internal draft' }),
    );
    expect(
      await within(offer).findByRole('button', {
        name: 'Open the exact source estimate',
      }),
    ).toBeVisible();

    // The grant is lost after the actor was read; leaving and reopening the
    // deal reads it again, without a page load.
    api.revokeProfitability();
    const actorReads = api.actorReads();
    fireEvent.click(screen.getByRole('button', { name: 'Back to deals' }));
    await openDeal();
    offer = await openOffer();

    await waitFor(() =>
      expect(
        within(offer).queryByRole('button', {
          name: 'Open the exact source estimate',
        }),
      ).not.toBeInTheDocument(),
    );
    expect(api.actorReads()).toBeGreaterThan(actorReads);
    expect(
      await within(offer).findByRole('region', {
        name: 'Internal draft · tax treatment unspecified',
      }),
    ).toBeVisible();
  });
});
