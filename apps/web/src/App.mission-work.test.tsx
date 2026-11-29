import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { deterministicBrowserIdentity } from './access-composition';
import {
  createMissionWorkApi,
  missionWorkActivity,
  missionWorkProject,
  missionWorkSource,
  missionWorkTask,
} from './clarity/missions/mission-work.test-fixture';
import { appInterfaces, renderInInterface } from './test/app-interface';
import { changeValue, selectOptionByLabel } from './test/select-option';
import {
  fireEvent,
  screen,
  waitFor,
  within,
} from './test/render-with-interface-locale';

type AppInterface = (typeof appInterfaces)[number];

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

async function openMission(appInterface: AppInterface) {
  const api = createMissionWorkApi();
  vi.stubGlobal(
    'fetch',
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = api.reply({
        method: init?.method ?? 'GET',
        url: new URL(String(input), window.location.origin),
        body:
          typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      });
      return request.json === undefined
        ? new Response(request.text, {
            status: request.status,
            headers: request.contentType
              ? { 'content-type': request.contentType }
              : undefined,
          })
        : Response.json(request.json, { status: request.status });
    },
  );
  window.history.replaceState(null, '', '/#projects');
  renderInInterface(
    appInterface,
    <App identity={deterministicBrowserIdentity()} />,
  );
  const projects = await screen.findByRole('region', { name: 'Projects' });
  fireEvent.click(
    await within(projects).findByRole('button', {
      name: new RegExp(missionWorkProject, 'u'),
    }),
  );
  return api;
}

async function openView(
  appInterface: AppInterface,
  name: string,
  region: string,
) {
  if (appInterface === 'clarity' || name === 'Working Evidence Cases')
    fireEvent.click(await screen.findByRole('tab', { name }));
  return within(await screen.findByRole('region', { name: region }));
}

describe.each(appInterfaces)('Mission work in %s', (appInterface) => {
  it.each(['APPROVE', 'REJECT'])(
    'records a proposal and an explicit %s decision against that proposal',
    async (outcome) => {
      const api = await openMission(appInterface);
      const applicability = await openView(
        appInterface,
        'Applicability',
        'Mission activity applicability',
      );
      if (appInterface === 'clarity')
        fireEvent.click(
          await applicability.findByRole('button', {
            name: missionWorkActivity.title,
          }),
        );
      changeValue(
        await applicability.findByRole('textbox', { name: /Proposal reason/u }),
        'Outside the workshop scope',
      );
      changeValue(
        applicability.getByRole('textbox', { name: /Reported scope basis/u }),
        'Scope reviewed in the workshop',
      );
      changeValue(
        applicability.getByRole('textbox', {
          name: /Reported agreement basis/u,
        }),
        'Scope confirmed verbally',
      );
      fireEvent.click(
        applicability.getByRole('button', { name: 'Review exact proposal' }),
      );
      fireEvent.click(
        applicability.getByRole('button', { name: 'Record proposal' }),
      );
      const decision = await applicability.findByRole('textbox', {
        name: /Decision basis/u,
      });
      changeValue(
        applicability.getByRole('combobox', { name: 'Decision' }),
        outcome,
      );
      changeValue(decision, 'Checked the recorded scope');
      const review = applicability.getByRole('button', {
        name: 'Review exact decision',
      });
      await waitFor(() => expect(review).toBeEnabled());
      fireEvent.click(review);
      fireEvent.click(
        applicability.getByRole('button', { name: 'Record decision' }),
      );
      const history = within(
        applicability.getByRole('region', {
          name: 'Project-wide applicability history',
        }),
      );
      expect(
        await history.findByText('Checked the recorded scope'),
      ).toBeVisible();
      expect(api.writes.map(({ body }) => body)).toEqual([
        expect.objectContaining({
          action: 'PROPOSE',
          expectedApplicabilityRevision: 0,
        }),
        expect.objectContaining({
          action: 'DECIDE',
          outcome,
          expectedApplicabilityRevision: 1,
        }),
      ]);
    },
  );

  it('shows current work and per-activity readiness, then filters Tasks by search, status, owner and date', async () => {
    await openMission(appInterface);
    const work = await openView(
      appInterface,
      'Current work',
      'Current mission work',
    );
    expect(await work.findByText('Current declaration 1 Ж / é')).toBeVisible();
    const readiness = within(
      await screen.findByRole('region', { name: 'Mission readiness' }),
    );
    expect(
      await readiness.findByText('Task done; no recorded result'),
    ).toBeVisible();

    const tasks = within(await screen.findByRole('region', { name: 'Tasks' }));
    const search = await tasks.findByRole('searchbox', {
      name: 'Search Tasks',
    });
    const task = () => tasks.queryByRole('button', { name: missionWorkTask });
    changeValue(search, 'workshop');
    expect(task()).toBeVisible();
    changeValue(tasks.getByRole('combobox', { name: 'Task status' }), 'todo');
    expect(task()).toBeNull();
    changeValue(tasks.getByRole('combobox', { name: 'Task status' }), 'done');
    changeValue(
      tasks.getByRole('combobox', { name: 'Task responsible member' }),
      'unassigned',
    );
    expect(task()).toBeNull();
    changeValue(
      tasks.getByRole('combobox', { name: 'Task responsible member' }),
      'all',
    );
    changeValue(
      tasks.getByRole('combobox', { name: 'Task date filter' }),
      'range',
    );
    changeValue(tasks.getByLabelText('Task date from'), '2026-11-27');
    expect(task()).toBeNull();
    changeValue(tasks.getByLabelText('Task date from'), '2026-11-26');
    expect(task()).toBeVisible();
  });

  it('records and corrects a complete observation, and reopens its frozen first revision', async () => {
    const api = await openMission(appInterface);
    const evidence = await openView(
      appInterface,
      'Working Evidence Cases',
      'Working Evidence Cases',
    );
    fireEvent.click(
      await evidence.findByRole('button', { name: 'Record working statement' }),
    );
    const form = within(
      evidence.getByRole('form', { name: 'Record working statement' }),
    );
    changeValue(
      form.getByLabelText('Title', { exact: true }),
      'Workshop inspection',
    );
    changeValue(form.getByLabelText('Process', { exact: true }), 'Inspection');
    changeValue(
      form.getByLabelText('Human working statement'),
      'Original inspection note',
    );
    const add = form.getByRole('button', { name: 'Add support' });
    await waitFor(() => expect(add).toBeEnabled());
    fireEvent.click(add);
    const source = form.getByRole('combobox', { name: 'Exact frozen source' });
    selectOptionByLabel(source, `${missionWorkSource} · Revision 1`);
    changeValue(form.getByLabelText('Support note'), 'Source page one');
    fireEvent.click(
      form.getByRole('button', { name: 'Save complete revision' }),
    );
    expect(
      await evidence.findByText('Original inspection note', { selector: 'dd' }),
    ).toBeVisible();

    fireEvent.click(
      evidence.getByRole('button', { name: 'Correct complete revision' }),
    );
    const correction = within(
      evidence.getByRole('form', { name: 'Correct complete revision' }),
    );
    changeValue(
      correction.getByLabelText('Correction reason'),
      'Corrected location',
    );
    changeValue(
      correction.getByLabelText('Human working statement'),
      'Revised inspection note',
    );
    const save = correction.getByRole('button', {
      name: 'Save complete revision',
    });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    expect(
      await evidence.findByText('Revised inspection note', { selector: 'dd' }),
    ).toBeVisible();
    fireEvent.click(evidence.getByRole('button', { name: 'Revision history' }));
    fireEvent.click(
      await evidence.findByRole('button', { name: /^Revision 1/u }),
    );
    expect(
      await evidence.findByText('Historical immutable revision'),
    ).toBeVisible();
    expect(evidence.getByText('Original inspection note')).toBeVisible();
    expect(api.writes.map(({ body }) => body)).toEqual([
      expect.objectContaining({ expectedRevision: 0 }),
      expect.objectContaining({
        expectedRevision: 1,
        reason: 'Corrected location',
      }),
    ]);
  });

  it('records a human judgment and reads the immutable review history', async () => {
    const api = await openMission(appInterface);
    const review = await openView(
      appInterface,
      'Results review',
      'Mission result review',
    );
    if (appInterface === 'clarity')
      fireEvent.click(
        await review.findByRole('button', { name: 'Add a results review' }),
      );
    const activity = await review.findByRole('checkbox', {
      name: `Select activity — ${missionWorkActivity.key}`,
    });
    await waitFor(() => expect(activity).toBeEnabled());
    fireEvent.click(activity);
    changeValue(
      review.getByRole('textbox', { name: /Literal external reference/u }),
      'Workshop file 12',
    );
    changeValue(
      review.getByRole('textbox', { name: 'Shared review basis' }),
      'Checked the copied activities',
    );
    fireEvent.click(
      review.getByRole('button', { name: 'Record human review' }),
    );
    const batches = await review.findAllByRole('article');
    expect(
      batches.some((batch) => batch.textContent?.includes('Workshop file 12')),
    ).toBe(true);
    expect(api.writes.map(({ body }) => body)).toEqual([
      expect.objectContaining({
        expectedReviewRevision: 0,
        outcome: 'NEEDS_WORK',
      }),
    ]);
  });
});
