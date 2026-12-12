import {
  openMemberRights,
  rightSwitch,
  changeRight,
  expectRight,
} from './team-rights.test-fixture';
import { grantOf } from './company-grants';
import {
  withoutCompanyGrants,
  withCompanyGrants,
  companyGrants,
} from './company-grants.test-fixture';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '../test/render-with-interface-locale';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deterministicBrowserIdentity } from '../access-composition';
import type { ActorContext } from '../access-types';
import { ClarityTeamAccess } from '../clarity/settings/ClarityTeamAccess';
import { useMembershipSuspension } from './use-membership-suspension';
import { renderHook } from '@testing-library/react';
import { contractDecisionMessages } from '../contract/contract-decision.copy';
import { salesStageMessages } from '../commercial-intake/sales-stage.copy';
import { resolveMessage } from '../localization/messages';

const memberId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ownerMembershipId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const companyId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const capturedVersionExplanation =
  'The version is captured when access is granted. A later version applies only after this access is revoked and granted again.';
const bundleLabels = {
  context: 'Company Context Access',
  director: 'Company Director Client Access',
  commercial: 'Company Commercial Intake',
  catalogue: 'Company Service Catalogue',
  pricing: 'Company Pricing Configuration',
  pricingUser: 'Company Pricing User',
  offerPreparer: 'Company Offer Preparer',
  contractApprover: 'Company Contract Approver',
  pricingAdjustment: 'Company Pricing Adjustment',
  reader: 'Company Commercial Activity Reader',
  manager: 'Company Opportunity Manager',
  stageConfiguration: 'Company Sales Stage Configuration',
  project: 'Company Project Access',
  approver: 'Company Project Approver',
} as const;
const serverVersions = {
  context: null,
  director: 'v2',
  commercial: 'v4',
  catalogue: 'v1',
  pricing: 'v1',
  pricingUser: 'v1',
  offerPreparer: 'v1',
  contractApprover: 'v1',
  pricingAdjustment: 'v1',
  reader: 'v1',
  manager: 'v2',
  stageConfiguration: 'v1',
  project: 'v2',
  approver: 'v1',
} as const;

const administration = (
  bundle?: keyof typeof bundleLabels,
  permissionSetVersion: string | null | undefined = bundle
    ? serverVersions[bundle]
    : undefined,
) => ({
  members: [
    {
      workspaceMembershipId: memberId,
      displayName: 'Ada Member',
      email: 'ada@example.test',
    },
    {
      workspaceMembershipId: ownerMembershipId,
      displayName: 'Workspace Owner',
      email: 'owner@example.test',
    },
  ],
  companies: [{ id: companyId, displayName: 'PRISMA-PRIM' }],
  assignments: bundle
    ? [
        {
          id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
          workspaceMembershipId: memberId,
          companyId,
          bundle: bundleLabels[bundle],
          permissionSetVersion,
          active: true,
        },
      ]
    : [],
});

describe('ClarityTeamAccess', () => {
  it('grants and revokes captured Contract Approver v1 through the localized administration choice', async () => {
    let active = false;
    const commands: Array<{
      method: string;
      path: string;
      key: string | null;
      body: unknown;
    }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, options?: RequestInit) => {
        if (path === '/api/company-context-assignments/administration')
          return Response.json(
            administration(active ? 'contractApprover' : undefined),
          );
        if (path.startsWith('/api/company-contract-approver-assignments')) {
          const body: unknown =
            typeof options?.body === 'string'
              ? JSON.parse(options.body)
              : undefined;
          commands.push({
            method: options?.method ?? 'GET',
            path,
            key: new Headers(options?.headers).get('idempotency-key'),
            body,
          });
          active = options?.method === 'POST';
          return Response.json(
            {
              id: 'contract-approver-assignment',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Contract Approver',
              permissionSetVersion: 'v1',
              active,
            },
            { status: active ? 201 : 200 },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('contract-approver');
    expect(
      screen.getByText(
        resolveMessage(contractDecisionMessages, 'en', 'prerequisites'),
      ),
    ).toBeInTheDocument();
    changeRight(right, 'grant');
    await screen.findByText('Access granted. Server state refreshed.');
    expectRight(right, 'v1');
    changeRight(right, 'revoke');
    await screen.findByText('Access revoked. Server state refreshed.');
    expectRight(right, false);
    expect(commands).toEqual([
      {
        method: 'POST',
        path: '/api/company-contract-approver-assignments',
        key: expect.any(String),
        body: { workspaceMembershipId: memberId, companyId },
      },
      {
        method: 'DELETE',
        path: `/api/company-contract-approver-assignments/${memberId}/${companyId}`,
        key: expect.any(String),
        body: undefined,
      },
    ]);
    expect(commands[0]?.key).not.toBe(commands[1]?.key);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('loads only human-readable member and Company choices without UUID entry fields', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify(administration()), { status: 200 }),
        ),
    );

    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );

    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    expect(screen.getByRole('dialog')).toHaveTextContent('ada@example.test');
    expect(
      screen.queryByLabelText('Workspace membership ID'),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Company ID')).not.toBeInTheDocument();
    expect(rightSwitch('offer-preparer')).toBeVisible();
    const right = rightSwitch('company-context');
    expectRight(right, false);
    expect(right).toHaveAttribute('aria-disabled', 'false');
  });

  it('shows the exact captured version of an active legacy assignment', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(administration('director', 'v1'))),
    );

    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('director-client');

    expectRight(right, 'v1');
    expect(screen.getByText(capturedVersionExplanation)).toBeInTheDocument();
    expect(right).toHaveAttribute('aria-checked', 'true');
    expect(right).toHaveAttribute('aria-disabled', 'false');
  });

  it('shows the server-captured version only after an explicit revoke and fresh grant', async () => {
    let assignment: 'legacy' | 'revoked' | 'fresh' = 'legacy';
    const commands: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, options?: RequestInit) => {
        if (path === '/api/company-context-assignments/administration')
          return Response.json(
            assignment === 'revoked'
              ? administration()
              : administration(
                  'director',
                  assignment === 'fresh' ? 'v2' : 'v1',
                ),
          );
        if (path.startsWith('/api/company-director-client-assignments')) {
          commands.push(options?.method ?? 'GET');
          assignment = options?.method === 'POST' ? 'fresh' : 'revoked';
          return Response.json({}, { status: 200 });
        }
        return new Response(null, { status: 404 });
      }),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('director-client');
    expectRight(right, 'v1');

    changeRight(right, 'revoke');
    await screen.findByText('Access revoked. Server state refreshed.');
    expectRight(right, false);
    expect(right).not.toHaveAttribute('aria-describedby');

    changeRight(right, 'grant');
    await screen.findByText('Access granted. Server state refreshed.');
    expectRight(right, 'v2');
    expect(screen.getByText(capturedVersionExplanation)).toBeInTheDocument();
    expect(commands).toEqual(['DELETE', 'POST']);
  });

  it('keeps a legacy Company Project Access v1 and shows the fresh v2 grant after revoke', async () => {
    let assignment: 'legacy' | 'revoked' | 'fresh' = 'legacy';
    const commands: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, options?: RequestInit) => {
        if (path === '/api/company-context-assignments/administration')
          return Response.json(
            assignment === 'revoked'
              ? administration()
              : assignment === 'fresh'
                ? administration('project')
                : administration('project', 'v1'),
          );
        if (path.startsWith('/api/company-project-assignments')) {
          commands.push(`${options?.method ?? 'GET'} ${path}`);
          assignment = options?.method === 'POST' ? 'fresh' : 'revoked';
          return Response.json({}, { status: 200 });
        }
        return new Response(null, { status: 404 });
      }),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('project');
    expectRight(right, 'v1');
    expect(screen.getByText(capturedVersionExplanation)).toBeInTheDocument();

    changeRight(right, 'revoke');
    await screen.findByText('Access revoked. Server state refreshed.');
    changeRight(right, 'grant');
    await screen.findByText('Access granted. Server state refreshed.');

    expectRight(right, 'v2');
    expect(screen.getByText(capturedVersionExplanation)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(right).toHaveAttribute('aria-checked', 'true');
    expect(right).toHaveAttribute('aria-disabled', 'false');
    expect(commands).toEqual([
      `DELETE /api/company-project-assignments/${memberId}/${companyId}`,
      'POST /api/company-project-assignments',
    ]);
  });

  it('shows the version reported by the reloaded state rather than the grant response', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(administration()))
        .mockResolvedValueOnce(
          Response.json(
            {
              id: 'assignment-1',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Director Client Access',
              permissionSetVersion: 'v2',
              active: true,
            },
            { status: 201 },
          ),
        )
        .mockResolvedValueOnce(Response.json(administration('director', 'v1'))),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('director-client');
    changeRight(right, 'grant');

    await screen.findByText('Access granted. Server state refreshed.');
    expectRight(right, 'v1');
  });

  it.each([
    {
      name: 'a null Contract Approver version',
      assignment: { bundle: 'Company Contract Approver', version: null },
    },
    {
      name: 'a missing Contract Approver version',
      assignment: { bundle: 'Company Contract Approver', version: undefined },
    },
    {
      name: 'an unknown Contract Approver version',
      assignment: { bundle: 'Company Contract Approver', version: 'v3' },
    },
    {
      name: 'an unknown Director Client version',
      assignment: { bundle: 'Company Director Client Access', version: 'v3' },
    },
    {
      name: 'a missing Director Client version',
      assignment: {
        bundle: 'Company Director Client Access',
        version: undefined,
      },
    },
    {
      name: 'a null Director Client version',
      assignment: { bundle: 'Company Director Client Access', version: null },
    },
    {
      name: 'an unknown Project Access version',
      assignment: { bundle: 'Company Project Access', version: 'v3' },
    },
    {
      name: 'a null Project Access version',
      assignment: { bundle: 'Company Project Access', version: null },
    },
    {
      name: 'a second version of a single-version bundle',
      assignment: { bundle: 'Company Task Manager', version: 'v2' },
    },
    {
      name: 'a version on Company Context Access',
      assignment: { bundle: 'Company Context Access', version: 'v1' },
    },
    {
      name: 'a null Pricing Configuration version',
      assignment: { bundle: 'Company Pricing Configuration', version: null },
    },
    {
      name: 'no Pricing Configuration version',
      assignment: {
        bundle: 'Company Pricing Configuration',
        version: undefined,
      },
    },
    {
      name: 'a v2 Pricing Configuration version',
      assignment: { bundle: 'Company Pricing Configuration', version: 'v2' },
    },
    {
      name: 'a V1 Pricing Configuration version',
      assignment: { bundle: 'Company Pricing Configuration', version: 'V1' },
    },
    {
      name: 'a v3 Opportunity Manager version',
      assignment: { bundle: 'Company Opportunity Manager', version: 'v3' },
    },
    {
      name: 'a v5 Commercial Intake version',
      assignment: { bundle: 'Company Commercial Intake', version: 'v5' },
    },
    {
      name: 'a null Sales Stage Configuration version',
      assignment: {
        bundle: 'Company Sales Stage Configuration',
        version: null,
      },
    },
    {
      name: 'a v2 Sales Stage Configuration version',
      assignment: {
        bundle: 'Company Sales Stage Configuration',
        version: 'v2',
      },
    },
    {
      name: 'a null Opportunity Manager version',
      assignment: { bundle: 'Company Opportunity Manager', version: null },
    },
    {
      name: 'a null Project Approver version',
      assignment: { bundle: 'Company Project Approver', version: null },
    },
    {
      name: 'a v2 Project Approver version',
      assignment: { bundle: 'Company Project Approver', version: 'v2' },
    },
    {
      name: 'a null Pricing User version',
      assignment: { bundle: 'Company Pricing User', version: null },
    },
    {
      name: 'no Pricing User version',
      assignment: { bundle: 'Company Pricing User', version: undefined },
    },
    {
      name: 'a v2 Pricing User version',
      assignment: { bundle: 'Company Pricing User', version: 'v2' },
    },
    {
      name: 'a V1 Pricing User version',
      assignment: { bundle: 'Company Pricing User', version: 'V1' },
    },
    {
      name: 'a null Pricing Adjustment version',
      assignment: { bundle: 'Company Pricing Adjustment', version: null },
    },
    {
      name: 'a v2 Pricing Adjustment version',
      assignment: { bundle: 'Company Pricing Adjustment', version: 'v2' },
    },
    {
      name: 'an unknown bundle label',
      assignment: { bundle: 'Company Unlisted Access', version: 'v1' },
    },
    {
      name: 'a missing bundle label',
      assignment: { bundle: undefined, version: 'v1' },
    },
  ])(
    'fails closed on $name and recovers through Retry',
    async ({ assignment }) => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValueOnce(
            Response.json({
              ...administration(),
              assignments: [
                {
                  id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
                  workspaceMembershipId: memberId,
                  companyId,
                  bundle: assignment.bundle,
                  permissionSetVersion: assignment.version,
                  active: true,
                },
              ],
            }),
          )
          .mockResolvedValueOnce(Response.json(administration('director'))),
      );
      render(
        <ClarityTeamAccess
          actor={ownerActor}
          identity={deterministicBrowserIdentity()}
        />,
      );

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'The access state could not be loaded or changed.',
      );
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      fireEvent.click(
        screen.getByRole('button', { name: 'Retry access state' }),
      );
      await openMemberRights('Ada Member', 'PRISMA-PRIM');
      const right = rightSwitch('director-client');
      expectRight(right, 'v2');
    },
  );

  it('concludes a confirmed grant only after Retry reloads the state rejected for an unknown version', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(administration()))
        .mockResolvedValueOnce(Response.json({}, { status: 201 }))
        .mockResolvedValueOnce(Response.json(administration('director', 'v9')))
        .mockResolvedValueOnce(Response.json(administration('director'))),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('director-client');
    changeRight(right, 'grant');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The access state could not be loaded or changed.',
    );
    expect(
      screen.queryByText('Access granted. Server state refreshed.'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/captured version/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry access state' }));
    await screen.findByText('Access granted. Server state refreshed.');
    const reloaded = rightSwitch('director-client');
    expectRight(reloaded, 'v2');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    expect(reloaded).toHaveAttribute('aria-disabled', 'false');
    expect(fetch).toHaveBeenCalledTimes(4);

    fireEvent.click(screen.getByRole('button', { name: 'PRISMA-PRIM' }));
    const context = rightSwitch('company-context');
    expectRight(context, false);
    expect(
      screen.queryByText('Access granted. Server state refreshed.'),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(context).toHaveAttribute('aria-disabled', 'false');
  });

  it('keeps a confirmed revoke unconcluded through a failed Retry until the state reloads', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(administration('director')))
        .mockResolvedValueOnce(Response.json({}, { status: 200 }))
        .mockResolvedValueOnce(
          Response.json({ ...administration(), members: 'invalid' }),
        )
        .mockResolvedValueOnce(
          Response.json({ ...administration(), members: 'invalid' }),
        )
        .mockResolvedValueOnce(Response.json(administration())),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('director-client');
    changeRight(right, 'revoke');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The access state could not be loaded or changed.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry access state' }));
    await screen.findByRole('button', { name: 'Retry access state' });
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(
      screen.queryByText('Access revoked. Server state refreshed.'),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry access state' }));
    await screen.findByText('Access revoked. Server state refreshed.');
    const reloaded = rightSwitch('director-client');
    expectRight(reloaded, false);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(reloaded).toHaveAttribute('aria-disabled', 'false');
  });

  it('keeps an uncertain grant replayable with its key after Retry reloads the state', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(administration()))
        .mockResolvedValueOnce(new Response(null, { status: 500 }))
        .mockResolvedValueOnce(Response.json(administration('director', 'v9')))
        .mockResolvedValueOnce(Response.json(administration('director')))
        .mockResolvedValueOnce(Response.json({}, { status: 201 }))
        .mockResolvedValueOnce(Response.json(administration('director'))),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('director-client');
    changeRight(right, 'grant');
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Retry access state' }));
    await screen.findByRole('dialog');

    expectRight(rightSwitch('director-client'), 'v2');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The access state could not be loaded or changed.',
    );
    expect(
      screen.queryByText('Access granted. Server state refreshed.'),
    ).not.toBeInTheDocument();
    retryGrant('Company Director Client Access');
    await screen.findByText('Access granted. Server state refreshed.');
    const firstKey = new Headers(
      vi.mocked(fetch).mock.calls[1]?.[1]?.headers,
    ).get('idempotency-key');
    const replayKey = new Headers(
      vi.mocked(fetch).mock.calls[4]?.[1]?.headers,
    ).get('idempotency-key');
    expect(firstKey).toBeTruthy();
    expect(replayKey).toBe(firstKey);
  });

  it('requires a named confirmation before suspending a Workspace member and reloads canonical state', async () => {
    const afterSuspension = {
      ...administration(),
      members: administration().members.filter(
        (member) => member.workspaceMembershipId !== memberId,
      ),
    };
    const refreshActivity = vi.fn(async () => undefined);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify(administration()), { status: 200 }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              workspaceMembershipId: memberId,
              status: 'inactive',
            }),
            { status: 201 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify(afterSuspension), { status: 200 }),
        ),
    );

    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
        onActivityRecorded={refreshActivity}
      />,
    );

    await openSuspension('Ada Member');
    fireEvent.click(screen.getByRole('button', { name: 'Review suspension' }));

    expect(fetch).toHaveBeenCalledOnce();
    const review = screen.getByRole('alertdialog', {
      name: 'Confirm Workspace access suspension',
    });
    expect(review).toHaveTextContent('Ada Member — ada@example.test');
    expect(review).toHaveTextContent(
      'Their application access will stop. Their identity, assignments, and history will be preserved. Existing identity-provider sessions will also be revoked across this application.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Suspend access' }));

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      '/api/workspace-membership-suspensions',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ workspaceMembershipId: memberId }),
        headers: expect.objectContaining({
          'idempotency-key': expect.any(String),
        }),
      }),
    );
    expect(fetch).toHaveBeenNthCalledWith(
      3,
      '/api/company-context-assignments/administration',
      expect.any(Object),
    );
    expect(
      await screen.findByText('Member suspended. Server state refreshed.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Ada Member' }),
    ).not.toBeInTheDocument();
    expect(refreshActivity).toHaveBeenCalledOnce();
  });

  it('cancels a reviewed suspension without making a command request', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify(administration()), { status: 200 }),
        ),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );

    await openSuspension('Ada Member');
    fireEvent.click(screen.getByRole('button', { name: 'Review suspension' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(fetch).toHaveBeenCalledOnce();
    expect(
      screen.queryByRole('alertdialog', {
        name: 'Confirm Workspace access suspension',
      }),
    ).not.toBeInTheDocument();
  });

  it.each(['actor', 'identity'] as const)(
    'resets a reviewed suspension only after the %s changes',
    (boundary) => {
      const props = suspensionProps();
      const { result, rerender } = renderHook(useMembershipSuspension, {
        initialProps: props,
      });
      expect(props.onPendingChange).not.toHaveBeenCalled();
      act(() => result.current.review(memberId));
      expect(result.current.state).toEqual({
        status: 'reviewing',
        workspaceMembershipId: memberId,
      });
      rerender({ ...props });
      expect(result.current.state.status).toBe('reviewing');
      rerender(
        boundary === 'actor'
          ? {
              ...props,
              actor: {
                ...ownerActor,
                internalUserId: '11111111-1111-4111-8111-111111111111',
                workspaceMembershipId: '22222222-2222-4222-8222-222222222222',
              },
            }
          : { ...props, identity: deterministicBrowserIdentity() },
      );
      expect(result.current.state.status).toBe('idle');
      expect(result.current.workspaceMembershipId).toBe('');
      expect(props.onPendingChange).toHaveBeenCalledExactlyOnceWith(false);
    },
  );

  it('does not publish a stale suspension response after identity replacement', async () => {
    const suspensionResponse = deferred<Response>();
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => suspensionResponse.promise);
    vi.stubGlobal('fetch', fetchMock);
    const props = suspensionProps();
    const { result, rerender } = renderHook(useMembershipSuspension, {
      initialProps: props,
    });
    act(() => result.current.review(memberId));
    act(() => {
      void result.current.submit();
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const pendingSignal = vi.mocked(fetch).mock.calls[0]?.[1]?.signal;
    rerender({ ...props, identity: deterministicBrowserIdentity() });
    await waitFor(() => expect(pendingSignal?.aborted).toBe(true));
    await act(async () => {
      suspensionResponse.resolve(
        Response.json(
          { workspaceMembershipId: memberId, status: 'inactive' },
          { status: 201 },
        ),
      );
      await suspensionResponse.promise;
    });
    expect(props.onActivityRecorded).not.toHaveBeenCalled();
    expect(props.onWorkspaceAccessRejected).not.toHaveBeenCalled();
    expect(props.reloadAdministration).not.toHaveBeenCalled();
    expect(result.current.state.status).toBe('idle');
    expect(result.current.workspaceMembershipId).toBe('');
  });

  it('leaves the active shell immediately when the actor suspends their own Membership', async () => {
    const rejectWorkspaceAccess = vi.fn(async () => undefined);
    const refreshActivity = vi.fn(async () => undefined);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify(administration()), { status: 200 }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              workspaceMembershipId: ownerMembershipId,
              status: 'inactive',
            }),
            { status: 201 },
          ),
        ),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
        onActivityRecorded={refreshActivity}
        onWorkspaceAccessRejected={rejectWorkspaceAccess}
      />,
    );

    await openSuspension('Workspace Owner');
    fireEvent.click(screen.getByRole('button', { name: 'Review suspension' }));
    fireEvent.click(screen.getByRole('button', { name: 'Suspend access' }));

    await waitFor(() => expect(rejectWorkspaceAccess).toHaveBeenCalledOnce());
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(refreshActivity).not.toHaveBeenCalled();
  });

  function renderStaleMemberDenial(initial = administration()) {
    const afterStaleDenial = {
      ...administration(),
      members: initial.members.filter(
        (member) => member.workspaceMembershipId !== memberId,
      ),
    };
    const refreshActivity = vi.fn(async () => undefined);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(initial))
        .mockResolvedValueOnce(
          Response.json(
            { message: 'Forbidden', statusCode: 403 },
            { status: 403 },
          ),
        )
        .mockResolvedValueOnce(Response.json(afterStaleDenial)),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
        onActivityRecorded={refreshActivity}
      />,
    );
    return refreshActivity;
  }

  it('recovers from a stale suspension denial with refreshed server state and no false success', async () => {
    const refreshActivity = renderStaleMemberDenial();
    await openSuspension('Ada Member');
    fireEvent.click(screen.getByRole('button', { name: 'Review suspension' }));
    fireEvent.click(screen.getByRole('button', { name: 'Suspend access' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The suspension could not be completed. Server state was refreshed.',
    );
    expect(
      screen.queryByText('Member suspended. Server state refreshed.'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Ada Member' }),
    ).not.toBeInTheDocument();
    expect(refreshActivity).not.toHaveBeenCalled();
    await openSuspension('Workspace Owner');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('leaves active business state when a peer-suspended actor gets a forbidden administration response', async () => {
    const rejectWorkspaceAccess = vi.fn(async () => undefined);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ message: 'Forbidden', statusCode: 403 }),
            { status: 403 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ message: 'Forbidden', statusCode: 403 }),
            { status: 403 },
          ),
        ),
    );

    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
        onWorkspaceAccessRejected={rejectWorkspaceAccess}
      />,
    );

    await waitFor(() => expect(rejectWorkspaceAccess).toHaveBeenCalledOnce());
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      '/api/access/current-actor',
      expect.any(Object),
    );
  });

  it('disambiguates duplicate member and Company labels with stable references', async () => {
    const duplicateMemberId = '11111111-1111-4111-8111-111111111111';
    const duplicateCompanyId = '22222222-2222-4222-8222-222222222222';
    const state = {
      members: [
        {
          workspaceMembershipId: memberId,
          displayName: 'Ada Member',
          email: 'ada@example.test',
        },
        {
          workspaceMembershipId: duplicateMemberId,
          displayName: 'Ada Member',
          email: 'ada@example.test',
        },
        {
          workspaceMembershipId: ownerMembershipId,
          displayName: 'Workspace Owner',
          email: 'owner@example.test',
        },
      ],
      companies: [
        { id: companyId, displayName: 'PRISMA-PRIM' },
        { id: duplicateCompanyId, displayName: 'PRISMA-PRIM' },
        {
          id: '33333333-3333-4333-8333-333333333333',
          displayName: 'BIC',
        },
      ],
      assignments: [],
    };
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify(state), { status: 200 }),
        ),
    );

    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );

    const first = await screen.findByText(
      'Ada Member — ada@example.test — Reference A3QMM1BZFR1YUM8AM42DIJIJU',
    );
    expect(
      screen.getByText(
        'Ada Member — ada@example.test — Reference 10DGNSXLJLXOXC3RMYV4E8SNL',
      ),
    ).toBeVisible();
    expect(
      screen.getByRole('row', { name: /Workspace Owner owner@example.test/u }),
    ).toBeVisible();
    const row = first.closest('tr');
    if (!row) throw new Error('Missing member row');
    fireEvent.click(within(row).getByRole('button', { name: 'Ada Member' }));
    expect(
      screen.getByRole('button', {
        name: 'PRISMA-PRIM — Reference C4HJXN76IW6X20HATX7ZJHWB0',
      }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', {
        name: 'PRISMA-PRIM — Reference 20QXBLV736I61189QVFXEPZJ6',
      }),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'BIC' })).toBeVisible();
  });

  it('grants and revokes Task Manager v1 with explicit Project and Client prerequisites', async () => {
    let active = false;
    const commands: { method: string; path: string; key: string | null }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, options?: RequestInit) => {
        if (path === '/api/company-context-assignments/administration')
          return Response.json({
            ...administration(),
            assignments: active
              ? [
                  {
                    id: 'task-assignment',
                    workspaceMembershipId: memberId,
                    companyId,
                    bundle: 'Company Task Manager',
                    permissionSetVersion: 'v1',
                    active: true,
                  },
                ]
              : [],
          });
        if (path.startsWith('/api/company-task-manager-assignments')) {
          commands.push({
            method: options?.method ?? 'GET',
            path,
            key: new Headers(options?.headers).get('idempotency-key'),
          });
          active = options?.method === 'POST';
          return Response.json(
            {
              id: 'task-assignment',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Task Manager',
              permissionSetVersion: 'v1',
              active,
            },
            { status: active ? 201 : 200 },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('task-manager');
    expect(
      screen.getByText(
        /Company Task Manager v1 grants Task read and management only/,
      ),
    ).toBeInTheDocument();
    changeRight(right, 'grant');
    await screen.findByText('Access granted. Server state refreshed.');
    expectRight(right, 'v1');
    expect(screen.getByText(capturedVersionExplanation)).toBeInTheDocument();
    expect(
      screen.getByText(
        /Company Task Manager v1 grants Task read and management only/,
      ),
    ).toBeInTheDocument();
    expect(right).toHaveAttribute('aria-checked', 'true');
    expect(right).toHaveAttribute('aria-disabled', 'false');
    changeRight(right, 'revoke');
    await screen.findByText('Access revoked. Server state refreshed.');
    expect(commands).toEqual([
      {
        method: 'POST',
        path: '/api/company-task-manager-assignments',
        key: expect.any(String),
      },
      {
        method: 'DELETE',
        path: `/api/company-task-manager-assignments/${memberId}/${companyId}`,
        key: expect.any(String),
      },
    ]);
    expect(right).toHaveAttribute('aria-checked', 'false');
    expect(right).toHaveAttribute('aria-disabled', 'false');
  });

  it('grants Company Context Access and reloads the canonical server state before reporting success', async () => {
    const refreshActivity = vi.fn(async () => undefined);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify(administration()), { status: 200 }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'assignment-1',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Context Access',
              active: true,
            }),
            { status: 201 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify(administration('context')), {
            status: 200,
          }),
        ),
    );

    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
        onActivityRecorded={refreshActivity}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('company-context');
    changeRight(right, 'grant');

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      '/api/company-context-assignments',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ workspaceMembershipId: memberId, companyId }),
        headers: expect.objectContaining({
          'idempotency-key': expect.any(String),
        }),
      }),
    );
    expect(fetch).toHaveBeenNthCalledWith(
      3,
      '/api/company-context-assignments/administration',
      expect.any(Object),
    );
    await waitFor(() => expectRight(right, null));
    expect(
      screen.getByText('Access granted. Server state refreshed.'),
    ).toBeInTheDocument();
    expect(refreshActivity).toHaveBeenCalledOnce();
  });

  it('grants Company Commercial Intake through the existing administration', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(administration()))
        .mockResolvedValueOnce(
          Response.json(
            {
              id: 'commercial-assignment',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Commercial Intake',
              permissionSetVersion: 'v1',
              active: true,
            },
            { status: 201 },
          ),
        )
        .mockResolvedValueOnce(Response.json(administration('commercial'))),
    );

    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('commercial-intake');
    changeRight(right, 'grant');

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      '/api/company-commercial-intake-assignments',
      expect.objectContaining({ method: 'POST' }),
    );
    await waitFor(() => expect(right).toHaveAttribute('aria-checked', 'true'));
  });

  it('grants Company Service Catalogue through the existing administration', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(administration()))
        .mockResolvedValueOnce(
          Response.json(
            {
              id: 'catalogue-assignment',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Service Catalogue',
              permissionSetVersion: 'v1',
              active: true,
            },
            { status: 201 },
          ),
        )
        .mockResolvedValueOnce(Response.json(administration('catalogue'))),
    );

    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('service-catalogue');
    changeRight(right, 'grant');

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      '/api/company-service-catalogue-assignments',
      expect.objectContaining({ method: 'POST' }),
    );
    await waitFor(() => expectRight(right, 'v1'));
  });

  it('grants and revokes Company Pricing Configuration v1 through the existing administration', async () => {
    let active = false;
    const commands: { method: string; path: string; key: string | null }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, options?: RequestInit) => {
        if (path === '/api/company-context-assignments/administration')
          return Response.json(administration(active ? 'pricing' : undefined));
        if (path.startsWith('/api/company-pricing-configuration-assignments')) {
          commands.push({
            method: options?.method ?? 'GET',
            path,
            key: new Headers(options?.headers).get('idempotency-key'),
          });
          active = options?.method === 'POST';
          return Response.json(
            {
              id: 'configuration-assignment',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Pricing Configuration',
              permissionSetVersion: 'v1',
              active,
            },
            { status: active ? 201 : 200 },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('pricing-configuration');
    expect(right).toHaveAccessibleName('Company Pricing Configuration');
    expect(
      screen.getByText(
        /Company Pricing Configuration v1 grants offering read and pricing configuration only: reading and publishing illustrative Pricing Rule Versions and Tariff Versions/,
      ),
    ).toBeInTheDocument();
    expectRight(right, false);
    changeRight(right, 'grant');
    await screen.findByText('Access granted. Server state refreshed.');
    expectRight(right, 'v1');
    expect(screen.getByText(capturedVersionExplanation)).toBeInTheDocument();
    changeRight(right, 'revoke');
    await screen.findByText('Access revoked. Server state refreshed.');
    expectRight(right, false);
    expect(commands).toEqual([
      {
        method: 'POST',
        path: '/api/company-pricing-configuration-assignments',
        key: expect.any(String),
      },
      {
        method: 'DELETE',
        path: `/api/company-pricing-configuration-assignments/${memberId}/${companyId}`,
        key: expect.any(String),
      },
    ]);
    expect(commands[0]?.key).not.toBe(commands[1]?.key);
  });

  it('grants and revokes Company Opportunity Manager v2 with its prerequisites stated', async () => {
    let active = false;
    const commands: { method: string; path: string; key: string | null }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, options?: RequestInit) => {
        if (path === '/api/company-context-assignments/administration')
          return Response.json(administration(active ? 'manager' : undefined));
        if (path.startsWith('/api/company-opportunity-manager-assignments')) {
          commands.push({
            method: options?.method ?? 'GET',
            path,
            key: new Headers(options?.headers).get('idempotency-key'),
          });
          active = options?.method === 'POST';
          return Response.json(
            {
              id: 'manager-assignment',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Opportunity Manager',
              permissionSetVersion: 'v2',
              active,
            },
            { status: active ? 201 : 200 },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('opportunity-manager');
    expect(right).toHaveAccessibleName('Company Opportunity Manager');
    expect(
      screen.getByText(
        'Company Opportunity Manager v2 changes the responsible actor and the outcome status; Company context and Commercial Intake read are authorized separately.',
      ),
    ).toBeInTheDocument();
    expectRight(right, false);
    changeRight(right, 'grant');
    await screen.findByText('Access granted. Server state refreshed.');
    expectRight(right, 'v2');
    changeRight(right, 'revoke');
    await screen.findByText('Access revoked. Server state refreshed.');
    expectRight(right, false);
    expect(commands).toEqual([
      {
        method: 'POST',
        path: '/api/company-opportunity-manager-assignments',
        key: expect.any(String),
      },
      {
        method: 'DELETE',
        path: `/api/company-opportunity-manager-assignments/${memberId}/${companyId}`,
        key: expect.any(String),
      },
    ]);
  });

  it('grants and revokes Company Sales Stage Configuration v1 with its prerequisites stated', async () => {
    let active = false;
    const commands: { method: string; path: string; key: string | null }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, options?: RequestInit) => {
        if (path === '/api/company-context-assignments/administration')
          return Response.json(
            administration(active ? 'stageConfiguration' : undefined),
          );
        if (
          path.startsWith('/api/company-sales-stage-configuration-assignments')
        ) {
          commands.push({
            method: options?.method ?? 'GET',
            path,
            key: new Headers(options?.headers).get('idempotency-key'),
          });
          active = options?.method === 'POST';
          return Response.json(
            {
              id: 'stage-configuration-assignment',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Sales Stage Configuration',
              permissionSetVersion: 'v1',
              active,
            },
            { status: active ? 201 : 200 },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('sales-stage-configuration');
    expect(right).toHaveAccessibleName(
      resolveMessage(salesStageMessages, 'en', 'configurationBundle'),
    );
    expect(
      screen.getByText(
        resolveMessage(salesStageMessages, 'en', 'configurationPrerequisites'),
      ),
    ).toBeInTheDocument();
    changeRight(right, 'grant');
    await screen.findByText('Access granted. Server state refreshed.');
    expectRight(right, 'v1');
    changeRight(right, 'revoke');
    await screen.findByText('Access revoked. Server state refreshed.');
    expect(commands).toEqual([
      {
        method: 'POST',
        path: '/api/company-sales-stage-configuration-assignments',
        key: expect.any(String),
      },
      {
        method: 'DELETE',
        path: `/api/company-sales-stage-configuration-assignments/${memberId}/${companyId}`,
        key: expect.any(String),
      },
    ]);
  });

  it('grants and revokes Company Project Approver v1 with its lifecycle-only note', async () => {
    let active = false;
    const commands: { method: string; path: string; key: string | null }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, options?: RequestInit) => {
        if (path === '/api/company-context-assignments/administration')
          return Response.json(administration(active ? 'approver' : undefined));
        if (path.startsWith('/api/company-project-approver-assignments')) {
          commands.push({
            method: options?.method ?? 'GET',
            path,
            key: new Headers(options?.headers).get('idempotency-key'),
          });
          active = options?.method === 'POST';
          return Response.json(
            {
              id: 'approver-assignment',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Project Approver',
              permissionSetVersion: 'v1',
              active,
            },
            { status: active ? 201 : 200 },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('project-approver');
    expect(right).toHaveAccessibleName('Company Project Approver');
    expect(
      screen.getByText(
        'Changes the Project lifecycle only; Project and Client read are authorized separately.',
      ),
    ).toBeInTheDocument();
    expectRight(right, false);
    changeRight(right, 'grant');
    await screen.findByText('Access granted. Server state refreshed.');
    expectRight(right, 'v1');
    changeRight(right, 'revoke');
    await screen.findByText('Access revoked. Server state refreshed.');
    expectRight(right, false);
    expect(commands).toEqual([
      {
        method: 'POST',
        path: '/api/company-project-approver-assignments',
        key: expect.any(String),
      },
      {
        method: 'DELETE',
        path: `/api/company-project-approver-assignments/${memberId}/${companyId}`,
        key: expect.any(String),
      },
    ]);
  });

  it('grants Company Commercial Activity Reader through the existing administration', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(administration()))
        .mockResolvedValueOnce(
          Response.json(
            {
              id: 'reader-assignment',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Commercial Activity Reader',
              permissionSetVersion: 'v1',
              active: true,
            },
            { status: 201 },
          ),
        )
        .mockResolvedValueOnce(Response.json(administration('reader'))),
    );

    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('commercial-activity-reader');
    expect(
      screen.getByText(/grants commercial Activity Log read only/),
    ).toBeInTheDocument();
    changeRight(right, 'grant');

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      '/api/company-commercial-activity-reader-assignments',
      expect.objectContaining({ method: 'POST' }),
    );
    await waitFor(() => expect(right).toHaveAttribute('aria-checked', 'true'));
  });

  it('grants and revokes Company Pricing User v1 with its prerequisites and captured version', async () => {
    let active = false;
    const commands: {
      method: string;
      path: string;
      key: string | null;
      body: unknown;
    }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, options?: RequestInit) => {
        if (path === '/api/company-context-assignments/administration')
          return Response.json(
            administration(active ? 'pricingUser' : undefined),
          );
        if (path.startsWith('/api/company-pricing-user-assignments')) {
          const body: unknown =
            typeof options?.body === 'string'
              ? JSON.parse(options.body)
              : undefined;
          commands.push({
            method: options?.method ?? 'GET',
            path,
            key: new Headers(options?.headers).get('idempotency-key'),
            body,
          });
          active = options?.method === 'POST';
          return Response.json(
            {
              id: 'pricing-user-assignment',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Pricing User',
              permissionSetVersion: 'v1',
              active,
            },
            { status: active ? 201 : 200 },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('pricing-user');
    expect(right).toBeVisible();
    expect(right).toHaveAccessibleName('Company Pricing User');
    const prerequisites = screen.getByText(/^Company Pricing User v1 grants/);
    expect(prerequisites).toHaveTextContent(/grants no publication/);
    expect(prerequisites).toHaveTextContent(
      /Company context must already be authorized separately\.$/,
    );
    expect(prerequisites).not.toHaveTextContent(/calculat/i);
    expectRight(right, false);

    changeRight(right, 'grant');
    await screen.findByText('Access granted. Server state refreshed.');
    expectRight(right, 'v1');
    expect(screen.getByText(capturedVersionExplanation)).toBeInTheDocument();
    changeRight(right, 'revoke');
    await screen.findByText('Access revoked. Server state refreshed.');
    expectRight(right, false);
    expect(commands).toEqual([
      {
        method: 'POST',
        path: '/api/company-pricing-user-assignments',
        key: expect.any(String),
        body: { workspaceMembershipId: memberId, companyId },
      },
      {
        method: 'DELETE',
        path: `/api/company-pricing-user-assignments/${memberId}/${companyId}`,
        key: expect.any(String),
        body: undefined,
      },
    ]);
    expect(commands[0]?.key).not.toBe(commands[1]?.key);
  });

  it('grants and revokes Company Pricing Adjustment v1 with its independent prerequisites', async () => {
    let active = false;
    const commands: Array<{
      method: string;
      path: string;
      body: unknown;
    }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, options?: RequestInit) => {
        if (path === '/api/company-context-assignments/administration')
          return Response.json(
            administration(active ? 'pricingAdjustment' : undefined),
          );
        if (path.startsWith('/api/company-pricing-adjustment-assignments')) {
          commands.push({
            method: options?.method ?? 'GET',
            path,
            body:
              typeof options?.body === 'string'
                ? JSON.parse(options.body)
                : undefined,
          });
          active = options?.method === 'POST';
          return Response.json(
            {
              id: 'pricing-adjustment-assignment',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Pricing Adjustment',
              permissionSetVersion: 'v1',
              active,
            },
            { status: active ? 201 : 200 },
          );
        }
        return new Response(null, { status: 404 });
      }),
    );
    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('pricing-adjustment');
    const prerequisites = screen.getByText(
      /^Company Pricing Adjustment v1 grants/,
    );
    expect(prerequisites).toHaveTextContent(/only the application/);
    expect(prerequisites).toHaveTextContent(
      /Opportunity visibility and Company Pricing User access/,
    );

    changeRight(right, 'grant');
    await screen.findByText('Access granted. Server state refreshed.');
    expectRight(right, 'v1');
    changeRight(right, 'revoke');
    await screen.findByText('Access revoked. Server state refreshed.');
    expect(commands).toEqual([
      {
        method: 'POST',
        path: '/api/company-pricing-adjustment-assignments',
        body: { workspaceMembershipId: memberId, companyId },
      },
      {
        method: 'DELETE',
        path: `/api/company-pricing-adjustment-assignments/${memberId}/${companyId}`,
        body: undefined,
      },
    ]);
  });

  it('revokes Company Director Client Access and reloads the canonical server state', async () => {
    const refreshActivity = vi.fn(async () => undefined);
    const clientAuthorityChanged = vi.fn(async () => undefined);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify(administration('director')), {
            status: 200,
          }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'assignment-1',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Director Client Access',
              active: false,
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify(administration()), { status: 200 }),
        ),
    );

    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
        onActivityRecorded={refreshActivity}
        onClientAuthorityChanged={clientAuthorityChanged}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('director-client');
    expectRight(right, 'v2');
    changeRight(right, 'revoke');

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      `/api/company-director-client-assignments/${memberId}/${companyId}`,
      expect.objectContaining({ method: 'DELETE' }),
    );
    await waitFor(() => expectRight(right, false));
    expect(
      screen.getByText('Access revoked. Server state refreshed.'),
    ).toBeInTheDocument();
    expect(refreshActivity).toHaveBeenCalledOnce();
    expect(clientAuthorityChanged).not.toHaveBeenCalled();
  });

  it('refreshes Activity Log after a confirmed mutation when administration reload fails', async () => {
    const refreshActivity = vi.fn(async () => undefined);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify(administration()), { status: 200 }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'assignment-1',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Context Access',
              active: true,
            }),
            { status: 201 },
          ),
        )
        .mockResolvedValueOnce(new Response(null, { status: 500 })),
    );

    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
        onActivityRecorded={refreshActivity}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('company-context');
    changeRight(right, 'grant');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The access state could not be loaded or changed.',
    );
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(refreshActivity).toHaveBeenCalledOnce();
  });

  it.each(['grant', 'revoke'] as const)(
    'reports a denied %s when the refreshed team no longer includes the member',
    async (action) => {
      const refreshActivity = renderStaleMemberDenial(
        administration(action === 'revoke' ? 'context' : undefined),
      );
      await openMemberRights('Ada Member', 'PRISMA-PRIM');
      changeRight(rightSwitch('company-context'), action);

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'The access state could not be loaded or changed.',
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Ada Member' })).toBeNull();
      expect(screen.queryByText(/Access (granted|revoked)\./)).toBeNull();
      expect(refreshActivity).not.toHaveBeenCalled();
      expect(vi.mocked(fetch).mock.calls[1]?.[1]?.method).toBe(
        action === 'grant' ? 'POST' : 'DELETE',
      );
      fireEvent.click(screen.getByRole('button', { name: 'Workspace Owner' }));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(fetch).toHaveBeenCalledTimes(3);
    },
  );

  it('reloads state after a stale command denial instead of keeping the previous assignment state', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify(administration('context')), {
            status: 200,
          }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ message: 'Forbidden', statusCode: 403 }),
            { status: 403 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify(administration()), { status: 200 }),
        ),
    );

    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('company-context');
    changeRight(right, 'revoke');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The access state could not be loaded or changed.',
    );
    expectRight(right, false);
    expect(right).toHaveAttribute('aria-disabled', 'true');
    expect(
      screen.getByRole('button', {
        name: 'Retry: Revoke access — Company Context Access',
      }),
    ).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'PRISMA-PRIM' }));
    expect(right).toHaveAttribute('aria-disabled', 'false');
  });

  it('reuses the same idempotency key when a failed grant is retried and the server still reports it absent', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify(administration()), { status: 200 }),
        )
        .mockResolvedValueOnce(new Response(null, { status: 500 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify(administration()), { status: 200 }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'assignment-1',
              workspaceMembershipId: memberId,
              companyId,
              bundle: 'Company Context Access',
              active: true,
            }),
            { status: 201 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify(administration('context')), {
            status: 200,
          }),
        ),
    );

    render(
      <ClarityTeamAccess
        actor={ownerActor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('company-context');
    changeRight(right, 'grant');
    await screen.findByRole('alert');
    retryGrant('Company Context Access');
    await screen.findByText('Access granted. Server state refreshed.');

    const firstKey = new Headers(
      vi.mocked(fetch).mock.calls[1]?.[1]?.headers,
    ).get('idempotency-key');
    const retryKey = new Headers(
      vi.mocked(fetch).mock.calls[3]?.[1]?.headers,
    ).get('idempotency-key');
    expect(firstKey).toBeTruthy();
    expect(retryKey).toBe(firstKey);
  });

  it('revalidates the active actor after a self Company Director Client assignment', async () => {
    const selfActor: ActorContext = {
      ...ownerActor,
      activeCompany: {
        id: companyId,
        displayName: 'PRISMA-PRIM',

        grants: withoutCompanyGrants(
          undefined,
          'company_director_client_access',
        ),
      },
    };
    const activeCompany = selfActor.activeCompany;
    if (!activeCompany)
      throw new Error('Expected an active Company in the fixture.');
    const revalidatedActor: ActorContext = {
      ...selfActor,
      activeCompany: {
        ...activeCompany,

        grants: withCompanyGrants(selfActor.activeCompany?.grants, {
          bundle: 'company_director_client_access',
          version: 'v1',
          assignmentId:
            grantOf(
              { grants: selfActor.activeCompany?.grants },
              'company_director_client_access',
            )?.assignmentId ?? 'fixture-client-access',
        }),
      },
    };
    const state = {
      ...administration(),
      members: [
        {
          workspaceMembershipId: ownerMembershipId,
          displayName: 'Workspace Owner',
          email: 'owner@example.test',
        },
      ],
    };
    const grantedState = {
      ...state,
      assignments: [
        {
          id: 'assignment-1',
          workspaceMembershipId: ownerMembershipId,
          companyId,
          bundle: 'Company Director Client Access',
          permissionSetVersion: 'v2',
          active: true,
        },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify(state), { status: 200 }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              id: 'assignment-1',
              workspaceMembershipId: ownerMembershipId,
              companyId,
              bundle: 'Company Director Client Access',
              active: true,
            }),
            { status: 201 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify(revalidatedActor), { status: 200 }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify(grantedState), { status: 200 }),
        ),
    );
    const acceptActor = vi.fn(async () => undefined);
    const clientAuthorityChanged = vi.fn(async () => undefined);

    render(
      <ClarityTeamAccess
        actor={selfActor}
        identity={deterministicBrowserIdentity()}
        onActorRevalidated={acceptActor}
        onClientAuthorityChanged={clientAuthorityChanged}
      />,
    );
    await openMemberRights('Workspace Owner', 'PRISMA-PRIM');
    const right = rightSwitch('director-client');
    changeRight(right, 'grant');

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
    expect(fetch).toHaveBeenNthCalledWith(
      3,
      '/api/access/current-actor',
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-company-context-id': companyId,
        }),
      }),
    );
    expect(acceptActor).toHaveBeenCalledWith(revalidatedActor);
    expect(clientAuthorityChanged).toHaveBeenCalledOnce();
  });

  it('notifies Client authority changes for a self assignment outside the active Company', async () => {
    const otherCompanyId = '11111111-1111-4111-8111-111111111111';
    const selfActor: ActorContext = {
      ...ownerActor,
      activeCompany: {
        id: companyId,
        displayName: 'Active Company B',

        grants: companyGrants({
          bundle: 'company_director_client_access',
          version: 'v2',
          assignmentId: 'fixture-client-access',
        }),
      },
    };
    const state = {
      members: [
        {
          workspaceMembershipId: ownerMembershipId,
          displayName: 'Workspace Owner',
          email: 'owner@example.test',
        },
      ],
      companies: [
        { id: otherCompanyId, displayName: 'Candidate Company A' },
        { id: companyId, displayName: 'Active Company B' },
      ],
      assignments: [],
    };
    const grantedState = {
      ...state,
      assignments: [
        {
          id: 'assignment-other-company',
          workspaceMembershipId: ownerMembershipId,
          companyId: otherCompanyId,
          bundle: 'Company Director Client Access',
          permissionSetVersion: 'v2',
          active: true,
        },
      ],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(state), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(grantedState.assignments[0]), {
          status: 201,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(grantedState), { status: 200 }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const clientAuthorityChanged = vi.fn(async () => undefined);

    render(
      <ClarityTeamAccess
        actor={selfActor}
        identity={deterministicBrowserIdentity()}
        onClientAuthorityChanged={clientAuthorityChanged}
      />,
    );
    await openMemberRights('Workspace Owner', 'Candidate Company A');
    const right = rightSwitch('director-client');
    changeRight(right, 'grant');

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(
      fetchMock.mock.calls.some(([path]) =>
        String(path).endsWith('/access/current-actor'),
      ),
    ).toBe(false);
    expect(clientAuthorityChanged).toHaveBeenCalledOnce();
  });

  it('rejects the active Company after self-revocation removes its context access', async () => {
    const selfActor: ActorContext = {
      ...ownerActor,
      workspacePermissions: ['company.assignment.manage'],
      activeCompany: {
        id: companyId,
        displayName: 'PRISMA-PRIM',

        grants: companyGrants({
          bundle: 'company_director_client_access',
          version: 'v1',
          assignmentId: 'fixture-client-access',
        }),
      },
    };
    const state = {
      members: [
        {
          workspaceMembershipId: ownerMembershipId,
          displayName: 'Workspace Owner',
          email: 'owner@example.test',
        },
      ],
      companies: [{ id: companyId, displayName: 'PRISMA-PRIM' }],
      assignments: [
        {
          id: 'assignment-1',
          workspaceMembershipId: ownerMembershipId,
          companyId,
          bundle: 'Company Director Client Access',
          permissionSetVersion: 'v2',
          active: true,
        },
      ],
    };
    const revokedState = { ...state, assignments: [] };
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify(state), { status: 200 }),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ ...state.assignments[0], active: false }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(new Response(null, { status: 403 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify(revokedState), { status: 200 }),
        ),
    );
    const rejectCompanyContext = vi.fn(async () => undefined);
    const acceptActor = vi.fn(async () => undefined);
    const refreshActivity = vi.fn(async () => undefined);

    render(
      <ClarityTeamAccess
        actor={selfActor}
        identity={deterministicBrowserIdentity()}
        onCompanyContextRejected={rejectCompanyContext}
        onActorRevalidated={acceptActor}
        onActivityRecorded={refreshActivity}
      />,
    );
    await openMemberRights('Workspace Owner', 'PRISMA-PRIM');
    const right = rightSwitch('director-client');
    changeRight(right, 'revoke');

    await screen.findByText('Access revoked. Server state refreshed.');
    expect(rejectCompanyContext).toHaveBeenCalledWith(companyId);
    expect(acceptActor).not.toHaveBeenCalled();
    expect(refreshActivity).not.toHaveBeenCalled();
  });

  it.each([
    'HTTP error',
    'incomplete Actor',
    'invalid permission',
    'unsupported version',
    'administration reload error',
  ])(
    'retries self-assignment after %s with the same command key',
    async (failure) => {
      const selfActor: ActorContext = {
        ...ownerActor,
        activeCompany: {
          id: companyId,
          displayName: 'PRISMA-PRIM',

          grants: withoutCompanyGrants(
            undefined,
            'company_director_client_access',
          ),
        },
      };
      const revalidatedActor: ActorContext = {
        ...selfActor,
        activeCompany: {
          id: companyId,
          displayName: 'PRISMA-PRIM',

          grants: companyGrants({
            bundle: 'company_director_client_access',
            version: 'v1',
            assignmentId: 'fixture-client-access',
          }),
        },
      };
      const state = {
        members: [
          {
            workspaceMembershipId: ownerMembershipId,
            displayName: 'Workspace Owner',
            email: 'owner@example.test',
          },
        ],
        companies: [{ id: companyId, displayName: 'PRISMA-PRIM' }],
        assignments: [],
      };
      const grantedState = {
        ...state,
        assignments: [
          {
            id: 'assignment-1',
            workspaceMembershipId: ownerMembershipId,
            companyId,
            bundle: 'Company Director Client Access',
            permissionSetVersion: 'v2',
            active: true,
          },
        ],
      };
      const assignment = {
        id: 'assignment-1',
        workspaceMembershipId: ownerMembershipId,
        companyId,
        bundle: 'Company Director Client Access',
        active: true,
      };
      const replies = [
        Response.json(state),
        Response.json(assignment, { status: 201 }),
        failure === 'HTTP error' || failure === 'administration reload error'
          ? new Response(null, { status: 500 })
          : Response.json(
              failure === 'incomplete Actor'
                ? { internalUserId: selfActor.internalUserId }
                : {
                    ...selfActor,
                    activeCompany: {
                      ...selfActor.activeCompany,
                      grants: [
                        {
                          bundle: 'company_director_client_access',
                          assignmentId: 'fixture-client-access',
                          permissionSetVersion:
                            failure === 'unsupported version' ? 'v99' : 'v1',
                          permissions:
                            failure === 'invalid permission'
                              ? ['client.read', 'client.escalate']
                              : [
                                  'client.read',
                                  'client.create',
                                  'client.update',
                                ],
                        },
                      ],
                    },
                  },
            ),
        ...(failure === 'administration reload error'
          ? [new Response(null, { status: 500 }), Response.json(grantedState)]
          : [Response.json(grantedState)]),
        Response.json(assignment, { status: 201 }),
        Response.json(revalidatedActor),
        Response.json(grantedState),
      ];
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => {
          const response = replies.shift();
          if (!response) throw new Error('Unexpected request');
          return response;
        }),
      );
      const acceptActor = vi.fn(async () => undefined);

      render(
        <ClarityTeamAccess
          actor={selfActor}
          identity={deterministicBrowserIdentity()}
          onActorRevalidated={acceptActor}
        />,
      );
      await openMemberRights('Workspace Owner', 'PRISMA-PRIM');
      const right = rightSwitch('director-client');
      changeRight(right, 'grant');

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'The access state could not be loaded or changed.',
      );
      expect(acceptActor).not.toHaveBeenCalled();
      expect(
        screen.queryByText('Access granted. Server state refreshed.'),
      ).not.toBeInTheDocument();
      if (failure === 'administration reload error') {
        fireEvent.click(
          screen.getByRole('button', { name: 'Retry access state' }),
        );
      }
      await screen.findByRole('dialog');
      expectRight(rightSwitch('director-client'), 'v2');
      retryGrant('Company Director Client Access');
      await screen.findByText('Access granted. Server state refreshed.');

      const commands = vi
        .mocked(fetch)
        .mock.calls.filter(([, options]) => options?.method === 'POST');
      expect(commands).toHaveLength(2);
      const firstKey = new Headers(commands[0]?.[1]?.headers).get(
        'idempotency-key',
      );
      const retryKey = new Headers(commands[1]?.[1]?.headers).get(
        'idempotency-key',
      );
      expect(firstKey).toBeTruthy();
      expect(retryKey).toBe(firstKey);
      expect(commands[1]?.[0]).toBe(commands[0]?.[0]);
      expect(commands[1]?.[1]?.body).toBe(commands[0]?.[1]?.body);
      expect(acceptActor).toHaveBeenCalledWith(revalidatedActor);
    },
  );

  it('rejects the session when the administration read is unauthorized', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ message: 'Unauthorized', statusCode: 401 }),
            { status: 401 },
          ),
        ),
    );
    const rejectSession = vi.fn(async () => undefined);
    const identity = { ...deterministicBrowserIdentity(), rejectSession };

    render(<ClarityTeamAccess actor={ownerActor} identity={identity} />);

    await waitFor(() => expect(rejectSession).toHaveBeenCalledOnce());
  });

  it('does not send a credential-delayed mutation after unmount', async () => {
    const mutationToken = deferred<string | null>();
    const getToken = vi
      .fn()
      .mockResolvedValueOnce('administration-token')
      .mockImplementationOnce(() => mutationToken.promise);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify(administration()), { status: 200 }),
        ),
    );
    const identity = {
      ...deterministicBrowserIdentity(),
      getToken,
    };
    const { unmount } = render(
      <ClarityTeamAccess actor={ownerActor} identity={identity} />,
    );
    await openMemberRights('Ada Member', 'PRISMA-PRIM');
    const right = rightSwitch('company-context');
    changeRight(right, 'grant');
    await waitFor(() => expect(getToken).toHaveBeenCalledTimes(2));

    unmount();
    await act(async () => {
      mutationToken.resolve('mutation-token');
      await mutationToken.promise;
      await Promise.resolve();
    });

    expect(fetch).toHaveBeenCalledOnce();
  });

  it('does not publish a stale administration read after identity replacement', async () => {
    const firstResponse = deferred<Response>();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockImplementationOnce(() => firstResponse.promise)
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              members: [
                {
                  workspaceMembershipId: memberId,
                  displayName: 'New Session Member',
                  email: 'new@example.test',
                },
              ],
              companies: [{ id: companyId, displayName: 'New Company' }],
              assignments: [],
            }),
            { status: 200 },
          ),
        ),
    );
    const firstIdentity = deterministicBrowserIdentity({
      'x-test-identity': 'first',
    });
    const secondIdentity = deterministicBrowserIdentity({
      'x-test-identity': 'second',
    });
    const { rerender } = render(
      <ClarityTeamAccess actor={ownerActor} identity={firstIdentity} />,
    );

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    rerender(
      <ClarityTeamAccess actor={ownerActor} identity={secondIdentity} />,
    );
    expect(
      await screen.findByRole('button', { name: 'New Session Member' }),
    ).toBeEnabled();
    expect(screen.getByText('new@example.test')).toBeVisible();

    await act(async () => {
      firstResponse.resolve(
        new Response(
          JSON.stringify({
            members: [
              {
                workspaceMembershipId: memberId,
                displayName: 'Stale Member',
                email: 'stale@example.test',
              },
            ],
            companies: [{ id: companyId, displayName: 'Stale Company' }],
            assignments: [],
          }),
          { status: 200 },
        ),
      );
      await firstResponse.promise;
    });

    expect(
      screen.queryByRole('button', { name: 'Stale Member' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('stale@example.test')).toBeNull();
  });
});

function suspensionProps() {
  return {
    actor: ownerActor,
    identity: deterministicBrowserIdentity(),
    members: [
      {
        workspaceMembershipId: memberId,
        label: 'Ada Member — ada@example.test',
      },
    ],
    disabled: false,
    reloadAdministration: vi.fn(async () => true),
    onPendingChange: vi.fn(),
    onActivityRecorded: vi.fn(),
    onWorkspaceAccessRejected: vi.fn(),
  };
}

async function openSuspension(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }));
  fireEvent.click(screen.getByRole('tab', { name: 'Workspace access' }));
}

function retryGrant(label: string) {
  const control = screen.getByRole('switch', { name: label });
  expect(control).toHaveAttribute('aria-disabled', 'true');
  const retry = screen.getByRole('button', {
    name: `Retry: Grant access — ${label}`,
  });
  expect(retry).toBeEnabled();
  fireEvent.click(retry);
}

const ownerActor: ActorContext = {
  internalUserId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  workspaceMembershipId: ownerMembershipId,
  workspaceId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
  workspaceName: 'PRISMA Workspace',
  displayName: 'Workspace Owner',
  email: 'owner@example.test',
  active: true,
  workspacePermissions: [
    'company.manage',
    'company.assignment.manage',
    'client.manage',
  ],
};

function deferred<T>() {
  let resolve: (value: T) => void = () => {
    throw new Error('Deferred response was not initialized');
  };
  const promise = new Promise<T>((resolver) => {
    resolve = resolver;
  });
  return { promise, resolve };
}
