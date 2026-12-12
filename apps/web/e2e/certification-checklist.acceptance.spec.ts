import { randomUUID } from 'node:crypto';
import {
  expect,
  test as base,
  type Locator,
  type TestInfo,
} from '@playwright/test';
import {
  certificationMembers,
  prepareCertificationJourney,
  record,
} from './certification-journey.acceptance.fixture';
import {
  changeCertificationLocale,
  openCertificationCase,
} from './certification-navigation.fixture';
import { certificationMessages } from '../src/certification/certification.copy';
import { resolveMessage } from '../src/localization/messages';

function viewportName(info: TestInfo) {
  return info.project.name.endsWith('narrow') ? 'narrow' : 'desktop';
}

// Creating the Company, its grants, both audit Stages and their PDFs can
// consume most of the test clock. Keep the full UI budget for the reader.
const test = base.extend<{
  journey: Awaited<ReturnType<typeof prepareCertificationJourney>>;
}>({
  journey: [
    async ({ page }, use, info) => {
      const suffix = `checklist-${viewportName(info)}-${randomUUID().slice(0, 8)}`;
      await use(await prepareCertificationJourney(page.request, suffix));
    },
    { timeout: 60_000 },
  ],
});

test('a Clarity reader sees omitted native review items without needing to record a review', async ({
  page,
  journey,
}, info) => {
  // Keep the frame bars out of stitched section captures on the phone.
  const capture = (section: Locator, name: string) =>
    section.screenshot({
      path: info.outputPath(`${name}-${viewportName(info)}.png`),
      style:
        '.clarity-topbar, .clarity-bottom-bar { position: static !important; } .clarity-skip-link:not(:focus) { visibility: hidden !important; }',
    });
  const { auditor, reader, approver } = certificationMembers;
  await page.route('**/api/**', (route) =>
    route.fallback({ headers: { ...route.request().headers(), ...reader } }),
  );
  const first = await openCertificationCase(page, 'clarity', journey, {
    section: resolveMessage(certificationMessages, 'en', 'stepDossierReview'),
  });
  const checklist = first.getByRole('table', {
    name: 'Expected review items',
    exact: true,
  });
  const plan = checklist.getByRole('row').filter({
    has: page.getByRole('rowheader', {
      name: 'Stage 1 audit plan',
      exact: true,
    }),
  });
  const participants = checklist.getByRole('row').filter({
    has: page.getByRole('rowheader', {
      name: 'Participant lists',
      exact: true,
    }),
  });
  const before = await journey.read(reader, journey.base);
  await expect(checklist.getByRole('rowheader')).toHaveCount(13);
  await expect(plan.getByRole('cell')).toHaveText(['Recorded', 'Not reviewed']);
  await expect(participants.getByRole('cell')).toHaveText([
    'No record',
    'Not reviewed',
  ]);
  await expect(
    first.getByRole('form', { name: 'Record the dossier review', exact: true }),
  ).toHaveCount(0);
  await capture(checklist, 'unreviewed-checklist');

  const preparation = first.getByRole('region', {
    name: `Audit preparation · ${journey.orderReference}`,
    exact: true,
  });
  await expect(
    preparation.getByText('No Case record', { exact: true }),
  ).toBeVisible();
  await expect(
    preparation.getByText(
      'Do participant lists apply, and where can we check them?',
    ),
  ).toBeVisible();
  await expect(
    preparation.getByText('Marked missing in the review'),
  ).toHaveCount(0);
  await expect(preparation.getByText(/^R04 —/)).toBeVisible();
  await capture(preparation, 'audit-preparation-en');
  const pending = preparation.getByText('Recorded, awaiting human review');
  await pending.click();
  await expect(
    preparation.getByText(
      'Which source confirms the effective full-time equivalents separately from headcount and shifts?',
    ),
  ).toBeVisible();
  await pending.click();

  for (const [from, to, title, question] of [
    [
      'en',
      'fr',
      'Préparation de l’audit',
      'Les listes de participants sont-elles nécessaires et où pouvons-nous les vérifier ?',
    ],
    [
      'fr',
      'ro',
      'Pregătirea auditului',
      'Sunt aplicabile listele de participanți și unde le putem verifica?',
    ],
    [
      'ro',
      'ru',
      'Подготовка к аудиту',
      'Нужны ли списки участников и где их можно проверить?',
    ],
  ] as const) {
    await changeCertificationLocale(page, 'clarity', from, to);
    const localized = page.getByRole('region', {
      name: `${title} · ${journey.orderReference}`,
      exact: true,
    });
    await expect(localized.getByText(question)).toBeVisible();
    expect(
      await localized.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await capture(localized, `audit-preparation-${to}`);
  }
  await changeCertificationLocale(page, 'clarity', 'ru', 'en');
  await expect(preparation).toBeVisible();
  expect((await journey.read(reader, journey.base)).revision).toBe(
    before.revision,
  );

  await journey.step(auditor, `${journey.base}/recommendation`, {
    recommendation: 'grant',
    basis: 'Fictional recommendation after the planned audit.',
    recommendedOn: journey.today,
  });
  await journey.reviewDossier();
  const reload = first.getByRole('button', {
    name: 'Reload Case',
    exact: true,
  });
  await reload.click();
  await expect(plan.getByRole('cell')).toHaveText(['Recorded', 'Present']);
  await expect(participants.getByRole('cell')).toHaveText([
    'No record',
    'Not applicable',
  ]);
  await expect(
    first.getByRole('button', {
      name: 'Correct the dossier review',
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(first.getByText('Complete — no item missing')).toHaveCount(0);
  await capture(checklist, 'reviewed-checklist');
  await expect(preparation.getByText('Not applicable · 1')).toBeVisible();
  await expect(preparation.getByText('Present · 12')).toBeVisible();
  await expect(preparation.getByText(/Do participant lists apply/)).toHaveCount(
    0,
  );
  await expect(pending).toHaveCount(0);
  await expect(preparation.getByText(/^R08 —/)).toContainText(
    'Certificate data agreed with the client',
  );
  await capture(preparation, 'audit-discrepancy');

  // The approver corrects the answer in another session. The reader refreshes
  // the same Case and sees the human request instead of the resolved R08.
  const reviewed = await journey.read(approver, journey.base);
  const review = record(record(reviewed.dossierReview).value);
  await journey.step(approver, `${journey.base}/dossier-review`, {
    items: {
      ...record(review.items),
      certificate_data: {
        answer: 'missing',
        note: 'Confirm the agreed scope in Romanian.',
      },
    },
    conclusion: 'Fictional certificate data to check.',
    independenceAttested: true,
    reason: 'Correct the answer for the Certificate data.',
  });
  await reload.click();
  await expect(
    preparation.getByText('Marked missing in the review'),
  ).toBeVisible();
  await expect(
    preparation.getByText(
      'Which name, address and scope did the client confirm in each language?',
    ),
  ).toBeVisible();
  await expect(preparation.getByText(/^R08 —/)).toHaveCount(0);
  await expect(
    checklist.getByText('Confirm the agreed scope in Romanian.'),
  ).toBeVisible();
  await expect(first.getByRole('form')).toHaveCount(0);
  await capture(preparation, 'audit-follow-up');
});
