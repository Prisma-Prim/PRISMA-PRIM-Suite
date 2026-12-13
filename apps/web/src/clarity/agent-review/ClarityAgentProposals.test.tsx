import { strToU8, Zip, ZipPassThrough, zipSync } from 'fflate';
import { render as renderInLocale } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { deterministicBrowserIdentity } from '../../access-composition';
import type { ActorContext } from '../../access-types';
import { companyGrants } from '../../access/company-grants.test-fixture';
import { deferred } from '../../production-shell/production-shell-context.test-fixtures';
import {
  InterfaceLocaleProvider,
  interfaceLocaleStorageKey,
  type InterfaceLocale,
} from '../../localization/interface-locale';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '../../test/render-with-interface-locale';
import { selectOption } from '../../test/select-option';
import { ClarityAgentProposals } from './ClarityAgentProposals';

// Fictional reviewer, Case, draft and pieces; no real Client data.
const actor: ActorContext = {
  internalUserId: '00000000-0000-4000-8000-000000002601',
  workspaceMembershipId: '00000000-0000-4000-8000-000000003601',
  workspaceId: '00000000-0000-4000-8000-000000004601',
  workspaceName: 'Fictional Workspace',
  displayName: 'Ana Fictiv',
  email: 'ana@example.test',
  active: true,
  workspacePermissions: [],
  activeCompany: {
    id: '00000000-0000-4000-8000-000000001601',
    displayName: 'Fictional Certification Body',
    grants: [],
  },
};
const CASE_ID = '00000000-0000-4000-8000-000000005601';
const DRAFT_ID = '00000000-0000-4000-8000-000000006601';
const COPY_PIECE = '00000000-0000-4000-8000-000000007601';
const GENERATED_PIECE = '00000000-0000-4000-8000-000000007602';
const REVIEWER = {
  membershipId: '00000000-0000-4000-8000-000000003602',
  displayName: 'Ion Fictiv',
};
const HASH = 'a'.repeat(64);

function citation(input: {
  pieceId: string;
  provenance: string;
  origin: string;
  approval: string;
  quote: string;
  category?: string;
  locator?: string;
}) {
  return {
    pieceId: input.pieceId,
    documentTitle: 'Fictional questionnaire',
    category: input.category ?? 'document:questionnaire',
    sha256: HASH,
    provenance: input.provenance,
    origin: input.origin,
    approval: input.approval,
    locator: input.locator ?? 'page:1',
    quote: input.quote,
    passage: {
      text: `Applicant: ${input.quote}.`,
      sha256: HASH,
      start: 0,
      end: `Applicant: ${input.quote}.`.length,
      truncated: false,
    },
    original: {
      documentId: '00000000-0000-4000-8000-000000008601',
      versionId: '00000000-0000-4000-8000-000000009601',
      representationId: '00000000-0000-4000-8000-00000000a601',
      fileName: 'fictional-questionnaire.pdf',
    },
  };
}

function draft(overrides: Record<string, unknown> = {}) {
  return {
    draftId: DRAFT_ID,
    family: 'certification-application',
    modelVersion: 'prisma-iso22000-2018-application/v2',
    status: 'in_review',
    revision: 2,
    createdAt: '2026-11-07T08:00:00.000Z',
    declaredClient: 'fictional-client',
    declaredModel: 'fictional-model',
    ruleSetFingerprint: HASH,
    caseRevision: 4,
    currentCaseRevision: 4,
    applied: null,
    nativeStep: {
      state: 'recorded',
      validationAct: 'application_review_accepted',
    },
    fields: [
      {
        key: 'declaredLegalName',
        labelKey: 'declaredLegalName',
        evidence: 'cited',
        status: 'proposed',
        proposedValue: 'Lactis Demo SRL',
        currentValue: 'Lactis Demo Old SRL',
        outcome: 'flagged',
        codes: ['technical_copy_evidence'],
        rules: [],
        rationale: null,
        citations: [
          citation({
            pieceId: COPY_PIECE,
            provenance: 'declared_technical_copy',
            origin: 'received',
            approval: 'official',
            quote: 'Lactis Demo SRL',
          }),
        ],
        reviews: [],
      },
      {
        key: 'requestedScope',
        labelKey: 'requestedScope',
        evidence: 'cited',
        status: 'proposed',
        proposedValue: null,
        currentValue: 'Pasteurised milk',
        outcome: 'rejected',
        codes: ['generated_source'],
        rules: [],
        rationale: null,
        citations: [
          citation({
            pieceId: GENERATED_PIECE,
            provenance: 'declared_generated',
            origin: 'generated',
            approval: 'draft',
            quote: 'Pasteurised milk and yoghurt',
            category: 'case:plan',
            locator: 'word/document.xml#table:2/row:3',
          }),
        ],
        reviews: [],
      },
      {
        key: 'totalHeadcount',
        labelKey: 'totalHeadcount',
        evidence: 'cited',
        status: 'proposed',
        proposedValue: '130',
        currentValue: '120',
        outcome: 'accepted',
        codes: [],
        rules: [],
        rationale: null,
        citations: [],
        reviews: [
          {
            reviewId: '00000000-0000-4000-8000-00000000b601',
            draftRevision: 1,
            decision: 'accept',
            replacementValue: null,
            reasonCode: null,
            scope: 'case_exception',
            note: null,
            actor: REVIEWER,
            recordedAt: '2026-11-07T09:00:00.000Z',
          },
        ],
      },
      {
        key: 'sites',
        labelKey: 'sites',
        evidence: 'human',
        status: 'to_complete',
        proposedValue: null,
        currentValue: 'Str. Exemplu 1 — Dairy plant',
        outcome: 'accepted',
        codes: [],
        rules: [],
        rationale: null,
        citations: [],
        reviews: [],
      },
    ],
    ...overrides,
  };
}

type Route = (request: {
  method: string;
  body: unknown;
  key: string | null;
}) => Response;

function stubServer(drafts: unknown[], writes: Record<string, Route> = {}) {
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input.toString(), window.location.origin);
    const method = init?.method ?? 'GET';
    if (method === 'GET' && url.pathname.endsWith(`/cases/${CASE_ID}/drafts`))
      return Response.json({ caseId: CASE_ID, currentCaseRevision: 4, drafts });
    const route = writes[url.pathname];
    if (route && method === 'POST')
      return route({
        method,
        body: JSON.parse(String(init?.body)),
        key: new Headers(init?.headers).get('idempotency-key'),
      });
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function renderProposals(onOpenNativeForm = vi.fn()) {
  return render(
    <ClarityAgentProposals
      access={{ actor, identity: deterministicBrowserIdentity() }}
      caseId={CASE_ID}
      busy={false}
      onApplied={vi.fn()}
      onOpenNativeForm={onOpenNativeForm}
    />,
  );
}

/** The register in another interface language than English. */
function renderProposalsIn(locale: InterfaceLocale) {
  localStorage.setItem(interfaceLocaleStorageKey, locale);
  onTestFinished(() => localStorage.setItem(interfaceLocaleStorageKey, 'en'));
  return renderInLocale(
    <InterfaceLocaleProvider>
      <ClarityAgentProposals
        access={{ actor, identity: deterministicBrowserIdentity() }}
        caseId={CASE_ID}
        busy={false}
        onApplied={vi.fn()}
        onOpenNativeForm={vi.fn()}
      />
    </InterfaceLocaleProvider>,
  );
}

/** A cited field of the application, by default the agent's address proposal. */
function citedField(overrides: Record<string, unknown> = {}) {
  return {
    key: 'declaredAddress',
    labelKey: 'declaredAddress',
    evidence: 'cited',
    status: 'proposed',
    proposedValue: 'str. Depozitului 7, mun. Chișinău',
    currentValue: null,
    outcome: 'accepted',
    codes: [],
    rules: [],
    rationale: null,
    citations: [],
    reviews: [],
    ...overrides,
  };
}

/** Clicks Apply, then the confirmation's own button, whatever the language. */
async function applyAndConfirm(apply: string, confirm: string) {
  fireEvent.click(await screen.findByRole('button', { name: apply }));
  fireEvent.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', {
      name: confirm,
    }),
  );
}

const REVIEW_PATH = `/api/audit-assistance/drafts/${DRAFT_ID}/reviews`;
const APPLY_PATH = `/api/audit-assistance/drafts/${DRAFT_ID}/apply`;
const RECEIPT = {
  draftId: DRAFT_ID,
  revision: 3,
  reviewId: '00000000-0000-4000-8000-00000000c603',
};

async function field(name: string) {
  return within(await screen.findByRole('article', { name }));
}

/** The element holding focus; null when focus fell back to the page. */
function focusedElement(): Element | null {
  const focused = document.activeElement;
  return focused === document.body ? null : focused;
}

afterEach(() => vi.unstubAllGlobals());

describe('Agent proposals of a Case', () => {
  it('states provenance, origin, approval and a recorded-but-not-validated native step', async () => {
    stubServer([draft()]);
    renderProposals();
    const legalName = await field('Legal name');
    expect(legalName.getByText('Declared technical copy')).toBeTruthy();
    expect(legalName.getByText('Received')).toBeTruthy();
    expect(legalName.getByText('Official version')).toBeTruthy();
    expect(
      legalName.getByText(
        'The cited source is declared a technical copy, not the original.',
      ),
    ).toBeTruthy();
    const scope = await field('Requested scope');
    expect(scope.getByText('Declared generated by PRISMA')).toBeTruthy();
    expect(scope.getByText('Generated')).toBeTruthy();
    expect(scope.getByText('Draft version, not approved')).toBeTruthy();
    expect(
      scope.getByText(
        'The cited source is a document PRISMA generated: it never proves the fact it was derived from.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Recorded, not validated')).toBeTruthy();
    expect(
      screen.getByText('Validation act: an accepted application review.'),
    ).toBeTruthy();
    expect(screen.queryByText('Validated')).toBeNull();
    // The current value and the proposal are both shown, with the difference.
    expect(legalName.getByText('Lactis Demo Old SRL').tagName).toBe('DEL');
    expect(
      legalName.getByText('Lactis Demo SRL', { selector: 'ins' }),
    ).toBeTruthy();
    // A rejected proposal cannot be accepted.
    expect(
      scope.getByRole('button', { name: 'Accept' }).hasAttribute('disabled'),
    ).toBe(true);
  });

  it('names each cited piece and the place of its passage in words, never as a code', async () => {
    stubServer([draft()]);
    renderProposals();
    const legalName = await field('Legal name');
    expect(
      legalName.getByText('Project document: Questionnaire reference · Page 1'),
    ).toBeTruthy();
    const scope = await field('Requested scope');
    expect(
      scope.getByText('Case attachment: Audit plan · Table 2, row 3'),
    ).toBeTruthy();
    expect(
      screen.queryByText(/document:questionnaire|case:plan|page:1|#table:/u),
    ).toBeNull();
  });

  it('accepts a field against the shown draft revision with an idempotency key', async () => {
    const reviews = vi.fn<Route>(() =>
      Response.json(
        {
          draftId: DRAFT_ID,
          revision: 3,
          reviewId: '00000000-0000-4000-8000-00000000c601',
        },
        { status: 201 },
      ),
    );
    stubServer([draft()], {
      [`/api/audit-assistance/drafts/${DRAFT_ID}/reviews`]: reviews,
    });
    renderProposals();
    fireEvent.click(
      (await field('Legal name')).getByRole('button', { name: 'Accept' }),
    );
    await waitFor(() => expect(reviews).toHaveBeenCalledTimes(1));
    const [request] = reviews.mock.calls[0] ?? [];
    expect(request?.body).toEqual({
      expectedRevision: 2,
      fieldKey: 'declaredLegalName',
      decision: 'accept',
      scope: 'case_exception',
    });
    expect(request?.key).toMatch(/^[0-9a-f-]{36}$/u);
    expect(await screen.findByText('Decision recorded.')).toBeTruthy();
  });

  it('requires a reason before a rejection is sent', async () => {
    const reviews = vi.fn<Route>(() =>
      Response.json(
        {
          draftId: DRAFT_ID,
          revision: 3,
          reviewId: '00000000-0000-4000-8000-00000000c602',
        },
        { status: 201 },
      ),
    );
    stubServer([draft()], {
      [`/api/audit-assistance/drafts/${DRAFT_ID}/reviews`]: reviews,
    });
    renderProposals();
    const legalName = await field('Legal name');
    fireEvent.click(legalName.getByRole('button', { name: 'Reject' }));
    fireEvent.click(
      legalName.getByRole('button', { name: 'Record rejection' }),
    );
    expect(legalName.getByText('Choose a reason.')).toBeTruthy();
    expect(reviews).not.toHaveBeenCalled();
    selectOption(legalName.getByRole('combobox'), 'wrong_source');
    fireEvent.click(legalName.getByLabelText('Recurring error'));
    fireEvent.click(
      legalName.getByRole('button', { name: 'Record rejection' }),
    );
    await waitFor(() => expect(reviews).toHaveBeenCalledTimes(1));
    expect(reviews.mock.calls[0]?.[0].body).toEqual({
      expectedRevision: 2,
      fieldKey: 'declaredLegalName',
      decision: 'reject',
      reasonCode: 'wrong_source',
      scope: 'recurring',
    });
  });

  it('disables Apply with the reason when the Case changed since the draft', async () => {
    stubServer([draft({ currentCaseRevision: 5 })]);
    renderProposals();
    const apply = await screen.findByRole('button', {
      name: 'Apply reviewed values',
    });
    expect(apply.hasAttribute('disabled')).toBe(true);
    expect(
      screen.getByText(
        'Apply is unavailable: the Case changed since this proposal was prepared.',
      ),
    ).toBeTruthy();
  });

  it('keeps the draft that made the latest Case change in view when the Case reloads after Apply', async () => {
    // Apply reloads the Case, which mounts the register again: the draft
    // applied as the current Case revision must stay shown, not a stale one.
    stubServer([
      draft({
        draftId: '00000000-0000-4000-8000-000000006602',
        family: 'certificate-data',
        modelVersion: 'prisma-iso22000-2018-certificate-data/v1',
        caseRevision: 3,
        fields: [],
      }),
      draft({
        status: 'applied',
        applied: {
          caseRevision: 4,
          at: '2026-11-07T10:00:00.000Z',
          by: REVIEWER,
        },
      }),
    ]);
    renderProposals();
    const shown = await screen.findByRole('article', {
      name: /^Certification application · model /u,
    });
    expect(
      within(shown).getByText(/Applied .* by Ion Fictiv as Case revision 4\./u),
    ).toBeTruthy();
    expect(within(shown).getByText('Recorded, not validated')).toBeTruthy();
    expect(
      screen.queryByRole('article', { name: /^Certificate data · model /u }),
    ).toBeNull();
  });

  it('downloads the draft’s non-official review export in the interface language', async () => {
    const fetch = stubServer([draft()]);
    const pdf = new TextEncoder().encode('%PDF-1.7 fictional');
    const drafts = fetch.getMockImplementation();
    fetch.mockImplementation(async (input, init) => {
      const url = new URL(input.toString(), window.location.origin);
      if (url.pathname.endsWith(`/audit-assistance/drafts/${DRAFT_ID}/export`))
        return new Response(pdf, {
          headers: { 'content-type': 'application/pdf' },
        });
      return drafts ? drafts(input, init) : new Response(null, { status: 404 });
    });
    const saved = vi.fn();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        saved(this.download);
      });
    // jsdom has no object URLs; the saved file name is what matters here.
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: () => 'blob:fictional',
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: () => undefined,
    });
    onTestFinished(() => click.mockRestore());
    renderProposals();
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Export for review (non-official)',
      }),
    );
    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith(
        `agent-proposal-${DRAFT_ID.slice(0, 8)}.pdf`,
      ),
    );
    const exported = fetch.mock.calls
      .map(([input]) => new URL(input.toString(), window.location.origin))
      .find((url) => url.pathname.endsWith('/export'));
    expect(exported?.pathname).toBe(
      `/api/audit-assistance/drafts/${DRAFT_ID}/export`,
    );
    expect(exported?.searchParams.get('language')).toBe('en');
    expect(
      screen.queryByText('The review export could not be downloaded.'),
    ).toBeNull();
  });

  it('sends the first record of a form to its native form instead of Apply, keeping the reviewed values in view', async () => {
    stubServer([
      draft({
        family: 'stage-1-plan',
        modelVersion: 'prisma-iso22000-2018-stage-plan/v1',
        nativeStep: {
          state: 'not_recorded',
          validationAct: 'no_validation_act',
        },
      }),
    ]);
    const openNativeForm = vi.fn();
    renderProposals(openNativeForm);
    const proposal = await screen.findByRole('article', {
      name: /^Stage 1 plan · model /u,
    });
    expect(
      within(proposal).getByText(
        'This form has no record yet. Its first record needs fields only a person fills in, so it is made in the native form; the reviewed values and their evidence stay here for you to copy.',
      ),
    ).toBeTruthy();
    expect(
      within(proposal).queryByRole('button', { name: 'Apply reviewed values' }),
    ).toBeNull();
    // The proposed value and its cited passage stay next to the explanation.
    const legalName = await field('Legal name');
    expect(
      legalName.getByText('Lactis Demo SRL', { selector: 'ins' }),
    ).toBeTruthy();
    expect(
      legalName.getByText('Lactis Demo SRL', { selector: 'mark' }),
    ).toBeTruthy();
    fireEvent.click(
      within(proposal).getByRole('button', {
        name: 'Open the native form: Stage 1 plan',
      }),
    );
    expect(openNativeForm).toHaveBeenCalledWith('stage-1-plan', DRAFT_ID);
  });

  it('says plainly when the review export cannot be downloaded', async () => {
    stubServer([draft()]);
    renderProposals();
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Export for review (non-official)',
      }),
    );
    expect(
      await screen.findByText('The review export could not be downloaded.'),
    ).toBeTruthy();
  });

  it('says nothing was written when the reviewed values already match the native record', async () => {
    stubServer([draft()], {
      [`/api/audit-assistance/drafts/${DRAFT_ID}/apply`]: () =>
        Response.json(
          {
            code: 'nothing_to_apply',
            message:
              'The reviewed values already match the native record; nothing was written.',
          },
          { status: 409 },
        ),
    });
    renderProposals();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Apply reviewed values' }),
    );
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Apply',
      }),
    );
    expect(
      await screen.findByText(
        'Refused: no field is accepted or corrected, or the reviewed values already match the recorded form. Nothing was written.',
      ),
    ).toBeTruthy();
  });

  it('shows a stale Case refusal plainly', async () => {
    stubServer([draft()], {
      [`/api/audit-assistance/drafts/${DRAFT_ID}/apply`]: () =>
        Response.json({ code: 'stale_case' }, { status: 409 }),
    });
    renderProposals();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Apply reviewed values' }),
    );
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Apply',
      }),
    );
    const refusal = (
      await screen.findByText(
        'Refused: the Case changed since this proposal was prepared. Nothing was written.',
      )
    ).closest<HTMLElement>('[role="alert"]');
    if (!refusal) throw new Error('The refusal is an alert.');
    // Shown where the reviewer acted: after every field, right above Apply,
    // never at the head of a long draft scrolled out of view.
    const following = (earlier: Node, later: Node) =>
      (earlier.compareDocumentPosition(later) &
        Node.DOCUMENT_POSITION_FOLLOWING) !==
      0;
    const fields = screen
      .getAllByRole('article')
      .filter((article) =>
        article.parentElement?.closest('.clarity-agent-fields'),
      );
    expect(fields.length).toBeGreaterThan(0);
    for (const article of fields)
      expect(following(article, refusal)).toBe(true);
    expect(
      following(
        refusal,
        screen.getByRole('button', { name: 'Apply reviewed values' }),
      ),
    ).toBe(true);
  });

  it('moves focus to the refusal next to Apply once the confirmation closes', async () => {
    stubServer([draft()], {
      [`/api/audit-assistance/drafts/${DRAFT_ID}/apply`]: () =>
        Response.json({ code: 'stale_case' }, { status: 409 }),
    });
    renderProposals();
    const apply = await screen.findByRole('button', {
      name: 'Apply reviewed values',
    });
    apply.focus();
    fireEvent.click(apply);
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Apply',
      }),
    );
    // The dialog closes while Apply is disabled by the write: focus would
    // fall back to the page instead of the outcome.
    const refusal = await screen.findByText(
      'Refused: the Case changed since this proposal was prepared. Nothing was written.',
    );
    await waitFor(() => expect(focusedElement()?.contains(refusal)).toBe(true));
  });

  it('moves focus to the applied outcome when the Case reloads after Apply and mounts the register again', async () => {
    stubServer([
      draft({
        status: 'applied',
        applied: {
          caseRevision: 4,
          at: '2026-11-07T10:00:00.000Z',
          by: REVIEWER,
        },
      }),
    ]);
    // The reload unmounted the register, so focus fell back to the page.
    renderProposals();
    const shown = await screen.findByRole('article', {
      name: /^Certification application · model /u,
    });
    const outcome = within(shown).getByText(
      /Applied .* by Ion Fictiv as Case revision 4\./u,
    );
    await waitFor(() => expect(focusedElement()?.contains(outcome)).toBe(true));
  });

  it('never takes focus from a control the reviewer is on', async () => {
    stubServer([
      draft({
        status: 'applied',
        applied: {
          caseRevision: 4,
          at: '2026-11-07T10:00:00.000Z',
          by: REVIEWER,
        },
      }),
    ]);
    const elsewhere = document.createElement('button');
    document.body.append(elsewhere);
    elsewhere.focus();
    try {
      renderProposals();
      await screen.findByRole('article', {
        name: /^Certification application · model /u,
      });
      expect(document.activeElement).toBe(elsewhere);
    } finally {
      elsewhere.remove();
    }
  });

  it('names each native refusal reason by its code, and a reason it does not know plainly', async () => {
    const apply = vi.fn<Route>(() =>
      Response.json(
        {
          code: 'native_refused',
          failures: [
            {
              code: 'INVALID_CERTIFICATION_INPUT',
              message: 'Sites are required.',
            },
            {
              code: 'CERTIFICATION_STAGE_DEVIATION_NOTE',
              message: 'Explain on-site days that differ.',
            },
            { code: 'A_REASON_ADDED_LATER', message: 'Something new.' },
          ],
        },
        { status: 409 },
      ),
    );
    stubServer([draft()], {
      [`/api/audit-assistance/drafts/${DRAFT_ID}/apply`]: apply,
    });
    renderProposals();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Apply reviewed values' }),
    );
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Apply',
      }),
    );
    const alert = await screen.findByRole('alert');
    expect(
      within(alert)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'The native form needs a value it does not have yet, or a value is not in the form it accepts. Open the native form to see which.',
      'The on-site auditor-days and the deviation note do not agree with the confirmed audit duration: a note is needed exactly when the days differ, and only a person writes it.',
      'The native form refused these values for a reason this screen cannot name. Open the native form to see it.',
    ]);
    expect(within(alert).queryByText(/Sites are required/u)).toBeNull();
    expect(apply.mock.calls[0]?.[0].body).toEqual({ expectedRevision: 2 });
  });

  it('never presents an applied draft as validated', async () => {
    stubServer([
      draft({
        status: 'applied',
        currentCaseRevision: 5,
        applied: {
          caseRevision: 5,
          at: '2026-11-07T10:00:00.000Z',
          by: REVIEWER,
        },
      }),
    ]);
    renderProposals();
    expect(
      await screen.findByText(
        /Applying only records the values in the native form; it never validates them\./u,
      ),
    ).toBeTruthy();
    expect(screen.getByText('Recorded, not validated')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Apply reviewed values' }),
    ).toBeNull();
  });
});

describe('Agent proposals: what the reviewer typed and what the server refused', () => {
  it('keeps the line breaks of a correction to a multiline field', async () => {
    const reviews = vi.fn<Route>(() => Response.json(RECEIPT, { status: 201 }));
    stubServer([draft({ fields: [citedField()] })], {
      [REVIEW_PATH]: reviews,
    });
    renderProposals();
    const address = await field('Address');
    fireEvent.click(address.getByRole('button', { name: 'Correct' }));
    const value = address.getByLabelText('Correct value');
    fireEvent.change(value, {
      target: { value: 'str. Exemplului 12\nmun. Bălți' },
    });
    selectOption(address.getByRole('combobox'), 'wrong_source');
    fireEvent.click(address.getByRole('button', { name: 'Record correction' }));
    await waitFor(() => expect(reviews).toHaveBeenCalledTimes(1));
    expect(reviews.mock.calls[0]?.[0].body).toMatchObject({
      replacementValue: 'str. Exemplului 12\nmun. Bălți',
    });
    expect(value.tagName).toBe('TEXTAREA');
  });

  it('shows a change of letter case or accents as a difference, since Apply writes it', async () => {
    stubServer([
      draft({
        fields: [
          citedField({
            key: 'declaredLegalName',
            labelKey: 'declaredLegalName',
            proposedValue: 'LACTIS DEMO SRL',
            currentValue: 'Lactis Demo SRL',
          }),
          citedField({
            proposedValue: 'mun. Bălți',
            currentValue: 'mun. Bălți'.normalize('NFD'),
          }),
        ],
      }),
    ]);
    renderProposals();
    const legalName = await field('Legal name');
    expect(
      legalName.getByText(
        'Differs from the current value only in letter case or accents',
      ),
    ).toBeTruthy();
    expect(legalName.getByText('Lactis Demo SRL').tagName).toBe('DEL');
    expect(legalName.getByText('LACTIS DEMO SRL').tagName).toBe('INS');
    // The same letters, composed differently, are the same value.
    const address = await field('Address');
    expect(address.getByText('Same as the current value')).toBeTruthy();
  });

  it('shows the readable proposals when one stored proposal cannot be read, and names the one it cannot show', async () => {
    const broken = '00000000-0000-4000-8000-000000006609';
    stubServer([
      draft(),
      draft({
        draftId: broken,
        family: 'certificate-data',
        modelVersion: 'prisma-iso22000-2018-certificate-data/v1',
        fields: [
          citedField({
            citations: [
              {
                ...citation({
                  pieceId: COPY_PIECE,
                  provenance: 'as_uploaded',
                  origin: 'received',
                  approval: 'official',
                  quote: 'str. Depozitului 7',
                }),
                quote: '   ',
              },
            ],
          }),
        ],
      }),
    ]);
    renderProposals();
    expect(
      await screen.findByRole('article', {
        name: /^Certification application · model /u,
      }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        `This proposal cannot be shown: its stored data is not valid. Proposal ${broken}.`,
      ),
    ).toBeTruthy();
    expect(
      screen.queryByText('Agent proposals could not be loaded.'),
    ).toBeNull();
  });

  it('shows a site list as long as the native application allows', async () => {
    // 20 sites of a 500-character address and activity, one per line.
    const site = `${'A'.repeat(500)} — ${'B'.repeat(500)}`;
    const sites = Array.from({ length: 20 }, () => site).join('\n');
    expect(sites).toHaveLength(20_079);
    stubServer([
      draft({
        fields: [
          {
            key: 'sites',
            labelKey: 'sites',
            evidence: 'human',
            status: 'to_complete',
            proposedValue: null,
            currentValue: sites,
            outcome: 'accepted',
            codes: [],
            rules: [],
            rationale: null,
            citations: [],
            reviews: [],
          },
        ],
      }),
    ]);
    renderProposals();
    const shown = await field('Sites');
    expect(shown.getByText(/^A{500} — B{500}/u)).toBeTruthy();
  });

  it('keeps the correction typed when the server refuses it, and closes it once recorded', async () => {
    let refuse = true;
    const reviews = vi.fn<Route>(() =>
      refuse
        ? Response.json(
            {
              code: 'invalid_value',
              message: 'The replacement value is not valid for this field.',
            },
            { status: 400 },
          )
        : Response.json(RECEIPT, { status: 201 }),
    );
    stubServer(
      [
        draft({
          fields: [
            citedField({
              key: 'declaredLegalName',
              labelKey: 'declaredLegalName',
              proposedValue: 'Lactis Demo SRL',
            }),
          ],
        }),
      ],
      { [REVIEW_PATH]: reviews },
    );
    renderProposals();
    const legalName = await field('Legal name');
    fireEvent.click(legalName.getByRole('button', { name: 'Correct' }));
    fireEvent.change(legalName.getByLabelText('Correct value'), {
      target: { value: 'Lactis Demo SA' },
    });
    selectOption(legalName.getByRole('combobox'), 'wrong_format');
    fireEvent.change(legalName.getByLabelText('Note (optional)'), {
      target: { value: 'Fictional: the statute names an SA.' },
    });
    fireEvent.click(
      legalName.getByRole('button', { name: 'Record correction' }),
    );
    await waitFor(() => expect(reviews).toHaveBeenCalledTimes(1));
    await screen.findByRole('alert');
    const form = within(
      legalName.getByRole('form', { name: 'Correct: Legal name' }),
    );
    expect(form.getByLabelText('Correct value')).toHaveProperty(
      'value',
      'Lactis Demo SA',
    );
    expect(form.getByLabelText('Note (optional)')).toHaveProperty(
      'value',
      'Fictional: the statute names an SA.',
    );
    expect(form.getByRole('combobox').textContent).toContain('Wrong format');
    expect(
      screen.getByText(
        'The native form does not accept this value. Check its format and length.',
      ),
    ).toBeTruthy();
    refuse = false;
    fireEvent.click(form.getByRole('button', { name: 'Record correction' }));
    await waitFor(() => expect(reviews).toHaveBeenCalledTimes(2));
    expect(reviews.mock.calls[1]?.[0].body).toMatchObject({
      replacementValue: 'Lactis Demo SA',
      reasonCode: 'wrong_format',
      note: 'Fictional: the statute names an SA.',
    });
    await waitFor(() =>
      expect(
        legalName.queryByRole('form', { name: 'Correct: Legal name' }),
      ).toBeNull(),
    );
  });

  it('names each field whose evidence changed when Apply is refused for it', async () => {
    stubServer([draft()], {
      [APPLY_PATH]: () =>
        Response.json(
          {
            code: 'evidence_changed',
            message:
              'The evidence of a reviewed value changed after the review; nothing was written.',
            failures: [
              { fieldKey: 'declaredLegalName', code: 'citation_not_found' },
              { fieldKey: 'totalHeadcount', code: 'generated_source' },
            ],
          },
          { status: 409 },
        ),
    });
    renderProposals();
    await applyAndConfirm('Apply reviewed values', 'Apply');
    const refusal = (
      await screen.findByText(
        'Refused: the evidence of some reviewed values changed after the review. Nothing was written.',
      )
    ).closest<HTMLElement>('[role="alert"]');
    if (!refusal) throw new Error('The refusal is an alert.');
    expect(
      within(refusal).getByText(
        'Legal name: a cited source is no longer visible to you.',
      ),
    ).toBeTruthy();
    expect(
      within(refusal).getByText(
        'Total headcount: a cited source has since been declared generated by PRISMA, so it no longer proves the value.',
      ),
    ).toBeTruthy();
  });

  it('states a native refusal in the interface language, never in the server’s English', async () => {
    stubServer([draft()], {
      [APPLY_PATH]: () =>
        Response.json(
          {
            code: 'native_refused',
            message: 'The native form refused the reviewed values.',
            failures: [
              {
                code: 'INVALID_CERTIFICATION_INPUT',
                message: 'Sites are required.',
              },
            ],
          },
          { status: 409 },
        ),
    });
    renderProposalsIn('fr');
    await applyAndConfirm('Appliquer les valeurs vérifiées', 'Appliquer');
    await screen.findByText(
      'Le formulaire natif a refusé ces valeurs. Rien n’a été écrit.',
    );
    expect(screen.queryByText(/Sites are required/u)).toBeNull();
    expect(
      screen.getByText(
        'Le formulaire natif demande une valeur qu’il n’a pas encore, ou une valeur n’a pas la forme qu’il accepte. Ouvrez le formulaire natif pour voir laquelle.',
      ),
    ).toBeTruthy();
  });
});

describe('Agent proposals: the review export download', () => {
  /** Serves the drafts, and the export as `exported` answers it. */
  function stubExport(
    exported: (url: URL) => Response | Promise<Response>,
    entry = draft(),
  ) {
    const fetch = stubServer([entry]);
    const drafts = fetch.getMockImplementation();
    fetch.mockImplementation(async (input, init) => {
      const url = new URL(input.toString(), window.location.origin);
      if (url.pathname.endsWith(`/audit-assistance/drafts/${DRAFT_ID}/export`))
        return exported(url);
      return drafts ? drafts(input, init) : new Response(null, { status: 404 });
    });
    return fetch;
  }

  /** The names of the files the register hands to the browser to save. */
  function savedFiles() {
    const saved: string[] = [];
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        saved.push(this.download);
      });
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: () => 'blob:fictional',
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: () => undefined,
    });
    onTestFinished(() => click.mockRestore());
    return saved;
  }

  async function exportDraft() {
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Export for review (non-official)',
      }),
    );
  }

  const wordButton = {
    name: 'Download Word draft (non-official)',
    exact: true,
  };
  const docxMime =
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  const packButton = {
    name: 'Download draft and evidence (ZIP)',
    exact: true,
  };

  function packResponse() {
    return new Response(
      new Uint8Array(zipSync({ 'index.txt': strToU8('Fictional review') })),
      {
        headers: { 'content-type': 'application/zip' },
      },
    );
  }

  it('saves a review ZIP carrying four 25 MiB originals', async () => {
    stubExport(
      () => {
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            const archive = new Zip((error, chunk, final) => {
              if (error) throw error;
              controller.enqueue(chunk);
              if (final) controller.close();
            });
            const block = new Uint8Array(1024 * 1024);
            for (let i = 1; i <= 4; i++) {
              const pdf = new ZipPassThrough(`source-0${i}.pdf`);
              archive.add(pdf);
              for (let n = 1; n <= 25; n++) pdf.push(block, n === 25);
            }
            archive.end();
          },
        });
        return new Response(body, {
          headers: { 'content-type': 'application/zip' },
        });
      },
      draft({ reviewPackAvailable: true }),
    );
    const saved = savedFiles();
    renderProposals();
    fireEvent.click(await screen.findByRole('button', packButton));
    await waitFor(() =>
      expect(saved).toEqual([`agent-proposal-${DRAFT_ID.slice(0, 8)}.zip`]),
    );
  });

  it('keeps a denied pack hidden independently of Word and saves no truncated ZIP', async () => {
    let response = new Response(null, { status: 404 });
    stubExport(
      () => response,
      draft({ reviewPackAvailable: true, wordReviewExportAvailable: true }),
    );
    const saved = savedFiles();
    renderProposals();
    fireEvent.click(await screen.findByRole('button', packButton));
    const message =
      'The review pack could not be downloaded. Reload proposals and check the evidence.';
    await screen.findByText(message);
    expect(screen.queryByRole('button', packButton)).toBeNull();
    expect(screen.getByRole('button', wordButton)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Reload proposals' }));
    response = new Response(new Uint8Array([80, 75, 3, 4]), {
      headers: { 'content-type': 'application/zip' },
    });
    fireEvent.click(await screen.findByRole('button', packButton));
    await screen.findByText(message);
    expect(saved).toEqual([]);
    response = packResponse();
    fireEvent.click(screen.getByRole('button', packButton));
    await waitFor(() =>
      expect(saved).toEqual([`agent-proposal-${DRAFT_ID.slice(0, 8)}.zip`]),
    );
  });

  it('discards a held review ZIP across source access loss and restoration', async () => {
    let deliver: (response: Response) => void = () => {
      throw new Error('Expected a pending download.');
    };
    const held = new Promise<Response>((resolve) => {
      deliver = resolve;
    });
    const fetch = stubExport(() => held, draft({ reviewPackAvailable: true }));
    const saved = savedFiles();
    const identity = deterministicBrowserIdentity();
    const company = actor.activeCompany;
    if (!company) throw new Error('Expected the fictional Company');
    const withSource = {
      ...actor,
      activeCompany: {
        ...company,
        grants: companyGrants({
          bundle: 'company_received_audit_source_access',
          version: 'v1',
          assignmentId: 'fixture-source',
        }),
      },
    };
    const screenFor = (current: ActorContext) => (
      <ClarityAgentProposals
        access={{ actor: current, identity }}
        caseId={CASE_ID}
        busy={false}
        onApplied={vi.fn()}
        onOpenNativeForm={vi.fn()}
      />
    );
    const view = render(screenFor(withSource));
    fireEvent.click(await screen.findByRole('button', packButton));
    const signal = () =>
      fetch.mock.calls.find(([input]) =>
        input.toString().includes('format=zip'),
      )?.[1]?.signal;
    await waitFor(() => expect(signal()?.aborted).toBe(false));
    view.rerender(screenFor(actor));
    view.rerender(screenFor(withSource));
    expect(signal()?.aborted).toBe(true);
    await act(async () => {
      deliver(packResponse());
      await held;
    });
    expect(saved).toEqual([]);
  });

  it.each([
    ['en', packButton.name],
    ['fr', 'Télécharger le brouillon et les justificatifs (ZIP)'],
    ['ro', 'Descărcați proiectul și dovezile (ZIP)'],
    ['ru', 'Скачать черновик и подтверждения (ZIP)'],
  ] as const)(
    'downloads the review ZIP only on request for the displayed revision in %s',
    async (locale, name) => {
      const fetch = stubExport(
        packResponse,
        draft({ reviewPackAvailable: true, revision: 7 }),
      );
      const saved = savedFiles();
      renderProposalsIn(locale);
      const action = await screen.findByRole('button', { name });
      const exports = () =>
        fetch.mock.calls
          .map(([input]) => new URL(input.toString(), window.location.origin))
          .filter((url) => url.pathname.endsWith('/export'));
      expect(exports()).toHaveLength(0);
      fireEvent.click(action);
      await waitFor(() =>
        expect(saved).toEqual([`agent-proposal-${DRAFT_ID.slice(0, 8)}.zip`]),
      );
      expect(exports()).toHaveLength(1);
      expect(exports()[0]?.pathname).toBe(
        `/api/audit-assistance/drafts/${DRAFT_ID}/export`,
      );
      expect(exports()[0]?.searchParams.get('format')).toBe('zip');
      expect(exports()[0]?.searchParams.get('expectedRevision')).toBe('7');
      expect(exports()[0]?.searchParams.get('language')).toBe(locale);
    },
  );

  it('does not imply Word availability when the server omits it', async () => {
    const fetch = stubExport(() => new Response(null, { status: 404 }));
    renderProposals();
    await screen.findByRole('button', {
      name: 'Export for review (non-official)',
    });
    expect(screen.queryByRole('button', wordButton)).toBeNull();
    expect(screen.queryByRole('button', packButton)).toBeNull();
    expect(
      fetch.mock.calls.some(([request]) =>
        request.toString().includes('format=docx'),
      ),
    ).toBe(false);
  });

  it('uses the explicit authorized Word route and keeps the separate PDF action', async () => {
    const fetch = stubExport(
      () =>
        new Response('fictional non-empty docx', {
          headers: { 'content-type': docxMime },
        }),
      draft({ wordReviewExportAvailable: true }),
    );
    const saved = savedFiles();
    renderProposals();
    fireEvent.click(await screen.findByRole('button', wordButton));
    await waitFor(() =>
      expect(saved).toEqual([`agent-proposal-${DRAFT_ID.slice(0, 8)}.docx`]),
    );
    const exports = fetch.mock.calls
      .map(([input]) => new URL(input.toString(), window.location.origin))
      .filter((url) => url.pathname.endsWith('/export'));
    expect(exports).toHaveLength(1);
    expect(exports[0]?.searchParams.get('language')).toBe('en');
    expect(exports[0]?.searchParams.get('format')).toBe('docx');
    expect(
      screen.getByRole('button', { name: 'Export for review (non-official)' }),
    ).toBeTruthy();
  });

  it('keeps both downloads when the reviewer requests Word and PDF together', async () => {
    stubExport(
      (url) =>
        new Response('fictional export', {
          headers: {
            'content-type':
              url.searchParams.get('format') === 'docx'
                ? docxMime
                : 'application/pdf',
          },
        }),
      draft({ wordReviewExportAvailable: true }),
    );
    const saved = savedFiles();
    renderProposals();
    const word = await screen.findByRole('button', wordButton);
    const pdf = screen.getByRole('button', {
      name: 'Export for review (non-official)',
    });
    fireEvent.click(word);
    fireEvent.click(pdf);
    const prefix = `agent-proposal-${DRAFT_ID.slice(0, 8)}`;
    await waitFor(() =>
      expect([...saved].sort()).toEqual([`${prefix}.docx`, `${prefix}.pdf`]),
    );
  });

  it.each([
    ['Word', wordButton.name, docxMime],
    ['PDF', 'Export for review (non-official)', 'application/pdf'],
  ])(
    'discards a late %s export when only Document content access changes',
    async (_, name, mime) => {
      const pending = deferred<Response>();
      const fetch = stubExport(
        () => pending.promise,
        draft({ wordReviewExportAvailable: true }),
      );
      const saved = savedFiles();
      const identity = deterministicBrowserIdentity();
      const company = actor.activeCompany;
      if (!company) throw new Error('Expected the fictional Company');
      const reader = {
        ...actor,
        activeCompany: {
          ...company,
          grants: companyGrants({
            bundle: 'company_document_content_reader',
            version: 'v1',
            assignmentId: '00000000-0000-4000-8000-00000000d601',
          }),
        },
      };
      const proposals = (current: ActorContext) => (
        <ClarityAgentProposals
          access={{ actor: current, identity }}
          caseId={CASE_ID}
          busy={false}
          onApplied={vi.fn()}
          onOpenNativeForm={vi.fn()}
        />
      );
      const view = render(proposals(reader));
      fireEvent.click(await screen.findByRole('button', { name }));
      const signal = () =>
        fetch.mock.calls.find(([input]) =>
          input.toString().includes('/export?'),
        )?.[1]?.signal;
      await waitFor(() => expect(signal()?.aborted).toBe(false));
      view.rerender(proposals(actor));
      view.rerender(proposals(reader));
      await act(async () => {
        pending.resolve(
          new Response('fictional export', {
            headers: { 'content-type': mime },
          }),
        );
        await pending.promise;
      });
      expect(saved).toEqual([]);
      expect(signal()?.aborted).toBe(true);
    },
  );

  it('lets the reviewer retry a refused Word export after reloading an eligible draft', async () => {
    let available = false;
    const entry = { ...draft(), wordReviewExportAvailable: true };
    stubExport(
      () =>
        available
          ? new Response('fictional export', {
              headers: { 'content-type': docxMime },
            })
          : new Response(null, { status: 404 }),
      entry,
    );
    const saved = savedFiles();
    renderProposals();
    fireEvent.click(await screen.findByRole('button', wordButton));
    await screen.findByText('The Word draft could not be downloaded.');
    expect(screen.queryByRole('button', wordButton)).toBeNull();
    entry.wordReviewExportAvailable = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reload proposals' }));
    await waitFor(() =>
      expect(
        screen.queryByText('The Word draft could not be downloaded.'),
      ).toBeNull(),
    );
    expect(screen.queryByRole('button', wordButton)).toBeNull();
    expect(saved).toEqual([]);
    entry.wordReviewExportAvailable = true;
    available = true;
    fireEvent.click(screen.getByRole('button', { name: 'Reload proposals' }));
    fireEvent.click(await screen.findByRole('button', wordButton));
    await waitFor(() =>
      expect(saved).toEqual([`agent-proposal-${DRAFT_ID.slice(0, 8)}.docx`]),
    );
  });

  it('keeps a refused Word action hidden when the next PDF request fails', async () => {
    stubExport(
      (url) =>
        new Response(null, {
          status: url.searchParams.get('format') === 'docx' ? 404 : 500,
        }),
      draft({ wordReviewExportAvailable: true }),
    );
    const saved = savedFiles();
    renderProposals();
    fireEvent.click(await screen.findByRole('button', wordButton));
    await screen.findByText('The Word draft could not be downloaded.');
    await exportDraft();
    await screen.findByText('The review export could not be downloaded.');
    expect(screen.queryByRole('button', wordButton)).toBeNull();
    expect(saved).toEqual([]);
  });

  it('does not save a file after a once-eligible Word request is refused', async () => {
    stubExport(
      () => new Response(null, { status: 404 }),
      draft({ wordReviewExportAvailable: true }),
    );
    const saved = savedFiles();
    renderProposals();
    fireEvent.click(await screen.findByRole('button', wordButton));
    expect(
      await screen.findByText('The Word draft could not be downloaded.'),
    ).toBeTruthy();
    expect(saved).toEqual([]);
  });

  it('saves nothing when the review export comes back empty', async () => {
    stubExport(
      () =>
        new Response(new Uint8Array(0), {
          headers: { 'content-type': 'application/pdf' },
        }),
    );
    const saved = savedFiles();
    renderProposals();
    await exportDraft();
    expect(
      await screen.findByText('The review export could not be downloaded.'),
    ).toBeTruthy();
    expect(saved).toEqual([]);
  });

  it('saves nothing when the review export is not a PDF', async () => {
    stubExport(
      () =>
        new Response('<html>Fictional sign-in page</html>', {
          headers: { 'content-type': 'text/html' },
        }),
    );
    const saved = savedFiles();
    renderProposals();
    await exportDraft();
    expect(
      await screen.findByText('The review export could not be downloaded.'),
    ).toBeTruthy();
    expect(saved).toEqual([]);
  });

  it('ends the session when the review export is refused as signed out, and saves nothing', async () => {
    stubExport(() => new Response(null, { status: 401 }));
    const saved = savedFiles();
    const rejectSession = vi.fn(async () => undefined);
    render(
      <ClarityAgentProposals
        access={{
          actor,
          identity: { ...deterministicBrowserIdentity(), rejectSession },
        }}
        caseId={CASE_ID}
        busy={false}
        onApplied={vi.fn()}
        onOpenNativeForm={vi.fn()}
      />,
    );
    await exportDraft();
    await waitFor(() => expect(rejectSession).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByText('The review export could not be downloaded.'),
    ).toBeTruthy();
    expect(saved).toEqual([]);
  });
});

describe('Agent proposals: what the server bounds and refuses by code', () => {
  const KEY_REFUSED =
    'PRISMA could not identify this request, so nothing was recorded. Reload the page and try again.';

  /** A field whose one citation shows a window of a longer passage. */
  function windowedField() {
    const shown = citation({
      pieceId: COPY_PIECE,
      provenance: 'as_uploaded',
      origin: 'received',
      approval: 'official',
      quote: 'str. Depozitului 7',
    });
    const text = 'registered at str. Depozitului 7, mun. Chișinău, since';
    return citedField({
      citations: [
        {
          ...shown,
          passage: {
            text,
            sha256: HASH,
            start: 1_950,
            end: 1_950 + text.length,
            truncated: true,
          },
        },
      ],
    });
  }

  it('marks a cited passage as an excerpt when only the text around the quote is shown', async () => {
    stubServer([draft({ fields: [windowedField(), ...draft().fields] })]);
    renderProposals();
    const address = await field('Address');
    expect(
      address.getByText(
        'Excerpt: only the text around the quote is shown; the cited passage is longer.',
      ),
    ).toBeTruthy();
    expect(address.getByText('str. Depozitului 7').tagName).toBe('MARK');
    // A passage shown whole is no excerpt.
    expect((await field('Legal name')).queryByText(/^Excerpt:/u)).toBeNull();
  });

  it('states how many validation results the list leaves out', async () => {
    stubServer([
      draft({
        fields: [citedField({ codes: ['possible_omission', 'more_codes:3'] })],
      }),
    ]);
    renderProposals();
    expect(
      (await field('Address')).getByText(
        'More validation results apply than can be listed here: 3 not listed.',
      ),
    ).toBeTruthy();
  });

  it('states a decision refused for its request key in plain words', async () => {
    stubServer([draft()], {
      [REVIEW_PATH]: () =>
        Response.json(
          { code: 'invalid_idempotency_key', message: 'Invalid key.' },
          { status: 400 },
        ),
    });
    renderProposals();
    fireEvent.click(
      (await field('Legal name')).getByRole('button', { name: 'Accept' }),
    );
    expect(await screen.findByText(KEY_REFUSED)).toBeTruthy();
  });

  it('states an Apply refused for its request key in plain words', async () => {
    stubServer([draft()], {
      [APPLY_PATH]: () =>
        Response.json(
          { code: 'invalid_idempotency_key', message: 'Invalid key.' },
          { status: 400 },
        ),
    });
    renderProposals();
    await applyAndConfirm('Apply reviewed values', 'Apply');
    expect(await screen.findByText(KEY_REFUSED)).toBeTruthy();
  });

  it('asks to retype pasted text when the server cannot store the decision as sent', async () => {
    stubServer([draft({ fields: [citedField()] })], {
      [REVIEW_PATH]: () =>
        Response.json(
          { code: 'invalid_review', message: 'Invalid review.' },
          { status: 400 },
        ),
    });
    renderProposals();
    const address = await field('Address');
    fireEvent.click(address.getByRole('button', { name: 'Correct' }));
    fireEvent.change(address.getByLabelText('Correct value'), {
      target: { value: 'str. Exemplului 12' },
    });
    selectOption(address.getByRole('combobox'), 'wrong_source');
    fireEvent.click(address.getByRole('button', { name: 'Record correction' }));
    expect(
      await screen.findByText(
        'The decision was refused as sent. Check its fields, and retype any text pasted from another document: it may hold a character PRISMA cannot store.',
      ),
    ).toBeTruthy();
  });
});
