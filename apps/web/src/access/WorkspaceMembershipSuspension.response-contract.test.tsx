import { afterEach, expect, it, vi } from 'vitest';
import { deterministicBrowserIdentity } from '../access-composition';
import type { ActorContext } from '../access-types';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useMembershipSuspension } from './use-membership-suspension';

const actor: ActorContext = {
  internalUserId: 'user',
  workspaceMembershipId: 'own-membership',
  workspaceId: 'workspace',
  workspaceName: 'Workspace',
  displayName: 'Ada',
  email: 'ada@example.test',
  active: true,
  workspacePermissions: ['company.assignment.manage'],
};
const memberId = 'other-membership';

afterEach(() => vi.unstubAllGlobals());

function mount(selectedId = memberId) {
  const props = {
    actor,
    identity: deterministicBrowserIdentity(),
    members: [{ workspaceMembershipId: selectedId, label: 'Bogdan' }],
    disabled: false,
    reloadAdministration: vi.fn(async () => true),
    onPendingChange: vi.fn(),
    onActivityRecorded: vi.fn(),
    onWorkspaceAccessRejected: vi.fn(),
  };
  const view = renderHook(useMembershipSuspension, { initialProps: props });
  function confirm() {
    act(() => view.result.current.review(selectedId));
    act(() => {
      void view.result.current.submit();
    });
  }
  return { ...view, props, confirm };
}

it.each([
  { status: 200, outcome: 'ready', recorded: 1 },
  { status: 403, outcome: 'error', recorded: 0 },
])(
  'keeps the suspension outcome after HTTP $status when canonical reload removes its target before returning',
  async ({ status, outcome, recorded }) => {
    let complete: ((value: boolean) => void) | undefined;
    const reload = new Promise<boolean>((resolve) => {
      complete = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          status === 200
            ? { workspaceMembershipId: memberId, status: 'inactive' }
            : { message: 'Forbidden' },
          { status },
        ),
      ),
    );
    const view = mount();
    view.props.reloadAdministration.mockReturnValueOnce(reload);
    view.confirm();
    await waitFor(() =>
      expect(view.props.reloadAdministration).toHaveBeenCalledOnce(),
    );
    view.rerender({ ...view.props, members: [] });
    await act(async () => {
      if (!complete) throw new Error('Canonical reload was not initialized.');
      complete(true);
    });
    expect(view.result.current.state.status).toBe(outcome);
    expect(view.props.onActivityRecorded).toHaveBeenCalledTimes(recorded);
    expect(view.props.onPendingChange).toHaveBeenLastCalledWith(false);
  },
);

it('does not confirm an unreadable suspension acknowledgement even after a successful canonical reload', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({})),
  );
  const view = mount();
  const { props } = view;
  view.confirm();
  await waitFor(() => expect(view.result.current.state.status).toBe('error'));
  expect(props.onActivityRecorded).not.toHaveBeenCalled();
  expect(props.onWorkspaceAccessRejected).not.toHaveBeenCalled();
  expect(props.reloadAdministration).toHaveBeenCalledOnce();
  expect(view.result.current.pending).toBe(false);
});

it.each([
  null,
  [],
  { workspaceMembershipId: memberId },
  { status: 'inactive' },
  { workspaceMembershipId: 'another-membership', status: 'inactive' },
  { workspaceMembershipId: memberId, status: 'active' },
])('rejects an unproved suspension acknowledgement %j', async (value) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(value)),
  );
  const view = mount();
  const { props } = view;
  view.confirm();
  await waitFor(() => expect(view.result.current.state.status).toBe('error'));
  expect(props.onActivityRecorded).not.toHaveBeenCalled();
  expect(props.reloadAdministration).toHaveBeenCalledOnce();
});

it('retains the command after malformed success and confirms an additive acknowledgement on an exact retry', async () => {
  const fetcher = vi
    .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(
      Response.json({
        workspaceMembershipId: memberId.toUpperCase(),
        status: 'inactive',
        future: true,
      }),
    );
  vi.stubGlobal('fetch', fetcher);
  const view = mount();
  const { props } = view;
  view.confirm();
  await waitFor(() => expect(view.result.current.state.status).toBe('error'));
  view.confirm();
  await waitFor(() => expect(view.result.current.state.status).toBe('ready'));
  const first = fetcher.mock.calls[0]?.[1];
  const second = fetcher.mock.calls[1]?.[1];
  const key = new Headers(first?.headers).get('idempotency-key');
  expect(key).toBeTruthy();
  expect(new Headers(second?.headers).get('idempotency-key')).toBe(key);
  expect(first?.body).toBe(JSON.stringify({ workspaceMembershipId: memberId }));
  expect(second?.body).toBe(first?.body);
  expect(props.onActivityRecorded).toHaveBeenCalledOnce();
  expect(props.reloadAdministration).toHaveBeenCalledTimes(2);
  expect(props.onPendingChange).toHaveBeenLastCalledWith(false);
});

it.each([false, true])(
  'requires a proved own-Membership suspension before leaving the Workspace (valid: %s)',
  async (valid) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          valid
            ? {
                workspaceMembershipId: actor.workspaceMembershipId,
                status: 'inactive',
              }
            : {
                workspaceMembershipId: actor.workspaceMembershipId,
                status: 'unknown',
              },
        ),
      ),
    );
    const view = mount(actor.workspaceMembershipId);
    const { props } = view;
    view.confirm();
    if (valid) {
      await waitFor(() =>
        expect(props.onWorkspaceAccessRejected).toHaveBeenCalledOnce(),
      );
      expect(props.reloadAdministration).not.toHaveBeenCalled();
    } else {
      await waitFor(() =>
        expect(view.result.current.state.status).toBe('error'),
      );
      expect(props.onWorkspaceAccessRejected).not.toHaveBeenCalled();
    }
    expect(props.onActivityRecorded).not.toHaveBeenCalled();
  },
);

it('rejects lost authentication without reading the success payload', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({}, { status: 401 })),
  );
  const view = mount();
  const { props, rerender } = view;
  const identity = {
    ...props.identity,
    rejectSession: vi.fn(async () => undefined),
  };
  rerender({ ...props, identity });
  view.confirm();
  await waitFor(() => expect(identity.rejectSession).toHaveBeenCalledOnce());
  expect(props.reloadAdministration).not.toHaveBeenCalled();
  expect(props.onActivityRecorded).not.toHaveBeenCalled();
});

it('ignores a late unauthorized acknowledgement after identity replacement', async () => {
  let resolve: (value: Response) => void = () => {
    throw new Error('Uninitialized response');
  };
  const response = new Promise<Response>((settle) => {
    resolve = settle;
  });
  const fetcher = vi.fn<
    (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  >(async () => response);
  vi.stubGlobal('fetch', fetcher);
  const view = mount();
  const { props, rerender } = view;
  const rejectSession = vi.spyOn(props.identity, 'rejectSession');
  view.confirm();
  await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
  const signal = fetcher.mock.calls[0]?.[1]?.signal;
  rerender({ ...props, identity: deterministicBrowserIdentity() });
  expect(signal?.aborted).toBe(true);
  await act(async () => {
    resolve(Response.json({}, { status: 401 }));
    await response;
  });
  expect(rejectSession).not.toHaveBeenCalled();
  expect(props.onActivityRecorded).not.toHaveBeenCalled();
  expect(props.reloadAdministration).not.toHaveBeenCalled();
});
