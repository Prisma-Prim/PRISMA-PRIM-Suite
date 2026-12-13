import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect as baseExpect, test } from '@playwright/test';
import {
  citeLine,
  fictionalPiece,
  pieceTitled,
  prepareAgentAuditCase,
  selectAndReadDossier,
  startAuditAgentMcp,
  submitDraft,
} from './agent-audit-review.acceptance.fixture';
import {
  certificationMembers,
  text,
} from './certification-journey.acceptance.fixture';
import { openCertificationCase } from './certification-navigation.fixture';
import { changeBrowserLocale } from './clarity.fixture';

const expect = baseExpect.configure({ timeout: 15_000 });
const { manager, approver } = certificationMembers;

test.skip(
  process.env.AUDIT_REVIEW_WORD_ENABLED !== 'true',
  'The Word pilot is opt-in.',
);

test('Clarity exports a reviewed Stage 1 plan in all four languages without applying it', async ({
  page,
}, info) => {
  test.setTimeout(300_000);
  const journey = await prepareAgentAuditCase(
    page.request,
    `word-plan-${randomUUID().slice(0, 8)}`,
    'mixed-coverage',
  );
  const agent = await startAuditAgentMcp(journey.companyId);
  let draftId: string;
  let quote: string;
  try {
    const { selectionId, pieces } = await selectAndReadDossier(
      agent,
      journey.caseId,
    );
    const plan = pieceTitled(pieces, fictionalPiece('stage-1-plan').title);
    const cited = await citeLine(
      agent,
      selectionId,
      text(plan.pieceId),
      'Data de început:',
    );
    quote = cited.quote;
    const submitted = await submitDraft(agent, selectionId, 'stage-1-plan', [
      {
        key: 'startDate',
        status: 'proposed',
        value: '2026-03-10',
        citations: [cited],
      },
      { key: 'remoteDays', status: 'to_complete' },
    ]);
    draftId = submitted.draftId;
    expect(submitted.fields).toContainEqual(
      expect.objectContaining({ key: 'startDate', outcome: 'accepted' }),
    );
  } finally {
    await agent.close();
  }

  await page.route('**/api/**', (route) =>
    route.fallback({ headers: { ...route.request().headers(), ...approver } }),
  );
  const before = await journey.read(manager, journey.base);
  const article = await openCertificationCase(page, 'clarity', journey, {
    section: 'Agent proposals',
  });
  await article
    .getByRole('button', { name: /^Stage 1 plan Submitted .* In review$/u })
    .click();
  const draft = page.getByRole('article', {
    name: /prisma-iso22000-2018-stage-plan\/v1$/u,
  });
  const start = draft.getByRole('article', { name: 'Start date', exact: true });
  await expect(start.locator('figure').first().locator('mark')).toHaveText(
    quote,
  );
  await start.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(draft.getByText('Decision recorded.')).toBeVisible();
  await expect(
    draft.getByText('Proposal revision 2', { exact: true }),
  ).toBeVisible();
  await expect(
    draft.getByRole('button', {
      name: 'Export for review (non-official)',
      exact: true,
    }),
  ).toBeVisible();

  const { extractDocumentText } =
    await import('../../api/dist/document-text-extraction/index.js');
  for (const [locale, button, family, date, human] of [
    [
      'en',
      'Download Word draft (non-official)',
      'Stage 1 plan',
      'Start date',
      'Objectives: To be completed by a person',
    ],
    [
      'fr',
      'Télécharger le brouillon Word (non officiel)',
      'Plan de l’étape 1',
      'Date de début',
      'Objectifs: À compléter par une personne',
    ],
    [
      'ro',
      'Descărcați documentul Word de lucru (neoficial)',
      'Planul etapei 1',
      'Data începerii',
      'Obiectivele: De completat de către o persoană',
    ],
    [
      'ru',
      'Скачать черновик Word (неофициальный)',
      'План этапа 1',
      'Дата начала',
      'Цели: Заполняется человеком',
    ],
  ] as const) {
    if (locale !== 'en') await changeBrowserLocale(page, locale);
    const word = draft.getByRole('button', { name: button, exact: true });
    await expect(word).toBeVisible();
    await expect(draft.getByRole('heading', { level: 5 })).toContainText(
      family,
    );
    const download = page.waitForEvent('download');
    await word.click();
    const saved = await download;
    expect(saved.suggestedFilename()).toBe(
      `agent-proposal-${draftId.slice(0, 8)}.docx`,
    );
    const file = info.outputPath(`fictional-stage-1-plan-${locale}.docx`);
    await saved.saveAs(file);
    const result = await extractDocumentText({
      bytes: new Uint8Array(await readFile(file)),
      kind: 'docx',
    });
    expect(result.state).toBe('complete');
    const body = result.passages.map((passage) => passage.text);
    expect(body).toContainEqual(expect.stringContaining(`: ${family}`));
    expect(body).toContainEqual(expect.stringContaining(`${draftId} · v2`));
    expect(body).toContain(`${date}: 2026-03-10`);
    expect(body).toContain(quote);
    expect(body).toContain(human);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await draft
      .locator('header')
      .first()
      .screenshot({ path: info.outputPath(`plan-review-${locale}.png`) });
  }
  expect(await journey.read(manager, journey.base)).toEqual(before);
});
