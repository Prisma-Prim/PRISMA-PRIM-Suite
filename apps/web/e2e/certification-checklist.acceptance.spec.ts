import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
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

test('a Clarity reader sees omitted native review items without needing to record a review', async ({
  page,
}, info) => {
  const width = info.project.name.endsWith('narrow') ? 'narrow' : 'desktop';
  const journey = await prepareCertificationJourney(
    page.request,
    `checklist-${width}-${randomUUID().slice(0, 8)}`,
  );
  const { auditor, reader, approver } = certificationMembers;
  await page.route('**/api/**', (route) =>
    route.fallback({ headers: { ...route.request().headers(), ...reader } }),
  );
  const open = () =>
    openCertificationCase(page, 'clarity', journey, {
      section: resolveMessage(certificationMessages, 'en', 'stepDossierReview'),
    });
  const first = await open();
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
  await checklist.screenshot({
    path: info.outputPath(`unreviewed-checklist-${width}.png`),
  });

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
  await preparation.screenshot({
    path: info.outputPath(`audit-preparation-en-${width}.png`),
  });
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
    await localized.screenshot({
      path: info.outputPath(`audit-preparation-${to}-${width}.png`),
    });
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
  await checklist.screenshot({
    path: info.outputPath(`reviewed-checklist-${width}.png`),
  });
  await expect(preparation.getByText('Not applicable · 1')).toBeVisible();
  await expect(preparation.getByText('Present · 12')).toBeVisible();
  await expect(preparation.getByText(/Do participant lists apply/)).toHaveCount(
    0,
  );
  await expect(pending).toHaveCount(0);
  await expect(preparation.getByText(/^R08 —/)).toContainText(
    'Certificate data agreed with the client',
  );
  await preparation.screenshot({
    path: info.outputPath(`audit-discrepancy-${width}.png`),
  });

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
  await preparation.screenshot({
    path: info.outputPath(`audit-follow-up-${width}.png`),
  });
});
