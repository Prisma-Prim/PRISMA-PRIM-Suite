import { afterEach, expect, it, vi } from 'vitest';
import { deterministicBrowserIdentity } from '../../access-composition';
import type { ActorContext } from '../../access-types';
import { act, render, waitFor } from '../../test/render-with-interface-locale';
import { ClarityProcedureDeadlines } from './ClarityProcedureDeadlines';

// A fictional administrator whose deadline read the server refuses.
const actor: ActorContext = {
  internalUserId: '00000000-0000-4000-8000-000000002547',
  workspaceMembershipId: '00000000-0000-4000-8000-000000003547',
  workspaceId: '00000000-0000-4000-8000-000000004547',
  workspaceName: 'Fictional Workspace',
  displayName: 'Ana Fictiv',
  email: 'ana@example.test',
  active: true,
  workspacePermissions: ['company.assignment.manage'],
  activeCompany: {
    id: '00000000-0000-4000-8000-000000001547',
    displayName: 'Fictional Consulting',
    grants: [],
  },
};

afterEach(() => vi.unstubAllGlobals());

it('forwards no late revalidated Actor once a newer Actor was observed during the recovery', async () => {
  let release: (response: Response) => void = () => undefined;
  const revalidation = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const fetch = vi.fn(async (input: RequestInfo | URL) =>
    new URL(input.toString(), window.location.origin).pathname ===
    '/api/certification-procedure-deadlines'
      ? new Response(null, { status: 403 })
      : revalidation,
  );
  vi.stubGlobal('fetch', fetch);
  const onActorRevalidated = vi.fn();
  const props = {
    identity: deterministicBrowserIdentity(),
    onActorRevalidated,
    onCompanyContextRejected: vi.fn(),
    onWorkspaceAccessRejected: vi.fn(),
  };
  const view = render(<ClarityProcedureDeadlines actor={actor} {...props} />);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  // Another screen accepts a newer Actor with the same authority meanwhile.
  view.rerender(
    <ClarityProcedureDeadlines
      actor={{ ...actor, displayName: 'Ana Fictiv (nou)' }}
      {...props}
    />,
  );
  await act(async () => {
    release(Response.json(actor));
    await revalidation;
  });
  expect(onActorRevalidated).not.toHaveBeenCalled();
});
