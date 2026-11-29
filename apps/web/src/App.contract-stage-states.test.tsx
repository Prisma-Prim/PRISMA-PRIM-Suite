import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { deterministicBrowserIdentity } from './access-composition';
import { renderInInterface } from './test/app-interface';
import { openContractInInterface } from './test/contract-interface';
import {
  contractLocaleIds,
  contractLocalePath,
  contractLocaleRequest,
  readContractLocaleFixture,
} from './test/contract-localization-fixture';
import { dealDetailFor } from './test/deal-responses';
import { fireEvent, screen } from './test/render-with-interface-locale';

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

function serve(mode: 'loading' | 'empty' | 'error' | 'denied') {
  let release: () => void = () => {
    throw new Error('Expected a held Contract read.');
  };
  let failed = mode === 'error';
  const ownerReads: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input), 'http://application.test').pathname;
      if (path === `/api/deals/${contractLocaleIds.opportunity}`) {
        const deal = dealDetailFor(contractLocaleRequest);
        return Response.json(
          mode === 'denied'
            ? {
                ...deal,
                stages: deal.stages.map((stage) =>
                  stage.stage === 'contract'
                    ? { stage: 'contract', marker: 'not_available' }
                    : stage,
                ),
              }
            : deal,
        );
      }
      if (path === contractLocalePath) {
        ownerReads.push(path);
        if (mode === 'loading')
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        if (failed) return Response.json({}, { status: 500 });
      }
      try {
        return Response.json(
          readContractLocaleFixture({
            path,
            hasCompany: true,
            recorded: false,
          }),
        );
      } catch {
        return Response.json({}, { status: 404 });
      }
    }),
  );
  return {
    ownerReads,
    release: () => release(),
    recover: () => {
      failed = false;
    },
  };
}

async function open() {
  renderInInterface(
    'clarity',
    <App identity={deterministicBrowserIdentity()} />,
  );
  await openContractInInterface('clarity', contractLocaleRequest);
}

describe('Clarity Contract stage read states', () => {
  it('keeps the Contract loading state until the owner read completes', async () => {
    const api = serve('loading');
    await open();
    expect(await screen.findByText('Loading Contract…')).toBeVisible();
    api.release();
    expect(
      await screen.findByText(
        'No Contract has been prepared for this Opportunity.',
      ),
    ).toBeVisible();
  });

  it('shows the empty Contract and its accepted-Offer creation commands', async () => {
    serve('empty');
    await open();
    expect(
      await screen.findByText(
        'No Contract has been prepared for this Opportunity.',
      ),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Create Contract' }),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'Create Precontract' }),
    ).toBeEnabled();
  });

  it('shows a failed Contract read and retries through the same owner', async () => {
    const api = serve('error');
    await open();
    expect(
      await screen.findByText('The Contract could not be loaded. Try again.'),
    ).toBeVisible();
    api.recover();
    fireEvent.click(screen.getByRole('button', { name: 'Reload Contract' }));
    expect(
      await screen.findByRole('button', { name: 'Create Contract' }),
    ).toBeEnabled();
    expect(api.ownerReads).toHaveLength(2);
  });

  it('shows the server-denied Contract stage without mounting its commands or owner reads', async () => {
    const api = serve('denied');
    await open();
    expect(
      await screen.findByText('This stage is not available to you.'),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Create Contract' }),
    ).not.toBeInTheDocument();
    expect(api.ownerReads).toEqual([]);
  });
});
