import {
  openMemberRights,
  rightSwitch,
  changeRight,
  expectRight,
} from './team-rights.test-fixture';
import { render, screen } from '../test/render-with-interface-locale';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deterministicBrowserIdentity } from '../access-composition';
import type { ActorContext } from '../access-types';
import { ClarityTeamAccess } from '../clarity/settings/ClarityTeamAccess';

const membershipId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const companyId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const actor: ActorContext = {
  internalUserId: 'owner',
  workspaceMembershipId: 'owner-member',
  workspaceId: 'workspace',
  workspaceName: 'Synthetic Workspace',
  displayName: 'Owner',
  email: 'owner@example.test',
  active: true,
  workspacePermissions: ['company.assignment.manage'],
};
function administration(active: boolean, version: unknown = 'v1') {
  return {
    members: [
      {
        workspaceMembershipId: membershipId,
        displayName: 'Synthetic approver',
        email: 'approver@example.test',
      },
    ],
    companies: [{ id: companyId, displayName: 'Synthetic Company' }],
    assignments: active
      ? [
          {
            id: 'assignment',
            workspaceMembershipId: membershipId,
            companyId,
            bundle: 'Company Offer Approver',
            permissionSetVersion: version,
            active: true,
          },
        ]
      : [],
  };
}
afterEach(() => vi.unstubAllGlobals());
describe('Company Offer Approver administration', () => {
  it('explicitly grants and revokes captured v2 with separate command keys', async () => {
    let active = false;
    const commands: Array<{ method: string; key: string | null }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, init?: RequestInit) => {
        if (path.endsWith('/administration'))
          return Response.json(administration(active, 'v2'));
        if (path.startsWith('/api/company-offer-approver-assignments')) {
          const method = init?.method ?? 'GET';
          commands.push({
            method,
            key: new Headers(init?.headers).get('idempotency-key'),
          });
          active = method === 'POST';
          return Response.json(
            {
              id: 'assignment',
              workspaceMembershipId: membershipId,
              companyId,
              bundle: 'Company Offer Approver',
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
        actor={actor}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('Synthetic approver', 'Synthetic Company');
    const right = rightSwitch('offer-approver');
    expect(
      screen.getByText(
        'New Company Offer Approver grants capture v2: Offer read, decisions and recorded simulated Client responses, including full approved-model Offers. Company context and Opportunity read remain separately authorized. It grants no preparation, Client, Pricing, economic-source or model-configuration access. Existing v1 grants retain their captured rights; revoke and grant again to enable the full-model journey.',
      ),
    ).toBeInTheDocument();
    changeRight(right, 'grant');
    await screen.findByText('Access granted. Server state refreshed.');
    expectRight(right, 'v2');
    changeRight(right, 'revoke');
    await screen.findByText('Access revoked. Server state refreshed.');
    expectRight(right, false);
    expect(commands.map((command) => command.method)).toEqual([
      'POST',
      'DELETE',
    ]);
    expect(commands[0]?.key).toBeTruthy();
    expect(commands[0]?.key).not.toBe(commands[1]?.key);
  });
  it.each([null, 'v99', 'unknown'])(
    'fails closed for captured version %s',
    async (version) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json(administration(true, version))),
      );
      render(
        <ClarityTeamAccess
          actor={actor}
          identity={deterministicBrowserIdentity()}
        />,
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'The access state could not be loaded or changed.',
      );
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
    },
  );
});
