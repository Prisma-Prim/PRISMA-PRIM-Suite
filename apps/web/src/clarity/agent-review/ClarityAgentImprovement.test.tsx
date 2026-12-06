import { render as renderInLocale } from '@testing-library/react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { deterministicBrowserIdentity } from '../../access-composition';
import type { ActorContext } from '../../access-types';
import {
  InterfaceLocaleProvider,
  interfaceLocaleStorageKey,
} from '../../localization/interface-locale';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '../../test/render-with-interface-locale';
import { selectOption } from '../../test/select-option';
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
const ION = {
  membershipId: '00000000-0000-4000-8000-000000003802',
  displayName: 'Ion Fictiv',
};
const CASE_1 = '00000000-0000-4000-8000-000000005801';
const CASE_2 = '00000000-0000-4000-8000-000000005802';
const REVIEW_1 = '00000000-0000-4000-8000-00000000a801';
const REVIEW_2 = '00000000-0000-4000-8000-00000000a802';
const SUGGESTED_CHECK = '00000000-0000-4000-8000-00000000c801';
const SUGGESTED_REGRESSION = '00000000-0000-4000-8000-00000000c802';
const ACTIVE_RULE = '00000000-0000-4000-8000-00000000c803';
const DISABLED_RULE = '00000000-0000-4000-8000-00000000c804';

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
      sourceRule: 'derived',
      lastRecordedAt: '2026-11-05T10:00:00.000Z',
      observations: [
        observation(REVIEW_1, CASE_1),
        observation(REVIEW_2, CASE_2),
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
      sourceRule: null,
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

const ORIGIN = [
  {
    reviewId: REVIEW_2,
    caseId: CASE_2,
    orderReference: 'FICT-2026-002',
    reasonCode: 'wrong_source',
    recordedAt: '2026-11-05T10:00:00.000Z',
  },
  {
    reviewId: REVIEW_1,
    caseId: CASE_1,
    orderReference: 'FICT-2026-001',
    reasonCode: 'wrong_source',
    recordedAt: '2026-11-05T09:00:00.000Z',
  },
];

function rule(
  ruleId: string,
  input: Readonly<{
    status: 'suggested' | 'active' | 'disabled';
    kind?: string;
    parameters?: Record<string, unknown>;
    severity?: string | null;
    instruction?: string | null;
    history?: readonly Readonly<{
      decision: string;
      at: string;
      replacedBy?: string;
      channel?: string;
    }>[];
    version?: number;
    lineageId?: string;
    generatedInstruction?: Record<string, unknown> | null;
  }>,
) {
  return {
    ruleId,
    lineageId: input.lineageId ?? ruleId,
    version: input.version ?? 1,
    kind: input.kind ?? 'automatic_check',
    family: 'certification-application',
    fieldKey: 'declaredLegalName',
    parameters: input.parameters ?? { check: 'leave_empty_on_conflict' },
    instruction: input.instruction ?? null,
    severity: input.severity === undefined ? 'flag' : input.severity,
    status: input.status,
    decisionRevision: 'a'.repeat(64),
    sourceReviewIds: [REVIEW_1, REVIEW_2],
    proposed: { by: ION, at: '2026-11-05T10:00:00.000Z' },
    origin: ORIGIN,
    history: (input.history ?? []).map((entry) => ({
      decision: entry.decision,
      at: entry.at,
      channel: entry.channel ?? 'human_channel',
      by: ION,
      replacedBy: entry.replacedBy ?? null,
    })),
    generatedInstruction: input.generatedInstruction ?? null,
  };
}

const rules = {
  questions: [
    {
      family: 'certification-application',
      fieldKey: 'declaredLegalName',
      ruleIds: [SUGGESTED_CHECK, SUGGESTED_REGRESSION],
      corrections: 2,
      orderReferences: ['FICT-2026-001', 'FICT-2026-002'],
      reasonCodes: ['wrong_source'],
      sourceCategory: 'case:questionnaire',
      postponedAt: null,
    },
  ],
  rules: [
    rule(SUGGESTED_CHECK, {
      status: 'suggested',
      parameters: {
        check: 'cite_piece_category',
        categories: ['case:questionnaire'],
      },
      severity: 'block',
    }),
    rule(SUGGESTED_REGRESSION, {
      status: 'suggested',
      kind: 'regression_case',
      parameters: { caseId: CASE_1, expectedValue: 'Lactis Demo SRL' },
      severity: null,
    }),
    rule(ACTIVE_RULE, {
      status: 'active',
      parameters: {
        check: 'cite_piece_category',
        categories: ['case:questionnaire', 'document:questionnaire'],
      },
      history: [{ decision: 'confirm', at: '2026-11-06T10:00:00.000Z' }],
    }),
    rule(DISABLED_RULE, {
      status: 'disabled',
      kind: 'agent_guidance',
      parameters: { preferPieceCategories: ['case:questionnaire'] },
      severity: null,
      instruction: 'Fictional: take the legal name from the questionnaire.',
      history: [
        { decision: 'confirm', at: '2026-11-06T10:00:00.000Z' },
        { decision: 'disable', at: '2026-11-06T11:00:00.000Z' },
      ],
    }),
  ],
  total: 4,
  truncated: false,
};

type Write = Readonly<{ path: string; body: unknown; key: string | null }>;

const STATUS_AFTER: Readonly<Record<string, string>> = {
  confirm: 'active',
  postpone: 'suggested',
  dismiss: 'dismissed',
  disable: 'disabled',
  enable: 'active',
};

/** The answer to a rule decision; by default every rule moves as asked. */
function decided(body: unknown): Response {
  const decision =
    body && typeof body === 'object' && 'decision' in body
      ? String(body.decision)
      : '';
  const ruleIds =
    body &&
    typeof body === 'object' &&
    'ruleIds' in body &&
    Array.isArray(body.ruleIds)
      ? body.ruleIds.map(String)
      : [];
  return Response.json(
    {
      decision,
      rules: ruleIds.map((ruleId) => ({
        ruleId,
        status: STATUS_AFTER[decision],
      })),
    },
    { status: 201 },
  );
}

function stubServer(
  options: Readonly<{
    observations?: unknown;
    rules?: unknown;
    propose?: (body: unknown) => Response;
    decide?: (body: unknown) => Response;
  }> = {},
) {
  const writes: Write[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(input.toString(), window.location.origin);
    if ((init?.method ?? 'GET') === 'GET') {
      if (pathname.endsWith('/audit-assistance/improvement/observations'))
        return Response.json(options.observations ?? observations);
      if (pathname.endsWith('/audit-assistance/improvement/rules'))
        return Response.json(options.rules ?? rules);
      return new Response(null, { status: 404 });
    }
    const body: unknown = JSON.parse(String(init?.body));
    writes.push({
      path: pathname,
      body,
      key: new Headers(init?.headers).get('idempotency-key'),
    });
    if (
      pathname.endsWith('/audit-assistance/improvement/rules') &&
      options.propose
    )
      return options.propose(body);
    if (pathname.endsWith('/audit-assistance/improvement/rules'))
      return Response.json(
        {
          ruleId: '00000000-0000-4000-8000-00000000c805',
          lineageId: '00000000-0000-4000-8000-00000000c805',
          version: 1,
          status: 'suggested',
        },
        { status: 201 },
      );
    if (pathname.endsWith('/audit-assistance/improvement/rules/decisions'))
      return (options.decide ?? decided)(body);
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

async function showRules() {
  fireEvent.click(await screen.findByRole('button', { name: /^Show rules/u }));
}

async function showCorrections() {
  fireEvent.click(
    await screen.findByRole('button', { name: /^Show corrections/u }),
  );
}

/** The question's own answers, by the field it asks about. */
async function question(title: string) {
  return within(await screen.findByRole('group', { name: title }));
}

/** The element holding focus; null when focus fell back to the page. */
function focusedElement(): Element | null {
  const focused = document.activeElement;
  return focused === document.body ? null : focused;
}

afterEach(() => vi.unstubAllGlobals());

describe('Agent improvement settings', () => {
  it('asks each question with the corrections behind it and what confirming changes', async () => {
    stubServer();
    renderImprovement();
    const answers = await question('Certification application · Legal name');
    const item = within(
      answers.getByRole('button', { name: 'Confirm' }).closest('li') ??
        document.body,
    );
    expect(
      item.getByText(
        'Corrections: 2 · Dossiers: FICT-2026-001, FICT-2026-002 · Reasons: Wrong source',
      ),
    ).toBeTruthy();
    expect(
      item.getByText(
        'Automatic check: Categories: Case attachment: Application questionnaire · Block the value',
      ),
    ).toBeTruthy();
    expect(
      item.getByText('Regression case: Expected value: Lactis Demo SRL'),
    ).toBeTruthy();
    expect(answers.getByRole('button', { name: 'Not now' })).toBeTruthy();
    expect(answers.getByRole('button', { name: 'Never' })).toBeTruthy();
  });

  it('confirms every rule of a question in one answer', async () => {
    const writes = stubServer();
    renderImprovement();
    const answers = await question('Certification application · Legal name');
    fireEvent.click(answers.getByRole('button', { name: 'Confirm' }));
    expect(
      await screen.findByText('Confirmed: the rules now apply.'),
    ).toBeTruthy();
    expect(writes).toHaveLength(1);
    expect(writes[0]?.path).toMatch(
      /\/audit-assistance\/improvement\/rules\/decisions$/u,
    );
    expect(writes[0]?.body).toEqual({
      decision: 'confirm',
      ruleIds: [SUGGESTED_CHECK, SUGGESTED_REGRESSION],
      expectedRevisions: {
        [SUGGESTED_CHECK]: 'a'.repeat(64),
        [SUGGESTED_REGRESSION]: 'a'.repeat(64),
      },
    });
    expect(writes[0]?.key).toMatch(/^[0-9a-f-]{36}$/u);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('postpones a question with Not now and dismisses it with Never', async () => {
    const writes = stubServer();
    renderImprovement();
    const answers = await question('Certification application · Legal name');
    fireEvent.click(answers.getByRole('button', { name: 'Not now' }));
    expect(
      await screen.findByText(
        'Postponed: the question moves to the end of the list.',
      ),
    ).toBeTruthy();
    await waitFor(() =>
      expect(
        answers.getByRole<HTMLButtonElement>('button', { name: 'Never' })
          .disabled,
      ).toBe(false),
    );
    fireEvent.click(answers.getByRole('button', { name: 'Never' }));
    expect(
      await screen.findByText('Dismissed: these rules will not apply.'),
    ).toBeTruthy();
    expect(writes.map((write) => write.body)).toEqual([
      {
        decision: 'postpone',
        ruleIds: [SUGGESTED_CHECK, SUGGESTED_REGRESSION],
        expectedRevisions: {
          [SUGGESTED_CHECK]: 'a'.repeat(64),
          [SUGGESTED_REGRESSION]: 'a'.repeat(64),
        },
      },
      {
        decision: 'dismiss',
        ruleIds: [SUGGESTED_CHECK, SUGGESTED_REGRESSION],
        expectedRevisions: {
          [SUGGESTED_CHECK]: 'a'.repeat(64),
          [SUGGESTED_REGRESSION]: 'a'.repeat(64),
        },
      },
    ]);
  });

  it('says on the question when its rules changed meanwhile', async () => {
    stubServer({
      decide: () =>
        Response.json(
          { code: 'rule_state_changed', message: 'The rule changed.' },
          { status: 409 },
        ),
    });
    renderImprovement();
    const answers = await question('Certification application · Legal name');
    const confirm = answers.getByRole('button', { name: 'Confirm' });
    fireEvent.click(confirm);
    const refusal = await screen.findByText(
      /^Refused: the rule changed since this page was loaded\./u,
    );
    expect(refusal.closest('li')).toBe(confirm.closest('li'));
  });

  it('keeps the rules and the corrections collapsed until asked', async () => {
    stubServer();
    renderImprovement();
    const toggle = await screen.findByRole('button', {
      name: 'Show rules (4)',
    });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Disable' })).toBeNull();
    expect(
      screen.queryByLabelText(
        'Certification application · Legal name · Wrong source',
      ),
    ).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Disable' })).toBeTruthy();
    await showCorrections();
    expect(
      screen.getByLabelText(
        'Certification application · Legal name · Wrong source',
      ),
    ).toBeTruthy();
  });

  it('disables an active rule in one step', async () => {
    const writes = stubServer();
    renderImprovement();
    await showRules();
    const disable = screen.getByRole('button', { name: 'Disable' });
    fireEvent.click(disable);
    const done = await screen.findByText('Rule disabled.');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(done.closest('li')).toBe(disable.closest('li'));
    expect(writes[0]?.body).toEqual({
      decision: 'disable',
      ruleIds: [ACTIVE_RULE],
      expectedRevisions: { [ACTIVE_RULE]: 'a'.repeat(64) },
    });
  });

  it('re-enables a disabled rule in one step', async () => {
    const writes = stubServer();
    renderImprovement();
    await showRules();
    fireEvent.click(screen.getByRole('button', { name: 'Re-enable' }));
    expect(await screen.findByText('Rule re-enabled.')).toBeTruthy();
    expect(writes[0]?.body).toEqual({
      decision: 'enable',
      ruleIds: [DISABLED_RULE],
      expectedRevisions: { [DISABLED_RULE]: 'a'.repeat(64) },
    });
  });

  it('states plainly that a newer version of the rule is active', async () => {
    stubServer({
      decide: () =>
        Response.json(
          { code: 'newer_version_active', message: 'A newer version.' },
          { status: 409 },
        ),
    });
    renderImprovement();
    await showRules();
    fireEvent.click(screen.getByRole('button', { name: 'Re-enable' }));
    expect(
      await screen.findByText(
        'Refused: a newer version of this rule is active.',
      ),
    ).toBeTruthy();
  });

  it('shows who answered each rule, where and when', async () => {
    stubServer();
    renderImprovement();
    await showRules();
    const disabled = within(
      screen.getByRole('button', { name: 'Re-enable' }).closest('li') ??
        document.body,
    );
    expect(
      disabled.getAllByText(
        / · Ion Fictiv · (?:Confirmed|Disabled) · In PRISMA$/u,
      ),
    ).toHaveLength(2);
    expect(
      disabled.getByText('From corrections in: FICT-2026-002, FICT-2026-001'),
    ).toBeTruthy();
  });

  it('labels old agent-reported records as unconfirmed in Clarity', async () => {
    stubServer({
      rules: {
        ...rules,
        rules: [
          ...rules.rules.slice(0, 3),
          rule(DISABLED_RULE, {
            status: 'disabled',
            kind: 'agent_guidance',
            parameters: { preferPieceCategories: ['case:questionnaire'] },
            severity: null,
            instruction:
              'Fictional: take the legal name from the questionnaire.',
            history: [
              {
                decision: 'confirm',
                at: '2026-11-06T10:00:00.000Z',
                channel: 'agent_elicited',
              },
              {
                decision: 'disable',
                at: '2026-11-06T11:00:00.000Z',
                channel: 'agent_relayed',
              },
            ],
          }),
        ],
      },
    });
    renderImprovement();
    await showRules();
    const disabled = within(
      screen.getByRole('button', { name: 'Re-enable' }).closest('li') ??
        document.body,
    );
    expect(
      disabled.getByText(
        / · Ion Fictiv · Confirmed · Historical: reported by the agent app \(not confirmed in Clarity\)$/u,
      ),
    ).toBeTruthy();
    expect(
      disabled.getByText(
        / · Ion Fictiv · Disabled · Historical: relayed by the agent \(not confirmed in Clarity\)$/u,
      ),
    ).toBeTruthy();
  });

  it('groups observations by form, field and reason with their recurrence', async () => {
    stubServer();
    renderImprovement();
    await showCorrections();
    const recurring = screen.getByLabelText(
      'Certification application · Legal name · Wrong source',
    );
    const group = within(recurring.closest('li') ?? document.body);
    expect(group.getByText('Recurring')).toBeTruthy();
    expect(group.getByText('Decisions: 2 · Cases: 2')).toBeTruthy();
    expect(group.getByText('Source rule suggested')).toBeTruthy();
    const single = screen.getByLabelText(
      'Stage 1 report · Report date · Wrong format',
    );
    expect(
      within(single.closest('li') ?? document.body).getByText('Single Case'),
    ).toBeTruthy();
  });

  it('says when no source rule could be derived from a recurring correction', async () => {
    stubServer({
      observations: {
        groups: [{ ...observations.groups[0], sourceRule: 'not_derived' }],
      },
    });
    renderImprovement();
    await showCorrections();
    expect(
      screen.getByText('Recurring, no source rule could be derived'),
    ).toBeTruthy();
  });

  it('proposes an automatic check from the selected observations, as a suggestion', async () => {
    const writes = stubServer();
    renderImprovement();
    await showCorrections();
    fireEvent.click(
      screen.getByLabelText(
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
      await screen.findByText(
        'Rule suggested. It applies once confirmed under Questions.',
      ),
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
    await showCorrections();
    fireEvent.click(
      screen.getByLabelText(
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
      await screen.findByText(
        'Rule suggested. It applies once confirmed under Questions.',
      ),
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

  /** Three reasons for one field, each group listing its 20 newest decisions, all selected. */
  async function selectSixtyDecisions() {
    const ids = Array.from(
      { length: 60 },
      (_, index) =>
        `00000000-0000-4000-8000-0000000a${String(index).padStart(4, '0')}`,
    );
    const entry = (reviewId: string) => ({
      ...observation(reviewId, CASE_1),
      recordedAt: new Date(
        Date.UTC(2026, 10, 1, 0, ids.indexOf(reviewId)),
      ).toISOString(),
    });
    const group = (reasonCode: string, slice: readonly string[]) => ({
      family: 'certification-application',
      fieldKey: 'declaredLegalName',
      reasonCode,
      caseCount: 1,
      reviewCount: slice.length,
      recurring: true,
      markedRecurring: true,
      sourceRule: 'derived',
      lastRecordedAt: '2026-11-05T10:00:00.000Z',
      observations: slice.map(entry),
    });
    const writes = stubServer({
      observations: {
        groups: [
          group('wrong_source', ids.slice(0, 20)),
          group('omission', ids.slice(20, 40)),
          group('wrong_format', ids.slice(40)),
        ],
      },
    });
    renderImprovement();
    await showCorrections();
    for (const reason of ['Wrong source', 'Omission', 'Wrong format'])
      fireEvent.click(
        screen.getByLabelText(
          `Certification application · Legal name · ${reason}`,
        ),
      );
    const form = within(screen.getByRole('form', { name: 'Propose a rule' }));
    return { writes, ids, form };
  }

  it('says when the selection holds more decisions than a rule keeps', async () => {
    const { form } = await selectSixtyDecisions();
    expect(
      form.getByText(
        'The rule keeps the 50 most recent of the 60 selected decisions as its sources.',
      ),
    ).toBeTruthy();
  });

  it('sends at most the 50 most recent distinct decisions as the rule sources', async () => {
    const { writes, ids, form } = await selectSixtyDecisions();
    fireEvent.click(
      within(
        form.getByRole('group', { name: 'Document categories' }),
      ).getByRole('checkbox', {
        name: 'Case attachment: Application questionnaire',
      }),
    );
    fireEvent.click(form.getByRole('button', { name: 'Propose rule' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    const body = writes[0]?.body;
    const sources =
      body && typeof body === 'object' && 'sourceReviewIds' in body
        ? body.sourceReviewIds
        : [];
    // The newest first, each once.
    expect(sources).toEqual(ids.slice(10).reverse());
  });

  it('asks for at least one category before proposing an automatic check', async () => {
    const writes = stubServer();
    renderImprovement();
    await showCorrections();
    fireEvent.click(
      screen.getByLabelText(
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

  it('names the piece categories of a rule in words, never as codes', async () => {
    stubServer();
    renderImprovement();
    await showRules();
    const active = within(
      screen.getByRole('button', { name: 'Disable' }).closest('li') ??
        document.body,
    );
    expect(
      active.getByText(
        /Case attachment: Application questionnaire, Project document: Questionnaire reference/u,
      ),
    ).toBeTruthy();
    expect(active.queryByText(/case:questionnaire/u)).toBeNull();
    expect(active.queryByText(/document:questionnaire/u)).toBeNull();
  });

  it('leaves the section description to the Settings page heading', async () => {
    stubServer();
    renderImprovement();
    await question('Certification application · Legal name');
    expect(
      screen.queryByText(
        'Recurring corrections of agent proposals, the rules PRISMA suggests from them, and the questions it asks.',
      ),
    ).toBeNull();
  });

  it('says once how to propose a rule', async () => {
    stubServer();
    renderImprovement();
    await showCorrections();
    const card = within(screen.getByRole('region', { name: 'Propose a rule' }));
    expect(
      card.getAllByText(/Select the observations of one field/u),
    ).toHaveLength(1);
  });

  it('moves focus to the outcome on the rule once its one-step decision is recorded', async () => {
    stubServer();
    renderImprovement();
    await showRules();
    const disable = screen.getByRole('button', { name: 'Disable' });
    disable.focus();
    fireEvent.click(disable);
    // The write disables the button that sent it: focus would fall back to
    // the page instead of the outcome.
    const done = await screen.findByText('Rule disabled.');
    await waitFor(() => expect(focusedElement()?.contains(done)).toBe(true));
  });

  it('moves focus to the outcome on the question once answered', async () => {
    stubServer();
    renderImprovement();
    const answers = await question('Certification application · Legal name');
    const confirm = answers.getByRole('button', { name: 'Confirm' });
    confirm.focus();
    fireEvent.click(confirm);
    const done = await screen.findByText('Confirmed: the rules now apply.');
    await waitFor(() => expect(focusedElement()?.contains(done)).toBe(true));
  });

  it('moves focus to the proposal outcome once the proposed form closes', async () => {
    stubServer();
    renderImprovement();
    await showCorrections();
    fireEvent.click(
      screen.getByLabelText(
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
      'Rule suggested. It applies once confirmed under Questions.',
    );
    await waitFor(() => expect(focusedElement()?.contains(done)).toBe(true));
  });

  it('keeps an unsent proposal when a decision on a rule succeeds', async () => {
    stubServer();
    renderImprovement();
    await showCorrections();
    fireEvent.click(
      screen.getByLabelText(
        'Certification application · Legal name · Wrong source',
      ),
    );
    fireEvent.click(
      within(
        screen.getByRole('group', { name: 'Document categories' }),
      ).getByRole('checkbox', {
        name: 'Case attachment: Application questionnaire',
      }),
    );
    await showRules();
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
    expect(await screen.findByText('Rule disabled.')).toBeTruthy();
    expect(
      screen.getByLabelText<HTMLInputElement>(
        'Certification application · Legal name · Wrong source',
      ).checked,
    ).toBe(true);
    expect(
      within(
        screen.getByRole('group', { name: 'Document categories' }),
      ).getByRole<HTMLInputElement>('checkbox', {
        name: 'Case attachment: Application questionnaire',
      }).checked,
    ).toBe(true);
  });

  it('never sends a rule version chosen for another field', async () => {
    const writes = stubServer();
    renderImprovement();
    await showCorrections();
    fireEvent.click(
      screen.getByLabelText(
        'Certification application · Legal name · Wrong source',
      ),
    );
    const form = within(screen.getByRole('form', { name: 'Propose a rule' }));
    selectOption(
      within(
        form.getByText('Version').closest('.clarity-field') ?? document.body,
      ).getByRole('combobox'),
      ACTIVE_RULE,
    );
    // Another field: the legal name's rule versions no longer apply.
    fireEvent.click(
      screen.getByLabelText(
        'Certification application · Legal name · Wrong source',
      ),
    );
    fireEvent.click(
      screen.getByLabelText('Stage 1 report · Report date · Wrong format'),
    );
    const other = within(screen.getByRole('form', { name: 'Propose a rule' }));
    const [check] = other.getAllByRole('combobox');
    if (!check) throw new Error('No check choice.');
    selectOption(check, 'leave_empty_on_conflict');
    fireEvent.click(other.getByRole('button', { name: 'Propose rule' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).not.toHaveProperty('lineageId');
  });
});

describe('Agent improvement: its own words while loading, refused or failed', () => {
  const LOCALES = ['ro', 'ru', 'fr', 'en'] as const;
  /** The section's own load words; never those of the agent proposals. */
  const WORDS = {
    ro: {
      loading: 'Se încarcă întrebările, regulile și corecturile…',
      failed: 'Întrebările, regulile și corecturile nu au putut fi încărcate.',
      denied: 'Îmbunătățirea agentului nu este disponibilă cu accesul actual.',
      reload: 'Reîncărcați',
    },
    ru: {
      loading: 'Загрузка вопросов, правил и исправлений…',
      failed: 'Не удалось загрузить вопросы, правила и исправления.',
      denied: 'Улучшение агента недоступно при текущем доступе.',
      reload: 'Обновить',
    },
    fr: {
      loading: 'Chargement des questions, règles et corrections…',
      failed:
        'Les questions, règles et corrections n’ont pas pu être chargées.',
      denied:
        'L’amélioration de l’agent n’est pas disponible avec votre accès actuel.',
      reload: 'Recharger',
    },
    en: {
      loading: 'Loading the questions, rules and corrections…',
      failed: 'The questions, rules and corrections could not be loaded.',
      denied: 'Agent improvement is not available with your current access.',
      reload: 'Reload',
    },
  } as const;

  function renderIn(locale: (typeof LOCALES)[number]) {
    localStorage.setItem(interfaceLocaleStorageKey, locale);
    onTestFinished(() => localStorage.setItem(interfaceLocaleStorageKey, 'en'));
    return renderInLocale(
      <InterfaceLocaleProvider>
        <ClarityAgentImprovement
          actor={actor}
          identity={deterministicBrowserIdentity()}
        />
      </InterfaceLocaleProvider>,
    );
  }

  /** The rules list answers with this status; the corrections are read. */
  function answerRules(status: number) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const { pathname } = new URL(input.toString(), window.location.origin);
        if (pathname.endsWith('/audit-assistance/improvement/observations'))
          return Response.json(observations);
        if (pathname.endsWith('/audit-assistance/improvement/rules'))
          return status === 200
            ? Response.json(rules)
            : new Response(null, { status });
        return new Response(null, { status: 404 });
      }),
    );
  }

  it.each(LOCALES)(
    'names its own content while loading and when it cannot load (%s)',
    async (locale) => {
      answerRules(500);
      renderIn(locale);
      expect(
        within(screen.getByRole('status')).getByText(WORDS[locale].loading),
      ).toBeTruthy();
      expect(await screen.findByText(WORDS[locale].failed)).toBeTruthy();
    },
  );

  it.each(LOCALES)(
    'says the section is not available with the current access (%s)',
    async (locale) => {
      answerRules(403);
      renderIn(locale);
      expect(await screen.findByText(WORDS[locale].denied)).toBeTruthy();
    },
  );

  it.each(LOCALES)('offers to reload the section (%s)', async (locale) => {
    answerRules(200);
    renderIn(locale);
    expect(
      await screen.findByRole('button', { name: WORDS[locale].reload }),
    ).toBeTruthy();
  });
});

describe('Agent improvement in another interface language', () => {
  /** The settings section in French, the language of these expectations. */
  function renderInFrench() {
    localStorage.setItem(interfaceLocaleStorageKey, 'fr');
    onTestFinished(() => localStorage.setItem(interfaceLocaleStorageKey, 'en'));
    return renderInLocale(
      <InterfaceLocaleProvider>
        <ClarityAgentImprovement
          actor={actor}
          identity={deterministicBrowserIdentity()}
        />
      </InterfaceLocaleProvider>,
    );
  }

  it('states what a rule changes with the language’s own punctuation', async () => {
    stubServer();
    renderInFrench();
    expect(
      await screen.findByText(
        'Cas de régression : Valeur attendue : Lactis Demo SRL',
      ),
    ).toBeTruthy();
  });

  it('names the rule version a new version follows in words of the language', async () => {
    stubServer();
    renderInFrench();
    fireEvent.click(
      await screen.findByRole('button', {
        name: /^Afficher les corrections/u,
      }),
    );
    fireEvent.click(
      screen.getByLabelText(
        'Demande de certification · Dénomination légale · Mauvaise source',
      ),
    );
    const form = within(
      screen.getByRole('form', { name: 'Proposer une règle' }),
    );
    fireEvent.click(
      within(
        form.getByText('Version').closest('.clarity-field') ?? document.body,
      ).getByRole('combobox'),
    );
    expect(
      within(screen.getByRole('listbox'))
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toContain(
      'Nouvelle version de la règle Contrôle automatique, après la version 1',
    );
  });

  it('names the native field a rule compares with, and its form, in one phrase', async () => {
    stubServer({
      rules: {
        ...rules,
        total: 1,
        questions: [],
        rules: [
          rule(ACTIVE_RULE, {
            status: 'active',
            parameters: {
              check: 'match_native_field',
              family: 'certification-application',
              fieldKey: 'declaredLegalName',
            },
          }),
        ],
      },
    });
    renderInFrench();
    fireEvent.click(
      await screen.findByRole('button', { name: /^Afficher les règles/u }),
    );
    expect(
      await screen.findByText(
        'Égale au champ Dénomination légale (formulaire : Demande de certification)',
        { exact: false },
      ),
    ).toBeTruthy();
  });
});

describe('Agent improvement: what the server bounds, replaces and generates', () => {
  const NEWER_VERSION = '00000000-0000-4000-8000-00000000c806';
  const UNLISTED_RULE = '00000000-0000-4000-8000-00000000c807';
  const GENERATED = {
    template: 'take_field_from_category',
    fieldKey: 'declaredLegalName',
    categories: ['case:questionnaire'],
  };
  const ENGLISH_GUIDANCE =
    'Take Legal name from the application questionnaire; a recurring correction showed other sources were wrong.';

  function guidanceRules() {
    return {
      questions: [],
      rules: [
        rule(DISABLED_RULE, {
          status: 'active',
          kind: 'agent_guidance',
          parameters: { preferPieceCategories: ['case:questionnaire'] },
          severity: null,
          instruction: ENGLISH_GUIDANCE,
          generatedInstruction: GENERATED,
        }),
      ],
      total: 1,
      truncated: false,
    };
  }

  it('says that more rules exist than the list shows, and how it chose them', async () => {
    stubServer({ rules: { ...rules, total: 742, truncated: true } });
    renderImprovement();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Show rules (742)' }),
    );
    expect(
      screen.getByText(
        'Only 4 of the 742 rules are listed here: every rule awaiting an answer first, then the most recently changed.',
      ),
    ).toBeTruthy();
  });

  it('names the rule that replaced an answer the member did not give to that rule', async () => {
    stubServer({
      rules: {
        questions: [],
        rules: [
          rule(NEWER_VERSION, {
            status: 'active',
            lineageId: ACTIVE_RULE,
            version: 2,
            history: [{ decision: 'confirm', at: '2026-11-07T10:00:00.000Z' }],
          }),
          rule(ACTIVE_RULE, {
            status: 'disabled',
            history: [
              { decision: 'confirm', at: '2026-11-06T10:00:00.000Z' },
              {
                decision: 'disable',
                at: '2026-11-07T10:00:00.000Z',
                replacedBy: NEWER_VERSION,
              },
            ],
          }),
          rule(DISABLED_RULE, {
            status: 'disabled',
            history: [
              {
                decision: 'disable',
                at: '2026-11-07T11:00:00.000Z',
                replacedBy: UNLISTED_RULE,
              },
            ],
          }),
        ],
        total: 3,
        truncated: false,
      },
    });
    renderImprovement();
    await showRules();
    expect(
      screen.getByText('Replaced by version 2 of the rule Automatic check.'),
    ).toBeTruthy();
    expect(
      screen.getByText('Replaced by a newer rule that is not listed here.'),
    ).toBeTruthy();
    // An answer given to the rule itself names no replacement.
    expect(screen.getAllByText(/^Replaced by/u)).toHaveLength(2);
  });

  it('words a guidance PRISMA generated from its facts, never the stored English', async () => {
    stubServer({ rules: guidanceRules() });
    localStorage.setItem(interfaceLocaleStorageKey, 'fr');
    onTestFinished(() => localStorage.setItem(interfaceLocaleStorageKey, 'en'));
    renderInLocale(
      <InterfaceLocaleProvider>
        <ClarityAgentImprovement
          actor={actor}
          identity={deterministicBrowserIdentity()}
        />
      </InterfaceLocaleProvider>,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: /^Afficher les règles/u }),
    );
    expect(
      screen.getByText(
        /^Prendre Dénomination légale dans .+ ; une correction récurrente a montré que les autres sources étaient erronées\.$/u,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(ENGLISH_GUIDANCE)).toBeNull();
  });

  it('shows a member’s own guidance as the member wrote it', async () => {
    const own = guidanceRules();
    stubServer({
      rules: {
        ...own,
        rules: own.rules.map((entry) => ({
          ...entry,
          instruction: 'Fictional: read the signed form first.',
          generatedInstruction: null,
        })),
      },
    });
    renderImprovement();
    await showRules();
    expect(
      screen.getByText('Fictional: read the signed form first.'),
    ).toBeTruthy();
  });

  it('states a rule proposal refused for its request key in plain words', async () => {
    stubServer({
      propose: () =>
        Response.json(
          { code: 'invalid_idempotency_key', message: 'Invalid key.' },
          { status: 400 },
        ),
    });
    renderImprovement();
    await proposeCategoryCheck();
    expect(
      await screen.findByText(
        'PRISMA could not identify this request, so nothing was recorded. Reload the page and try again.',
      ),
    ).toBeTruthy();
  });

  it('asks to retype pasted text when the server cannot store the rule as sent', async () => {
    stubServer({
      propose: () =>
        Response.json(
          { code: 'invalid_rule', message: 'Invalid rule.' },
          { status: 400 },
        ),
    });
    renderImprovement();
    await proposeCategoryCheck();
    expect(
      await screen.findByText(
        'The rule was refused as sent. Check its parameters, and retype any instruction pasted from another document: it may hold a character PRISMA cannot store.',
      ),
    ).toBeTruthy();
  });

  it('states a rule decision refused for its request key in plain words', async () => {
    stubServer({
      decide: () =>
        Response.json(
          { code: 'invalid_idempotency_key', message: 'Invalid key.' },
          { status: 400 },
        ),
    });
    renderImprovement();
    await showRules();
    fireEvent.click(screen.getByRole('button', { name: 'Disable' }));
    expect(
      await screen.findByText(
        'PRISMA could not identify this request, so nothing was recorded. Reload the page and try again.',
      ),
    ).toBeTruthy();
  });
});

describe('Agent improvement: one stored item never hides the others', () => {
  const [ASKED] = rules.questions;
  const [CHECK, REGRESSION, ACTIVE, DISABLED] = rules.rules;
  // 101 fictional dossiers: three rules of one question cite 34, 34 and 33.
  const DOSSIERS = Array.from(
    { length: 101 },
    (_, index) => `FICT-2026-${String(index + 1).padStart(4, '0')}`,
  );

  it('asks a question resting on more dossiers than one rule keeps, naming the first few', async () => {
    stubServer({
      rules: {
        ...rules,
        questions: [{ ...ASKED, corrections: 101, orderReferences: DOSSIERS }],
      },
    });
    renderImprovement();
    const answers = await question('Certification application · Legal name');
    const item = within(
      answers.getByRole('button', { name: 'Confirm' }).closest('li') ??
        document.body,
    );
    expect(
      item.getByText(
        'Corrections: 101 · Dossiers: FICT-2026-0001, FICT-2026-0002, FICT-2026-0003, FICT-2026-0004, FICT-2026-0005 and 96 more · Reasons: Wrong source',
      ),
    ).toBeTruthy();
  });

  it('asks the readable questions when one stored question cannot be read', async () => {
    stubServer({
      rules: {
        ...rules,
        questions: [ASKED, { ...ASKED, family: 'fictional-unknown-form' }],
      },
    });
    renderImprovement();
    expect(
      await question('Certification application · Legal name'),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'A question cannot be shown: its stored data is not valid.',
      ),
    ).toBeTruthy();
  });

  it('lists the readable rules when one stored rule cannot be read', async () => {
    stubServer({
      rules: {
        ...rules,
        rules: [
          CHECK,
          REGRESSION,
          { ...ACTIVE, severity: 'fictional-unknown-severity' },
          DISABLED,
          { ...DISABLED, ruleId: 'not-an-identifier' },
        ],
        total: 5,
      },
    });
    renderImprovement();
    expect(
      await question('Certification application · Legal name'),
    ).toBeTruthy();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Show rules (5)' }),
    );
    expect(
      screen.getByText(
        `This rule cannot be shown: its stored data is not valid. Rule ${ACTIVE_RULE}.`,
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('A rule cannot be shown: its stored data is not valid.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Re-enable' })).toBeTruthy();
  });

  it('withholds a question whose suggested rule cannot be read, never answering for an unseen rule', async () => {
    stubServer({
      rules: {
        ...rules,
        rules: [
          { ...CHECK, kind: 'fictional-unknown-kind' },
          REGRESSION,
          ACTIVE,
          DISABLED,
        ],
      },
    });
    renderImprovement();
    expect(
      await screen.findByText(
        'A question cannot be shown: its stored data is not valid.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull();
  });
});

/** Proposes an automatic check citing one category from the first group. */
async function proposeCategoryCheck() {
  await showCorrections();
  fireEvent.click(
    screen.getByLabelText(
      'Certification application · Legal name · Wrong source',
    ),
  );
  const form = within(screen.getByRole('form', { name: 'Propose a rule' }));
  fireEvent.click(
    within(form.getByRole('group', { name: 'Document categories' })).getByRole(
      'checkbox',
      {
        name: 'Case attachment: Application questionnaire',
      },
    ),
  );
  fireEvent.click(form.getByRole('button', { name: 'Propose rule' }));
}
