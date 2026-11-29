import {
  companyGrantControl,
  findActorName,
  openCompanyAccessSection,
  openProjectsSection,
  registrationForm,
} from './test/project-interface';
import { appInterfaces, renderInInterface } from './test/app-interface';
import { App } from './App';
import { deterministicBrowserIdentity } from './access-composition';
import { describe, afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from './test/render-with-interface-locale';
import { changeValue } from './test/select-option';
import {
  installInternalTaskApp,
  internalTaskActor,
  publishInternalActor,
} from './test/internal-task-app';
import {
  invoiceUiActor,
  invoiceUiGrantRequests,
  invoiceUiIds,
  invoiceUiSource,
} from './documents/external-invoice.ui.test-fixture';
import {
  withCompanyGrants,
  withoutCompanyGrants,
} from './access/company-grants.test-fixture';
import { clientId, companyId } from './test/mission-applicability-app-fixture';

const financialActor = {
  ...internalTaskActor,
  displayName: 'Original financial Actor',
  activeCompany: {
    ...internalTaskActor.activeCompany,
    ...invoiceUiActor.activeCompany,
    grants: withCompanyGrants(
      internalTaskActor.activeCompany.grants,
      ...invoiceUiGrantRequests,
    ),
    id: companyId,
    displayName: 'Company DEMO',
  },
};
const source = { ...invoiceUiSource, clientId };
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/#documents');
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe.each(appInterfaces)(
  'external-invoice-recovery in %s',
  (appInterface) => {
    it.each(
      ['selected', 'Workspace', 'full-Actor'].flatMap((stage) =>
        [200, 403].map((status) => ({ stage, status })),
      ),
    )(
      'retires older financial $stage recovery HTTP$status after newer same-Company captured administration',
      async ({ stage, status }) => {
        let trigger = false,
          held = false,
          finish: ((response: Response) => void) | undefined;
        const fresh = {
          ...financialActor,
          displayName: 'New financial Actor',
          activeCompany: {
            ...financialActor.activeCompany,
            grants: withCompanyGrants(
              withoutCompanyGrants(
                financialActor.activeCompany.grants,
                'company_invoice_reader',
                'company_invoice_recorder',
                'company_external_invoice_access',
              ),
              {
                bundle: 'company_invoice_recorder',
                version: 'v1',
                assignmentId: '10000000-0000-4000-8000-000000009999',
              },
              {
                bundle: 'company_external_invoice_access',
                version: 'v1',
                assignmentId: invoiceUiIds.family,
              },
            ),
          },
        };
        const server = installInternalTaskApp(async (path, init) => {
          if (path === '/api/documents' && init?.method === 'POST') {
            trigger = true;
            return new Response(null, { status: 403 });
          }
          const company = new Headers(init?.headers).get(
            'x-company-context-id',
          );
          if (trigger && !held && path === '/api/access/current-actor') {
            if (stage === 'Workspace' && company)
              return new Response(null, { status: 403 });
            held = true;
            if (stage === 'full-Actor') return Response.json(financialActor);
            return new Promise((resolve) => {
              finish = resolve;
            });
          }
          if (
            trigger &&
            stage === 'full-Actor' &&
            held &&
            !finish &&
            path === '/api/activity-log'
          )
            return new Promise((resolve) => {
              finish = resolve;
            });
          if (path === '/api/documents') return Response.json([]);
          if (path === '/api/documents/external-invoice-sources')
            return Response.json({ sources: [source], nextCursor: null });
          return undefined;
        }, financialActor);
        server.setNextActor(fresh);
        renderInInterface(
          appInterface,
          <App identity={deterministicBrowserIdentity()} />,
        );
        await findActorName(appInterface, 'Original financial Actor');
        if (appInterface === 'clarity')
          fireEvent.click(
            await screen.findByRole('button', { name: 'Register a Document' }),
          );
        await screen.findByRole('button', {
          name: 'Register working reference',
        });
        changeValue(
          screen.getByLabelText('Document family'),
          'external-invoice',
        );
        const picker = await screen.findByLabelText(
          'Exact declared Contract Version and receiving party',
        );
        await waitFor(() => expect(picker).not.toBeDisabled());
        changeValue(picker, invoiceUiIds.contractVersion);
        fireEvent.change(screen.getByLabelText('Title'), {
          target: { value: 'Denied private invoice intent' },
        });
        fireEvent.change(screen.getByLabelText('Purpose'), {
          target: { value: 'Synthetic preservation' },
        });
        fireEvent.change(screen.getByLabelText('Declared external source'), {
          target: { value: 'Fictional manual process' },
        });
        fireEvent.click(
          screen.getByRole('button', { name: 'Register external invoice PDF' }),
        );
        await waitFor(() => expect(finish).toBeTypeOf('function'));
        if (appInterface === 'current') {
          await publishInternalActor('grant', 'mission-result-reviewer');
        } else {
          const access = await openCompanyAccessSection(appInterface);
          const grant = await companyGrantControl(appInterface, access, {
            member: {
              id: internalTaskActor.workspaceMembershipId,
              name: internalTaskActor.displayName,
            },
            company: { id: companyId, name: 'Company DEMO' },
            bundle: 'mission-result-reviewer',
          });
          fireEvent.click(grant);
          await screen.findByText('Access granted. Server state refreshed.');
        }
        await findActorName(appInterface, 'New financial Actor');
        const projects = await openProjectsSection(appInterface);
        const title = within(
          registrationForm(appInterface, projects, 'preparatory'),
        ).getByRole('textbox', {
          name: 'Project title',
        });
        fireEvent.change(title, {
          target: { value: 'Independent Project intent' },
        });
        title.focus();
        const before = server.counts();
        await act(async () => {
          finish?.(
            status === 403
              ? new Response(null, { status })
              : Response.json(
                  stage === 'full-Actor'
                    ? { events: [] }
                    : stage === 'Workspace'
                      ? { ...financialActor, activeCompany: undefined }
                      : financialActor,
                ),
          );
        });
        expect(
          await findActorName(appInterface, 'New financial Actor'),
        ).toBeInTheDocument();
        expect(server.counts()).toEqual(before);
        expect(title).toHaveValue('Independent Project intent');
        expect(title).toHaveFocus();
        fireEvent.click(
          within(
            screen.getByRole('navigation', { name: 'Primary navigation' }),
          ).getByRole('link', {
            name:
              appInterface === 'current' ? 'Working Documents' : 'Documents',
          }),
        );
        expect(
          screen.queryByDisplayValue('Denied private invoice intent'),
        ).toBeNull();
      },
    );
  },
);
