import { randomUUID } from 'node:crypto';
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
  record,
  text,
} from './certification-journey.acceptance.fixture';
import { openCertificationCase } from './certification-navigation.fixture';

const expect = baseExpect.configure({ timeout: 15_000 });
const { manager } = certificationMembers;
const legalName = 'Lactate Exemplu Fictiv SRL';

test('Clarté applies a reviewed value once when the reviewer clicks again during a slow response', async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  const journey = await prepareAgentAuditCase(
    page.request,
    `pending-apply-${randomUUID().slice(0, 8)}`,
  );
  const agent = await startAuditAgentMcp(journey.companyId);
  let draftId: string;
  try {
    const { selectionId, pieces } = await selectAndReadDossier(
      agent,
      journey.caseId,
    );
    const questionnaire = pieceTitled(
      pieces,
      fictionalPiece('questionnaire').title,
    );
    const citation = await citeLine(
      agent,
      selectionId,
      text(questionnaire.pieceId),
      'Denumire juridică:',
    );
    ({ draftId } = await submitDraft(
      agent,
      selectionId,
      'certification-application',
      [
        {
          key: 'declaredLegalName',
          status: 'proposed',
          value: legalName,
          citations: [citation],
        },
      ],
    ));
  } finally {
    await agent.close();
  }

  await page.route('**/api/**', (route) =>
    route.fallback({ headers: { ...route.request().headers(), ...manager } }),
  );
  const applyPath = `/api/audit-assistance/drafts/${draftId}/apply`;
  const release = Promise.withResolvers<void>();
  let applyRequests = 0;
  await page.route(
    (url) => url.pathname === applyPath,
    async (route) => {
      applyRequests += 1;
      // The local API writes normally. Only its response to the browser waits.
      const response = await route.fetch({
        headers: { ...route.request().headers(), ...manager },
        maxRedirects: 0,
      });
      await release.promise;
      await route.fulfill({ response });
    },
  );

  const proposal = await openCertificationCase(page, 'clarity', journey, {
    section: 'Agent proposals',
  });
  const draft = proposal.getByRole('article', {
    name: /^Certification application · model /u,
  });
  await draft
    .getByRole('article', { name: 'Legal name', exact: true })
    .getByRole('button', { name: 'Accept', exact: true })
    .click();
  await expect(draft.getByText('Decision recorded.')).toBeVisible();
  const before = await journey.read(manager, journey.base);
  const previous = record(record(before.application).value);
  expect(previous.declaredLegalName).not.toBe(legalName);

  const apply = draft.getByRole('button', {
    name: 'Apply reviewed values',
    exact: true,
  });
  const confirmation = page
    .getByRole('dialog')
    .or(page.getByRole('alertdialog'));
  try {
    await apply.click();
    await confirmation
      .getByRole('button', { name: 'Apply', exact: true })
      .click();
    await expect(draft.getByRole('status')).toHaveText('Applying…');
    await expect(confirmation).toBeHidden();
    await apply.scrollIntoViewIfNeeded();
    const box = await apply.boundingBox();
    if (!box) throw new Error('Pending Apply button must stay visible.');
    // Actual pointer input reaches the original button position. A Locator
    // click would wait for the control to be enabled, unlike a person.
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await expect(confirmation).toBeHidden();
    await expect(apply).toBeDisabled();
    await expect(draft.getByRole('status')).toHaveText('Applying…');
    expect(applyRequests).toBe(1);
    // The application is already recorded even though the page is waiting.
    await expect
      .poll(async () => (await journey.read(manager, journey.base)).revision)
      .toBe(Number(before.revision) + 1);
    await draft
      .getByRole('status')
      .screenshot({ path: info.outputPath('apply-pending.png') });
  } finally {
    release.resolve();
  }

  await expect(
    draft.getByRole('note').filter({ hasText: /Applied .* as Case revision/u }),
  ).toBeVisible();
  await expect(draft).toContainText('Recorded, not validated');
  const after = await journey.read(manager, journey.base);
  expect(applyRequests).toBe(1);
  expect(after.revision).toBe(Number(before.revision) + 1);
  expect(record(record(after.application).value)).toEqual({
    ...previous,
    declaredLegalName: legalName,
  });
});
