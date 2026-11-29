import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { webcrypto } from 'node:crypto';
import { deterministicBrowserIdentity } from './access-composition';
import { withCompanyGrants } from './access/company-grants.test-fixture';
import type { detail } from './dossier-analysis/analysis-response';
import { knowledgeActor } from './knowledge-evidence/knowledge.test-fixture';
import { deferred } from './production-shell/production-shell-context.test-fixtures';
import { appInterfaces, renderInInterface } from './test/app-interface';
import {
  fireEvent,
  screen,
  waitFor,
  within,
} from './test/render-with-interface-locale';
import { selectOptionByLabel } from './test/select-option';

const project = {
  id: '10000000-0000-4000-8000-000000000001',
  companyId: knowledgeActor.activeCompany.id,
  clientAccountId: 'client-fixture',
  clientDossierId: 'client-fixture',
  clientDisplayName: 'Example Client',
  title: 'Fictional audit dossier',
  status: 'preparatory',
  createdAt: '2026-01-01T10:00:00.000Z',
};
const passage = {
  locator: 'page 1',
  sha256: 'a'.repeat(64),
  text: 'Registered name: Example Works. Filing signed in May.',
};
const source = {
  id: '10000000-0000-4000-8000-000000000002',
  documentId: '10000000-0000-4000-8000-000000000003',
  documentVersionId: '10000000-0000-4000-8000-000000000004',
  representationId: '10000000-0000-4000-8000-000000000005',
  sourceSha256: 'b'.repeat(64),
  sizeBytes: 120,
  mediaType: 'application/pdf',
  kind: 'pdf',
  documentTitle: 'Example registration',
  documentType: 'questionnaire',
  versionNumber: 1,
  versionStatus: 'official',
  fileName: 'registration.pdf',
  language: 'en',
  extraction: {
    state: 'complete',
    unitsTotal: 1,
    unitsReadable: 1,
    passages: [passage],
    issues: [],
  },
};
const run = {
  id: '10000000-0000-4000-8000-000000000006',
  snapshotHash: 'c'.repeat(64),
  createdAt: project.createdAt,
  stale: false,
};
const suggestion = {
  id: '10000000-0000-4000-8000-000000000007',
  createdAt: run.createdAt,
  revision: 0,
  reviews: [],
  proposal: {
    field: 'legalName',
    value: 'Example Works',
    rationale: 'Name as written on the registration.',
    citations: [
      {
        sourceId: source.id,
        documentVersionId: source.documentVersionId,
        locator: passage.locator,
        passageSha256: passage.sha256,
        start: 17,
        end: 30,
        quote: 'Example Works',
      },
    ],
  },
};

function proposal(id: string, field: string, value: string, quote: string) {
  const start = passage.text.indexOf(quote);
  if (start < 0) throw new Error('The synthetic quote is absent.');
  return {
    ...suggestion,
    id,
    proposal: {
      ...suggestion.proposal,
      field,
      value,
      citations: [
        {
          ...suggestion.proposal.citations[0],
          sourceId: source.id,
          documentVersionId: source.documentVersionId,
          locator: passage.locator,
          passageSha256: passage.sha256,
          start,
          end: start + quote.length,
          quote,
        },
      ],
    },
  };
}

function serveDossier({
  editor = false,
  items = [suggestion],
  harness = false,
  comparisons = [],
  intercept,
}: {
  editor?: boolean;
  items?: (typeof suggestion)[];
  harness?: boolean;
  comparisons?: ReturnType<typeof detail>['comparisons'];
  intercept?: (
    url: URL,
    init?: RequestInit,
  ) => Promise<Response> | Response | undefined;
} = {}) {
  const actor = {
    ...knowledgeActor,
    workspacePermissions: ['client.manage'],
    activeCompany: {
      ...knowledgeActor.activeCompany,
      grants: withCompanyGrants(
        knowledgeActor.activeCompany.grants,
        {
          bundle: 'company_project_access',
          version: 'v1',
          assignmentId: 'project-grant',
        },
        ...(editor
          ? ([
              {
                bundle: 'company_document_content_uploader',
                version: 'v1',
                assignmentId: 'upload-grant',
              },
              {
                bundle: 'company_document_project_organizer',
                version: 'v1',
                assignmentId: 'organizer-grant',
              },
            ] as const)
          : []),
      ),
    },
  };
  const decisions: { id: string; body: unknown; key: string | null }[] = [];
  const searches: string[] = [];
  const files = [...items];
  const jobId = 'fixture-review';
  let jobState = 'queued';
  let processed = 0;
  let started = false;
  const job = () => ({
    id: jobId,
    runId: run.id,
    state: jobState,
    nextBatch: processed,
    totalBatches: 2,
    cacheHits: 0,
    coverage: { readableUnits: 2, totalUnits: 2, incompleteSources: 0 },
    stale: false,
    imported: files.includes(suggestion),
    proposals: jobState === 'completed' ? [suggestion.proposal] : [],
  });
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), window.location.origin);
      const path = url.pathname;
      const intercepted = intercept?.(url, init);
      if (intercepted) return intercepted;
      if (path.endsWith('/access/current-actor')) return Response.json(actor);
      if (path.endsWith('/companies'))
        return Response.json([actor.activeCompany]);
      if (path.endsWith('/clients'))
        return Response.json([
          {
            id: project.clientAccountId,
            displayName: project.clientDisplayName,
          },
        ]);
      if (path.endsWith('/projects')) return Response.json([project]);
      if (path.endsWith(`/projects/${project.id}`))
        return Response.json(project);
      if (path.endsWith('/dossier-analysis'))
        return Response.json({
          format: 'DOSSIER_ANALYSIS/1',
          sources: [source],
          runs: [run],
          runsNextCursor: null,
        });
      if (path.endsWith('/dossier-analysis/inventory'))
        return Response.json({ items: [] });
      if (path.endsWith('/dossier-analysis/harness'))
        return Response.json({
          state: harness ? 'connected' : 'disconnected',
          account: harness ? 'fictional-plan@example.test' : null,
          models: harness
            ? [{ id: 'example-model', label: 'Fictional model' }]
            : [],
        });
      if (path.endsWith('/dossier-analysis/harness/jobs')) {
        if (!harness || init?.method !== 'POST')
          return Response.json({ items: started ? [job()] : [] });
        expect(JSON.parse(String(init.body))).toEqual({
          runId: run.id,
          model: 'example-model',
          language: 'ro',
        });
        started = true;
        return Response.json(job());
      }
      if (harness && path.endsWith(`/jobs/${jobId}/advance`)) {
        processed++;
        if (processed === 2) jobState = 'completed';
        return Response.json(job());
      }
      if (harness && path.endsWith(`/jobs/${jobId}/import`)) {
        files.push(suggestion);
        return Response.json({ ids: [suggestion.id] });
      }
      if (path.endsWith('/intake-batches'))
        return Response.json({ items: [], nextBefore: null });
      if (path.endsWith(`/runs/${run.id}/search`)) {
        searches.push(url.searchParams.get('mode') ?? '');
        return Response.json({
          snapshotHash: run.snapshotHash,
          truncated: false,
          nextCursor: null,
          hits: [{ source, passage, reason: 'literal' }],
        });
      }
      if (
        path.endsWith(`/runs/${run.id}/suggestions`) &&
        init?.method === 'POST'
      ) {
        expect(JSON.parse(String(init.body))).toEqual({
          snapshotHash: run.snapshotHash,
          suggestions: [suggestion.proposal],
        });
        files.push(suggestion);
        return Response.json({ ids: [suggestion.id] });
      }
      const reviewed = files.find((item) =>
        path.endsWith(`/suggestions/${item.id}/reviews`),
      );
      if (reviewed && init?.method === 'POST') {
        const body: unknown = JSON.parse(String(init.body));
        decisions.push({
          id: reviewed.id,
          body,
          key: new Headers(init.headers).get('Idempotency-Key'),
        });
        return Response.json({
          id: reviewed.id,
          revision: decisions.filter((decision) => decision.id === reviewed.id)
            .length,
        });
      }
      if (path.endsWith(`/runs/${run.id}`))
        return Response.json({
          ...run,
          sources: [source],
          candidates: [],
          comparisons,
          suggestions: files.map((item) => {
            const reviews = decisions
              .filter(({ id }) => id === item.id)
              .map(({ body }, index) => ({
                ...(typeof body === 'object' && body !== null ? body : {}),
                revision: index + 1,
                recordedAt: run.createdAt,
                actorDisplayName: 'Fictional Reviewer',
              }));
            return { ...item, revision: reviews.length, reviews };
          }),
          coverage: {
            truncatedCandidates: false,
            truncatedComparisons: false,
            missingDocuments: [],
            fields: [],
          },
        });
      return Response.json({}, { status: 404 });
    }),
  );
  return { decisions, searches };
}

async function openAnalysis(appInterface: (typeof appInterfaces)[number]) {
  window.history.replaceState(null, '', '/#projects');
  renderInInterface(
    appInterface,
    <App identity={deterministicBrowserIdentity()} />,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: /Fictional audit dossier/ }),
  );
  fireEvent.click(await screen.findByRole('tab', { name: 'Dossier analysis' }));
  return within(
    await screen.findByRole('region', { name: 'Dossier analysis' }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe.each(appInterfaces)(
  'Dossier analysis in the %s interface',
  (appInterface) => {
    it('shows the exact source context when reviewing a proposal', async () => {
      serveDossier();
      const analysis = await openAnalysis(appInterface);
      fireEvent.click(
        await analysis.findByRole('button', { name: 'Open run' }),
      );
      if (appInterface === 'clarity') {
        fireEvent.click(
          await analysis.findByRole('button', { name: 'Verify proposals' }),
        );
        fireEvent.click(
          await analysis.findByRole('button', { name: /Example Works/ }),
        );
        const excerpt = await analysis.findByRole('figure', {
          name: /Example registration/,
        });
        expect(excerpt.querySelector('mark')).toHaveTextContent(
          'Example Works',
        );
        expect(excerpt).toHaveTextContent(passage.text);
        expect(
          within(excerpt).getByRole('button', { name: 'Open original' }),
        ).toBeVisible();
      } else {
        expect(await analysis.findByText(passage.text)).toBeVisible();
      }
    });

    it('searches the open run in each existing evidence mode', async () => {
      const api = serveDossier();
      const analysis = await openAnalysis(appInterface);
      fireEvent.click(
        await analysis.findByRole('button', { name: 'Open run' }),
      );
      fireEvent.change(await analysis.findByLabelText('Query'), {
        target: { value: 'Example Works' },
      });
      for (const mode of ['Literal', 'Lexical', 'Fuzzy']) {
        selectOptionByLabel(
          analysis.getByRole('combobox', { name: 'Search evidence' }),
          mode,
        );
        fireEvent.click(analysis.getByRole('button', { name: 'Search' }));
        expect(
          await analysis.findByText(passage.text, { exact: true }),
        ).toBeVisible();
      }
      expect(api.searches).toEqual(['literal', 'lexical', 'fuzzy']);
    });

    it('imports a JSON proposal and preserves confirm, reject and correct decisions', async () => {
      const api = serveDossier({ editor: true, items: [] });
      const analysis = await openAnalysis(appInterface);
      fireEvent.click(
        await analysis.findByRole('button', { name: 'Open run' }),
      );
      const file = new File([], 'proposal.json', { type: 'application/json' });
      Object.defineProperty(file, 'text', {
        value: async () =>
          JSON.stringify({
            snapshotHash: run.snapshotHash,
            suggestions: [suggestion.proposal],
          }),
      });
      const input = await analysis.findByLabelText('Import proposal JSON');
      fireEvent.change(input, { target: { files: [file] } });
      const upload = input.closest('fieldset');
      if (!upload) throw new Error('Missing proposal upload form.');
      fireEvent.click(within(upload).getByRole('button', { name: 'Submit' }));
      async function review(decision: 'Confirm' | 'Reject' | 'Correct') {
        if (appInterface === 'clarity') {
          const verify = analysis.queryByRole('button', {
            name: 'Verify proposals',
          });
          if (verify) {
            await waitFor(() => expect(verify).toBeEnabled());
            fireEvent.click(verify);
          }
          const item = await analysis.findByRole('button', {
            name: /Example Works/,
          });
          if (item.getAttribute('aria-expanded') === 'false')
            fireEvent.click(item);
          expect(
            analysis
              .getByRole('figure', { name: /registration.pdf/ })
              .querySelector('mark'),
          ).toHaveTextContent('Example Works');
        }
        if (decision === 'Correct')
          fireEvent.change(analysis.getByLabelText('Replacement value'), {
            target: { value: 'Corrected Works' },
          });
        const button = await analysis.findByRole('button', {
          name: decision,
        });
        await waitFor(() => expect(button).toBeEnabled());
        fireEvent.click(button);
      }
      await review('Confirm');
      await waitFor(() => expect(api.decisions).toHaveLength(1));
      await review('Reject');
      await waitFor(() => expect(api.decisions).toHaveLength(2));
      await review('Correct');
      await waitFor(() =>
        expect(api.decisions.map(({ body }) => body)).toEqual([
          { expectedRevision: 0, decision: 'confirm' },
          { expectedRevision: 1, decision: 'reject' },
          {
            expectedRevision: 2,
            decision: 'correct',
            replacementValue: 'Corrected Works',
          },
        ]),
      );
      if (appInterface === 'clarity') {
        // Confirm approves the original proposal, so both values stay visible.
        const original = await analysis.findByText(
          'Value originally proposed (Confirm approves this one)',
        );
        expect(original.nextElementSibling).toHaveTextContent('Example Works');
        const corrected = analysis.getByText('Corrected value');
        expect(corrected.nextElementSibling).toHaveTextContent(
          'Corrected Works',
        );
      }
    });

    it('imports a completed two-batch ChatGPT review as proposals for separate human verification', async () => {
      const api = serveDossier({ editor: true, items: [], harness: true });
      const analysis = await openAnalysis(appInterface);
      fireEvent.click(
        await analysis.findByRole('button', { name: 'Open run' }),
      );
      const review = within(
        await analysis.findByRole('region', {
          name: 'Document review with ChatGPT',
        }),
      );
      expect(
        await review.findByText(
          'Connected account: fictional-plan@example.test',
        ),
      ).toBeVisible();
      const start = review.getByRole('button', {
        name: 'Start document review',
      });
      expect(start).toBeDisabled();
      fireEvent.click(review.getByRole('checkbox'));
      fireEvent.click(start);
      expect(
        await review.findByText('Review completed', undefined, {
          timeout: 5000,
        }),
      ).toBeVisible();
      expect(review.getByRole('progressbar')).toHaveAttribute('value', '2');
      fireEvent.click(
        review.getByRole('button', { name: 'Import proposals for review' }),
      );
      if (appInterface === 'clarity') {
        fireEvent.click(
          await analysis.findByRole('button', { name: 'Verify proposals' }),
        );
        fireEvent.click(
          await analysis.findByRole('button', {
            name: /Example Works.*Verbatim/,
          }),
        );
        expect(
          analysis
            .getByRole('figure', { name: /registration.pdf/ })
            .querySelector('mark'),
        ).toHaveTextContent('Example Works');
      } else {
        expect(
          await analysis.findByRole('button', { name: 'Confirm' }),
        ).toBeVisible();
      }
      expect(api.decisions).toEqual([]);
    });
  },
);

it('only groups verbatim proposals after opening every eligible citation', async () => {
  const second = proposal(
    '10000000-0000-4000-8000-000000000008',
    'reference',
    'May',
    'May',
  );
  const inferred = proposal(
    '10000000-0000-4000-8000-000000000009',
    'auditDate',
    '2026-05',
    'May',
  );
  const conflicting = proposal(
    '10000000-0000-4000-8000-000000000010',
    'scope',
    'May',
    'May',
  );
  const other = proposal(
    '10000000-0000-4000-8000-000000000011',
    'scope',
    'Example Works',
    'Example Works',
  );
  const missing = {
    ...proposal('10000000-0000-4000-8000-000000000012', 'address', '', 'May'),
    proposal: {
      ...inferred.proposal,
      field: 'address',
      value: 'Unknown address',
      citations: [],
    },
  };
  const unclear = proposal(
    '10000000-0000-4000-8000-000000000013',
    'auditType',
    'Filing',
    'Filing',
  );
  const [leftQuote] = unclear.proposal.citations;
  const [rightQuote] = second.proposal.citations;
  if (!leftQuote || !rightQuote) throw new Error('Missing synthetic citation.');
  const compared = {
    field: 'auditType',
    normalizationState: 'normalized',
    event: null,
  } as const;
  const api = serveDossier({
    editor: true,
    items: [suggestion, second, inferred, conflicting, other, missing, unclear],
    comparisons: [
      {
        field: 'auditType',
        left: { ...compared, value: 'Filing', citation: leftQuote },
        right: { ...compared, value: 'May', citation: rightQuote },
        outcome: 'clarify',
        basis: 'prose',
      },
    ],
  });
  const analysis = await openAnalysis('clarity');
  fireEvent.click(await analysis.findByRole('button', { name: 'Open run' }));
  fireEvent.click(
    await analysis.findByRole('button', { name: 'Verify proposals' }),
  );
  const group = analysis.getByRole('button', {
    name: 'Confirm verbatim proposals',
  });
  expect(group).toBeDisabled();
  expect(
    analysis.getByRole('button', { name: /2026-05.*Inferred/ }),
  ).toBeVisible();
  expect(
    analysis.getByRole('button', { name: /Filing.*Inferred/ }),
  ).toBeVisible();
  expect(
    analysis.getAllByRole('button', { name: /Contradictory/ }),
  ).toHaveLength(2);
  fireEvent.click(analysis.getByRole('button', { name: /Missing/ }));
  expect(analysis.getByText('No cited passage is available.')).toBeVisible();
  expect(analysis.getByRole('button', { name: 'Confirm' })).toBeDisabled();
  fireEvent.click(
    analysis.getByRole('button', { name: /Example Works.*Verbatim/ }),
  );
  expect(group).toBeDisabled();
  fireEvent.click(analysis.getByRole('button', { name: /May.*Verbatim/ }));
  expect(group).toBeEnabled();
  fireEvent.click(group);
  await waitFor(() =>
    expect(api.decisions.map(({ id }) => id)).toEqual([
      suggestion.id,
      second.id,
    ]),
  );
  expect(
    api.decisions.every(
      ({ body }) =>
        JSON.stringify(body) === '{"expectedRevision":0,"decision":"confirm"}',
    ),
  ).toBe(true);
});

it('holds app and Project navigation until a source removal is acknowledged', async () => {
  const removal = deferred<Response>();
  const deleteSource = vi.fn(() => removal.promise);
  serveDossier({
    editor: true,
    intercept: (url, init) =>
      url.pathname.endsWith(`/sources/${source.id}`) &&
      init?.method === 'DELETE'
        ? deleteSource()
        : undefined,
  });
  const analysis = await openAnalysis('clarity');
  fireEvent.click(await analysis.findByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(deleteSource).toHaveBeenCalledOnce());
  expect(
    screen.getByRole('button', { name: 'Back to Projects' }),
  ).toBeDisabled();
  expect(screen.getByRole('tab', { name: 'Tasks' })).toBeDisabled();
  const today = within(
    screen.getByRole('navigation', { name: 'Primary navigation' }),
  ).getByRole('link', { name: 'Today' });
  fireEvent.click(today);
  expect(window.location.hash).toBe('#projects');
  removal.resolve(Response.json({ id: source.id }));
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Back to Projects' }),
    ).toBeEnabled(),
  );
  fireEvent.click(today);
  expect(window.location.hash).toBe('#overview');
});
