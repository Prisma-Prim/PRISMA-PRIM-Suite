import { afterEach, describe, expect, it, vi } from 'vitest';
import { deterministicBrowserIdentity } from '../../access-composition';
import type { ActorContext } from '../../access-types';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '../../test/render-with-interface-locale';
import { ClarityAgentImprovement } from './ClarityAgentImprovement';

// Fictional members, Cases and rules; no real Client data.
const actor: ActorContext = {
  internalUserId: '00000000-0000-4000-8000-000000002801',
  workspaceMembershipId: '00000000-0000-4000-8000-000000003801',
  workspaceId: '00000000-0000-4000-8000-000000004801',
  workspaceName: 'Fictional Workspace',
  displayName: 'Ana Fictiv',
  email: 'ana@example.test',
  active: true,
  workspacePermissions: [],
  activeCompany: {
    id: '00000000-0000-4000-8000-000000001801',
    displayName: 'Fictional Certification Body',
    grants: [],
  },
};
const ANA = {
  membershipId: actor.workspaceMembershipId,
  displayName: 'Ana Fictiv',
};
const ION = {
  membershipId: '00000000-0000-4000-8000-000000003802',
  displayName: 'Ion Fictiv',
};
const REVIEW_1 = '00000000-0000-4000-8000-00000000a801';
const REVIEW_2 = '00000000-0000-4000-8000-00000000a802';
const PROPOSED_RULE = '00000000-0000-4000-8000-00000000c801';
const APPROVED_RULE = '00000000-0000-4000-8000-00000000c802';

function observation(reviewId: string, caseId: string) {
  return {
    reviewId,
    draftId: `00000000-0000-4000-8000-00000000b${reviewId.slice(-3)}`,
    caseId,
    decision: 'reject',
    scope: 'case_exception',
    replacementValue: null,
    note: 'Cited the cover letter instead of the questionnaire.',
    modelVersion: 'prisma-iso22000-2018-application/v2',
    declaredClient: 'fictional-client',
    declaredModel: 'fictional-model',
    ruleSetFingerprint: 'f'.repeat(64),
    recordedAt: '2026-11-05T10:00:00.000Z',
    actor: ION,
  };
}

const observations = {
  groups: [
    {
      family: 'certification-application',
      fieldKey: 'declaredLegalName',
      reasonCode: 'wrong_source',
      caseCount: 2,
      reviewCount: 2,
      recurring: true,
      markedRecurring: false,
      lastRecordedAt: '2026-11-05T10:00:00.000Z',
      observations: [
        observation(REVIEW_1, '00000000-0000-4000-8000-000000005801'),
        observation(REVIEW_2, '00000000-0000-4000-8000-000000005802'),
      ],
    },
    {
      family: 'stage-1-report',
      fieldKey: 'reportDate',
      reasonCode: 'wrong_format',
      caseCount: 1,
      reviewCount: 1,
      recurring: false,
      markedRecurring: false,
      lastRecordedAt: '2026-11-04T10:00:00.000Z',
      observations: [
        observation(
          '00000000-0000-4000-8000-00000000a803',
          '00000000-0000-4000-8000-000000005803',
        ),
      ],
    },
  ],
};

function rule(
  ruleId: string,
  status: 'proposed' | 'approved',
  parameters: Record<string, unknown> = { check: 'leave_empty_on_conflict' },
) {
  return {
    ruleId,
    lineageId: ruleId,
    version: 1,
    kind: 'automatic_check',
    family: 'certification-application',
    fieldKey: 'declaredLegalName',
    parameters,
    instruction: null,
    severity: 'flag',
    status,
    sourceReviewIds: [REVIEW_1],
    proposed: { by: ANA, at: '2026-11-06T09:00:00.000Z' },
    decided:
      status === 'approved'
        ? { by: ION, at: '2026-11-06T10:00:00.000Z' }
        : null,
    revoked: null,
  };
}

type Write = Readonly<{ path: string; body: unknown; key: string | null }>;

function stubServer() {
  const writes: Write[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(input.toString(), window.location.origin);
    if ((init?.method ?? 'GET') === 'GET') {
      if (pathname.endsWith('/audit-assistance/improvement/observations'))
        return Response.json(observations);
      if (pathname.endsWith('/audit-assistance/improvement/rules'))
        return Response.json({
          rules: [
            rule(PROPOSED_RULE, 'proposed'),
            rule(APPROVED_RULE, 'approved', {
              check: 'cite_piece_category',
              categories: ['case:questionnaire', 'document:questionnaire'],
            }),
          ],
        });
      return new Response(null, { status: 404 });
    }
    writes.push({
      path: pathname,
      body: JSON.parse(String(init?.body)),
      key: new Headers(init?.headers).get('idempotency-key'),
    });
    if (pathname.endsWith('/audit-assistance/improvement/rules'))
      return Response.json(
        {
          ruleId: '00000000-0000-4000-8000-00000000c803',
          lineageId: '00000000-0000-4000-8000-00000000c803',
          version: 1,
          status: 'proposed',
        },
        { status: 201 },
      );
    if (pathname.endsWith(`/rules/${PROPOSED_RULE}/decision`))
      return Response.json(
        {
          code: 'approver_is_proposer',
          message: 'Another member approves the rule you proposed.',
        },
        { status: 409 },
      );
    if (pathname.endsWith(`/rules/${APPROVED_RULE}/decision`))
      return Response.json(
        { ruleId: APPROVED_RULE, status: 'revoked' },
        { status: 201 },
      );
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', fetch);
  return writes;
}

function renderImprovement() {
  return render(
    <ClarityAgentImprovement
      actor={actor}
      identity={deterministicBrowserIdentity()}
    />,
  );
}

/** The element holding focus; null when focus fell back to the page. */
function focusedElement(): Element | null {
  const focused = document.activeElement;
  return focused === document.body ? null : focused;
}

afterEach(() => vi.unstubAllGlobals());

describe('Agent improvement settings', () => {
  it('groups observations by form, field and reason with their recurrence', async () => {
    stubServer();
    renderImprovement();
    const recurring = await screen.findByLabelText(
      'Certification application · Legal name · Wrong source',
    );
    const group = within(recurring.closest('li') ?? document.body);
    expect(group.getByText('Recurring')).toBeTruthy();
    expect(group.getByText('Decisions: 2 · Cases: 2')).toBeTruthy();
    const single = screen.getByLabelText(
      'Stage 1 report · Report date · Wrong format',
    );
    expect(
      within(single.closest('li') ?? document.body).getByText('Single Case'),
    ).toBeTruthy();
  });

  it('proposes an automatic check from the selected observations', async () => {
    const writes = stubServer();
    renderImprovement();
    fireEvent.click(
      await screen.findByLabelText(
        'Certification application · Legal name · Wrong source',
      ),
    );
    const form = within(screen.getByRole('form', { name: 'Propose a rule' }));
    fireEvent.click(
      within(
        form.getByRole('group', { name: 'Document categories' }),
      ).getByRole('checkbox', {
        name: 'Case attachment: Application questionnaire',
      }),
    );
    fireEvent.click(form.getByRole('button', { name: 'Propose rule' }));
    expect(
      await screen.findByText('Rule proposed. Another member must approve it.'),
    ).toBeTruthy();
    expect(writes).toHaveLength(1);
    expect(writes[0]?.path).toMatch(/\/audit-assistance\/improvement\/rules$/u);
    expect(writes[0]?.body).toEqual({
      kind: 'automatic_check',
      family: 'certification-application',
      fieldKey: 'declaredLegalName',
      parameters: {
        check: 'cite_piece_category',
        categories: ['case:questionnaire'],
      },
      severity: 'block',
      sourceReviewIds: [REVIEW_1, REVIEW_2],
    });
    expect(writes[0]?.key).toMatch(/^[0-9a-f-]{36}$/u);
  });

  it('offers the piece categories in words, never as codes to type', async () => {
    const writes = stubServer();
    renderImprovement();
    fireEvent.click(
      await screen.findByLabelText(
        'Certification application · Legal name · Wrong source',
      ),
    );
    const form = within(screen.getByRole('form', { name: 'Propose a rule' }));
    fireEvent.click(form.getByRole('radio', { name: 'Agent guidance' }));
    const categories = within(
      form.getByRole('group', { name: 'Preferred document categories' }),
    );
    expect(categories.queryByRole('textbox')).toBeNull();
    expect(
      categories
        .getAllByRole('checkbox')
        .map((choice) => choice.closest('label')?.textContent),
    ).toContain('Project document: Questionnaire reference');
    expect(form.queryByText(/\b(?:case|document):\S/u)).toBeNull();
    // Chosen in reverse; sent in the order the choices are listed.
    fireEvent.click(
      categories.getByRole('checkbox', {
        name: 'Project document: Questionnaire reference',
      }),
    );
    fireEvent.click(
      categories.getByRole('checkbox', {
        name: 'Case attachment: Application questionnaire',
      }),
    );
    fireEvent.change(form.getByLabelText('Instruction to the agent'), {
      target: { value: 'Fictional: prefer the questionnaire.' },
    });
    fireEvent.click(form.getByRole('button', { name: 'Propose rule' }));
    expect(
      await screen.findByText('Rule proposed. Another member must approve it.'),
    ).toBeTruthy();
    expect(writes[0]?.body).toEqual({
      kind: 'agent_guidance',
      family: 'certification-application',
      fieldKey: 'declaredLegalName',
      parameters: {
        preferPieceCategories: ['case:questionnaire', 'document:questionnaire'],
      },
      instruction: 'Fictional: prefer the questionnaire.',
      sourceReviewIds: [REVIEW_1, REVIEW_2],
    });
  });

  it('asks for at least one category before proposing an automatic check', async () => {
    const writes = stubServer();
    renderImprovement();
    fireEvent.click(
      await screen.findByLabelText(
        'Certification application · Legal name · Wrong source',
      ),
    );
    const form = within(screen.getByRole('form', { name: 'Propose a rule' }));
    fireEvent.click(form.getByRole('button', { name: 'Propose rule' }));
    expect(
      within(
        form.getByRole('group', { name: 'Document categories' }),
      ).getByText('The rule is not valid: check its parameters.'),
    ).toBeTruthy();
    expect(writes).toHaveLength(0);
  });

  it('states plainly that the proposer cannot approve their own rule', async () => {
    const writes = stubServer();
    renderImprovement();
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    const dialog = within(screen.getByRole('alertdialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Approve' }));
    const refusal = (
      await screen.findByText(
        'Refused: the member who proposed a rule cannot approve it. Another member must approve it.',
      )
    ).closest('[role="alert"]');
    // Shown on the rule the member acted on, not at the head of the page.
    expect(refusal?.closest('li')).toBe(
      screen.getByRole('button', { name: 'Approve' }).closest('li'),
    );
    expect(writes[0]?.body).toEqual({ decision: 'approve' });
  });

  it('names the piece categories of a rule in words, never as codes', async () => {
    stubServer();
    renderImprovement();
    const revoke = await screen.findByRole('button', { name: 'Revoke' });
    const approved = within(revoke.closest('li') ?? document.body);
    expect(
      approved.getByText(
        /Case attachment: Application questionnaire, Project document: Questionnaire reference/u,
      ),
    ).toBeTruthy();
    expect(approved.queryByText(/case:questionnaire/u)).toBeNull();
    expect(approved.queryByText(/document:questionnaire/u)).toBeNull();
  });

  it('leaves the section description to the Settings page heading', async () => {
    stubServer();
    renderImprovement();
    await screen.findByRole('button', { name: 'Revoke' });
    expect(
      screen.queryByText(
        'Recurring corrections of agent proposals and the rules approved from them.',
      ),
    ).toBeNull();
  });

  it('says once how to propose a rule', async () => {
    stubServer();
    renderImprovement();
    const card = within(
      await screen.findByRole('region', { name: 'Propose a rule' }),
    );
    expect(
      card.getAllByText(/Select the observations of one field/u),
    ).toHaveLength(1);
  });

  it('moves focus to the outcome on the rule once a confirmed decision closes its dialog', async () => {
    stubServer();
    renderImprovement();
    const revoke = await screen.findByRole('button', { name: 'Revoke' });
    revoke.focus();
    fireEvent.click(revoke);
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Revoke',
      }),
    );
    // The dialog closes while its opener is disabled by the write: focus
    // would fall back to the page instead of the outcome.
    const done = await screen.findByText('Rule revoked.');
    await waitFor(() => expect(focusedElement()?.contains(done)).toBe(true));
    expect(done.closest('li')).toBe(revoke.closest('li'));
  });

  it('moves focus to a refusal shown on the rule after confirmation', async () => {
    stubServer();
    renderImprovement();
    const approve = await screen.findByRole('button', { name: 'Approve' });
    approve.focus();
    fireEvent.click(approve);
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Approve',
      }),
    );
    const refusal = await screen.findByText(
      /^Refused: the member who proposed a rule cannot approve it\./u,
    );
    await waitFor(() => expect(focusedElement()?.contains(refusal)).toBe(true));
  });

  it('moves focus to the proposal outcome once the proposed form closes', async () => {
    stubServer();
    renderImprovement();
    fireEvent.click(
      await screen.findByLabelText(
        'Certification application · Legal name · Wrong source',
      ),
    );
    const form = within(screen.getByRole('form', { name: 'Propose a rule' }));
    fireEvent.click(form.getByRole('radio', { name: 'Agent guidance' }));
    fireEvent.change(form.getByLabelText('Instruction to the agent'), {
      target: { value: 'Fictional: compare with the questionnaire.' },
    });
    const submit = form.getByRole('button', { name: 'Propose rule' });
    submit.focus();
    fireEvent.click(submit);
    const done = await screen.findByText(
      'Rule proposed. Another member must approve it.',
    );
    await waitFor(() => expect(focusedElement()?.contains(done)).toBe(true));
  });

  it('revokes an approved rule after confirmation', async () => {
    const writes = stubServer();
    renderImprovement();
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke' }));
    const dialog = within(screen.getByRole('alertdialog'));
    expect(dialog.getByText('Revoke this rule version?')).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Revoke' }));
    expect(await screen.findByText('Rule revoked.')).toBeTruthy();
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.path).toMatch(
      new RegExp(`/rules/${APPROVED_RULE}/decision$`, 'u'),
    );
    expect(writes[0]?.body).toEqual({ decision: 'revoke' });
  });
});
