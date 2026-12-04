import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { deterministicBrowserIdentity } from './access-composition';
import { renderInInterface } from './test/app-interface';
import { dealDetailFor, dealSummaryFor } from './test/deal-responses';
import {
  contractLocaleAcceptedOffer,
  contractLocaleIds,
  contractLocalePath,
  contractLocaleRecord,
  contractLocaleRequest,
  contractLocaleScope,
  readContractLocaleFixture,
} from './test/contract-localization-fixture';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from './test/render-with-interface-locale';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/#requests');
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: true,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => true,
  }));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('Contract stage in the Clarity interface', () => {
  it('EX-100 creates the Contract from the accepted Offer and rereads the thread and Next step without a page reload', async () => {
    let recorded = false;
    let dealReads = 0;
    const writes: { path: string; body: unknown; company: string | null }[] =
      [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input), 'http://application.test');
        const path = url.pathname;
        if (init?.method === 'POST') {
          writes.push({
            path,
            body: JSON.parse(String(init.body)),
            company: new Headers(init.headers).get('x-company-context-id'),
          });
          if (path !== contractLocalePath)
            throw new Error(`Unexpected Contract command: ${path}`);
          recorded = true;
          return Response.json(contractLocaleRecord(), { status: 201 });
        }
        if (path === '/api/deals')
          return Response.json({
            items: [dealSummaryFor(contractLocaleRequest)],
          });
        if (path === `/api/deals/${contractLocaleIds.opportunity}`) {
          dealReads += 1;
          const currentStage = recorded ? 'contract' : 'offer';
          return Response.json(
            dealDetailFor(contractLocaleRequest, {
              nextAction: recorded
                ? 'Review the prepared Contract'
                : 'Create the Contract from the accepted Offer',
              thread: { kind: 'in_progress', currentStage },
              stages: [
                {
                  stage: 'request',
                  marker: 'done',
                  capturedAt: contractLocaleRequest.capturedAt,
                  clientAssociationStatus: 'visible',
                },
                { stage: 'costing', marker: 'not_available' },
                {
                  stage: 'offer',
                  marker: recorded ? 'done' : 'current',
                  offer: {
                    versionId: contractLocaleAcceptedOffer.version.id,
                    versionNumber: 1,
                    decisionState: 'APPROVED',
                    transmissionState: 'TRANSMITTED',
                    clientResponseState: 'ACCEPTED',
                    validUntil: '2026-11-01T23:59:59.999Z',
                  },
                },
                {
                  stage: 'contract',
                  marker: recorded ? 'current' : 'upcoming',
                  agreements: recorded
                    ? [
                        {
                          id: contractLocaleIds.contract,
                          kind: 'CONTRACT',
                          versionNumber: 1,
                          decisionState: 'PENDING',
                          executionState: 'NOT_EXECUTED',
                        },
                      ]
                    : [],
                },
                { stage: 'delivery', marker: 'upcoming', projects: [] },
                { stage: 'closure', marker: 'not_available' },
                {
                  stage: 'collection',
                  marker: 'not_applicable',
                  link: 'not_linked',
                },
              ],
            }),
          );
        }
        return Response.json(
          readContractLocaleFixture({ path, hasCompany: true, recorded }),
        );
      }),
    );
    renderInInterface(
      'clarity',
      <App identity={deterministicBrowserIdentity()} />,
    );
    const row = await screen.findByRole('button', {
      name: contractLocaleRequest.initialOpportunity.title,
    });
    await act(async () => {
      fireEvent.click(row);
    });
    const thread = screen.getByRole('list', { name: 'Deal stages' });
    fireEvent.click(within(thread).getByRole('button', { name: /Contract/u }));
    const contractStage = (
      await screen.findByRole('heading', { name: 'Contract', level: 3 })
    ).closest('section');
    if (!contractStage) throw new Error('Expected the Contract stage.');
    const create = await within(contractStage).findByRole('button', {
      name: 'Create Contract',
    });
    fireEvent.change(within(contractStage).getByLabelText('Term start'), {
      target: { value: '2028-02-29' },
    });
    fireEvent.change(within(contractStage).getByLabelText('Term end'), {
      target: { value: '2028-03-01' },
    });
    fireEvent.change(
      within(contractStage).getByLabelText('Special conditions'),
      { target: { value: 'Confirmed synthetic conditions' } },
    );
    const reads = dealReads;
    fireEvent.click(create);
    expect(
      await within(contractStage).findByText(contractLocaleScope),
    ).toBeVisible();
    expect(writes).toEqual([
      {
        path: contractLocalePath,
        company: contractLocaleIds.company,
        body: {
          acceptedOfferVersionId: 'accepted-offer-version-657',
          termStartsOn: '2028-02-29',
          termEndsOn: '2028-03-01',
          specialConditions: 'Confirmed synthetic conditions',
        },
      },
    ]);
    await waitFor(() => expect(dealReads).toBeGreaterThan(reads));
    await waitFor(() =>
      expect(
        within(thread).getByRole('button', { name: /Contract/u }),
      ).toHaveTextContent('Current stage'),
    );
    expect(screen.getByRole('region', { name: 'Next step' })).toHaveTextContent(
      'Review the prepared Contract',
    );
    expect(contractStage).toHaveTextContent('Source Offer');
    expect(contractStage).toHaveTextContent('345.00');
    expect(contractStage).toHaveTextContent('Service {original}');
  });
});
