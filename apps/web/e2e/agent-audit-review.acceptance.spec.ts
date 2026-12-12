import { acceptanceApiOrigin } from './acceptance-servers.mjs';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  expect as baseExpect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';
import {
  certificationMembers,
  prepareCertificationJourney,
  record,
  records,
  text,
  type Identity,
} from './certification-journey.acceptance.fixture';
import { openCertificationCase } from './certification-navigation.fixture';
import {
  isPhoneLayout,
  openClarity,
  openClarityEntry,
} from './clarity.fixture';
import { openSelect, selectOption } from './select-option';
import {
  citeLine,
  expectCompanyContextRefused,
  expectEachFieldShows,
  expectFieldCodes,
  fictionalLine,
  fictionalPiece,
  pieceTitled,
  prepareAgentAuditCase,
  prepareOtherCompanyCase,
  selectAndReadDossier,
  startAuditAgentMcp,
  submitDraft,
  type AuditAgentMcp,
} from './agent-audit-review.acceptance.fixture';

/**
 * Agent audit assistance through its two channels (PRD
 * docs/product/agent-audit-assistance-prd.md): a scripted agent drives the
 * stdio MCP server as Ada on fictional dossier pieces, and the reviewers see,
 * correct, apply, refuse and improve its proposals in the browser.
 */

/**
 * Most steps record through the human channel and then reload the Case. On a
 * shared machine one provenance declaration took 4.2 s before its reload
 * began, past the default 5 s wait, so this journey waits up to 15 s.
 */
const expect = baseExpect.configure({ timeout: 15_000 });

const { manager, approver: owner } = certificationMembers;
const api = `${acceptanceApiOrigin}/api`;
const MCP_TOOLS = [
  'list_audit_dossiers',
  'select_audit_dossier',
  'get_dossier_pieces',
  'read_dossier_pieces',
  'get_dossier_findings',
  'search_dossier_text',
  'list_piece_passages',
  'read_dossier_passage',
  'get_form_model',
  'submit_form_draft',
  'get_draft_reviews',
  'get_audit_preparation_brief',
  'list_rule_questions',
  'answer_rule_question',
];
const questionnaire = fictionalPiece('questionnaire');
const invoice = fictionalPiece('invoice');
const stage1Plan = fictionalPiece('stage-1-plan');
const scan = fictionalPiece('registration-scan');
const register = fictionalPiece('generated-register');
const REGISTERED_ADDRESS = 'str. Exemplului 12, mun. Bălți';
const WAREHOUSE_ADDRESS = 'str. Depozitului 7, mun. Chișinău';
const SCOPE = 'Producția și ambalarea produselor lactate fermentate';

/**
 * A key state: the page never scrolls sideways, and the part that shows the
 * state is captured whole (fixed frame elements would repeat in a full page).
 */
async function capture(
  page: Page,
  info: TestInfo,
  name: string,
  target: Locator,
) {
  const width = page.viewportSize()?.width ?? 0;
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    `${name}: no horizontal overflow`,
  ).toBe(true);
  // A section taller than the viewport is captured in stitched parts; the
  // sticky top bar and the phone bottom bar would otherwise be painted over
  // its middle. The top bar keeps its place in the flow and the bottom bar
  // follows the content, so the section itself does not move. The skip link
  // waits fixed just above the viewport: on a scrolled page it would be
  // painted over the section too, though no one sees it until it has focus.
  await target.screenshot({
    path: info.outputPath(`${name}-${width}.png`),
    style:
      '.clarity-topbar, .clarity-bottom-bar { position: static !important; } .clarity-skip-link:not(:focus) { visibility: hidden !important; }',
  });
}

/** The Settings section of the console: its list on desktop, the home list on phone. */
async function openSettingsSection(page: Page, section: string) {
  await openClarityEntry(page, 'Settings');
  if (isPhoneLayout(page))
    await page
      .getByRole('region', { name: 'All settings' })
      .getByRole('link', { name: new RegExp(`^${section}`, 'u') })
      .click();
  else
    await page
      .getByRole('navigation', { name: 'Settings sections' })
      .getByRole('link', { name: section, exact: true })
      .click();
  await expect(page).toHaveURL(/#agent-improvement$/u);
  const region = page.getByRole('region', { name: section, exact: true });
  await expect(region).toBeVisible();
  return region;
}

/**
 * A piece category or passage locator code the reviewer must never read,
 * such as case:plan or page:1 ("Project document: …" is the localized label).
 */
const RAW_CODE = /\b(?:case|document|page):\S/u;

/** Opens the family's draft that is in review; the register shows one at a time. */
async function openDraft(scope: Locator, family: string) {
  await scope
    .getByRole('list', { name: 'Agent proposals by form' })
    .getByRole('button', {
      name: new RegExp(`^${family} Submitted .* In review$`, 'u'),
    })
    .click();
  const draft = scope.getByRole('article', {
    name: new RegExp(`^${family} · model `, 'u'),
  });
  await expect(draft).toContainText('In review');
  return draft;
}

function fieldArticle(draft: Locator, label: string) {
  return draft.getByRole('article', { name: label, exact: true });
}

test('agent proposals are reviewed, corrected, applied, refused when stale and improved, within one Company', async ({
  page,
}, info) => {
  test.setTimeout(600_000);
  const suffix = `${isPhoneLayout(page) ? 'narrow' : 'desktop'}-${randomUUID().slice(0, 8)}`;
  const journey = await prepareAgentAuditCase(page.request, suffix);
  const other = await prepareOtherCompanyCase(page.request, suffix);
  const headers = (member: Identity) => ({
    ...member,
    'x-company-context-id': journey.companyId,
  });
  let member: Identity = manager;
  await page.route('**/api/**', (route) =>
    route.fallback({ headers: { ...route.request().headers(), ...member } }),
  );

  const agent: AuditAgentMcp = await startAuditAgentMcp(journey.companyId);
  try {
    let selectionId = '';
    let pieces: Record<string, unknown>[] = [];
    await test.step('the agent lists, selects and reads the dossier through the stdio MCP server', async () => {
      expect(agent.tools).toEqual(MCP_TOOLS);
      const read = await selectAndReadDossier(agent, journey.caseId);
      selectionId = read.selectionId;
      pieces = read.pieces;
      expect(read.listed.map((item) => item.orderReference)).toContain(
        journey.orderReference,
      );
      expect(pieceTitled(pieces, scan.title)).toMatchObject({
        state: 'unreadable',
      });
      expect(pieceTitled(pieces, questionnaire.title)).toMatchObject({
        state: 'readable',
      });
    });

    await test.step('Dossier pieces: an unreadable scan is never proof of absence, a technical copy needs its reason and a generated register is shown as generated', async () => {
      // The questionnaire is declared original through the same human channel.
      const declared = await page.request.post(
        `${api}/audit-assistance/cases/${journey.caseId}/pieces/${text(pieceTitled(pieces, questionnaire.title).pieceId)}/provenance`,
        {
          headers: { ...headers(manager), 'idempotency-key': randomUUID() },
          data: { kind: 'declared_original' },
        },
      );
      expect(declared.status(), await declared.text()).toBe(201);

      const article = await openCertificationCase(page, 'clarity', journey, {
        section: 'Dossier pieces',
      });
      const register_ = article.getByRole('region', { name: 'Dossier pieces' });
      const scanPiece = register_.getByRole('article', {
        name: scan.title,
        exact: true,
      });
      await expect(scanPiece).toContainText('Unreadable: no text layer');
      await expect(scanPiece).toContainText(
        'never proves that a fact is absent',
      );
      const questionnairePiece = register_.getByRole('article', {
        name: questionnaire.title,
      });
      await expect(questionnairePiece).toContainText('Declared original');
      await expect(questionnairePiece).toContainText('Readable');
      await expect(questionnairePiece).toContainText(
        'Case attachment: Application questionnaire',
      );
      await expect(register_).not.toContainText(RAW_CODE);

      const plan = register_.getByRole('article', {
        name: stage1Plan.title,
        exact: true,
      });
      await plan.getByRole('button', { name: 'Declare provenance' }).click();
      const planForm = plan.getByRole('form', { name: 'Declare provenance' });
      await selectOption(planForm.getByLabel('Provenance', { exact: true }), {
        label: 'Declared technical copy',
      });
      await planForm
        .getByRole('button', { name: 'Record declaration' })
        .click();
      await expect(planForm).toContainText(
        'A technical copy states its reason.',
      );
      await capture(page, info, 'pieces-technical-copy-reason-required', plan);
      if (stage1Plan.declaration?.kind !== 'declared_technical_copy')
        throw new Error('The fictional plan is a declared technical copy.');
      await planForm
        .getByLabel('Reason', { exact: true })
        .fill(stage1Plan.declaration.reason);
      await planForm
        .getByRole('button', { name: 'Record declaration' })
        .click();
      await expect(plan.locator('.clarity-agent-standing')).toContainText(
        'Declared technical copy',
      );

      const generated = register_.getByRole('article', {
        name: register.title,
        exact: true,
      });
      await generated
        .getByRole('button', { name: 'Declare provenance' })
        .click();
      const generatedForm = generated.getByRole('form', {
        name: 'Declare provenance',
      });
      await selectOption(
        generatedForm.getByLabel('Provenance', { exact: true }),
        { label: 'Declared generated by PRISMA' },
      );
      if (register.declaration?.kind !== 'declared_generated')
        throw new Error('The fictional register is declared generated.');
      await generatedForm
        .getByLabel('Reason', { exact: true })
        .fill(register.declaration.reason);
      await generatedForm
        .getByRole('button', { name: 'Record declaration' })
        .click();
      const standing = generated.locator('.clarity-agent-standing');
      await expect(standing).toContainText('Declared generated by PRISMA');
      await expect(standing).toContainText('Generated');
      await expect(standing).toContainText('Draft version, not approved');
      await capture(page, info, 'pieces-declared', register_);
    });

    const questionnaireId = text(
      pieceTitled(pieces, questionnaire.title).pieceId,
    );
    const invoiceId = text(pieceTitled(pieces, invoice.title).pieceId);
    const planId = text(pieceTitled(pieces, stage1Plan.title).pieceId);
    const registerId = text(pieceTitled(pieces, register.title).pieceId);
    const cite = (pieceId: string, label: string) =>
      citeLine(agent, selectionId, pieceId, label);

    await test.step('the agent submits three form families with exact citations', async () => {
      const findings = await agent.value('get_dossier_findings', {
        selectionId,
      });
      expect(findings.untrusted).toBe(true);
      const application = await submitDraft(
        agent,
        selectionId,
        'certification-application',
        [
          {
            key: 'declaredLegalName',
            status: 'proposed',
            value: 'Lactate Exemplu Fictiv SRL',
            citations: [await cite(questionnaireId, 'Denumire juridică:')],
          },
          {
            // The warehouse of the invoice: the wrong source for the
            // registered address, which the reviewer corrects.
            key: 'declaredAddress',
            status: 'proposed',
            value: WAREHOUSE_ADDRESS,
            citations: [await cite(invoiceId, 'Adresa:')],
          },
          {
            key: 'requestedScope',
            status: 'proposed',
            value: SCOPE,
            citations: [await cite(planId, 'Domeniul certificării:')],
          },
          {
            key: 'totalHeadcount',
            status: 'proposed',
            value: '48',
            citations: [
              await cite(questionnaireId, 'Număr total de angajați:'),
            ],
          },
          {
            // 4 where the questionnaire says 3: rejected, never applied.
            key: 'haccpStudyCount',
            status: 'proposed',
            value: '4',
            citations: [await cite(questionnaireId, 'Număr de studii HACCP:')],
          },
          {
            key: 'shiftCount',
            status: 'proposed',
            value: '2',
            citations: [await cite(questionnaireId, 'Număr de schimburi:')],
          },
          {
            key: 'submittedOn',
            status: 'proposed',
            value: '2026-02-03',
            citations: [await cite(questionnaireId, 'Data cererii:')],
          },
          { key: 'effectiveFte', status: 'to_complete' },
          { key: 'consultantName', status: 'to_complete' },
        ],
      );
      const outcome = (key: string) =>
        application.fields.find((field) => field.key === key);
      expect(outcome('requestedScope')?.codes).toContain(
        'technical_copy_evidence',
      );
      expect(outcome('haccpStudyCount')).toMatchObject({
        outcome: 'rejected',
        codes: ['value_not_in_citation'],
      });
      expect(outcome('effectiveFte')?.status).toBe('to_complete');

      const plan = await submitDraft(agent, selectionId, 'stage-1-plan', [
        {
          key: 'startDate',
          status: 'proposed',
          value: '2026-03-10',
          citations: [await cite(planId, 'Data de început:')],
        },
        {
          key: 'endDate',
          status: 'proposed',
          value: '2026-03-11',
          citations: [await cite(planId, 'Data de sfârșit:')],
        },
        {
          key: 'onSiteDays',
          status: 'proposed',
          value: '1.5',
          citations: [await cite(planId, 'Zile auditor:')],
        },
        {
          key: 'scope',
          status: 'proposed',
          value: SCOPE,
          citations: [await cite(planId, 'Domeniul certificării:')],
        },
        { key: 'remoteDays', status: 'to_complete' },
      ]);
      // Every field cited from the declared technical copy says so.
      expectFieldCodes(
        plan.fields,
        ['startDate', 'endDate', 'onSiteDays', 'scope'],
        'technical_copy_evidence',
      );

      const certificate = await submitDraft(
        agent,
        selectionId,
        'certificate-data',
        [
          {
            key: 'holderName',
            status: 'proposed',
            value: 'Panificație Model Fictiv SA',
            citations: [await cite(registerId, 'Denumire juridică:')],
          },
          {
            key: 'address',
            status: 'proposed',
            value: REGISTERED_ADDRESS,
            citations: [await cite(questionnaireId, 'Adresa:')],
          },
          {
            key: 'scope',
            status: 'proposed',
            value: SCOPE,
            citations: [await cite(questionnaireId, 'Domeniul certificării:')],
          },
          { key: 'agreedOn', status: 'to_complete' },
        ],
      );
      expect(
        certificate.fields.find((field) => field.key === 'holderName'),
      ).toMatchObject({
        outcome: 'rejected',
        codes: expect.arrayContaining(['generated_source']),
      });
    });

    await test.step('Agent proposals: values, cited passages, piece standing and validation results of three families', async () => {
      const article = await openCertificationCase(page, 'clarity', journey, {
        section: 'Agent proposals',
      });
      const drafts = article.getByRole('list', {
        name: 'Agent proposals by form',
      });
      for (const family of [
        'Certification application',
        'Stage 1 plan',
        'Certificate data',
      ])
        await expect(
          drafts.getByRole('button', {
            name: new RegExp(`^${family} Submitted .* In review$`, 'u'),
          }),
        ).toHaveCount(1);
      const application = await openDraft(article, 'Certification application');

      const name = fieldArticle(application, 'Legal name');
      await expect(name).toContainText('Lactate Exemplu Fictiv SRL');
      const passage = name.locator('figure').first();
      await expect(passage).toContainText(questionnaire.title);
      await expect(passage).toContainText(
        'Case attachment: Application questionnaire · Page 1',
      );
      await expect(passage.locator('mark')).toHaveText(
        fictionalLine(questionnaire, 'Denumire juridică:'),
      );
      const nameStanding = name.locator('.clarity-agent-standing');
      await expect(nameStanding).toContainText('Declared original');
      await expect(nameStanding).toContainText('Received');
      await expect(nameStanding).toContainText('Official version');

      const scope = fieldArticle(application, 'Requested scope');
      await expect(scope).toContainText('Needs attention');
      await expect(scope).toContainText(
        'The cited source is declared a technical copy, not the original.',
      );
      await expect(scope.locator('.clarity-agent-standing')).toContainText(
        'Declared technical copy',
      );

      const address = fieldArticle(application, 'Address');
      await expect(address).toContainText(WAREHOUSE_ADDRESS);
      await expect(address.locator('.clarity-agent-standing')).toContainText(
        'Draft version, not approved',
      );

      const haccp = fieldArticle(application, 'Number of HACCP studies');
      await expect(haccp).toContainText('Rejected');
      await expect(haccp.getByRole('region')).toBeVisible();
      await expect(
        fieldArticle(application, 'Full-time equivalent'),
      ).toContainText('The agent left this field to complete.');

      await expect(application).not.toContainText(RAW_CODE);
      // The non-official review export downloads as a PDF of this draft.
      const downloaded = page.waitForEvent('download');
      await application
        .getByRole('button', { name: 'Export for review (non-official)' })
        .click();
      const exported = await downloaded;
      expect(exported.suggestedFilename()).toMatch(
        /^agent-proposal-[0-9a-f]{8}\.pdf$/u,
      );
      const exportPath = info.outputPath('agent-proposal-export.pdf');
      await exported.saveAs(exportPath);
      expect(
        (await readFile(exportPath)).subarray(0, 5).toString('latin1'),
      ).toBe('%PDF-');
      await expect(application.getByRole('alert')).toHaveCount(0);
      await capture(page, info, 'proposals-application', application);

      const plan = await openDraft(article, 'Stage 1 plan');
      await expectEachFieldShows(
        plan,
        ['Start date', 'End date', 'On-site auditor-days', 'Scope'],
        'The cited source is declared a technical copy, not the original.',
      );
      await expectEachFieldShows(
        plan,
        ['Remote auditor-days'],
        'The agent left this field to complete.',
      );
      await expect(plan).not.toContainText(RAW_CODE);
      await capture(page, info, 'proposals-stage-1-plan', plan);

      const certificate = await openDraft(article, 'Certificate data');
      const holder = fieldArticle(certificate, 'Certificate holder');
      await expect(holder).toContainText('Rejected');
      await expect(holder).toContainText(
        'The cited source is a document PRISMA generated: it never proves the fact it was derived from.',
      );
      const holderStanding = holder.locator('.clarity-agent-standing');
      await expect(holderStanding).toContainText(
        'Declared generated by PRISMA',
      );
      await expect(holderStanding).toContainText('Generated');
      await expect(certificate).not.toContainText(RAW_CODE);
      // The journey stops before Certificate data is recorded: its first
      // record needs human-only fields, so the proposal opens the native
      // form instead of offering Apply, and keeps its values in view.
      await expect(certificate).toContainText(
        'This form has no record yet. Its first record needs fields only a person fills in',
      );
      await expect(
        certificate.getByRole('button', { name: 'Apply reviewed values' }),
      ).toHaveCount(0);
      const openNative = certificate.getByRole('button', {
        name: 'Open the native form: Certificate data',
      });
      await expect(openNative).toBeVisible();
      await capture(page, info, 'proposals-certificate-data', certificate);
      // The reviewed address goes with the proposal into the native form.
      await fieldArticle(certificate, 'Address')
        .getByRole('button', { name: 'Accept', exact: true })
        .click();
      await expect(certificate.getByText('Decision recorded.')).toBeVisible();
      await openNative.click();
      await expect(
        page.getByRole('heading', {
          level: 5,
          name: 'Certificate data',
          exact: true,
        }),
      ).toBeVisible();
      const reviewed = page.getByRole('complementary', {
        name: 'Reviewed values of the agent proposal',
      });
      await expect(reviewed).toContainText(REGISTERED_ADDRESS);
      await expect(reviewed).toContainText('Accepted by');
      await expect(reviewed.locator('mark').first()).toBeVisible();
      await expect(reviewed).toContainText(
        'Copy each value into the native form.',
      );
      await expect(reviewed.getByRole('textbox')).toHaveCount(0);
      await capture(
        page,
        info,
        'native-form-reviewed-values',
        page.locator('.clarity-certification-step-prefill'),
      );
    });

    let correctionReview = '';
    await test.step('the reviewer corrects the address as a recurring wrong source and applies through the native command', async () => {
      const article = await openCertificationCase(page, 'clarity', journey, {
        section: 'Agent proposals',
      });
      const application = await openDraft(article, 'Certification application');
      const address = fieldArticle(application, 'Address');
      await address
        .getByRole('button', { name: 'Correct', exact: true })
        .click();
      const form = address.getByRole('form', { name: 'Correct: Address' });
      await form
        .getByLabel('Correct value', { exact: true })
        .fill(REGISTERED_ADDRESS);
      await selectOption(form.getByLabel('Reason', { exact: true }), {
        label: 'Wrong source',
      });
      await form.getByRole('radio', { name: 'Recurring error' }).check();
      // The reviewer learns, before recording, that PRISMA will ask once.
      await expect(
        form.getByRole('group', { name: 'Applies to' }),
      ).toHaveAccessibleDescription(
        'Recurring: PRISMA will ask you once, in Settings, to confirm the rules it suggests from this correction.',
      );
      await form
        .getByLabel('Note (optional)')
        .fill('Fictional: the invoice names the warehouse.');
      await capture(page, info, 'proposal-correction-form', form);
      await form.getByRole('button', { name: 'Record correction' }).click();
      await expect(address).toContainText(REGISTERED_ADDRESS);
      await expect(
        application.getByRole('button', { name: 'Apply reviewed values' }),
      ).toBeEnabled();
      const before = record(await journey.read(manager, journey.base));
      await application
        .getByRole('button', { name: 'Apply reviewed values' })
        .click();
      await page
        .getByRole('dialog')
        .or(page.getByRole('alertdialog'))
        .getByRole('button', { name: 'Apply', exact: true })
        .click();
      const applied = article
        .getByRole('article', {
          name: /^Certification application · model /u,
        })
        .filter({ has: page.getByText('Applied', { exact: true }) });
      await expect(applied).toContainText('Recorded, not validated');
      // The Case reloads and mounts the register again: focus lands on the
      // applied draft's outcome rather than falling back to the page.
      await expect(page.locator(':focus')).toContainText(
        /^Applied .* as Case revision \d+\./u,
      );
      const after = record(await journey.read(manager, journey.base));
      expect(record(record(after.application).value).declaredAddress).toBe(
        REGISTERED_ADDRESS,
      );
      expect(after.revision).toBe(Number(before.revision) + 1);
      await capture(
        page,
        info,
        'proposal-applied-recorded-not-validated',
        applied,
      );

      const observations = records(
        (
          await journey.read(
            manager,
            '/audit-assistance/improvement/observations',
          )
        ).groups,
      );
      const group = observations.find(
        (entry) =>
          entry.fieldKey === 'declaredAddress' &&
          entry.reasonCode === 'wrong_source',
      );
      expect(group).toMatchObject({ recurring: true, markedRecurring: true });
      correctionReview = text(records(group?.observations)[0]?.reviewId);
    });

    await test.step('a proposal whose Case changed is refused with a visible message and writes nothing', async () => {
      const fresh = await submitDraft(
        agent,
        selectionId,
        'certification-application',
        [
          {
            key: 'declaredAddress',
            status: 'proposed',
            value: REGISTERED_ADDRESS,
            citations: [await cite(questionnaireId, 'Adresa:')],
          },
        ],
      );
      const article = await openCertificationCase(page, 'clarity', journey, {
        section: 'Agent proposals',
      });
      const application = await openDraft(article, 'Certification application');
      await fieldArticle(application, 'Address')
        .getByRole('button', { name: 'Accept', exact: true })
        .click();
      await expect(
        application.getByRole('button', { name: 'Apply reviewed values' }),
      ).toBeEnabled();

      // Another member records a version of the application meanwhile.
      const current = record(await journey.read(owner, journey.base));
      await journey.step(owner, `${journey.base}/application`, {
        facts: {
          ...record(record(current.application).value),
          preferredAuditPeriod: 'Fictional: second quarter',
        },
        reason: 'Fictional: the client named its preferred audit period.',
      });
      const changed = record(await journey.read(manager, journey.base));

      await application
        .getByRole('button', { name: 'Apply reviewed values' })
        .click();
      await page
        .getByRole('dialog')
        .or(page.getByRole('alertdialog'))
        .getByRole('button', { name: 'Apply', exact: true })
        .click();
      await expect(application.getByRole('alert')).toContainText(
        'Refused: the Case changed since this proposal was prepared. Nothing was written.',
      );
      // The confirmation closed while Apply was disabled: focus lands on the
      // refusal next to Apply, never back on the page.
      await expect(page.locator(':focus')).toContainText(
        'Refused: the Case changed since this proposal was prepared.',
      );
      await capture(page, info, 'proposal-stale-refused', application);
      const unchanged = record(await journey.read(manager, journey.base));
      expect(unchanged.revision).toBe(changed.revision);
      expect(record(unchanged.application).id).toBe(
        record(changed.application).id,
      );
      const drafts = records(
        (
          await journey.read(
            manager,
            `/audit-assistance/cases/${journey.caseId}/drafts`,
          )
        ).drafts,
      );
      expect(
        drafts.find((draft) => draft.draftId === fresh.draftId),
      ).toMatchObject({ status: 'in_review', applied: null });
    });

    await test.step('the native application form stays reachable and editable without any proposal', async () => {
      // A Case of its own, which no agent ever selected: first proven empty.
      const manual = await prepareCertificationJourney(
        page.request,
        `${suffix}-manual`,
        { stopAfter: 'agreement' },
      );
      expect(
        records(
          (
            await manual.read(
              manager,
              `/audit-assistance/cases/${manual.caseId}/drafts`,
            )
          ).drafts,
        ),
      ).toEqual([]);
      const proposals = await openCertificationCase(page, 'clarity', manual, {
        section: 'Agent proposals',
      });
      await expect(
        proposals.getByText('No agent proposals for this Case.'),
      ).toBeVisible();
      const article = await openCertificationCase(page, 'clarity', manual, {
        section: 'Application',
      });
      await article
        .getByRole('button', { name: 'Correct the application', exact: true })
        .click();
      const form = page.getByRole('form', {
        name: 'Correct the application',
        exact: true,
      });
      await form
        .getByLabel('Preferred audit period', { exact: true })
        .fill('Fictional: third quarter');
      await form
        .getByLabel('Correction reason', { exact: true })
        .fill('Fictional: typed by the programme manager herself.');
      const recorded = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === `/api${manual.base}/application`,
      );
      await form
        .getByRole('button', { name: 'Record the correction', exact: true })
        .click();
      expect((await recorded).status()).toBe(201);
      const after = record(await manual.read(manager, manual.base));
      expect(record(record(after.application).value).preferredAuditPeriod).toBe(
        'Fictional: third quarter',
      );
      await capture(page, info, 'native-application-manual', article);
    });

    await test.step('Agent improvement: PRISMA asks Ada once about her recurring correction; she confirms, then disables and re-enables a rule in one step each', async () => {
      // Nobody proposes anything: the recurring correction made the
      // suggestions, and Ada, who holds the application's native authority,
      // answers the question about them herself.
      await openClarity(page, '/');
      await selectOption(
        page.getByRole('combobox', { name: 'Active Company', exact: true }),
        journey.companyId,
      );
      const section = await openSettingsSection(page, 'Agent improvement');
      const questionName = {
        name: 'Certification application · Address',
        exact: true,
      };
      const answers = section.getByRole('group', questionName);
      // `has` is queried inside each list item, so it starts from the page.
      const question = section
        .getByRole('listitem')
        .filter({ has: page.getByRole('group', questionName) });
      await expect(question).toContainText(
        `Corrections: 1 · Dossiers: ${journey.orderReference} · Reasons: Wrong source`,
      );
      await expect(question).toContainText(
        `Regression case: Expected value: ${REGISTERED_ADDRESS}`,
      );
      await expect(question).not.toContainText(RAW_CODE);
      // The rules and the corrections wait collapsed below the questions.
      const showRules = section.getByRole('button', { name: /^Show rules/u });
      await expect(showRules).toHaveAttribute('aria-expanded', 'false');
      await expect(
        section.getByRole('button', { name: /^Show corrections/u }),
      ).toHaveAttribute('aria-expanded', 'false');
      await capture(page, info, 'improvement-question', section);

      await answers
        .getByRole('button', { name: 'Confirm', exact: true })
        .click();
      // The answered question leaves the list: its outcome takes its place
      // at the head of the section and takes the focus.
      await expect(answers).toHaveCount(0);
      await expect(page.locator(':focus')).toHaveText(
        'Confirmed: the rules now apply.',
      );
      const confirmed = records(
        (await journey.read(manager, '/audit-assistance/improvement/rules'))
          .rules,
      ).filter((rule) => rule.fieldKey === 'declaredAddress');
      expect(confirmed.length).toBeGreaterThan(0);
      for (const rule of confirmed) {
        expect(rule.status).toBe('active');
        expect(rule.sourceReviewIds).toContain(correctionReview);
        expect(records(rule.history).map((entry) => entry.decision)).toEqual([
          'confirm',
        ]);
      }

      await showRules.click();
      const regression = section.locator('.clarity-agent-rule').filter({
        hasText: 'Regression case · Certification application · Address',
      });
      await expect(
        regression.getByText('Active', { exact: true }),
      ).toBeVisible();
      await expect(regression).toContainText(' · Confirmed · In PRISMA');
      await capture(page, info, 'improvement-confirmed', section);
      await regression
        .getByRole('button', { name: 'Disable', exact: true })
        .click();
      await expect(
        regression.getByText('Disabled', { exact: true }),
      ).toBeVisible();
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      await expect(page.locator(':focus')).toHaveText('Rule disabled.');
      await capture(page, info, 'improvement-disabled', section);
      await regression
        .getByRole('button', { name: 'Re-enable', exact: true })
        .click();
      await expect(
        regression.getByText('Active', { exact: true }),
      ).toBeVisible();
      await expect(page.locator(':focus')).toHaveText('Rule re-enabled.');
    });

    await test.step("another Company's dossier stays invisible to Ada in both channels", async () => {
      member = manager;
      await openClarity(page, '/');
      const companies = await openSelect(
        page.getByRole('combobox', { name: 'Active Company', exact: true }),
      );
      // The exact name: the manual journey's Company extends this one's.
      await expect(
        companies.getByRole('option', {
          name: journey.companyName,
          exact: true,
        }),
      ).toHaveCount(1);
      await expect(
        companies.getByRole('option', { name: other.companyName }),
      ).toHaveCount(0);
      await page.keyboard.press('Escape');

      const listed = records(
        (await agent.value('list_audit_dossiers', {})).items,
      );
      expect(listed.map((item) => item.caseId)).not.toContain(other.caseId);
      const hidden = await agent.tool('select_audit_dossier', {
        caseId: other.caseId,
        orderReference: other.orderReference,
        idempotencyKey: randomUUID(),
      });
      const missing = await agent.tool('select_audit_dossier', {
        caseId: randomUUID(),
        orderReference: other.orderReference,
        idempotencyKey: randomUUID(),
      });
      expect(hidden.ok).toBe(false);
      expect(hidden).toEqual(missing);

      for (const path of ['drafts', 'pieces']) {
        const shown = await page.request.get(
          `${api}/audit-assistance/cases/${other.caseId}/${path}`,
          { headers: headers(manager) },
        );
        const absent = await page.request.get(
          `${api}/audit-assistance/cases/${randomUUID()}/${path}`,
          { headers: headers(manager) },
        );
        expect(shown.status(), path).toBe(404);
        expect(shown.status()).toBe(absent.status());
        expect(await shown.text()).toBe(await absent.text());
        // Naming the other Company as her context instead is refused, and
        // exactly as a Company that does not exist would be.
        await expectCompanyContextRefused(
          page.request,
          manager,
          `${api}/audit-assistance/cases/${other.caseId}/${path}`,
          other.companyId,
        );
      }
    });
  } finally {
    await agent.close();
  }
});
