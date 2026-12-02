import {
  source as planSource,
  userRequest,
} from '../mission-plan/mission-plan.fixture';
import {
  withCompanyGrants,
  withoutCompanyGrants,
} from '../access/company-grants.test-fixture';
import {
  signingActor,
  approvedSigningContract,
  reportedSigningFixture,
  signingPdf,
} from './reported-signing.fixture';
import '@testing-library/jest-dom/vitest';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '../test/render-with-interface-locale';
import { selectOption } from '../test/select-option';
import { deterministicBrowserIdentity } from '../access-composition';
import { ContractPanel } from './ContractPanel';
import {
  modelContractActor,
  modelContractFixture,
  modelContractQualityFixture,
  modelContractApprovalFixture,
  modelContractSourceOfferFixture,
  selectedContractModelFixture,
} from './model-contract.fixture';
import { readModelOffer } from '../offer/model-offer-response';
import { assertMessageCoverage } from '../localization/messages';
import { modelContractMessages } from './model-contract.copy';

const identity = deterministicBrowserIdentity({
  'x-test-external-subject': 'model-contract-reader',
});
afterEach(() => vi.restoreAllMocks());
function response(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
function panel(actor = modelContractActor) {
  return (
    <ContractPanel
      actor={actor}
      identity={identity}
      opportunityId={modelContractFixture().opportunityId}
      onCompanyContextRejected={() => undefined}
    />
  );
}
type Attempt = { body: RequestInit['body']; key: string | null };
function capture(init: RequestInit | undefined): Attempt {
  return {
    body: init?.body,
    key: new Headers(init?.headers).get('idempotency-key'),
  };
}

describe('Corresponding Contract component command ownership', () => {
  it.each(['client', 'offer', 'intake'] as const)(
    'retires a held preparation command and literal draft when its consumed %s capture changes, preserving ordinary Contract reads',
    async (kind) => {
      const source = modelContractFixture();
      const actor: typeof modelContractActor = {
        ...modelContractActor,
        workspacePermissions: [
          ...modelContractActor.workspacePermissions,
          'client.manage',
        ],
        activeCompany: {
          ...modelContractActor.activeCompany,
          id: source.companyId,
          displayName: 'Captured source Company',
          grants: withCompanyGrants(
            modelContractActor.activeCompany?.grants,
            {
              bundle: 'company_director_client_access',
              version: 'v2',
              assignmentId: 'source-client-v2',
            },
            {
              bundle: 'company_offer_preparer',
              version: 'v3',
              assignmentId: 'source-offer-v3',
            },
            {
              bundle: 'company_offer_approver',
              version: 'v2',
              assignmentId: 'source-offer-alternative-v2',
            },
            {
              bundle: 'company_commercial_intake',
              version: 'v4',
              assignmentId: 'source-intake-v4',
            },
          ),
        },
      };
      let release: ((value: Response) => void) | undefined;
      let signal: AbortSignal | null | undefined;
      let releaseOffer: ((value: Response) => void) | undefined;
      let releaseModel: ((value: Response) => void) | undefined;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        if (init?.method === 'POST') {
          signal = init.signal;
          return new Promise<Response>((resolve) => {
            release = resolve;
          });
        }
        const path = input.toString();
        if (path.endsWith('/model-selection'))
          return new Promise<Response>((resolve) => {
            releaseModel = resolve;
          });
        if (path.includes('/offers/'))
          return new Promise<Response>((resolve) => {
            releaseOffer = resolve;
          });
        return response({ contract: source, precontract: null });
      });
      const view = render(panel(actor));
      const copyButton = await screen.findByRole('button', {
        name: 'Copy this Version into a successor draft',
      });
      await act(async () => {
        fireEvent.click(copyButton);
      });
      const form = await screen.findByRole('form', {
        name: 'Prepare a complete successor',
      });
      const prepareButton = within(form).getByRole('button', {
        name: 'Prepare full non-official Contract',
      });
      expect(prepareButton).toBeDisabled();
      if (!releaseOffer || !releaseModel)
        throw new Error('Expected both Contract source reads to begin.');
      const settleOffer = releaseOffer,
        settleModel = releaseModel;
      await act(async () => {
        settleOffer(response({ offer: modelContractSourceOfferFixture() }));
      });
      expect(prepareButton).toBeDisabled();
      await act(async () => {
        settleModel(response({ selection: selectedContractModelFixture }));
      });
      await waitFor(() =>
        expect(
          within(form).getByRole('button', {
            name: 'Prepare full non-official Contract',
          }),
        ).toBeEnabled(),
      );
      await selectOption(
        within(form).getByLabelText('Select the exact source Offer Version'),
        source.version.sourceOfferVersionId,
      );
      await selectOption(
        within(form).getByLabelText(
          'Select the approved Contract model Version',
        ),
        selectedContractModelFixture.versionId,
      );
      const label = 'Case Client requisites and representative wording';
      fireEvent.change(within(form).getByLabelText(label), {
        target: { value: 'Protected source-specific literal draft' },
      });
      fireEvent.click(within(form).getByRole('checkbox'));
      fireEvent.submit(form);
      await waitFor(() => expect(signal).toBeDefined());
      const c = actor.activeCompany;
      if (!c) throw new Error('Missing source Company.');
      const changed =
        kind === 'client'
          ? {
              ...c,
              grants: withoutCompanyGrants(
                c.grants,
                'company_director_client_access',
              ),
            }
          : kind === 'offer'
            ? {
                ...c,
                grants: withoutCompanyGrants(
                  c.grants,
                  'company_offer_preparer',
                ),
              }
            : {
                ...c,
                grants: withCompanyGrants(c.grants, {
                  bundle: 'company_commercial_intake',
                  version: 'v4',
                  assignmentId: 'fresh-source-intake-v4',
                }),
              };
      view.rerender(panel({ ...actor, activeCompany: changed }));
      await waitFor(() => expect(signal?.aborted).toBe(true));
      expect(
        screen.queryByDisplayValue('Protected source-specific literal draft'),
      ).not.toBeInTheDocument();
      await act(async () => {
        release?.(response({}, 503));
      });
      expect(
        screen.queryByRole('button', {
          name: 'Retry the same Contract command',
        }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', {
          name: 'Download exact non-official Contract HTML',
        }),
      ).toBeEnabled();
      view.rerender(panel(actor));
      expect(
        screen.queryByDisplayValue('Protected source-specific literal draft'),
      ).not.toBeInTheDocument();
    },
  );

  it('keeps the copied successor and both source reads when Copy is used on the first displayed frame', async () => {
    const source = modelContractFixture();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const path = input.toString();
      if (path.endsWith('/model-selection'))
        return response({ selection: selectedContractModelFixture });
      if (path.includes('/offers/'))
        return response({ offer: modelContractSourceOfferFixture() });
      return response({ contract: source, precontract: null });
    });
    render(panel());
    // React yields for paint between committing the panel and running its
    // effects; a click in that frame must not be retired as stale work.
    await waitFor(() =>
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Copy this Version into a successor draft',
        }),
      ),
    );
    const form = await screen.findByRole('form', {
      name: 'Prepare a complete successor',
    });
    await waitFor(() =>
      expect(
        within(form).getByRole('button', {
          name: 'Prepare full non-official Contract',
        }),
      ).toBeEnabled(),
    );
    expect(
      within(form).getByLabelText(
        'Case Client requisites and representative wording',
      ),
    ).toHaveValue(source.version.modelGeneration.caseDetails.clientDetails);
  });

  it('retires a successor draft when its independent Workspace Client authority is lost and does not restore it after a new grant', async () => {
    const source = modelContractFixture();
    const privileged: typeof modelContractActor = {
      ...modelContractActor,
      workspacePermissions: [
        ...modelContractActor.workspacePermissions,
        'client.manage',
      ],
      activeCompany: {
        ...modelContractActor.activeCompany,
        id: source.companyId,
        displayName: 'Synthetic Company',
        grants: withoutCompanyGrants(
          modelContractActor.activeCompany?.grants,
          'company_director_client_access',
        ),
      },
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const path = input.toString();
      if (path.endsWith('/model-selection'))
        return response({ selection: selectedContractModelFixture });
      if (path.includes('/offers/'))
        return response({ offer: modelContractSourceOfferFixture() });
      return response({ contract: source, precontract: null });
    });
    const view = render(panel(privileged));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Copy this Version into a successor draft',
      }),
    );
    await screen.findByRole('form', { name: 'Prepare a complete successor' });
    fireEvent.change(
      screen.getByLabelText(
        'Case Client requisites and representative wording',
      ),
      {
        target: {
          value: 'Protected correctable draft after explicit Client authority',
        },
      },
    );
    view.rerender(
      panel({
        ...privileged,
        workspacePermissions: privileged.workspacePermissions.filter(
          (permission) => permission !== 'client.manage',
        ),
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('form', { name: 'Prepare a complete successor' }),
      ).not.toBeInTheDocument(),
    );
    expect(
      await screen.findByText(
        source.version.modelGeneration.caseDetails.clientDetails.trim(),
      ),
    ).toBeVisible();
    view.rerender(panel(privileged));
    await screen.findByRole('button', {
      name: 'Copy this Version into a successor draft',
    });
    expect(
      screen.queryByRole('form', { name: 'Prepare a complete successor' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByDisplayValue(
        'Protected correctable draft after explicit Client authority',
      ),
    ).not.toBeInTheDocument();
  });

  it('has complete localized controls and a semantically valid selectable Offer fixture', () => {
    assertMessageCoverage('modelContract', modelContractMessages);
    expect(
      readModelOffer(modelContractSourceOfferFixture()).version
        .clientResponseState,
    ).toBe('PENDING');
  });

  it('keeps legacy v1 readers limited to the frozen complete copy', async () => {
    const source = modelContractFixture();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      response({ contract: source, precontract: null }),
    );
    render(
      panel({
        ...modelContractActor,
        activeCompany: {
          ...modelContractActor.activeCompany,
          id: source.companyId,
          displayName: 'Synthetic Company',
          grants: withCompanyGrants(
            modelContractActor.activeCompany?.grants,
            {
              bundle: 'company_contract_preparer',
              version: 'v1',
              assignmentId: 'contract-preparer-868',
            },
            {
              bundle: 'company_contract_approver',
              version: 'v1',
              assignmentId: 'contract-approver-868',
            },
          ),
        },
      }),
    );
    await screen.findByText(
      source.version.modelGeneration.caseDetails.clientDetails.trim(),
    );
    expect(screen.getByText('Activitate demonstrativă 13')).toBeVisible();
    expect(
      screen.getByRole('button', {
        name: 'Download exact non-official Contract HTML',
      }),
    ).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: 'Run Contract Quality Checks' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: 'Copy this Version into a successor draft',
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText('Exact Contract and annex review basis'),
    ).not.toBeInTheDocument();
  });

  it('retains an exact first intent through pending, committed uncertainty and malformed success, and preserves confirmation after a failed refresh', async () => {
    const source = modelContractFixture(),
      attempts: Attempt[] = [];
    let committed = false,
      refreshFailure = false;
    let release: ((response: Response) => void) | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const path = input.toString();
      if (init?.method === 'POST') {
        attempts.push(capture(init));
        committed = true;
        if (attempts.length === 1)
          return new Promise<Response>((resolve) => {
            release = resolve;
          });
        return attempts.length === 2
          ? response(
              {
                ...source,
                version: { ...source.version, modelGeneration: null },
              },
              201,
            )
          : response(source, 201);
      }
      if (path.endsWith('/model-selection'))
        return response({ selection: selectedContractModelFixture });
      if (path.includes('/offers/'))
        return response({ offer: modelContractSourceOfferFixture() });
      return refreshFailure
        ? response({}, 503)
        : response({ contract: committed ? source : null, precontract: null });
    });
    render(panel());
    const form = await screen.findByRole('form', {
      name: 'Prepare full non-official Contract',
    });
    const details = source.version.modelGeneration.caseDetails;
    expect(within(form).getByLabelText('Declared document date')).toHaveValue(
      '',
    );
    expect(within(form).getByRole('checkbox')).not.toBeChecked();
    await waitFor(() =>
      expect(
        within(form).getByRole('button', {
          name: 'Prepare full non-official Contract',
        }),
      ).toBeEnabled(),
    );
    selectOption(
      within(form).getByLabelText('Select the exact source Offer Version'),
      source.version.sourceOfferVersionId,
    );
    selectOption(
      within(form).getByLabelText('Select the approved Contract model Version'),
      selectedContractModelFixture.versionId,
    );
    fireEvent.change(within(form).getByLabelText('Declared document date'), {
      target: { value: details.documentDate },
    });
    fireEvent.change(
      within(form).getByLabelText(
        'Case Client requisites and representative wording',
      ),
      { target: { value: details.clientDetails } },
    );
    fireEvent.change(within(form).getByLabelText('Source concordance basis'), {
      target: { value: details.sourceConcordanceBasis },
    });
    fireEvent.click(within(form).getByRole('checkbox'));
    fireEvent.submit(form);
    await waitFor(() => expect(attempts).toHaveLength(1));
    expect(
      within(form).getByLabelText(
        'Case Client requisites and representative wording',
      ),
    ).toBeDisabled();
    expect(
      within(form).getByRole('button', { name: /Reload Contract/ }),
    ).toBeDisabled();
    await act(async () => release?.(response({}, 503)));
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Retry the same Contract command',
      }),
    );
    await waitFor(() => expect(attempts).toHaveLength(2));
    expect(
      within(form).getByLabelText(
        'Case Client requisites and representative wording',
      ),
    ).toHaveValue(details.clientDetails);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Retry the same Contract command',
      }),
    );
    await screen.findByText('Contract Version preserved.');
    expect(attempts).toHaveLength(3);
    expect(attempts[0]).toEqual(attempts[1]);
    expect(attempts[1]).toEqual(attempts[2]);
    expect(attempts[0]?.key).toBeTruthy();
    refreshFailure = true;
    fireEvent.click(screen.getByRole('button', { name: 'Reload Contract' }));
    await screen.findByText(
      'The read failed. A previously confirmed command remains recorded.',
    );
    expect(screen.getByText('Contract Version preserved.')).toBeVisible();
    expect(screen.getByText(details.clientDetails.trim())).toBeVisible();
  });

  it('blocks all sibling actions around uncertain checks and decisions, then displays the exact internally approved, unexecuted Version', async () => {
    const source = modelContractFixture(),
      checks: Attempt[] = [],
      decisions: Attempt[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const path = input.toString();
      if (init?.method === 'POST' && path.endsWith('/quality-checks')) {
        checks.push(capture(init));
        return checks.length === 1
          ? response({}, 503)
          : response(modelContractQualityFixture(), 201);
      }
      if (init?.method === 'POST' && path.endsWith('/approve')) {
        decisions.push(capture(init));
        return decisions.length === 1
          ? response(
              { ...modelContractApprovalFixture(), contractVersionId: 'other' },
              201,
            )
          : response(modelContractApprovalFixture(), 201);
      }
      return response({ contract: source, precontract: null });
    });
    render(panel());
    await screen.findByText(
      source.version.modelGeneration.caseDetails.clientDetails.trim(),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Run Contract Quality Checks' }),
    );
    const retry = await screen.findByRole('button', {
      name: 'Retry the same Contract command',
    });
    for (const name of [
      'Copy this Version into a successor draft',
      'Download exact non-official Contract HTML',
      'Reload Contract',
    ])
      expect(screen.getByRole('button', { name })).toBeDisabled();
    expect(
      screen.getByLabelText('Exact Contract and annex review basis'),
    ).toBeDisabled();
    fireEvent.click(retry);
    await screen.findByText('Contract checks recorded.');
    expect(checks[0]).toEqual(checks[1]);
    const acknowledgements = screen.getAllByRole('checkbox', {
      name: 'I acknowledge this warning',
    });
    expect(acknowledgements).toHaveLength(2);
    for (const checkbox of acknowledgements) {
      expect(checkbox).not.toBeChecked();
      fireEvent.click(checkbox);
    }
    fireEvent.change(
      screen.getByLabelText('Exact Contract and annex review basis'),
      { target: { value: modelContractApprovalFixture().reviewBasis } },
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Approve exact Contract Version' }),
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Retry the same Contract command',
      }),
    );
    await screen.findByText('Internal Contract decision recorded.');
    expect(decisions[0]).toEqual(decisions[1]);
    expect(screen.getAllByText(/Approved internally/).length).toBeGreaterThan(
      0,
    );
    expect(screen.getByText(/This Contract remains unexecuted/)).toBeVisible();
    expect(
      screen.queryByLabelText('Exact Contract and annex review basis'),
    ).not.toBeInTheDocument();
  });
});

it('wires scoped plan rejection through the actual Company-model Contract parent and preserves native manual work', async () => {
  const contract = approvedSigningContract(),
    companyId = contract.companyId;
  const current = {
    ...signingActor,
    activeCompany: {
      ...signingActor.activeCompany,
      id: companyId,
      displayName: 'Synthetic Company',

      grants: withCompanyGrants(
        signingActor.activeCompany?.grants,
        userRequest,
        {
          bundle: 'company_project_access',
          version: 'v1',
          assignmentId: 'synthetic-project-access',
        },
        {
          bundle: 'company_task_manager',
          version: 'v1',
          assignmentId: 'synthetic-task-manager',
        },
        {
          bundle: 'company_director_client_access',
          version: 'v2',
          assignmentId: 'client-877',
        },
      ),
    },
  } satisfies typeof signingActor;
  const revised = {
      ...current,
      activeCompany: {
        ...current.activeCompany,
        grants: withoutCompanyGrants(
          current.activeCompany.grants,
          'company_mission_plan_user',
        ),
      },
    },
    revalidated = vi.fn();
  const source = { ...planSource, companyId, workspaceId: current.workspaceId },
    catalogue = {
      items: [
        { ...source, createdAt: '2026-10-27T12:00:00.000000Z', head: source },
      ],
    };
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = String(input);
    if (path.endsWith('/access/current-actor')) return response(revised);
    if (init?.method === 'POST' && path.endsWith('/create-from-mission-plan'))
      return response({}, 403);
    if (path.endsWith('/project-candidates')) return response({ items: [] });
    if (path.endsWith('/versions/' + source.id))
      return response({ version: source });
    if (path.endsWith('/mission-plans')) return response(catalogue);
    if (path.endsWith('/versions'))
      return response({ items: [], nextCursor: null });
    return response({
      contract: {
        ...contract,
        revision: 3,
        version: {
          ...contract.version,
          executionState: 'EXECUTED',
          signature: reportedSigningFixture(),
        },
      },
    });
  });
  const component = (value: typeof current) => (
    <ContractPanel
      actor={value}
      identity={identity}
      opportunityId={contract.opportunityId}
      onCompanyContextRejected={() => undefined}
      onActorRevalidated={revalidated}
    />
  );
  const view = render(component(current));
  const manual = await screen.findByRole('region', {
      name: 'Create a preparatory Project',
    }),
    field = within(manual).getByRole('textbox');
  fireEvent.change(field, {
    target: { value: 'Independent native model work' },
  });
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Open Version: Synthetic reusable plan',
    }),
  );
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Open Version: Synthetic reusable plan · Version 1',
    }),
  );
  const planned = screen.getByRole('region', {
    name: 'Create a mission from a plan',
  });
  fireEvent.change(within(planned).getByRole('textbox'), {
    target: { value: 'Configured model mission' },
  });
  fireEvent.click(within(planned).getByRole('checkbox'));
  fireEvent.click(
    within(planned).getByRole('button', { name: 'Create and link mission' }),
  );
  await waitFor(() => expect(revalidated).toHaveBeenCalledWith(revised));
  view.rerender(component(revised));
  expect(
    screen.queryByRole('region', { name: 'Create a mission from a plan' }),
  ).not.toBeInTheDocument();
  expect(within(manual).getByRole('textbox')).toBe(field);
  expect(field).toHaveValue('Independent native model work');
  expect(field).toBeEnabled();
});

describe('Clarity Project link retry and received PDF access', () => {
  const company = signingActor.activeCompany;
  if (!company) throw new Error('Missing signing Company.');
  const linker = {
    ...signingActor,
    activeCompany: {
      ...company,
      grants: withCompanyGrants(company.grants, {
        bundle: 'company_project_access',
        version: 'v1',
        assignmentId: 'project-1657',
      }),
    },
  } satisfies typeof signingActor;
  const planner = {
    ...linker,
    activeCompany: {
      ...linker.activeCompany,
      grants: withCompanyGrants(linker.activeCompany.grants, userRequest, {
        bundle: 'company_task_manager',
        version: 'v1',
        assignmentId: 'tasks-1657',
      }),
    },
  } satisfies typeof signingActor;
  const plan = {
    ...planSource,
    companyId: company.id,
    workspaceId: planner.workspaceId,
  };
  const project = {
    id: '60000000-0000-4000-8000-000000001657',
    title: 'Retried synthetic Project',
    status: 'active',
    createdAt: '2026-10-24T10:00:00.000Z',
  };
  const laterProject = {
    ...project,
    id: '61000000-0000-4000-8000-000000001657',
    title: 'Later synthetic Project',
  };
  const createdProject = {
    ...project,
    id: '62000000-0000-4000-8000-000000001657',
    title: 'Created synthetic Project',
    status: 'preparatory',
  };
  const creations = [
    {
      creation: 'create-and-link',
      region: 'Create a preparatory Project',
      confirm: 'Create and link Project',
    },
    {
      creation: 'mission plan creation',
      region: 'Create a mission from a plan',
      confirm: 'Create and link mission',
    },
  ] as const;
  const pdfAccess = {
    granted: reportedSigningFixture().pdf,
    denied: { access: 'denied' },
  };
  const readFailed =
    'The read failed. A previously confirmed command remains recorded.';
  const pdfDenied =
    'PDF reference withheld: independent Document or content access is unavailable.';

  function projectLink(target: typeof project) {
    return {
      id: `link-${target.id}`,
      contractId: approvedSigningContract().id,
      projectId: target.id,
      revision: target === laterProject ? 5 : 4,
      created: false,
      actorWorkspaceMembershipId: linker.workspaceMembershipId,
      linkedAt: '2026-10-24T11:00:00.000Z',
    };
  }
  function contractReply(
    access: keyof typeof pdfAccess,
    linked: (typeof project)[] = [],
  ) {
    const contract = approvedSigningContract();
    return response({
      contract: {
        ...contract,
        revision: 3 + linked.length,
        linkedProjects: linked.map((item) => ({
          ...item,
          link: projectLink(item),
        })),
        version: {
          ...contract.version,
          executionState: 'EXECUTED',
          signature: { ...reportedSigningFixture(), pdf: pdfAccess[access] },
        },
      },
    });
  }
  type HeldRead = {
    signal: AbortSignal | null | undefined;
    reply: (value: Response) => void;
  };
  /** Holds each version read and PDF download until the test answers it. */
  function contractApi(firstLink: 'lost' | 'confirmed') {
    const links: Attempt[] = [],
      versionReads: HeldRead[] = [],
      downloads: HeldRead[] = [];
    const versionId = approvedSigningContract().version.id;
    const api = {
      links,
      versionReads,
      downloads,
      head: () => contractReply('granted'),
      history: () =>
        response({
          items: [
            {
              id: versionId,
              versionNumber: 1,
              provenance: 'COMPANY_MODEL_OFFER',
            },
          ],
          nextCursor: null,
        }),
    };
    const hold = (reads: HeldRead[], init: RequestInit | undefined) =>
      new Promise<Response>((reply) => {
        reads.push({ signal: init?.signal, reply });
      });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const path = input.toString();
      if (path.endsWith('/access/current-actor')) return response(linker);
      if (path.endsWith('/project-candidates'))
        return response({
          items: [project, laterProject].map((item) => ({
            ...item,
            alreadyLinked: false,
            otherContracts: [],
          })),
        });
      if (path.endsWith('/projects')) {
        links.push(capture(init));
        if (firstLink === 'lost' && links.length === 1)
          return response({}, 503);
        const target = String(init?.body).includes(project.id)
          ? project
          : laterProject;
        return response(projectLink(target), 201);
      }
      if (init?.method === 'POST' && path.includes('/projects/create')) {
        links.push(capture(init));
        if (firstLink === 'lost' && links.length === 1)
          return response({}, 503);
        return response(
          {
            project: createdProject,
            link: { ...projectLink(createdProject), created: true },
          },
          201,
        );
      }
      if (path.endsWith('/mission-plans'))
        return response({
          items: [
            { ...plan, createdAt: '2026-10-27T12:00:00.000000Z', head: plan },
          ],
        });
      if (path.endsWith('/versions/' + plan.id))
        return response({ version: plan });
      if (path.endsWith('/content/' + signingPdf.representationId))
        return hold(downloads, init);
      if (path.endsWith('/versions/' + versionId))
        return hold(versionReads, init);
      if (path.endsWith('/versions')) return api.history();
      return api.head();
    });
    return api;
  }
  type Api = ReturnType<typeof contractApi>;

  /** AgreementStage passes the stage; the current interface passes none. */
  function stage(
    dealStage: 'contract' | 'delivery' | undefined,
    actor: typeof signingActor = linker,
    opportunityId = approvedSigningContract().opportunityId,
  ) {
    return (
      <ContractPanel
        actor={actor}
        identity={identity}
        opportunityId={opportunityId}
        dealStage={dealStage}
        onCompanyContextRejected={() => undefined}
      />
    );
  }
  const pdfName = () =>
    screen.queryByText(signingPdf.fileName, { exact: false });
  const downloadControl = () =>
    screen.queryByRole('button', { name: 'Download this exact PDF' });
  function expectPdfWithheld() {
    expect(pdfName()).not.toBeInTheDocument();
    expect(downloadControl()).not.toBeInTheDocument();
  }
  function expectPdfAccess(access: keyof typeof pdfAccess) {
    if (access === 'granted') {
      expect(pdfName()).toBeVisible();
      expect(downloadControl()).toBeEnabled();
      expect(screen.queryByText(pdfDenied)).not.toBeInTheDocument();
    } else {
      expectPdfWithheld();
      expect(screen.getByText(pdfDenied)).toBeVisible();
    }
  }
  async function openContract({
    firstLink,
    dealStage,
    actor = linker,
  }: {
    firstLink: 'lost' | 'confirmed';
    dealStage: 'contract' | undefined;
    actor?: typeof signingActor;
  }) {
    const api = contractApi(firstLink);
    const view = render(stage(dealStage, actor));
    await waitFor(() => expectPdfAccess('granted'));
    return { api, view };
  }
  async function submitLink(target: typeof project) {
    fireEvent.click(
      await screen.findByRole('radio', { name: new RegExp(target.title, 'u') }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Link selected Project' }),
    );
  }
  async function retryLink(api: Api) {
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Retry the same Project link',
      }),
    );
    expect(await screen.findByText('Project linked.')).toBeVisible();
    expect(api.links).toHaveLength(2);
    expect(api.links[1]).toEqual(api.links[0]);
  }
  async function submitCreation({
    region,
    confirm,
  }: (typeof creations)[number]) {
    await screen.findByRole('radio', { name: new RegExp(project.title, 'u') });
    if (region === 'Create a mission from a plan') {
      fireEvent.click(
        await screen.findByRole('button', {
          name: `Open Version: ${plan.title}`,
        }),
      );
      fireEvent.click(
        await screen.findByRole('button', {
          name: `Open Version: ${plan.title} · Version 1`,
        }),
      );
    }
    const form = screen.getByRole('region', { name: region });
    fireEvent.change(within(form).getByRole('textbox'), {
      target: { value: createdProject.title },
    });
    fireEvent.click(within(form).getByRole('checkbox'));
    fireEvent.click(within(form).getByRole('button', { name: confirm }));
    return form;
  }
  async function confirmCreation(form: HTMLElement) {
    expect(
      await within(form).findByText('Preparatory Project created and linked.'),
    ).toBeVisible();
  }
  async function retryCreation(api: Api, form: HTMLElement) {
    fireEvent.click(
      await within(form).findByRole('button', {
        name: 'Retry the same Project creation',
      }),
    );
    await confirmCreation(form);
    expect(api.links).toHaveLength(2);
    expect(api.links[1]).toEqual(api.links[0]);
  }
  async function heldRead(reads: HeldRead[]) {
    await waitFor(() => expect(reads).toHaveLength(1));
    const read = reads[0];
    if (!read) throw new Error('Expected the read to be held.');
    return read;
  }
  /** The version re-read is held after the exact retry is confirmed. */
  async function retryIntoHeldReread() {
    const { api, view } = await openContract({
      firstLink: 'lost',
      dealStage: 'contract',
    });
    view.rerender(stage('delivery'));
    await submitLink(project);
    await retryLink(api);
    return { api, view, reread: await heldRead(api.versionReads) };
  }
  async function reloadContract(
    api: Api,
    access: keyof typeof pdfAccess,
    linked = project,
  ) {
    api.head = () => contractReply(access, [linked]);
    fireEvent.click(screen.getByRole('button', { name: 'Reload Contract' }));
    await waitFor(() => expectPdfAccess(access));
    expect(screen.queryByText(readFailed)).not.toBeInTheDocument();
  }

  it.each(['granted', 'denied'] as const)(
    'withholds the received PDF after a failed re-read until a Contract reload reports %s access',
    async (access) => {
      const { api, view, reread } = await retryIntoHeldReread();
      await act(async () => reread.reply(response({}, 503)));
      expect(await screen.findByText(readFailed)).toBeVisible();
      expect(screen.getByText('Project linked.')).toBeVisible();
      expect(
        screen.getByRole('button', { name: 'Reload Project links' }),
      ).toBeEnabled();
      view.rerender(stage('contract'));
      expectPdfWithheld();
      expect(screen.queryByText(pdfDenied)).not.toBeInTheDocument();
      expect(screen.getByText(readFailed)).toBeVisible();
      expect(
        screen.getByRole('heading', { name: 'Recorded declaration' }),
      ).toBeVisible();
      await reloadContract(api, access);
      view.rerender(stage('delivery'));
      expect(screen.getByText('Project linked.')).toBeVisible();
      expect(api.links).toHaveLength(2);
    },
  );

  it('withholds the received PDF while the re-read runs', async () => {
    const { view, reread } = await retryIntoHeldReread();
    expect(screen.getByText('Loading Contract…')).toBeVisible();
    view.rerender(stage('contract'));
    expectPdfWithheld();
    expect(screen.queryByText(pdfDenied)).not.toBeInTheDocument();
    expect(screen.queryByText(readFailed)).not.toBeInTheDocument();
    await act(async () => reread.reply(contractReply('granted', [project])));
    await waitFor(() => expectPdfAccess('granted'));
  });

  it('withholds the received PDF after a refused re-read until a Contract reload succeeds', async () => {
    const { api, view, reread } = await retryIntoHeldReread();
    await act(async () => reread.reply(response({}, 403)));
    expect(
      await screen.findByText('Contract access is unavailable.'),
    ).toBeVisible();
    expect(screen.getByText('Project linked.')).toBeVisible();
    view.rerender(stage('contract'));
    expectPdfWithheld();
    expect(screen.getByText(readFailed)).toBeVisible();
    await reloadContract(api, 'granted');
  });

  it('withholds the received PDF after changed Contract authority retires the re-read', async () => {
    const { api, view, reread } = await retryIntoHeldReread();
    const regranted = {
      ...linker,
      activeCompany: {
        ...linker.activeCompany,
        grants: withCompanyGrants(linker.activeCompany.grants, {
          bundle: 'company_commercial_intake',
          version: 'v4',
          assignmentId: 'intake-1657-regranted',
        }),
      },
    };
    view.rerender(stage('delivery', regranted));
    expect(reread.signal?.aborted).toBe(true);
    await act(async () => reread.reply(contractReply('granted', [project])));
    expect(screen.getByText('Project linked.')).toBeVisible();
    view.rerender(stage('contract', regranted));
    expectPdfWithheld();
    expect(screen.getByText(readFailed)).toBeVisible();
    await reloadContract(api, 'denied');
  });

  it('keeps the received PDF withheld after a history read and a later Project link', async () => {
    const { api, view, reread } = await retryIntoHeldReread();
    await act(async () => reread.reply(response({}, 503)));
    expect(await screen.findByText(readFailed)).toBeVisible();
    view.rerender(stage('contract'));
    fireEvent.click(
      screen.getByRole('button', { name: 'Contract Version history' }),
    );
    expect(
      await screen.findByRole('button', { name: 'Open Contract Version 1' }),
    ).toBeVisible();
    expectPdfWithheld();
    expect(screen.getByText(readFailed)).toBeVisible();
    view.rerender(stage('delivery'));
    await submitLink(laterProject);
    await waitFor(() =>
      expect(
        screen.getAllByText('Already linked', { exact: false }),
      ).toHaveLength(2),
    );
    expect(api.links).toHaveLength(3);
    expect(api.versionReads).toHaveLength(1);
    view.rerender(stage('contract'));
    expectPdfWithheld();
    expect(screen.getByText(readFailed)).toBeVisible();
  });

  it.each(creations)(
    'withholds the received PDF after a $creation retry until a Contract reload succeeds',
    async (creation) => {
      const { api, view } = await openContract({
        firstLink: 'lost',
        dealStage: 'contract',
        actor: planner,
      });
      view.rerender(stage('delivery', planner));
      const form = await submitCreation(creation);
      await retryCreation(api, form);
      view.rerender(stage('contract', planner));
      expectPdfWithheld();
      const reread = await heldRead(api.versionReads);
      await act(async () => reread.reply(response({}, 503)));
      expect(await screen.findByText(readFailed)).toBeVisible();
      expectPdfWithheld();
      expect(screen.queryByText(pdfDenied)).not.toBeInTheDocument();
      await reloadContract(api, 'denied', createdProject);
      view.rerender(stage('delivery', planner));
      await confirmCreation(form);
      expect(api.links).toHaveLength(2);
    },
  );

  it('keeps a PDF download running while its name is withheld', async () => {
    const { api, view } = await openContract({
      firstLink: 'lost',
      dealStage: 'contract',
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Download this exact PDF' }),
    );
    const download = await heldRead(api.downloads);
    view.rerender(stage('delivery'));
    await submitLink(project);
    await retryLink(api);
    const reread = await heldRead(api.versionReads);
    await act(async () => reread.reply(response({}, 503)));
    expect(await screen.findByText(readFailed)).toBeVisible();
    expect(download.signal?.aborted).toBe(false);
    view.rerender(stage('contract'));
    expectPdfWithheld();
    api.head = () => contractReply('granted', [project]);
    fireEvent.click(screen.getByRole('button', { name: 'Reload Contract' }));
    await waitFor(() => expect(pdfName()).toBeVisible());
    expect(downloadControl()).toBeDisabled();
    expect(download.signal?.aborted).toBe(false);
    await act(async () => download.reply(response({}, 503)));
    await waitFor(() => expect(downloadControl()).toBeEnabled());
  });

  it.each(['granted', 'denied'] as const)(
    'shows the %s access that a successful re-read reports',
    async (access) => {
      const { view, reread } = await retryIntoHeldReread();
      await act(async () => reread.reply(contractReply(access, [project])));
      view.rerender(stage('contract'));
      await waitFor(() => expectPdfAccess(access));
      expect(screen.queryByText(readFailed)).not.toBeInTheDocument();
      view.rerender(stage('delivery'));
      expect(screen.getByText('Project linked.')).toBeVisible();
    },
  );

  it('keeps the newer Contract reload when the replaced re-read answers late', async () => {
    const { api, view, reread } = await retryIntoHeldReread();
    view.rerender(stage('contract'));
    await reloadContract(api, 'denied');
    expect(reread.signal?.aborted).toBe(true);
    await act(async () => reread.reply(contractReply('granted', [project])));
    expectPdfAccess('denied');
  });

  it.each([
    {
      scope: 'Company',
      elsewhere: stage('contract', {
        ...linker,
        activeCompany: {
          ...linker.activeCompany,
          id: 'f0000000-0000-4000-8000-000000001657',
        },
      }),
    },
    {
      scope: 'Contract',
      elsewhere: stage(
        'contract',
        linker,
        'f1000000-0000-4000-8000-000000001657',
      ),
    },
  ])(
    'ignores the old re-read after leaving and reopening the $scope',
    async ({ elsewhere }) => {
      const { api, view, reread } = await retryIntoHeldReread();
      api.head = () => contractReply('denied', [project]);
      view.rerender(elsewhere);
      expect(reread.signal?.aborted).toBe(true);
      expectPdfWithheld();
      view.rerender(stage('contract'));
      await waitFor(() => expectPdfAccess('denied'));
      await act(async () => reread.reply(contractReply('granted', [project])));
      expectPdfAccess('denied');
    },
  );

  it('keeps the pending Project link after PDF rights are lost and ignores a late granted reply', async () => {
    const { api, view } = await openContract({
      firstLink: 'lost',
      dealStage: 'contract',
    });
    const withoutPdf = {
      ...linker,
      activeCompany: {
        ...linker.activeCompany,
        grants: withoutCompanyGrants(
          linker.activeCompany.grants,
          'company_document_content_reader',
        ),
      },
    };
    view.rerender(stage('delivery'));
    await submitLink(project);
    const retry = await screen.findByRole('button', {
      name: 'Retry the same Project link',
    });
    view.rerender(stage('delivery', withoutPdf));
    expect(retry).toBeEnabled();
    await retryLink(api);
    const reread = await heldRead(api.versionReads);
    await act(async () => reread.reply(contractReply('granted', [project])));
    view.rerender(stage('contract', withoutPdf));
    expectPdfAccess('denied');
  });

  it.each([
    {
      command: 'a first Clarity link',
      firstLink: 'confirmed',
      dealStage: 'contract',
    },
    {
      command: 'a retry in the current interface',
      firstLink: 'lost',
      dealStage: undefined,
    },
  ] as const)(
    'keeps the received PDF without a re-read after $command',
    async ({ firstLink, dealStage }) => {
      const { api, view } = await openContract({ firstLink, dealStage });
      view.rerender(stage(dealStage && 'delivery'));
      await submitLink(project);
      if (firstLink === 'lost') await retryLink(api);
      else expect(await screen.findByText('Project linked.')).toBeVisible();
      await act(async () => undefined);
      expect(api.versionReads).toHaveLength(0);
      view.rerender(stage(dealStage));
      expectPdfAccess('granted');
      expect(screen.queryByText(readFailed)).not.toBeInTheDocument();
    },
  );

  it.each(creations)(
    'keeps the received PDF without a re-read after a first $creation in Clarity',
    async (creation) => {
      const { api, view } = await openContract({
        firstLink: 'confirmed',
        dealStage: 'contract',
        actor: planner,
      });
      view.rerender(stage('delivery', planner));
      await confirmCreation(await submitCreation(creation));
      await act(async () => undefined);
      expect(api.links).toHaveLength(1);
      expect(api.versionReads).toHaveLength(0);
      view.rerender(stage('contract', planner));
      expectPdfAccess('granted');
      expect(screen.queryByText(readFailed)).not.toBeInTheDocument();
    },
  );

  it.each(creations)(
    'keeps the received PDF without a re-read after a $creation retry in the current interface',
    async (creation) => {
      const { api } = await openContract({
        firstLink: 'lost',
        dealStage: undefined,
        actor: planner,
      });
      await retryCreation(api, await submitCreation(creation));
      await act(async () => undefined);
      expect(api.versionReads).toHaveLength(0);
      expectPdfAccess('granted');
      expect(screen.queryByText(readFailed)).not.toBeInTheDocument();
    },
  );

  it.each([
    { view: 'Clarity', read: 'Reload Contract', dealStage: 'contract' },
    {
      view: 'Clarity',
      read: 'Contract Version history',
      dealStage: 'contract',
    },
    { view: 'current', read: 'Reload Contract', dealStage: undefined },
    {
      view: 'current',
      read: 'Contract Version history',
      dealStage: undefined,
    },
  ] as const)(
    'keeps the received PDF in the $view interface when "$read" fails',
    async ({ read, dealStage }) => {
      const { api } = await openContract({ firstLink: 'confirmed', dealStage });
      api.head = () => response({}, 503);
      api.history = () => response({}, 503);
      fireEvent.click(screen.getByRole('button', { name: read }));
      expect(await screen.findByText(readFailed)).toBeVisible();
      expectPdfAccess('granted');
    },
  );
});
