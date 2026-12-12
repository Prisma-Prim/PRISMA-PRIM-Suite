import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { deterministicBrowserIdentity } from '../access-composition';
import type { ActorContext } from '../access-types';
import { InterfaceLocaleProvider } from '../localization/interface-locale';
import { ClarityLocaleSelect } from '../clarity/entry/ClarityLocaleSelect';
import { ClarityTeamAccess } from '../clarity/settings/ClarityTeamAccess';
import { useMembershipSuspension } from './use-membership-suspension';
import { assignmentLocaleCases } from './company-assignment-localization.test-fixtures';

const actor: ActorContext = {
  internalUserId: '00000000-0000-4000-8000-000000000001',
  workspaceMembershipId: '00000000-0000-4000-8000-000000000002',
  workspaceId: '00000000-0000-4000-8000-000000000003',
  workspaceName: 'Atelier {origine} / Пространство',
  displayName: 'Ana',
  email: 'ana@example.test',
  active: true,
  workspacePermissions: ['company.assignment.manage'],
};
const memberId = '11111111-1111-4111-8111-111111111111';
const memberLabel = 'Ana {originală} / Борис {имя} — ana@example.test';
const memberName = 'Ana {originală} / Борис {имя}';

function suspensionProps() {
  return {
    actor,
    identity: deterministicBrowserIdentity(),
    onActivityRecorded: vi.fn(),
    onWorkspaceAccessRejected: vi.fn(),
  };
}

function stubTeam(
  command: (url: string, init?: RequestInit) => Promise<Response>,
  target: string | null = memberId,
) {
  const administration = vi.fn(() =>
    Response.json({
      members:
        target === null
          ? []
          : [
              {
                workspaceMembershipId: target,
                displayName: memberName,
                email: 'ana@example.test',
              },
            ],
      companies: [{ id: 'company', displayName: 'Company' }],
      assignments: [],
    }),
  );
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (
      url === '/api/company-context-assignments/administration' &&
      !init?.method
    )
      return administration();
    return command(url, init);
  });
  return administration;
}

async function openSuspension() {
  const member = await screen.findByRole('button', { name: memberName });
  fireEvent.click(member);
  fireEvent.click(
    screen.getByRole('tab', { name: 'Acces la spațiul de lucru' }),
  );
  return member;
}

afterEach(() => vi.unstubAllGlobals());

it('starts the real member suspension review in Romanian without a saved locale', async () => {
  const fetch = vi.fn();
  const administration = stubTeam(fetch);
  render(tree(suspensionProps()));
  await openSuspension();
  fireEvent.click(
    screen.getByRole('button', { name: 'Examinează suspendarea' }),
  );
  expect(
    screen.getByRole('alertdialog', {
      name: 'Confirmă suspendarea accesului la spațiul de lucru',
    }),
  ).toHaveTextContent(memberLabel);
  expect(fetch).not.toHaveBeenCalled();
  expect(administration).toHaveBeenCalledOnce();
});

const localeCases = [
  {
    option: 'Română',
    title: 'Acces la spațiul de lucru',
    description:
      'Suspendă accesul unui membru activ fără a șterge identitatea, atribuirile sau istoricul.',
    review: 'Examinează suspendarea',
    region: 'Confirmă suspendarea accesului la spațiul de lucru',
    warning:
      'Accesul la aplicație va fi oprit. Identitatea, atribuirile și istoricul vor fi păstrate. Sesiunile existente ale furnizorului de identitate vor fi, de asemenea, revocate în întreaga aplicație.',
    selected: 'Membru selectat',
    cancel: 'Anulează',
    confirm: 'Suspendă accesul',
    pending: 'Se suspendă accesul la spațiul de lucru…',
    success: 'Membrul a fost suspendat. Starea serverului a fost actualizată.',
    error:
      'Suspendarea nu a putut fi finalizată. Starea serverului a fost actualizată.',
  },
  {
    option: 'Русский',
    title: 'Доступ к рабочему пространству',
    description:
      'Приостановите доступ действующего участника без удаления идентификационных данных, назначений или истории.',
    review: 'Проверить приостановку доступа',
    region: 'Подтвердить приостановку доступа к рабочему пространству',
    warning:
      'Доступ к приложению будет прекращён. Идентификационные данные, назначения и история будут сохранены. Существующие сеансы поставщика идентификации также будут отозваны во всём приложении.',
    selected: 'Выбранный участник',
    cancel: 'Отмена',
    confirm: 'Приостановить доступ',
    pending: 'Приостановка доступа к рабочему пространству…',
    success: 'Доступ участника приостановлен. Состояние сервера обновлено.',
    error:
      'Не удалось завершить приостановку доступа. Состояние сервера обновлено.',
  },
  {
    option: 'Français',
    title: 'Accès à l’espace de travail',
    description:
      'Suspendez l’accès d’un membre actif sans supprimer son identité, ses attributions ou son historique.',
    review: 'Examiner la suspension',
    region: 'Confirmer la suspension de l’accès à l’espace de travail',
    warning:
      'L’accès à l’application sera interrompu. L’identité, les attributions et l’historique seront conservés. Les sessions existantes du fournisseur d’identité seront également révoquées dans toute l’application.',
    selected: 'Membre sélectionné',
    cancel: 'Annuler',
    confirm: 'Suspendre l’accès',
    pending: 'Suspension de l’accès à l’espace de travail…',
    success: 'Membre suspendu. L’état du serveur a été actualisé.',
    error:
      'La suspension n’a pas pu être terminée. L’état du serveur a été actualisé.',
  },
  {
    option: 'English',
    title: 'Workspace access',
    description:
      'Suspend an active member without deleting their identity, assignments, or history.',
    review: 'Review suspension',
    region: 'Confirm Workspace access suspension',
    warning:
      'Their application access will stop. Their identity, assignments, and history will be preserved. Existing identity-provider sessions will also be revoked across this application.',
    selected: 'Selected member',
    cancel: 'Cancel',
    confirm: 'Suspend access',
    pending: 'Suspending Workspace access…',
    success: 'Member suspended. Server state refreshed.',
    error: 'The suspension could not be completed. Server state was refreshed.',
  },
] as const;

function switchLocale(option: string) {
  fireEvent.click(
    screen.getByRole('combobox', {
      name: /Limba interfeței|Язык интерфейса|Langue de l’interface|Interface language/u,
    }),
  );
  fireEvent.click(screen.getByRole('option', { name: option }));
}

function tree(props: ReturnType<typeof suspensionProps>) {
  return (
    <InterfaceLocaleProvider>
      <ClarityLocaleSelect />
      <ClarityTeamAccess {...props} />
    </InterfaceLocaleProvider>
  );
}

function deferredResponse() {
  let deliver: ((response: Response) => void) | undefined;
  const promise = new Promise<Response>((resolve) => {
    deliver = resolve;
  });
  return {
    promise,
    resolve(response: Response) {
      if (!deliver) throw new Error('Deferred response was not initialized');
      deliver(response);
    },
  };
}

it('preserves selection, open confirmation, cancellation and delayed success through all four locales without implicit work', async () => {
  const response = deferredResponse();
  const fetch = vi.fn().mockReturnValueOnce(response.promise);
  const administration = stubTeam(fetch);
  const props = suspensionProps();
  render(tree(props));
  const member = await openSuspension();
  for (const locale of localeCases) {
    switchLocale(locale.option);
    expect(
      screen.getByRole('tab', { name: locale.title, selected: true }),
    ).toBeVisible();
    expect(screen.getByText(locale.description)).toBeVisible();
    expect(screen.getByRole('button', { name: locale.review })).toBeEnabled();
  }
  fireEvent.click(screen.getByRole('button', { name: 'Review suspension' }));
  for (const locale of localeCases) {
    switchLocale(locale.option);
    const confirmation = screen.getByRole('alertdialog', {
      name: locale.region,
    });
    expect(confirmation).toHaveTextContent(
      `${locale.selected}: ${memberLabel}. ${locale.warning}`,
    );
    expect(
      within(confirmation).getByRole('button', { name: locale.cancel }),
    ).toBeEnabled();
    expect(
      within(confirmation).getByRole('button', { name: locale.confirm }),
    ).toBeEnabled();
    expect(fetch).not.toHaveBeenCalled();
    expect(administration).toHaveBeenCalledOnce();
    expect(member).toBeEnabled();
  }
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(screen.getByRole('dialog', { name: memberName })).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Review suspension' }));
  fireEvent.click(screen.getByRole('button', { name: 'Suspend access' }));
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  for (const locale of localeCases) {
    switchLocale(locale.option);
    expect(screen.getByRole('status')).toHaveTextContent(locale.pending);
    expect(member).toBeDisabled();
    expect(screen.getByRole('button', { name: locale.review })).toBeDisabled();
    expect(fetch).toHaveBeenCalledOnce();
    expect(administration).toHaveBeenCalledOnce();
  }
  administration.mockReturnValueOnce(
    Response.json({ members: [], companies: [], assignments: [] }),
  );
  await act(async () =>
    response.resolve(
      Response.json(
        { workspaceMembershipId: memberId, status: 'inactive' },
        { status: 201 },
      ),
    ),
  );
  await screen.findByText('Member suspended. Server state refreshed.');
  expect(fetch.mock.calls[0]?.[0]).toBe(
    '/api/workspace-membership-suspensions',
  );
  expect(fetch.mock.calls[0]?.[1]).toMatchObject({
    method: 'POST',
    credentials: 'include',
    body: JSON.stringify({ workspaceMembershipId: memberId }),
  });
  const headers = new Headers(fetch.mock.calls[0]?.[1]?.headers);
  expect([...headers.keys()].sort()).toEqual([
    'content-type',
    'idempotency-key',
  ]);
  expect(headers.get('content-type')).toBe('application/json');
  expect(headers.get('idempotency-key')).toMatch(/^[0-9a-f-]{36}$/u);
  expect(props.onActivityRecorded).toHaveBeenCalledOnce();
  expect(administration).toHaveBeenCalledTimes(2);
  expect(props.onWorkspaceAccessRejected).not.toHaveBeenCalled();
  for (const locale of localeCases) {
    switchLocale(locale.option);
    expect(screen.getByRole('status')).toHaveTextContent(locale.success);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: memberName })).toBeNull();
    expect(fetch).toHaveBeenCalledOnce();
    expect(administration).toHaveBeenCalledTimes(2);
  }
});

it('retains the existing explicit retry command across translated failure and re-review', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(
      Response.json(
        { workspaceMembershipId: memberId, status: 'inactive' },
        { status: 201 },
      ),
    );
  const administration = stubTeam(fetch);
  const props = suspensionProps();
  render(tree(props));
  await openSuspension();
  fireEvent.click(
    screen.getByRole('button', { name: 'Examinează suspendarea' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Suspendă accesul' }));
  await screen.findByRole('alert');
  for (const locale of localeCases) {
    switchLocale(locale.option);
    expect(screen.getByRole('alert')).toHaveTextContent(locale.error);
    expect(screen.getByRole('dialog', { name: memberName })).toBeVisible();
    expect(fetch).toHaveBeenCalledOnce();
    expect(administration).toHaveBeenCalledTimes(2);
    expect(props.onActivityRecorded).not.toHaveBeenCalled();
  }
  fireEvent.click(screen.getByRole('button', { name: 'Review suspension' }));
  switchLocale('Français');
  expect(
    screen.getByRole('alertdialog', {
      name: 'Confirmer la suspension de l’accès à l’espace de travail',
    }),
  ).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Suspendre l’accès' }));
  await screen.findByText(
    'Membre suspendu. L’état du serveur a été actualisé.',
  );
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1]?.[0]).toBe(fetch.mock.calls[0]?.[0]);
  expect(fetch.mock.calls[1]?.[1]?.body).toBe(fetch.mock.calls[0]?.[1]?.body);
  expect(
    new Headers(fetch.mock.calls[1]?.[1]?.headers).get('idempotency-key'),
  ).toBe(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('idempotency-key'));
  expect(administration).toHaveBeenCalledTimes(3);
  expect(props.onActivityRecorded).toHaveBeenCalledOnce();
  expect(screen.getByRole('button', { name: memberName })).toBeEnabled();
});

it('translates the empty team and disables suspension while a rights command is pending', async () => {
  const pending = deferredResponse();
  const command = vi.fn(() => pending.promise);
  const props = suspensionProps();
  const empty = stubTeam(command, null);
  const first = render(tree(props));
  await screen.findByText(assignmentLocaleCases[0].empty);
  for (const locale of assignmentLocaleCases) {
    switchLocale(locale.option);
    expect(screen.getByText(locale.empty)).toBeVisible();
    expect(screen.queryByRole('button', { name: memberName })).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
  }
  expect(empty).toHaveBeenCalledOnce();
  expect(command).not.toHaveBeenCalled();
  switchLocale('Română');
  first.unmount();
  const administration = stubTeam(command);
  render(tree(props));
  fireEvent.click(await screen.findByRole('button', { name: memberName }));
  const right = screen.getByRole('switch', {
    name: assignmentLocaleCases[0].director,
  });
  fireEvent.click(right);
  await waitFor(() => expect(command).toHaveBeenCalledOnce());
  fireEvent.click(
    screen.getByRole('tab', { name: 'Acces la spațiul de lucru' }),
  );
  for (const locale of localeCases) {
    switchLocale(locale.option);
    expect(screen.getByRole('button', { name: locale.review })).toBeDisabled();
  }
  expect(administration).toHaveBeenCalledOnce();
  expect(command).toHaveBeenCalledOnce();
});

it.each([
  'identity',
  'Internal User',
  'Workspace',
  'membership',
  'unmount',
] as const)(
  'suppresses a delayed suspension after %s replacement despite a locale change',
  async (boundary) => {
    const response = deferredResponse();
    const fetch = vi.fn().mockReturnValueOnce(response.promise);
    const administration = stubTeam(fetch);
    const props = suspensionProps();
    const view = render(tree(props));
    await openSuspension();
    fireEvent.click(
      screen.getByRole('button', { name: 'Examinează suspendarea' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Suspendă accesul' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    const signal = fetch.mock.calls[0]?.[1]?.signal;
    switchLocale('Français');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Suspension de l’accès à l’espace de travail…',
    );
    const replacementId = '99999999-9999-4999-8999-999999999999';
    switch (boundary) {
      case 'identity':
        view.rerender(
          tree({ ...props, identity: deterministicBrowserIdentity() }),
        );
        break;
      case 'Internal User':
        view.rerender(
          tree({
            ...props,
            actor: { ...actor, internalUserId: replacementId },
          }),
        );
        break;
      case 'Workspace':
        view.rerender(
          tree({ ...props, actor: { ...actor, workspaceId: replacementId } }),
        );
        break;
      case 'membership':
        view.rerender(
          tree({
            ...props,
            actor: { ...actor, workspaceMembershipId: replacementId },
          }),
        );
        break;
      case 'unmount':
        view.unmount();
        break;
      default: {
        const exhaustive: never = boundary;
        throw new Error(`Unexpected replacement: ${exhaustive}`);
      }
    }
    expect(signal?.aborted).toBe(true);
    await act(async () =>
      response.resolve(
        Response.json(
          { workspaceMembershipId: memberId, status: 'inactive' },
          { status: 201 },
        ),
      ),
    );
    expect(administration).toHaveBeenCalledTimes(
      boundary === 'unmount' ? 1 : 2,
    );
    expect(props.onActivityRecorded).not.toHaveBeenCalled();
    expect(props.onWorkspaceAccessRejected).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledOnce();
    if (boundary !== 'unmount') {
      expect(screen.getByRole('button', { name: memberName })).toBeEnabled();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.queryByRole('alertdialog')).toBeNull();
    }
  },
);

it('removes an obsolete confirmation when the selected member disappears without making a command', () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const props = {
    ...suspensionProps(),
    members: [{ workspaceMembershipId: memberId, label: memberLabel }],
    disabled: false,
    reloadAdministration: vi.fn(async () => true),
    onPendingChange: vi.fn(),
  };
  const { result, rerender } = renderHook(useMembershipSuspension, {
    initialProps: props,
  });
  act(() => result.current.review(memberId));
  expect(result.current.state.status).toBe('reviewing');
  rerender({ ...props, members: [] });
  expect(result.current.state.status).toBe('idle');
  expect(result.current.workspaceMembershipId).toBe('');
  expect(fetch).not.toHaveBeenCalled();
  expect(props.onPendingChange).not.toHaveBeenCalled();
});

it.each(['external session rejection', 'self suspension'] as const)(
  'preserves %s callbacks after a pending locale switch',
  async (outcome) => {
    const response = deferredResponse();
    const fetch = vi.fn().mockReturnValueOnce(response.promise);
    const props = suspensionProps();
    const rejectSession = vi.fn(async () => undefined);
    props.identity.rejectSession = rejectSession;
    const target =
      outcome === 'self suspension' ? actor.workspaceMembershipId : memberId;
    const administration = stubTeam(fetch, target);
    render(tree(props));
    await openSuspension();
    fireEvent.click(
      screen.getByRole('button', { name: 'Examinează suspendarea' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Suspendă accesul' }));
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    switchLocale('Русский');
    await act(async () =>
      response.resolve(
        outcome === 'self suspension'
          ? Response.json(
              { workspaceMembershipId: target, status: 'inactive' },
              { status: 201 },
            )
          : new Response(null, { status: 401 }),
      ),
    );
    if (outcome === 'self suspension') {
      expect(props.onWorkspaceAccessRejected).toHaveBeenCalledOnce();
      expect(rejectSession).not.toHaveBeenCalled();
    } else {
      expect(rejectSession).toHaveBeenCalledOnce();
      expect(props.onWorkspaceAccessRejected).not.toHaveBeenCalled();
    }
    expect(props.onActivityRecorded).not.toHaveBeenCalled();
    expect(administration).toHaveBeenCalledOnce();
    expect(
      screen.queryByText(
        'Доступ участника приостановлен. Состояние сервера обновлено.',
      ),
    ).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledOnce();
  },
);

it('loses the suspension owner and suppresses its late response when parent administration authority is removed', async () => {
  const response = deferredResponse();
  const fetch = vi.fn(async (path: string, options?: RequestInit) => {
    if (path === '/api/company-context-assignments/administration')
      return Response.json({
        members: [
          {
            workspaceMembershipId: memberId,
            displayName: 'Ana {originală} / Борис {имя}',
            email: 'ana@example.test',
          },
        ],
        companies: [],
        assignments: [],
      });
    if (path === '/api/workspace-membership-suspensions') {
      expect(options?.method).toBe('POST');
      return response.promise;
    }
    throw new Error(`Unexpected request: ${path}`);
  });
  vi.stubGlobal('fetch', fetch);
  const props = suspensionProps();
  const view = render(tree(props));
  await openSuspension();
  fireEvent.click(
    screen.getByRole('button', { name: 'Examinează suspendarea' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Suspendă accesul' }));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  const signal = fetch.mock.calls[1]?.[1]?.signal;
  switchLocale('Français');
  view.rerender(
    tree({ ...props, actor: { ...actor, workspacePermissions: [] } }),
  );
  expect(signal?.aborted).toBe(true);
  switchLocale('Русский');
  await act(async () =>
    response.resolve(
      Response.json(
        { workspaceMembershipId: memberId, status: 'inactive' },
        { status: 201 },
      ),
    ),
  );
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(props.onActivityRecorded).not.toHaveBeenCalled();
  expect(props.onWorkspaceAccessRejected).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
