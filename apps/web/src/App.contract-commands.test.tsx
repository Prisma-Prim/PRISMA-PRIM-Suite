import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { deterministicBrowserIdentity } from './access-composition';
import { withCompanyGrants } from './access/company-grants.test-fixture';
import { createContractJourneyApi } from './clarity/deals/contract-journey.test-fixture';
import { appInterfaces, renderInInterface } from './test/app-interface';
import { openContractInInterface } from './test/contract-interface';
import {
  contractLocaleAcceptedOffer,
  contractLocaleActor,
  contractLocaleIds as ids,
  contractLocalePath as base,
  contractLocaleRecord,
  contractLocaleRequest,
  readContractLocaleFixture,
} from './test/contract-localization-fixture';
import { dealDetailFor } from './test/deal-responses';
import {
  fireEvent,
  screen,
  waitFor,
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

function serve(
  kind: 'early' | 'precontract' | 'addendum' | 'revision',
  revisedHistory?: Promise<void>,
) {
  const actor = contractLocaleActor();
  if (!actor.activeCompany) throw new Error('Expected fixture Company.');
  actor.activeCompany.grants = withCompanyGrants(actor.activeCompany.grants, {
    bundle: 'company_contract_early_preparation',
    version: 'v1',
    assignmentId: 'early-1535',
  });
  const original = contractLocaleRecord();
  const early = {
    ...original,
    origin: 'OFFER_PREPARATION',
    sourceOffer: {
      ...original.sourceOffer,
      eligibility: {
        current: true,
        response: 'PENDING',
        pendingValidityElapsed: false,
      },
    },
    version: {
      ...original.version,
      sourceOfferVersionId: original.sourceOfferVersionId,
      qualityRuleSetVersion: 3,
    },
  };
  const preliminaryWork = {
    scope: 'Preliminary inspection',
    financialConditions: 'Fixed advance',
    limits: 'Preliminary work only',
  };
  const precontract = {
    ...original,
    id: 'precontract-1535',
    kind: 'PRECONTRACT',
    version: { ...original.version, preliminaryWork },
  };
  const child = {
    ...original,
    id: 'addendum-1535',
    kind: 'ADDENDUM',
    origin: null,
    sourceOfferId: null,
    sourceOfferVersionId: null,
    sourceOffer: null,
    parentContractId: original.id,
    addendumOrdinal: 1,
    parent: {
      id: original.id,
      illustrativeReference: 1,
      versionNumber: 1,
      revision: 3,
      kind: 'CONTRACT',
    },
    version: {
      ...original.version,
      id: 'addendum-version-1535',
      changeSummary: 'Additional warehouse',
      pricingSnapshot: null,
      pricingSnapshotId: null,
    },
  };
  const revisedChild = {
    ...child,
    revision: 2,
    version: {
      ...child.version,
      id: 'addendum-version-two',
      versionNumber: 2,
      createdContractRevision: 2,
      predecessorVersionId: child.version.id,
      changeSummary: 'Additional warehouse and audit day',
      differences: [
        {
          field: 'changeSummary',
          before: 'Additional warehouse',
          after: 'Additional warehouse and audit day',
        },
      ],
    },
  };
  const successor = {
    ...original,
    revision: 2,
    version: {
      ...original.version,
      id: 'contract-version-two',
      versionNumber: 2,
      createdContractRevision: 2,
      predecessorVersionId: ids.version,
      specialConditions: 'Revised synthetic terms',
      differences: [
        {
          field: 'specialConditions',
          before: original.version.specialConditions,
          after: 'Revised synthetic terms',
        },
      ],
    },
  };
  const signedApi = createContractJourneyApi();
  for (const path of [
    base,
    `${base}/versions/${ids.version}/quality-checks`,
    `${base}/versions/${ids.version}/approve`,
    `${base}/versions/${ids.version}/signature`,
  ])
    signedApi.reply({
      method: 'POST',
      url: new URL(path, 'http://application.test'),
    });
  const signed = signedApi.reply({
    method: 'GET',
    url: new URL(base, 'http://application.test'),
  }).json;
  let created = false;
  let addendumRevised = false;
  const commands: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input), 'http://application.test').pathname;
      if (path === '/api/access/current-actor') return Response.json(actor);
      if (path === `/api/deals/${ids.opportunity}`)
        return Response.json(dealDetailFor(contractLocaleRequest));
      if (init?.method === 'POST') {
        commands.push({ path, body: JSON.parse(String(init.body)) });
        created = true;
        if (kind === 'addendum' && path.endsWith('/versions')) {
          addendumRevised = true;
          return Response.json(
            {
              contractId: child.id,
              contractVersionId: revisedChild.version.id,
              versionNumber: 2,
              revision: 2,
              provisional: true,
            },
            { status: 201 },
          );
        }
        if (kind === 'revision')
          return Response.json(
            {
              contractId: ids.contract,
              contractVersionId: successor.version.id,
              versionNumber: 2,
              revision: 2,
              provisional: true,
            },
            { status: 201 },
          );
        return Response.json(
          kind === 'early'
            ? early
            : kind === 'precontract'
              ? precontract
              : child,
          { status: 201 },
        );
      }
      if (kind === 'revision' && path === base)
        return Response.json({
          contract: created ? successor : original,
          precontract: null,
        });
      if (kind === 'revision' && path === `${base}/versions/${ids.version}`)
        return Response.json({
          contract: {
            ...original,
            revision: 2,
            version: {
              ...original.version,
              supersededByVersionId: successor.version.id,
            },
          },
        });
      if (path === base)
        return Response.json(
          kind === 'addendum'
            ? signed
            : {
                contract: created && kind === 'early' ? early : null,
                precontract:
                  created && kind === 'precontract'
                    ? {
                        id: precontract.id,
                        illustrativeReference: 1,
                        versionNumber: 1,
                        decisionState: 'PENDING',
                        executionState: 'NOT_EXECUTED',
                      }
                    : null,
              },
        );
      if (path === `${base}/agreements/${precontract.id}`)
        return Response.json({ contract: precontract });
      if (path === `${base}/agreements/${child.id}`)
        return Response.json({
          contract: addendumRevised ? revisedChild : child,
        });
      if (path.endsWith('/versions')) {
        if (kind === 'revision' && created && revisedHistory)
          await revisedHistory;
        return Response.json({
          items:
            kind === 'addendum' && path.includes(`/agreements/${child.id}/`)
              ? [
                  ...(addendumRevised
                    ? [{ id: revisedChild.version.id, versionNumber: 2 }]
                    : []),
                  { id: child.version.id, versionNumber: 1 },
                ]
              : kind === 'revision'
                ? [
                    ...(created
                      ? [{ id: successor.version.id, versionNumber: 2 }]
                      : []),
                    { id: ids.version, versionNumber: 1 },
                  ]
                : [],
          nextCursor: null,
        });
      }
      if (
        path === `/api/offers/opportunities/${ids.opportunity}` &&
        kind === 'early'
      )
        return Response.json({
          offer: {
            ...contractLocaleAcceptedOffer,
            version: {
              ...contractLocaleAcceptedOffer.version,
              clientResponseState: 'PENDING',
              clientResponse: null,
              validityElapsed: false,
            },
          },
        });
      try {
        return Response.json(
          readContractLocaleFixture({
            path,
            hasCompany: true,
            recorded: created,
          }),
        );
      } catch {
        return Response.json({}, { status: 404 });
      }
    }),
  );
  return commands;
}

describe.each(appInterfaces)(
  'Existing Contract commands in the %s interface',
  (appInterface) => {
    it('EX-104 revises the unsigned Contract, reads the recorded differences and reopens the exact earlier version', async () => {
      let releaseHistory: () => void = () => undefined;
      const revisedHistory = new Promise<void>((resolve) => {
        releaseHistory = resolve;
      });
      const commands = serve('revision', revisedHistory);
      renderInInterface(
        appInterface,
        <App identity={deterministicBrowserIdentity()} />,
      );
      await openContractInInterface(appInterface, contractLocaleRequest);
      // Waiting with a role query reruns it over the whole page on every
      // change; on the larger Clarity page that work delays the history it
      // waits for past the 1 s limit (#1674). Wait cheaply, then make the same
      // accessible-role check.
      await screen.findByText('Open Contract Version 1', {
        selector: 'button',
      });
      screen.getByRole('button', { name: 'Open Contract Version 1' });
      fireEvent.change(
        await screen.findByLabelText('Revised special conditions'),
        { target: { value: 'Revised synthetic terms' } },
      );
      fireEvent.click(
        screen.getByRole('button', { name: 'Create new Contract Version' }),
      );
      const differences = await screen.findByRole('region', {
        name: 'Changes from the preceding version',
      });
      expect(commands).toEqual([
        {
          path: `${base}/versions`,
          body: {
            expectedContractRevision: 1,
            termStartsOn: '2028-02-29',
            termEndsOn: '2028-03-01',
            specialConditions: 'Revised synthetic terms',
          },
        },
      ]);
      expect(differences).toHaveTextContent('Previous value:');
      expect(differences).toHaveTextContent(
        'New value: Revised synthetic terms',
      );
      expect(differences).toHaveTextContent(
        contractLocaleRecord()
          .version.specialConditions.replace(/\s+/gu, ' ')
          .trim(),
      );
      // The revised details can be visible while the version list reloads.
      releaseHistory();
      const earlierVersion = await waitFor(() => {
        const button = screen.getByRole('button', {
          name: 'Open Contract Version 1',
        });
        expect(button).toBeEnabled();
        return button;
      });
      fireEvent.click(earlierVersion);
      expect(
        await screen.findByText('Illustrative reference 1 · Version 1'),
      ).toBeVisible();
      expect(
        await screen.findByText(
          'Historical version — preserved; no further decision or signature.',
        ),
      ).toBeVisible();
      expect(
        screen.queryByLabelText('Revised special conditions'),
      ).not.toBeInTheDocument();
    });

    it('EX-101 prepares a Contract from the exact Offer awaiting the Client response', async () => {
      const commands = serve('early');
      renderInInterface(
        appInterface,
        <App identity={deterministicBrowserIdentity()} />,
      );
      await openContractInInterface(appInterface, contractLocaleRequest);
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Prepare Contract before acceptance',
        }),
      );
      expect(await screen.findByText('Contract created.')).toBeVisible();
      expect(commands).toEqual([
        {
          path: `${base}/preparation`,
          body: {
            sourceOfferVersionId: 'accepted-offer-version-657',
            termStartsOn: null,
            termEndsOn: null,
            specialConditions: null,
          },
        },
      ]);
      expect(
        screen.getByText(
          'This internal draft records no acceptance. Approval and signature require explicit acceptance of its exact source Offer Version.',
        ),
      ).toBeVisible();
    });

    it('EX-102 creates and opens the Precontract with its preliminary work, financial conditions and limits', async () => {
      const commands = serve('precontract');
      renderInInterface(
        appInterface,
        <App identity={deterministicBrowserIdentity()} />,
      );
      await openContractInInterface(appInterface, contractLocaleRequest);
      const create = await screen.findByRole('button', {
        name: 'Create Precontract',
      });
      for (const [label, value] of [
        ['Preliminary work scope', 'Preliminary inspection'],
        ['Preliminary financial conditions', 'Fixed advance'],
        ['Limits until the Contract', 'Preliminary work only'],
        ['Precontract term end', '2028-03-01'],
      ] as const)
        fireEvent.change(screen.getByLabelText(label), { target: { value } });
      fireEvent.click(create);
      expect(await screen.findByText('Precontract created.')).toBeVisible();
      expect(
        await screen.findByText('Preliminary work only', { selector: 'dd' }),
      ).toBeVisible();
      expect(commands).toEqual([
        {
          path: base,
          body: {
            kind: 'PRECONTRACT',
            acceptedOfferVersionId: 'accepted-offer-version-657',
            preliminaryWorkScope: 'Preliminary inspection',
            preliminaryFinancialConditions: 'Fixed advance',
            preliminaryLimits: 'Preliminary work only',
            termStartsOn: null,
            termEndsOn: '2028-03-01',
            specialConditions: null,
          },
        },
      ]);
    });

    it('EX-109 creates an Addendum to the signed parent and opens its own version', async () => {
      const commands = serve('addendum');
      renderInInterface(
        appInterface,
        <App identity={deterministicBrowserIdentity()} />,
      );
      await openContractInInterface(appInterface, contractLocaleRequest);
      fireEvent.change(await screen.findByLabelText('Change summary'), {
        target: { value: 'Additional warehouse' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Create Addendum' }));
      expect(
        await screen.findByText('Additional warehouse', { selector: 'dd' }),
      ).toBeVisible();
      expect(commands[0]?.path).toBe(
        `${base}/agreements/${ids.contract}/addenda`,
      );
      expect(commands[0]?.body).toMatchObject({
        expectedContractRevision: 3,
        changeSummary: 'Additional warehouse',
      });
      expect(
        screen.getByRole('heading', { name: 'Illustrative Addendum 1' }),
      ).toBeVisible();
      expect(
        screen.getByRole('button', { name: 'Return to parent agreement' }),
      ).toBeEnabled();
      expect(
        screen.getByRole('region', { name: 'Contract Version history' }),
      ).toBeVisible();
      fireEvent.change(screen.getByLabelText('Change summary'), {
        target: { value: 'Additional warehouse and audit day' },
      });
      fireEvent.click(
        screen.getByRole('button', { name: 'Create new Addendum Version' }),
      );
      const differences = await screen.findByRole('region', {
        name: 'Changes from the preceding version',
      });
      expect(differences).toHaveTextContent(
        'Previous value: Additional warehouse',
      );
      expect(differences).toHaveTextContent(
        'New value: Additional warehouse and audit day',
      );
      expect(commands[1]).toEqual({
        path: `${base}/agreements/addendum-1535/versions`,
        body: {
          expectedContractRevision: 1,
          changeSummary: 'Additional warehouse and audit day',
          termEndsOn: '2028-03-01',
          pricingSnapshotId: null,
        },
      });
    });
  },
);
