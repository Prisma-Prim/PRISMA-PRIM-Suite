import {
  type MissionInterface,
  changeMissionLocale,
  dismissMissionPanel,
  chooseMissionCompany,
  missionInterfaces,
  missionProjectRows,
  missionProjects,
  openMissionInterface,
  openMissionSection,
  selectMissionView,
} from './clarity.fixture';
import { removeRoute } from './route-removal';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { selectOption } from './select-option';
import { missionApplicabilityMessages } from '../src/project/mission-applicability.copy';
import { resolveMessage, formatMessage } from '../src/localization/messages';
import { taskResultMessages } from '../src/project/task-results.copy';
import { clarityTasksMessages } from '../src/clarity/tasks/clarity-tasks.copy';

const origin = 'http://127.0.0.1:4174/api';
const ada = {
  'x-test-external-provider': 'local-demo',
  'x-test-external-subject': 'local-demonstration-user',
  'x-test-display-name': 'Ada Ionescu',
  'x-test-email': 'ada@example.test',
};
const owner = {
  ...ada,
  'x-test-external-subject': 'workspace-owner',
  'x-test-display-name': 'Workspace Owner',
  'x-test-email': 'owner@example.test',
};
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected public response');
  return Object.fromEntries(Object.entries(value));
}
function text(value: unknown) {
  if (typeof value !== 'string' || !value)
    throw new Error('Expected public identity');
  return value;
}
function objects(value: unknown) {
  if (!Array.isArray(value)) throw new Error('Expected source activities');
  const rows: unknown[] = value;
  return rows.map(object);
}
async function openProject(
  page: Page,
  companyId: string,
  title: string,
  mode: MissionInterface,
) {
  await openMissionInterface(page, mode);
  await chooseMissionCompany(page, mode, companyId);
  await openMissionSection(page, mode, 'Projects');
  const projects = missionProjects(page, mode);
  await projects.getByRole('searchbox', { name: 'Find Projects' }).fill(title);
  await missionProjectRows(projects, mode)
    .getByRole('button', { name: new RegExp(title, 'u') })
    .click();
  await selectMissionView(projects, mode, 'Applicability');
  return projects;
}

for (const mode of missionInterfaces) {
  test.describe(mode, () => {
    for (const locale of ['en', 'ro', 'fr', 'ru'] as const)
      test(`completes attributable applicability proposal/correction/decision/restore in ${locale} with independent native work`, async ({
        page,
      }, info) => {
        test.setTimeout(120_000);
        const narrow = info.project.name.endsWith('narrow'),
          suffix = `${mode}-${locale}-${narrow ? 'narrow' : 'desktop'}`,
          membershipId = text(process.env.ACCEPTANCE_PRIMARY_MEMBERSHIP_ID);
        const copy = (
          key: (typeof missionApplicabilityMessages.keys)[number],
        ) => resolveMessage(missionApplicabilityMessages, locale, key);
        async function captureViewport(name: string) {
          const skip = page.locator(
            mode === 'current' ? '.prisme-skip-link' : '.clarity-skip-link',
          );
          if (await skip.count()) {
            await expect(skip).not.toBeFocused();
            const box = await skip.boundingBox();
            if (!box) throw new Error('Expected native skip-link layout');
            expect(box.y + box.height).toBeLessThanOrEqual(0);
          }
          // A native viewport image distinguishes visible UI from Chromium's
          // offscreen fixed-element artifacts in tall beyond-viewport captures.
          await page.screenshot({
            path: info.outputPath(name + '-viewport-' + suffix + '.png'),
          });
        }
        const companyResponse = await page.request.post(origin + '/companies', {
          headers: { ...owner, 'idempotency-key': randomUUID() },
          data: { displayName: 'Applicability DEMO ' + suffix },
        });
        expect(companyResponse.status()).toBe(201);
        const companyId = text(object(await companyResponse.json()).id),
          headers = { ...ada, 'x-company-context-id': companyId };
        async function assign(bundle: string, active = true) {
          const path = origin + `/company-${bundle}-assignments`;
          const response = active
            ? await page.request.post(path, {
                headers: { ...owner, 'idempotency-key': randomUUID() },
                data: { companyId, workspaceMembershipId: membershipId },
              })
            : await page.request.delete(
                path + `/${membershipId}/${companyId}`,
                {
                  headers: { ...owner, 'idempotency-key': randomUUID() },
                },
              );
          expect(response.status()).toBe(active ? 201 : 200);
        }
        for (const bundle of [
          'context',
          'director-client',
          'project',
          'task-manager',
          'project-template-user',
          'document-registrar',
          'mission-deliverable-access',
          'document-content-reader',
          'document-content-uploader',
          'document-approver',
          'document-project-organizer',
          'task-result-recorder',
          'mission-applicability-coordinator',
          'mission-applicability-approver',
        ])
          await assign(bundle);
        async function post(path: string, data: unknown) {
          const response = await page.request.post(origin + path, {
            headers: { ...headers, 'idempotency-key': randomUUID() },
            data,
          });
          expect(response.status(), path).toBe(201);
          return object(await response.json());
        }
        async function read(path: string) {
          const response = await page.request.get(origin + path, { headers });
          expect(response.status(), path).toBe(200);
          return object(await response.json());
        }
        const clientId = text(
            (
              await post('/clients', {
                displayName: 'Applicability Client DEMO ' + suffix,
              })
            ).id,
          ),
          title = 'Applicability Project DEMO ' + suffix;
        const projectId = text(
            (
              await post('/projects/from-template', {
                clientAccountId: clientId,
                title,
                templateKey: 'CONSULTING_MISSION_PILOT_ILLUSTRATIVE',
                templateVersion: 1,
              })
            ).id,
          ),
          path = `/projects/${projectId}/mission-applicability`;
        const source = await read(`/projects/${projectId}/template`),
          activity = objects(object(source.template).activities)[6];
        if (!activity) throw new Error('Missing preserved CT_AN07');
        const taskId = text(activity.taskId);
        const document = await post('/documents', {
            type: 'mission-deliverable',
            clientId,
            title: 'Frozen applicability continuation DEMO ' + suffix,
            purpose: 'Independent result evidence',
          }),
          documentId = text(document.id),
          versionId = text(object(document.version).id);
        const bytes = await readFile(
          new URL(
            '../../api/test-support/fixtures/questionnaire-demo.pdf',
            import.meta.url,
          ),
        );
        const upload = await page.request.post(
          origin +
            `/documents/${documentId}/versions/${versionId}/content?expectedRevision=1&fileName=applicability-demo.pdf`,
          {
            headers: {
              ...headers,
              'idempotency-key': randomUUID(),
              'content-type': 'application/pdf',
            },
            data: bytes,
          },
        );
        expect(upload.status()).toBe(201);
        expect(
          (
            await page.request.post(
              origin +
                `/documents/${documentId}/versions/${versionId}/official-designation`,
              {
                headers: { ...headers, 'idempotency-key': randomUUID() },
                data: { expectedRevision: 2 },
              },
            )
          ).status(),
        ).toBe(200);
        await post(`/documents/${documentId}/project-association`, {
          action: 'link',
          projectId,
          expectedRevision: 0,
        });
        await post(`/tasks/${taskId}/results`, {
          expectedTaskVersion: 1,
          expectedResultRevision: 0,
          documentId,
          versionId,
          declaration: 'Independent literal result DEMO Ж / 🌍',
        });
        const nativeBefore = {
          task: await read(`/tasks/${taskId}`),
          result: await read(`/tasks/${taskId}/results`),
          review: await read(`/projects/${projectId}/mission-result-reviews`),
          lifecycle: await read(`/projects/${projectId}/lifecycle`),
        };
        const projects = await openProject(page, companyId, title, mode);
        // The locale changes the actual mounted production interface.
        await changeMissionLocale(page, mode, 'en', locale);
        const panel = page.getByRole('region', {
          name: copy('title'),
          exact: true,
        });
        await expect(
          panel.getByText(copy('empty'), { exact: true }),
        ).toBeVisible();
        await expect(
          panel.getByText(copy('certificationHold'), { exact: true }),
        ).toBeVisible();
        if (mode === 'current') {
          const selector = panel.getByRole('combobox', {
            name: copy('select'),
            exact: true,
          });
          await selector.focus();
          await page.keyboard.press('ArrowDown');
          await page.keyboard.press('End');
          await page.keyboard.press('Enter');
          await expect(
            panel.getByRole('heading', { name: /CT_AN13/u }),
          ).toBeVisible();
          await selectOption(selector, taskId);
        } else {
          const activities = panel.getByRole('table', {
            name: copy('title'),
            exact: true,
          });
          const last = activities.getByRole('button').last();
          await last.focus();
          await page.keyboard.press('Enter');
          await expect(
            panel.getByRole('heading', { name: /CT_AN13/u }),
          ).toBeVisible();
          await activities
            .getByRole('button', { name: text(activity.title), exact: true })
            .click();
        }
        await panel
          .getByRole('button', { name: copy('reviewProposal'), exact: true })
          .focus();
        await page.keyboard.press('Enter');
        await expect(
          panel.getByRole('textbox', { name: copy('reason'), exact: true }),
        ).toBeFocused();
        const reason =
          'DEMO literal scope\nЖ / é / 🌍 <script>inert()</script> ' +
          'LongUnbrokenLiteral'.repeat(35);
        async function fillProposal(
          agreement = 'PARTIES_AGREEMENT_UNAVAILABLE',
        ) {
          await panel
            .getByRole('textbox', { name: copy('reason'), exact: true })
            .fill(reason);
          await panel
            .getByRole('textbox', { name: copy('scopeBasis'), exact: true })
            .fill('DEMO explicitly reported case scope');
          await selectOption(
            panel.getByRole('combobox', {
              name: copy('agreement'),
              exact: true,
            }),
            agreement,
          );
          await panel
            .getByRole('textbox', {
              name: copy(
                agreement === 'PARTIES_AGREEMENT_REPORTED'
                  ? 'reference'
                  : 'agreementBasis',
              ),
              exact: true,
            })
            .fill(
              agreement === 'PARTIES_AGREEMENT_REPORTED'
                ? 'https://example.test/DEMO-agreement literal source — not verified'
                : 'DEMO parties agreement unavailable',
            );
        }
        await fillProposal();
        await captureViewport('literal-proposal');
        await panel.screenshot({
          path: info.outputPath('literal-proposal-' + suffix + '.png'),
        });
        await panel
          .getByRole('button', { name: copy('reviewProposal'), exact: true })
          .click();
        let originalReceipt: Record<string, unknown> | undefined;
        const attempts: Array<{
          body: string | null;
          key: string | undefined;
        }> = [];
        // Only transport delivery is disrupted. route.fetch commits through the REAL
        // API/PG; no intercepted DTO or child fixture stands in for business behavior.
        await page.route('**/api' + path, async (route) => {
          if (route.request().method() !== 'POST') {
            await route.continue();
            return;
          }
          attempts.push({
            body: route.request().postData(),
            key: route.request().headers()['idempotency-key'],
          });
          if (attempts.length === 1) {
            const response = await route.fetch();
            expect(response.status()).toBe(201);
            originalReceipt = object(await response.json());
            await route.abort('failed');
          } else await route.continue();
        });
        await panel
          .getByRole('button', { name: copy('recordProposal'), exact: true })
          .click();
        await expect(
          panel.getByText(copy('uncertain'), { exact: true }),
        ).toBeVisible();
        expect(object((await read(path)).applicability).revision).toBe(1);
        await panel
          .getByRole('button', { name: copy('retry'), exact: true })
          .click();
        await expect(
          panel.getByText(copy('confirmed'), { exact: true }),
        ).toBeVisible();
        expect(attempts).toHaveLength(2);
        expect(attempts[1]).toEqual(attempts[0]);
        expect(originalReceipt?.applicabilityRevision).toBe(1);
        await removeRoute(page, '**/api' + path);
        await expect(
          panel.getByRole('button', {
            name: copy('reviewCorrection'),
            exact: true,
          }),
        ).toBeVisible();
        await panel
          .getByRole('textbox', { name: copy('decisionBasis'), exact: true })
          .fill('DEMO explicit human basis');
        await panel
          .getByRole('button', { name: copy('reviewDecision'), exact: true })
          .click();
        await panel
          .getByRole('button', { name: copy('recordDecision'), exact: true })
          .click();
        await expect(
          panel.getByText(copy('conflict'), { exact: true }),
        ).toBeVisible();
        expect(object((await read(path)).applicability).revision).toBe(1);
        await panel
          .getByRole('button', { name: copy('reload'), exact: true })
          .click();
        await expect(
          panel.getByRole('textbox', {
            name: copy('correctionReason'),
            exact: true,
          }),
        ).toBeVisible();
        await fillProposal('PARTIES_AGREEMENT_REPORTED');
        await panel
          .getByRole('textbox', { name: copy('correctionReason'), exact: true })
          .fill('DEMO obtained a reported literal source');
        await panel
          .getByRole('button', { name: copy('reviewCorrection'), exact: true })
          .click();
        await panel
          .getByRole('button', { name: copy('recordCorrection'), exact: true })
          .click();
        await expect
          .poll(async () => object((await read(path)).applicability).revision)
          .toBe(2);
        await panel
          .getByRole('textbox', { name: copy('decisionBasis'), exact: true })
          .fill('DEMO exact proposal approved for this scope only');
        await panel
          .getByRole('button', { name: copy('reviewDecision'), exact: true })
          .click();
        await panel
          .getByRole('button', { name: copy('recordDecision'), exact: true })
          .click();
        await expect(
          panel
            .getByText(copy('EXCLUDED_BY_APPROVER'), { exact: true })
            .first(),
        ).toBeVisible();
        await expect(panel.locator('.applicability-literal a')).toHaveCount(0);
        await expect(
          panel
            .getByRole('region', { name: copy('history'), exact: true })
            .locator('.applicability-fact'),
        ).toHaveCount(3);
        await captureViewport('approved-history');
        await panel.screenshot({
          path: info.outputPath('approved-history-' + suffix + '.png'),
        });
        await panel
          .getByRole('textbox', { name: copy('restorationBasis'), exact: true })
          .fill('DEMO activity is required again');
        await panel
          .getByRole('button', { name: copy('reviewRestoration'), exact: true })
          .click();
        await panel
          .getByRole('button', { name: copy('recordRestoration'), exact: true })
          .click();
        await expect(
          panel.getByText(copy('REQUIRED'), { exact: true }).first(),
        ).toBeVisible();
        await fillProposal('NO_CONTRACTUAL_CHANGE_REPORTED');
        await panel
          .getByRole('button', { name: copy('reviewProposal'), exact: true })
          .click();
        await panel
          .getByRole('button', { name: copy('recordProposal'), exact: true })
          .click();
        await expect
          .poll(async () => object((await read(path)).applicability).revision)
          .toBe(5);
        await selectOption(
          panel.getByRole('combobox', { name: copy('outcome'), exact: true }),
          'REJECT',
        );
        await panel
          .getByRole('textbox', { name: copy('decisionBasis'), exact: true })
          .fill('DEMO retain required work');
        await panel
          .getByRole('button', { name: copy('reviewDecision'), exact: true })
          .click();
        await panel
          .getByRole('button', { name: copy('recordDecision'), exact: true })
          .click();
        await expect
          .poll(async () => object((await read(path)).applicability).revision)
          .toBe(6);
        await expect(
          panel.getByText(copy('REQUIRED'), { exact: true }).first(),
        ).toBeVisible();
        await expect(
          panel
            .getByRole('region', { name: copy('history'), exact: true })
            .locator('.applicability-fact'),
        ).toHaveCount(6);
        const history = object((await read(path + '/history')).history);
        expect(objects(history.facts).map((row) => row.kind)).toEqual([
          'REJECTED',
          'PROPOSED',
          'RESTORED',
          'APPROVED',
          'PROPOSAL_CORRECTED',
          'PROPOSED',
        ]);
        for (const fact of objects(history.facts)) {
          expect(object(fact.actor).displayName).toBe('Ada Ionescu');
          expect(object(fact.capture).permissionSetVersion).toBe('v1');
          expect(Number.isFinite(Date.parse(text(fact.occurredAt)))).toBe(true);
        }
        expect(await read(`/projects/${projectId}/template`)).toEqual(source);
        expect({
          task: await read(`/tasks/${taskId}`),
          result: await read(`/tasks/${taskId}/results`),
          review: await read(`/projects/${projectId}/mission-result-reviews`),
          lifecycle: await read(`/projects/${projectId}/lifecycle`),
        }).toEqual(nativeBefore);
        await panel
          .getByRole('button', { name: copy('openTask'), exact: true })
          .focus();
        const opened = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === `/api/tasks/${taskId}` &&
            response.status() === 200,
        );
        await page.keyboard.press('Enter');
        await opened;
        // Clarity shows the Task's fields once its panel's edit form is open.
        if (mode === 'clarity') {
          const edit = page.getByRole('button', {
            name: resolveMessage(clarityTasksMessages, locale, 'editTask'),
            exact: true,
          });
          if (await edit.isVisible()) await edit.click();
        }
        await expect
          .poll(() =>
            projects
              .locator('input')
              .evaluateAll(
                (elements, title) =>
                  elements.some(
                    (element) =>
                      element instanceof HTMLInputElement &&
                      element.value === title,
                  ),
                text(activity.title),
              ),
          )
          .toBe(true);
        const pendingDownload = page.waitForEvent('download');
        await projects
          .locator('.task-results')
          .getByRole('button', {
            name: formatMessage(
              resolveMessage(taskResultMessages, locale, 'download'),
              { number: 1 },
            ),
            exact: true,
          })
          .click();
        const downloaded = await (await pendingDownload).path();
        if (!downloaded) throw new Error('Missing native exact PDF download');
        expect(await readFile(downloaded)).toEqual(bytes);
        const pdf = await page.request.get(
          origin + `/documents/${documentId}/versions/${versionId}/content`,
          { headers },
        );
        expect(pdf.status()).toBe(200);
        expect(await pdf.body()).toEqual(bytes);
        await assign('document-content-reader', false);
        // Clarity shows the Task in a panel over the Applicability view.
        await dismissMissionPanel(page, mode);
        await selectMissionView(projects, mode, 'Applicability');
        await panel
          .getByRole('button', { name: copy('reload'), exact: true })
          .click();
        await expect(
          panel.getByText(copy('unavailable'), { exact: true }),
        ).toBeVisible();
        await expect(panel.locator('.applicability-fact')).toHaveCount(0);
        expect(await read(`/tasks/${taskId}`)).toEqual(nativeBefore.task);
        await assign('document-content-reader');
        await expect(page.locator('body')).toHaveJSProperty(
          'scrollWidth',
          await page.evaluate(
            () => window.document.documentElement.clientWidth,
          ),
        );
        await page.screenshot({
          path: info.outputPath('native-unavailable-' + suffix + '.png'),
          fullPage: true,
        });
      });
    for (const locale of ['en', 'ro', 'fr', 'ru'] as const)
      test(`inspects an exact off-page applicability predecessor in ${locale}`, async ({
        page,
      }, info) => {
        test.setTimeout(120_000);
        const narrow = info.project.name.endsWith('narrow'),
          suffix = `${mode}-${locale}-${narrow ? 'narrow' : 'desktop'}`,
          membershipId = text(process.env.ACCEPTANCE_PRIMARY_MEMBERSHIP_ID),
          copy = (key: (typeof missionApplicabilityMessages.keys)[number]) =>
            resolveMessage(missionApplicabilityMessages, locale, key);
        const companyResponse = await page.request.post(origin + '/companies', {
          headers: { ...owner, 'idempotency-key': randomUUID() },
          data: { displayName: 'Referenced applicability DEMO ' + suffix },
        });
        expect(companyResponse.status()).toBe(201);
        const companyId = text(object(await companyResponse.json()).id),
          headers = { ...ada, 'x-company-context-id': companyId };
        for (const bundle of [
          'context',
          'director-client',
          'project',
          'task-manager',
          'project-template-user',
          'document-registrar',
          'mission-deliverable-access',
          'document-content-reader',
          'mission-applicability-coordinator',
          'mission-applicability-approver',
        ]) {
          const response = await page.request.post(
            origin + `/company-${bundle}-assignments`,
            {
              headers: { ...owner, 'idempotency-key': randomUUID() },
              data: { companyId, workspaceMembershipId: membershipId },
            },
          );
          expect(response.status(), bundle).toBe(201);
        }
        async function read(path: string) {
          const response = await page.request.get(origin + path, { headers });
          expect(response.status(), path).toBe(200);
          return object(await response.json());
        }
        async function post(path: string, data: unknown) {
          const response = await page.request.post(origin + path, {
            headers: { ...headers, 'idempotency-key': randomUUID() },
            data,
          });
          expect(response.status(), path).toBe(201);
          return object(await response.json());
        }
        function revision(value: unknown) {
          if (
            typeof value !== 'number' ||
            !Number.isInteger(value) ||
            value < 0
          )
            throw new Error('Expected an observed public revision');
          return value;
        }
        const clientId = text(
            (
              await post('/clients', {
                displayName: 'Related Client DEMO ' + suffix,
              })
            ).id,
          ),
          title = 'Referenced Project DEMO ' + suffix,
          projectId = text(
            (
              await post('/projects/from-template', {
                clientAccountId: clientId,
                title,
                templateKey: 'CONSULTING_MISSION_PILOT_ILLUSTRATIVE',
                templateVersion: 1,
              })
            ).id,
          ),
          path = `/projects/${projectId}/mission-applicability`,
          source = await read(`/projects/${projectId}/template`),
          activities = objects(object(source.template).activities),
          subject = activities[6],
          other = activities[0];
        if (!subject || !other)
          throw new Error('Expected two copied activities');
        const subjectTaskId = text(subject.taskId),
          otherTaskId = text(other.taskId),
          nativeBefore = {
            task: await read(`/tasks/${subjectTaskId}`),
            otherTask: await read(`/tasks/${otherTaskId}`),
            result: await read(`/tasks/${subjectTaskId}/results`),
            lifecycle: await read(`/projects/${projectId}/lifecycle`),
          };
        async function command({
          taskId,
          intent,
        }: {
          taskId: string;
          intent: Record<string, unknown>;
        }) {
          const current = object((await read(path)).applicability),
            activity = objects(current.activities).find(
              (row) => object(row.task).id === taskId,
            );
          if (!activity) throw new Error('Missing exact observed activity');
          const result = object(activity.result).current;
          return post(path, {
            ...intent,
            taskId,
            expectedApplicabilityRevision: revision(current.revision),
            expectedTaskVersion: revision(object(activity.task).version),
            expectedResultRevision:
              result === null ? 0 : revision(object(result).revision),
            expectedLifecycleRevision: revision(current.lifecycleRevision),
          });
        }
        const agreement = {
            kind: 'NO_CONTRACTUAL_CHANGE_REPORTED',
            basis: 'DEMO literal statement, not a verified agreement',
          },
          scopeBasis = 'DEMO explicitly reported scope for this exact activity',
          originalReason =
            'DEMO earlier proposal <b>literal</b>\nЖ / é / 🌍\n' +
            'EarlierScopeWithoutBreak'.repeat(12),
          original = await command({
            taskId: subjectTaskId,
            intent: {
              action: 'PROPOSE',
              reason: originalReason,
              scopeBasis,
              agreement,
            },
          });
        expect(original.applicabilityRevision).toBe(1);
        let filler = await command({
          taskId: otherTaskId,
          intent: {
            action: 'PROPOSE',
            reason: 'DEMO proposal for another activity',
            scopeBasis,
            agreement,
          },
        });
        // Real public commands put more than one history page BETWEEN this
        // proposal and its decision. Another activity cannot identify its target.
        for (let index = 0; index < 25; index++)
          filler = await command({
            taskId: otherTaskId,
            intent: {
              action: 'CORRECT_PROPOSAL',
              proposalId: text(filler.factId),
              reason: 'DEMO unrelated correction ' + index,
              scopeBasis,
              agreement,
              correctionReason: 'DEMO explicit replacement ' + index,
            },
          });
        expect(filler.applicabilityRevision).toBe(27);
        const approval = await command({
          taskId: subjectTaskId,
          intent: {
            action: 'DECIDE',
            proposalId: text(original.factId),
            outcome: 'APPROVE',
            basis: 'DEMO approval of that exact earlier proposal',
          },
        });
        expect(approval.applicabilityRevision).toBe(28);
        expect(
          (
            await command({
              taskId: subjectTaskId,
              intent: {
                action: 'RESTORE',
                approvalId: text(approval.factId),
                basis: 'DEMO make the exact activity required again',
              },
            })
          ).applicabilityRevision,
        ).toBe(29);
        const later = await command({
          taskId: subjectTaskId,
          intent: {
            action: 'PROPOSE',
            reason: 'DEMO later proposal, never the earlier approval target',
            scopeBasis,
            agreement,
          },
        });
        expect(later.applicabilityRevision).toBe(30);
        expect(
          (
            await command({
              taskId: subjectTaskId,
              intent: {
                action: 'DECIDE',
                proposalId: text(later.factId),
                outcome: 'REJECT',
                basis: 'DEMO keep required work and conserve the old decision',
              },
            })
          ).applicabilityRevision,
        ).toBe(31);
        const beforeHistory = await read(path + '/history');
        expect(objects(object(beforeHistory.history).facts)).toHaveLength(25);
        const requests: string[] = [],
          historyCursors: string[] = [];
        page.on('request', (request) => {
          const url = new URL(request.url());
          if (url.pathname.startsWith('/api/'))
            requests.push(request.method() + ' ' + url.pathname + url.search);
          if (url.pathname === '/api' + path + '/history') {
            const cursor = url.searchParams.get('beforeRevision');
            if (cursor !== null) historyCursors.push(cursor);
          }
        });
        await openProject(page, companyId, title, mode);
        await changeMissionLocale(page, mode, 'en', locale);
        const panel = page.locator('.mission-applicability');
        await expect(panel).toHaveAccessibleName(copy('title'));
        if (mode === 'current') {
          await selectOption(
            panel.getByRole('combobox', { name: copy('select'), exact: true }),
            subjectTaskId,
          );
        } else {
          await panel
            .getByRole('table', { name: copy('title'), exact: true })
            .getByRole('button', { name: text(subject.title), exact: true })
            .click();
        }
        const history = panel.getByRole('region', {
          name: copy('history'),
          exact: true,
        });
        await expect(history.locator('.applicability-fact')).toHaveCount(25);
        const corrected = history.getByRole('article', {
          name: `${copy('PROPOSAL_CORRECTED')} — ${copy('version')} 26`,
          exact: true,
        });
        await expect(corrected).toContainText(
          `${copy('supersededBy')} — ${copy('version')} 27`,
        );
        const restored = history.getByRole('article', {
          name: `${copy('RESTORED')} — ${copy('version')} 29`,
          exact: true,
        });
        await expect(restored).toContainText(copy('restoredApproval'));
        await expect(restored).toContainText(
          `${copy('APPROVED')} — ${copy('version')} 28`,
        );
        if (locale === 'en')
          await restored.screenshot({
            path: info.outputPath(
              'restored-approval-relation-' + suffix + '.png',
            ),
          });
        const laterProposal = history.getByRole('article', {
          name: `${copy('PROPOSED')} — ${copy('version')} 30`,
          exact: true,
        });
        await expect(laterProposal).toContainText(copy('priorActivityFact'));
        await expect(laterProposal).toContainText(
          `${copy('RESTORED')} — ${copy('version')} 29`,
        );
        const decision = history.getByRole('article', {
          name: `${copy('APPROVED')} — ${copy('version')} 28`,
          exact: true,
        });
        await expect(decision).toContainText(copy('decisionProposal'));
        await expect(decision).toContainText(copy('relationNotLoaded'));
        expect(historyCursors).toEqual([]);
        const inspect = decision.getByRole('button', {
          name: `${copy('inspectRelation')}: ${copy('decisionProposal')} — ${copy('version')} 28`,
          exact: true,
        });
        await inspect.focus();
        await page.keyboard.press('Enter');
        const inspection = history.getByRole('region', {
          name: copy('relationInspection'),
          exact: true,
        });
        await expect(inspection).toBeVisible();
        await expect(inspection).toContainText(
          'DEMO approval of that exact earlier proposal',
        );
        const older = inspection.getByRole('button', {
          name: copy('olderRelated'),
          exact: true,
        });
        await expect(older).toBeVisible();
        expect(historyCursors).toEqual(['28']);
        await older.focus();
        await page.keyboard.press('Enter');
        const target = inspection.getByRole('article', {
          name: `${copy('PROPOSED')} — ${copy('version')} 1`,
          exact: true,
        });
        await expect(target).toBeVisible();
        await expect(
          inspection.getByRole('heading', {
            name: copy('relationInspection'),
            exact: true,
          }),
        ).toBeFocused();
        expect(historyCursors).toEqual(['28', '3']);
        expect(
          await target.getByText(originalReason, { exact: true }).textContent(),
        ).toBe(originalReason);
        await expect(inspection).not.toContainText(
          'DEMO later proposal, never the earlier approval target',
        );
        await expect(inspection.locator('b, a, script')).toHaveCount(0);
        await inspection.screenshot({
          path: info.outputPath('exact-predecessor-context-' + suffix + '.png'),
        });
        await target.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: info.outputPath(
            'exact-predecessor-viewport-' + suffix + '.png',
          ),
        });
        const targetNode = await target.elementHandle();
        if (!targetNode) throw new Error('Expected the resolved native target');
        const beforeLocale = [...requests],
          alternate = locale === 'fr' ? 'en' : 'fr',
          alternateCopy = (
            key: (typeof missionApplicabilityMessages.keys)[number],
          ) => resolveMessage(missionApplicabilityMessages, alternate, key);
        await changeMissionLocale(page, mode, locale, alternate);
        const translatedInspection = panel.getByRole('region', {
            name: alternateCopy('relationInspection'),
            exact: true,
          }),
          translatedTarget = translatedInspection.getByRole('article', {
            name: `${alternateCopy('PROPOSED')} — ${alternateCopy('version')} 1`,
            exact: true,
          });
        await expect(translatedTarget).toBeVisible();
        expect(
          await translatedTarget.evaluate(
            (node, originalNode) => node === originalNode,
            targetNode,
          ),
        ).toBe(true);
        expect(requests).toEqual(beforeLocale);
        await changeMissionLocale(page, mode, alternate, locale);
        await expect(target).toBeVisible();
        expect(requests).toEqual(beforeLocale);
        await inspection
          .getByRole('button', { name: copy('closeInspection'), exact: true })
          .focus();
        await page.keyboard.press('Enter');
        await expect(inspection).toHaveCount(0);
        await expect(
          history.getByRole('heading', { name: copy('history'), exact: true }),
        ).toBeFocused();
        expect(historyCursors).toEqual(['28', '3']);
        expect(object((await read(path)).applicability).revision).toBe(31);
        expect(await read(path + '/history')).toEqual(beforeHistory);
        expect(await read(`/projects/${projectId}/template`)).toEqual(source);
        expect({
          task: await read(`/tasks/${subjectTaskId}`),
          otherTask: await read(`/tasks/${otherTaskId}`),
          result: await read(`/tasks/${subjectTaskId}/results`),
          lifecycle: await read(`/projects/${projectId}/lifecycle`),
        }).toEqual(nativeBefore);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);
        expect(requests.every((request) => request.startsWith('GET '))).toBe(
          true,
        );
      });
  });
}
