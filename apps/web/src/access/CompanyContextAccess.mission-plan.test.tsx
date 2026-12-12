import {
  openMemberRights,
  rightSwitch,
  changeRight,
} from './team-rights.test-fixture';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deterministicBrowserIdentity } from '../access-composition';
import type { ActorContext } from '../access-types';
import { InterfaceLocaleProvider } from '../localization/interface-locale';
import { ClarityTeamAccess } from '../clarity/settings/ClarityTeamAccess';
import { companyAccessAdministrationResponse } from './company-access-administration-response';
const memberId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const companyId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const owner: ActorContext = {
  internalUserId: 'owner',
  workspaceMembershipId: 'owner-membership',
  workspaceId: 'workspace',
  workspaceName: 'Synthetic Workspace',
  displayName: 'Owner',
  email: 'owner@example.test',
  active: true,
  workspacePermissions: ['company.assignment.manage'],
};
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});
describe('Independent mission-plan opt-in administration', () => {
  it('grants and revokes Configuration and User independently through existing administration', async () => {
    const grants = new Set<string>();
    const commands: { path: string; method: string; key: string | null }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, options?: RequestInit) => {
        if (path === '/api/company-context-assignments/administration')
          return Response.json({
            members: [
              {
                workspaceMembershipId: memberId,
                displayName: 'Synthetic member',
                email: 'member@example.test',
              },
            ],
            companies: [{ id: companyId, displayName: 'Synthetic Company' }],
            assignments: [...grants].map((bundle) => ({
              id: `grant-${bundle}`,
              workspaceMembershipId: memberId,
              companyId,
              bundle,
              permissionSetVersion: 'v1',
              active: true,
            })),
          });
        const editor = path.includes('mission-plan-configuration');
        const bundle = editor
          ? 'Company Mission Plan Configuration'
          : 'Company Mission Plan User';
        commands.push({
          path,
          method: options?.method ?? 'GET',
          key: new Headers(options?.headers).get('idempotency-key'),
        });
        if (options?.method === 'POST') grants.add(bundle);
        else grants.delete(bundle);
        return Response.json({
          id: 'grant',
          workspaceMembershipId: memberId,
          companyId,
          bundle,
          permissionSetVersion: 'v1',
          active: options?.method === 'POST',
        });
      }),
    );
    window.localStorage.setItem('prisma-prim.interface-locale', 'en');
    render(
      <InterfaceLocaleProvider>
        <ClarityTeamAccess
          actor={owner}
          identity={deterministicBrowserIdentity()}
        />
      </InterfaceLocaleProvider>,
    );
    await openMemberRights('Synthetic member', 'Synthetic Company');
    for (const bundle of ['mission-plan-configuration', 'mission-plan-user']) {
      const right = rightSwitch(bundle);
      changeRight(right, 'grant');
      await screen.findByText('Access granted. Server state refreshed.');
    }
    expect(grants.size).toBe(2);
    const right = rightSwitch('mission-plan-configuration');
    changeRight(right, 'revoke');
    await screen.findByText('Access revoked. Server state refreshed.');
    expect(grants).toEqual(new Set(['Company Mission Plan User']));
    expect(commands.map((item) => item.method)).toEqual([
      'POST',
      'POST',
      'DELETE',
    ]);
    expect(commands.every((item) => !!item.key)).toBe(true);
    expect(commands[2]?.path).toBe(
      `/api/company-mission-plan-configuration-assignments/${memberId}/${companyId}`,
    );
  });
  it('fails closed when administration reports an unknown captured version', () => {
    expect(() =>
      companyAccessAdministrationResponse({
        members: [],
        companies: [],
        assignments: [
          {
            id: 'grant',
            workspaceMembershipId: memberId,
            companyId,
            bundle: 'Company Mission Plan Configuration',
            permissionSetVersion: 'v2',
            active: true,
          },
        ],
      }),
    ).toThrow('Unknown captured');
  });
});
