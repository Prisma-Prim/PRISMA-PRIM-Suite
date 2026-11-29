import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { deterministicBrowserIdentity } from './access-composition';
import { readCurrentActor } from './access/current-actor';
import { InterfaceLocaleSelect } from './localization/InterfaceLocaleSelect';
import {
  act,
  fireEvent,
  screen,
  within,
  waitFor,
} from './test/render-with-interface-locale';
import { changeValue } from './test/select-option';
import { companyId } from './test/mission-applicability-app-fixture';
import {
  installInternalTaskApp,
  internalTaskActor,
  internalReceipt,
  internalDetail,
  internalTaskId,
  openInternalTaskApp,
  openInternalTaskCreation,
  openInternalTaskDetail,
  publishInternalActorIn,
} from './test/internal-task-app';
import { withoutCompanyGrants } from './access/company-grants.test-fixture';
import { appInterfaces, renderInInterface } from './test/app-interface';
import {
  navigateIn,
  projectTitleEditor,
  taskViewLink,
} from './test/task-views-interface';
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/#internal-tasks');
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});
describe.each(appInterfaces)(
  'Internal Tasks entry in the %s interface',
  (appInterface) => {
    it('offers the authorized Internal Tasks navigation link', async () => {
      window.history.replaceState(null, '', '/#projects');
      installInternalTaskApp();
      renderInInterface(
        appInterface,
        <StrictMode>
          <App identity={deterministicBrowserIdentity()} />
        </StrictMode>,
      );
      const navigation = await screen.findByRole('navigation', {
        name: 'Primary navigation',
      });
      // Clarity lists the view under its Tasks entry.
      if (appInterface === 'clarity')
        fireEvent.click(
          within(navigation).getByRole('link', { name: 'Tasks' }),
        );
      const link = taskViewLink(appInterface, 'Internal Tasks');
      expect(link).toBeVisible();
      expect(link).toHaveAttribute('href', '#internal-tasks');
      fireEvent.click(link);
      const panel = await screen.findByRole('region', {
        name: 'Internal Tasks',
      });
      await within(panel).findByRole('button', {
        name: 'Internal inventory DEMO',
      });
      // Clarity creates an internal Task in a side panel.
      let create = panel;
      if (appInterface === 'clarity') {
        fireEvent.click(
          within(panel).getByRole('button', { name: 'Create internal Task' }),
        );
        create = await screen.findByRole('dialog', {
          name: 'Create internal Task',
        });
      }
      expect(
        within(create).getByRole('textbox', { name: 'Task title' }),
      ).toBeVisible();
    });
  },
);
describe.each(appInterfaces)(
  'Internal Task commands in the %s interface',
  (appInterface) => {
    it('keeps literal work and exact uncertain command through locale changes, then retains confirmation through separate refresh failure', async () => {
      const writes: Array<{
        body: BodyInit | null | undefined;
        key: string | null;
      }> = [];
      let confirmed = false;
      installInternalTaskApp(async (path, init) => {
        if (path === '/api/company-internal-tasks' && init?.method === 'POST') {
          writes.push({
            body: init.body,
            key: new Headers(init.headers).get('idempotency-key'),
          });
          if (writes.length === 1)
            throw new TypeError('Synthetic response lost');
          confirmed = true;
          return Response.json(internalReceipt('Literal Ж / 🌍 task'), {
            status: 201,
          });
        }
        if (
          confirmed &&
          (path === '/api/company-internal-tasks/' + internalTaskId ||
            path === '/api/company-internal-tasks')
        )
          return new Response(null, { status: 503 });
        return undefined;
      });
      const app = await openInternalTaskApp(appInterface);
      const { title, create, panel } = await openInternalTaskCreation(
        appInterface,
        app.panel,
      );
      fireEvent.change(title, { target: { value: ' Literal Ж / 🌍 task ' } });
      fireEvent.change(
        within(create).getByRole('textbox', { name: 'Instructions' }),
        { target: { value: '  First\r\n second literal  ' } },
      );
      fireEvent.click(
        within(create).getByRole('button', { name: 'Create internal Task' }),
      );
      await within(panel).findByRole('button', {
        name: 'Retry the same command',
      });
      for (const locale of ['ro', 'fr', 'ru', 'en']) {
        const picker = document.getElementById('interface-locale');
        if (!picker) throw new Error('Missing locale control.');
        changeValue(picker, locale);
        expect(title.isConnected).toBe(true);
        expect(title).toHaveValue(' Literal Ж / 🌍 task ');
      }
      fireEvent.click(
        within(panel).getByRole('button', { name: 'Retry the same command' }),
      );
      await within(panel).findByText('Internal Task saved.');
      expect(writes).toHaveLength(2);
      expect(writes[1]).toEqual(writes[0]);
      expect(writes[0]?.key).toBeTruthy();
      expect(
        await within(app.panel).findAllByText(
          'The current view could not be refreshed.',
        ),
      ).not.toHaveLength(0);
      expect(
        within(panel).getByText('Internal Task saved.'),
      ).toBeInTheDocument();
    });
    it.each(
      ['identity', 'Company', 'regrant'].flatMap((retirement) =>
        ['read', 'write'].flatMap((kind) =>
          [200, 403].map((status) => ({ retirement, kind, status })),
        ),
      ),
    )(
      'retires held $kind HTTP$status permanently through actual App $retirement A→B→A',
      async ({ retirement, kind, status }) => {
        const otherId = '10000000-0000-4000-8000-000000000002',
          otherActor = {
            ...internalTaskActor,
            activeCompany: {
              ...internalTaskActor.activeCompany,
              id: otherId,
              displayName: 'Company B DEMO',
            },
          };
        let hold = false,
          finish: ((value: Response) => void) | undefined;
        const server = installInternalTaskApp(async (path, init) => {
          const company = new Headers(init?.headers).get(
            'x-company-context-id',
          );
          if (path === '/api/companies')
            return Response.json([
              { id: companyId, displayName: 'Company DEMO' },
              { id: otherId, displayName: 'Company B DEMO' },
            ]);
          if (path === '/api/access/current-actor' && retirement === 'Company')
            return Response.json(
              company === otherId ? otherActor : internalTaskActor,
            );
          if (
            hold &&
            (kind === 'write'
              ? path === '/api/company-internal-tasks' &&
                init?.method === 'POST'
              : path === '/api/company-internal-tasks/' + internalTaskId)
          ) {
            hold = false;
            return new Promise((resolve) => {
              finish = resolve;
            });
          }
          return undefined;
        });
        const rejectSession = vi.fn(async () => undefined),
          identity = { ...deterministicBrowserIdentity(), rejectSession },
          app = await openInternalTaskApp(appInterface, identity);
        hold = true;
        if (kind === 'write') {
          const original = await openInternalTaskCreation(
            appInterface,
            app.panel,
          );
          fireEvent.change(original.title, {
            target: { value: 'RETIRED INTERNAL SENTINEL' },
          });
          fireEvent.click(
            within(original.create).getByRole('button', {
              name: 'Create internal Task',
            }),
          );
        } else
          await openInternalTaskDetail(
            appInterface,
            app.panel,
            'Internal inventory DEMO',
          );
        await waitFor(() => expect(finish).toBeTypeOf('function'));
        if (retirement === 'identity') {
          app.view.rerender(
            <StrictMode>
              <InterfaceLocaleSelect />
              <App identity={deterministicBrowserIdentity()} />
            </StrictMode>,
          );
          await screen.findByRole('region', { name: 'Internal Tasks' });
          app.view.rerender(
            <StrictMode>
              <InterfaceLocaleSelect />
              <App identity={identity} />
            </StrictMode>,
          );
        } else if (retirement === 'Company') {
          changeValue(
            screen.getByRole('combobox', { name: 'Active Company' }),
            otherId,
          );
          await waitFor(() =>
            expect(
              screen.getByRole('combobox', { name: 'Active Company' }),
            ).toHaveAttribute('data-value', otherId),
          );
          changeValue(
            screen.getByRole('combobox', { name: 'Active Company' }),
            companyId,
          );
          await waitFor(() =>
            expect(
              screen.getByRole('combobox', { name: 'Active Company' }),
            ).toHaveAttribute('data-value', companyId),
          );
        } else {
          await publishInternalActorIn(appInterface, 'revoke');
          await publishInternalActorIn(appInterface, 'grant');
        }
        await screen.findByRole('navigation', { name: 'Primary navigation' });
        navigateIn(appInterface, 'Internal Tasks');
        const panel = await screen.findByRole('region', {
          name: 'Internal Tasks',
        });
        const { title: editor } = await openInternalTaskCreation(
          appInterface,
          panel,
        );
        editor.focus();
        const before = server.counts();
        await act(async () => {
          finish?.(
            status === 403
              ? new Response(null, { status })
              : Response.json(
                  kind === 'read'
                    ? internalDetail('RETIRED INTERNAL SENTINEL')
                    : internalReceipt('RETIRED INTERNAL SENTINEL'),
                  { status: kind === 'read' ? 200 : 201 },
                ),
          );
        });
        expect(
          screen.queryByText('RETIRED INTERNAL SENTINEL'),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByText('Internal Task saved.'),
        ).not.toBeInTheDocument();
        expect(server.counts()).toEqual(before);
        expect(rejectSession).not.toHaveBeenCalled();
        expect(editor).toHaveFocus();
        expect(editor).toHaveValue('');
      },
    );
    it.each([404, 'unsupported', 'malformed'])(
      'reports unavailable capability/format %s without claiming an empty Company list',
      async (kind) => {
        installInternalTaskApp(async (path, init) =>
          path === '/api/company-internal-tasks' && init?.method !== 'POST'
            ? kind === 404
              ? new Response(null, { status: 404 })
              : Response.json(
                  kind === 'unsupported'
                    ? { format: 'future-internal-page-v2' }
                    : {
                        format: 'company-internal-task-page-v1',
                        tasks: 'bad',
                        nextBeforeTaskId: null,
                      },
                )
            : undefined,
        );
        const { panel } = await openInternalTaskApp(appInterface);
        await within(panel).findByText(
          kind === 404
            ? 'Internal Tasks are unavailable.'
            : kind === 'unsupported'
              ? 'This Internal Task format is unsupported.'
              : 'The Internal Task response is invalid.',
        );
        expect(
          within(panel).queryByText('No internal Tasks in this view.'),
        ).not.toBeInTheDocument();
      },
    );

    const internalTaskGrant = {
      bundle: 'company_internal_task_manager',
      assignmentId: '90000000-0000-4000-8000-000000001006',
      permissionSetVersion: 'v1',
      permissions: ['internal_task.read', 'internal_task.manage'],
    };

    // A grant the current Actor parser accepts but Internal Tasks cannot use (no
    // grant, a non-native assignment id) denies only Internal Tasks.
    it.each([
      { capture: 'no Internal Task Manager grant', grants: [] },
      {
        capture: 'a non-native assignment id',
        grants: [{ ...internalTaskGrant, assignmentId: 'not-a-uuid' }],
      },
    ])(
      'keeps unrelated App owners usable while $capture denies only Internal Tasks',
      async ({ grants }) => {
        window.history.replaceState(null, '', '/#projects');
        const server = installInternalTaskApp(async () => undefined, {
          ...internalTaskActor,
          // The other grants stay, so Projects remain readable.
          activeCompany: {
            ...internalTaskActor.activeCompany,
            grants: [
              ...withoutCompanyGrants(
                internalTaskActor.activeCompany.grants,
                'company_internal_task_manager',
              ),
              ...grants,
            ],
          },
        });
        renderInInterface(
          appInterface,
          <StrictMode>
            <App identity={deterministicBrowserIdentity()} />
          </StrictMode>,
        );
        const navigation = await screen.findByRole('navigation', {
          name: 'Primary navigation',
        });
        if (
          appInterface === 'clarity' &&
          within(navigation).queryByRole('link', { name: 'Tasks' })
        )
          fireEvent.click(
            within(navigation).getByRole('link', {
              name: 'Tasks',
            }),
          );
        const taskNavigation =
          appInterface === 'clarity'
            ? screen.queryByRole('navigation', { name: 'Tasks views' })
            : navigation;
        expect(
          taskNavigation &&
            within(taskNavigation).queryByRole('link', {
              name: 'Internal Tasks',
            }),
        ).not.toBeInTheDocument();
        await screen.findByRole('navigation', { name: 'Primary navigation' });
        navigateIn(appInterface, 'Projects');
        const editor = await projectTitleEditor(appInterface);
        fireEvent.change(editor, {
          target: { value: 'Valid independent Project intent' },
        });
        expect(editor).toHaveValue('Valid independent Project intent');
        expect(
          server.requests.filter((request) =>
            request.path.startsWith('/api/company-internal-tasks'),
          ),
        ).toEqual([]);
      },
    );

    // Any other malformed or future Internal Task Manager grant fails closed for
    // the whole current Actor (#1332), so no screen offers authority from it.
    it.each([
      ...[
        undefined,
        null,
        5,
        {},
        [],
        'internal_task.read',
        ['internal_task.read'],
        ['internal_task.read', 'future.permission'],
      ].map((value) => ({ field: 'permissions', value })),
      ...[undefined, null, 5, {}, [], '', '   '].map((value) => ({
        field: 'assignmentId',
        value,
      })),
      ...[undefined, null, 5, {}, [], 'v2'].map((value) => ({
        field: 'permissionSetVersion',
        value,
      })),
    ])(
      'refuses the whole current Actor when the Internal Task Manager grant has $field $value',
      async ({ field, value }) => {
        const valid = {
          ...internalTaskActor,
          activeCompany: {
            ...internalTaskActor.activeCompany,
            grants: [internalTaskGrant],
          },
        };
        const read = (actor: unknown) =>
          readCurrentActor({
            api: { request: async () => ({ status: 'ok', value: actor }) },
          });
        expect((await read(valid)).status).toBe('ok');
        expect(
          await read({
            ...valid,
            activeCompany: {
              ...valid.activeCompany,
              grants: [{ ...internalTaskGrant, [field]: value }],
            },
          }),
        ).toEqual({ status: 'error' });
      },
    );

    it('keeps status-filter failure truthful while retaining the selected Task draft', async () => {
      installInternalTaskApp(async (path, init, url) =>
        path === '/api/company-internal-tasks' &&
        init?.method !== 'POST' &&
        url.searchParams.get('status') === 'done'
          ? new Response(null, { status: 503 })
          : undefined,
      );
      const { panel } = await openInternalTaskApp(appInterface);
      const detail = await openInternalTaskDetail(
        appInterface,
        panel,
        'Internal inventory DEMO',
      );
      const form = await within(detail).findByRole('form', {
          name: 'Save internal Task',
        }),
        editor = within(form).getByRole('textbox', { name: 'Task title' });
      fireEvent.change(editor, {
        target: { value: 'Independent dirty Task draft' },
      });
      changeValue(
        within(panel).getAllByRole('combobox', { name: 'Status' })[0] ?? panel,
        'done',
      );
      await within(panel).findByText(
        'The current view could not be refreshed.',
      );
      expect(
        within(panel).queryByRole('button', {
          name: 'Internal inventory DEMO',
        }),
      ).not.toBeInTheDocument();
      expect(editor).toHaveValue('Independent dirty Task draft');
      expect(editor.isConnected).toBe(true);
    });
  },
);
