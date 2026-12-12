import { randomUUID } from 'node:crypto';
import { expect, test } from './ui-chaos.fixture';
import {
  certificationMembers,
  prepareCertificationJourney,
} from './certification-journey.acceptance.fixture';
import { openCertificationCase } from './certification-navigation.fixture';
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
  const { auditor, reader } = certificationMembers;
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
  expect((await journey.read(reader, journey.base)).revision).toBe(
    before.revision,
  );

  await journey.step(auditor, `${journey.base}/recommendation`, {
    recommendation: 'grant',
    basis: 'Fictional recommendation after the planned audit.',
    recommendedOn: journey.today,
  });
  await journey.reviewDossier();
  await open();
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
});
