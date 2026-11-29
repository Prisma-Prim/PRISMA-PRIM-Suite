import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { deterministicBrowserIdentity } from './access-composition';
import { createContractJourneyApi } from './clarity/deals/contract-journey.test-fixture';
import { source } from './mission-plan/mission-plan.fixture';
import { appInterfaces, renderInInterface } from './test/app-interface';
import { openContractInInterface } from './test/contract-interface';
import {
  contractLocaleIds,
  contractLocalePath,
  contractLocaleRequest,
} from './test/contract-localization-fixture';
import {
  fireEvent,
  screen,
  waitFor,
  within,
} from './test/render-with-interface-locale';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/#requests');
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe.each(appInterfaces)(
  'Contract checks and Project commands in the %s interface',
  (appInterface) => {
    async function openDelivery() {
      const api = createContractJourneyApi('signed');
      const commands: unknown[] = [];
      const reads: string[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = new URL(String(input), 'http://application.test');
          const method = init?.method ?? 'GET';
          if (method === 'POST') commands.push(JSON.parse(String(init?.body)));
          if (method === 'GET') reads.push(url.pathname);
          const result = api.reply({ method, url });
          return Response.json(result.json, { status: result.status });
        }),
      );
      renderInInterface(
        appInterface,
        <App identity={deterministicBrowserIdentity()} />,
      );
      if (appInterface === 'clarity') {
        fireEvent.click(
          await screen.findByRole('button', {
            name: contractLocaleRequest.initialOpportunity.title,
          }),
        );
        const thread = await screen.findByRole('list', { name: 'Deal stages' });
        fireEvent.click(
          within(thread).getByRole('button', { name: /^Delivery/u }),
        );
      } else {
        await openContractInInterface(appInterface, contractLocaleRequest);
      }
      const controls = await screen.findByRole('region', {
        name: 'Contract Projects',
      });
      return { ...api, controls, commands, reads };
    }

    it('EX-106 reopens a recorded run for the exact Contract version without writing or refreshing the deal', async () => {
      const api = await openDelivery();
      if (appInterface === 'clarity') {
        const thread = screen.getByRole('list', { name: 'Deal stages' });
        fireEvent.click(
          within(thread).getByRole('button', { name: /^Contract/u }),
        );
      }
      const checks = await screen.findByRole('region', {
        name: 'Contract Quality Checks',
      });
      const before = api.dealReads();
      fireEvent.click(
        within(checks).getByRole('button', { name: 'Reopen recorded checks' }),
      );
      const reopen = await within(checks).findByRole('button', {
        name: /^Reopen run/u,
      });
      fireEvent.click(reopen);
      await waitFor(() =>
        expect(api.reads).toContain(
          `${contractLocalePath}/versions/${contractLocaleIds.version}/quality-checks/${api.run.id}`,
        ),
      );
      expect(
        await within(checks).findByText('All Contract Quality Checks passed.'),
      ).toBeVisible();
      await waitFor(() => expect(reopen).toBeEnabled());
      expect(api.writes).toEqual([]);
      expect(api.dealReads()).toBe(before);
    });

    it('EX-110 links an existing Project against the signed Contract revision', async () => {
      const { controls, commands, writes, candidate } = await openDelivery();
      fireEvent.click(
        await within(controls).findByRole('radio', {
          name: new RegExp(candidate.title, 'u'),
        }),
      );
      fireEvent.click(
        within(controls).getByRole('button', { name: 'Link selected Project' }),
      );
      expect(
        await within(controls).findByText('Project linked.'),
      ).toBeVisible();
      expect(writes).toEqual([`POST ${contractLocalePath}/projects`]);
      expect(commands).toEqual([
        { projectId: candidate.id, expectedContractRevision: 3 },
      ]);
      if (appInterface === 'clarity') {
        expect(
          await within(
            await screen.findByRole('region', {
              name: 'Projects',
            }),
          ).findByText(candidate.title),
        ).toBeVisible();
      }
    });

    it('EX-110 creates and links a mission from the exact selected plan version', async () => {
      const { controls, commands, writes, project, candidate } =
        await openDelivery();
      fireEvent.click(
        await within(controls).findByRole('button', {
          name: `Open Version: ${source.title}`,
        }),
      );
      fireEvent.click(
        await within(controls).findByRole('button', {
          name: `Open Version: ${source.title} · Version 1`,
        }),
      );
      const form = within(controls).getByRole('region', {
        name: 'Create a mission from a plan',
      });
      fireEvent.change(within(form).getByRole('textbox'), {
        target: { value: project.title },
      });
      fireEvent.click(within(form).getByRole('checkbox'));
      fireEvent.click(
        within(form).getByRole('button', { name: 'Create and link mission' }),
      );
      expect(
        await within(form).findByText(
          'Preparatory Project created and linked.',
        ),
      ).toBeVisible();
      expect(writes).toEqual([
        `POST ${contractLocalePath}/projects/create-from-mission-plan`,
      ]);
      expect(commands).toEqual([
        {
          title: project.title,
          expectedContractRevision: 3,
          acknowledgedCandidateProjectIds: [candidate.id],
          missionPlan: {
            planId: source.planId,
            versionId: source.id,
            versionNumber: 1,
          },
        },
      ]);
    });
  },
);
