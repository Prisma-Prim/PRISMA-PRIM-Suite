import {
  openMemberRights,
  rightSwitch,
  changeRight,
  expectRight,
} from './team-rights.test-fixture';
import { render, screen } from '../test/render-with-interface-locale';
import { afterEach, expect, it, vi } from 'vitest';
import { deterministicBrowserIdentity } from '../access-composition';
import type { ActorContext } from '../access-types';
import { ClarityTeamAccess } from '../clarity/settings/ClarityTeamAccess';

const companyId = 'company';
const memberId = 'member';
const owner: ActorContext = {
  internalUserId: 'owner',
  workspaceMembershipId: 'owner-member',
  workspaceId: 'workspace',
  workspaceName: 'Workspace DEMO',
  displayName: 'Owner DEMO',
  email: 'owner@example.test',
  active: true,
  workspacePermissions: ['company.assignment.manage'],
};
afterEach(() => vi.unstubAllGlobals());
it.each([
  {
    role: 'working-evidence-case-reader',
    route: 'working-evidence-case-reader',
    value: 'working-evidence-case-reader',
    label: 'Company Working Evidence Case Reader',
    option: 'Company Working Evidence Case Reader',
  },
  {
    role: 'working-evidence-case-recorder',
    route: 'working-evidence-case-recorder',
    value: 'working-evidence-case-recorder',
    label: 'Company Working Evidence Case Recorder',
    option: 'Company Working Evidence Case Recorder',
  },
  {
    role: 'received-audit-source-access',
    route: 'received-audit-source-access',
    value: 'received-audit-source-access',
    label: 'Company Received Audit Source Access',
    option: 'Company Received Audit Source Access',
  },
  {
    role: 'Contract signature declarer',
    route: 'contract-signature-declarer',
    value: 'contract-signature-declarer',
    label: 'Company Contract Signature Declarer',
    option: 'Company Contract Signature Declarer',
  },
  {
    role: 'received Addendum family',
    route: 'received-addendum-access',
    value: 'received-addendum-access',
    label: 'Company Received Addendum Access',
    option: 'Company Received Addendum Access',
  },
  {
    role: 'received Contract family',
    route: 'received-contract-access',
    value: 'received-contract-access',
    label: 'Company Received Contract Access',
    option: 'Company Received Contract Access',
  },
  {
    role: 'Task result recorder',
    route: 'task-result-recorder',
    value: 'task-result-recorder',
    label: 'Company Task Result Recorder',
    option: 'Company Task Result Recorder',
  },
  {
    role: 'reader',
    route: 'document-content-reader',
    value: 'document-content-reader',
    label: 'Company Document Content Reader',
    option: 'Company confidential PDF reader',
  },
  {
    role: 'uploader',
    route: 'document-content-uploader',
    value: 'document-content-uploader',
    label: 'Company Document Content Uploader',
    option: 'Company confidential PDF uploader',
  },
  {
    role: 'mission family',
    route: 'mission-deliverable-access',
    value: 'mission-deliverable-access',
    label: 'Company Mission Deliverable Access',
    option: 'Company Mission Deliverable Access',
  },
])(
  'grants and revokes the independent captured-v1 PDF $role bundle through administration',
  async ({ route, value, label, option }) => {
    let active = false;
    const commands: Array<{
      path: string;
      method: string;
      key: string | null;
    }> = [];
    const assignment = () => ({
      id: 'assignment',
      companyId,
      workspaceMembershipId: memberId,
      active,
      bundle: label,
      permissionSetVersion: 'v1',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, request?: RequestInit) => {
        const path = String(input);
        const method = request?.method ?? 'GET';
        if (path === '/api/company-context-assignments/administration')
          return Response.json({
            members: [
              {
                workspaceMembershipId: memberId,
                displayName: 'PDF Member DEMO',
                email: 'member@example.test',
              },
            ],
            companies: [{ id: companyId, displayName: 'Company DEMO' }],
            assignments: active ? [assignment()] : [],
          });
        if (path.startsWith(`/api/company-${route}-assignments`)) {
          active = method === 'POST';
          commands.push({
            path,
            method,
            key: new Headers(request?.headers).get('idempotency-key'),
          });
          return Response.json(assignment(), { status: active ? 201 : 200 });
        }
        throw new Error(`Unexpected request: ${path}`);
      }),
    );
    render(
      <ClarityTeamAccess
        actor={owner}
        identity={deterministicBrowserIdentity()}
      />,
    );
    await openMemberRights('PDF Member DEMO', 'Company DEMO');
    const right = rightSwitch(value);
    expect(right).toHaveAccessibleName(option);
    changeRight(right, 'grant');
    await screen.findByText('Access granted. Server state refreshed.');
    expectRight(right, 'v1');
    changeRight(right, 'revoke');
    await screen.findByText('Access revoked. Server state refreshed.');
    expectRight(right, false);
    expect(commands).toEqual([
      {
        path: `/api/company-${route}-assignments`,
        method: 'POST',
        key: expect.any(String),
      },
      {
        path: `/api/company-${route}-assignments/${memberId}/${companyId}`,
        method: 'DELETE',
        key: expect.any(String),
      },
    ]);
    expect(commands[0]?.key).not.toBe(commands[1]?.key);
  },
);
it.each([
  'Company Working Evidence Case Reader',
  'Company Working Evidence Case Recorder',
  'Company Received Audit Source Access',
  'Company Task Result Recorder',
  'Company Document Content Reader',
  'Company Document Content Uploader',
  'Company Mission Deliverable Access',
  'Company Contract Signature Declarer',
  'Company Received Contract Access',
])('fails closed on unknown captured version for %s', async (bundle) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        members: [],
        companies: [],
        assignments: [
          {
            id: 'assignment',
            companyId,
            workspaceMembershipId: memberId,
            bundle,
            permissionSetVersion: 'v2',
            active: true,
          },
        ],
      }),
    ),
  );
  render(
    <ClarityTeamAccess
      actor={owner}
      identity={deterministicBrowserIdentity()}
    />,
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The access state could not be loaded or changed.',
  );
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});
