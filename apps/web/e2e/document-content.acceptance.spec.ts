import { acceptanceApiOrigin } from './acceptance-servers.mjs';
import {
  documentBrowser,
  documentInterfaces,
} from './document-browser.fixture';
import { randomUUID } from 'node:crypto';
import { companyPermissionsOf } from './public-company-grants.test-support';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from '@playwright/test';

const origin = acceptanceApiOrigin;
const ada = {
  'x-test-external-provider': 'local-demo',
  'x-test-external-subject': 'local-demonstration-user',
  'x-test-display-name': 'Ada Ionescu',
  'x-test-email': 'ada@example.test',
};
const owner = {
  'x-test-external-provider': 'local-demo',
  'x-test-external-subject': 'workspace-owner',
  'x-test-display-name': 'Workspace Owner',
  'x-test-email': 'owner@example.test',
};
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected identified API record.');
  return Object.fromEntries(Object.entries(value));
}
function text(value: unknown): string {
  if (typeof value !== 'string' || !value)
    throw new Error('Expected API identity.');
  return value;
}
function requiredEnvironment(name: string): string {
  return text(process.env[name]);
}
async function assign({
  request,
  role,
  companyId,
  membershipId,
  active,
}: {
  request: APIRequestContext;
  role: 'reader' | 'uploader';
  companyId: string;
  membershipId: string;
  active: boolean;
}): Promise<void> {
  const path = `/api/company-document-content-${role}-assignments`;
  const headers = { ...owner, 'idempotency-key': randomUUID() };
  const response = active
    ? await request.post(`${origin}${path}`, {
        headers,
        data: { companyId, workspaceMembershipId: membershipId },
      })
    : await request.delete(`${origin}${path}/${membershipId}/${companyId}`, {
        headers,
      });
  expect(response.status()).toBe(active ? 201 : 200);
}
async function openDocument(page: Page, title: string): Promise<Locator> {
  const browser = documentBrowser(page);
  await browser.start();
  await browser.selectCompany({ label: 'PRISMA-PRIM' });
  await browser.navigate('Working Documents', 'Documents');
  const documents = browser.register;
  await documents.getByRole('button', { name: title, exact: true }).click();
  await expect(
    documents.getByRole('heading', { name: title, exact: true }),
  ).toBeVisible();
  await browser.showVersionDetails();
  return documents;
}
async function expectDownload(
  page: Page,
  button: Locator,
  expected: Buffer,
  fileName: string,
): Promise<void> {
  const downloading = page.waitForEvent('download');
  await button.click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(fileName);
  const path = await download.path();
  if (!path) throw new Error('Browser did not preserve the downloaded PDF.');
  expect(await readFile(path)).toEqual(expected);
}

function questionnairePdf(): Promise<Buffer> {
  return readFile(
    fileURLToPath(
      new URL(
        '../../api/test-support/fixtures/questionnaire-demo.pdf',
        import.meta.url,
      ),
    ),
  );
}
/** A draft questionnaire of a new Client, registered through the public API. */
async function registerQuestionnaire(
  page: Page,
  identity: Record<string, string>,
  title: string,
): Promise<{ documentId: string; versionId: string }> {
  const client = await page.request.post(`${origin}/api/clients`, {
    headers: identity,
    data: { displayName: `${title} Client` },
  });
  expect(client.status()).toBe(201);
  const registered = await page.request.post(`${origin}/api/documents`, {
    headers: { ...identity, 'idempotency-key': randomUUID() },
    data: {
      clientId: text(record(await client.json()).id),
      title,
      purpose: 'Synthetic PDF preservation acceptance',
      url: 'https://example.test/synthetic-questionnaire',
    },
  });
  expect(registered.status()).toBe(201);
  const document = record(await registered.json());
  return {
    documentId: text(document.id),
    versionId: text(record(document.version).id),
  };
}

for (const browserInterface of documentInterfaces) {
  test.describe(browserInterface, () => {
    test('preserves and corrects a questionnaire draft PDF, reopens both uploads and enforces live content rights', async ({
      page,
    }, testInfo) => {
      test.setTimeout(120_000);
      const narrow = testInfo.project.name.endsWith('narrow');
      const companyId = requiredEnvironment('ACCEPTANCE_PRIMARY_COMPANY_ID');
      const membershipId = requiredEnvironment(
        'ACCEPTANCE_PRIMARY_MEMBERSHIP_ID',
      );
      const title = `Preserved PDF DEMO ${browserInterface} ${narrow ? 'narrow' : 'desktop'}`;
      const bytesA = await questionnairePdf();
      const bytesB = Buffer.from(
        bytesA
          .toString('utf8')
          .replace('DEMO questionnaire A', 'DEMO questionnaire B'),
      );
      const firstName = 'questionnaire-a.pdf';
      const secondName = 'questionnaire-b.pdf';
      const identity = {
        ...ada,
        'x-company-context-id': companyId,
        'idempotency-key': randomUUID(),
      };
      const { documentId, versionId } = await registerQuestionnaire(
        page,
        identity,
        title,
      );
      const granted = new Set<'reader' | 'uploader'>();
      try {
        let documents = await openDocument(page, title);
        await expect(documents.getByLabel('Choose the PDF file')).toHaveCount(
          0,
        );
        const before = await page.request.get(
          `${origin}/api/access/current-actor`,
          { headers: identity },
        );
        expect(before.status()).toBe(200);
        const initialPermissions = companyPermissionsOf(
          record(record(await before.json()).activeCompany),
          [
            'company_document_project_organizer',
            'company_document_registrar',
            'company_document_approver',
            'company_document_content_reader',
            'company_document_content_uploader',
            'company_mission_deliverable_access',
            'company_received_contract_access',
            'company_received_addendum_access',
            'company_received_audit_source_access',
          ],
        );
        expect(Array.isArray(initialPermissions)).toBe(true);
        expect(initialPermissions).not.toContain('document.content.read');
        expect(initialPermissions).not.toContain('document.content.upload');
        await assign({
          request: page.request,
          role: 'reader',
          companyId,
          membershipId,
          active: true,
        });
        granted.add('reader');
        await assign({
          request: page.request,
          role: 'uploader',
          companyId,
          membershipId,
          active: true,
        });
        granted.add('uploader');
        documents = await openDocument(page, title);
        const file = documents.getByLabel('Choose the PDF file');
        await file.setInputFiles({
          name: firstName,
          mimeType: 'application/pdf',
          buffer: bytesA,
        });
        await documents
          .getByRole('button', { name: 'Preserve PDF', exact: true })
          .click();
        await expect(
          documents.getByText(firstName, { exact: true }),
        ).toBeVisible();
        await expectDownload(
          page,
          documents.getByRole('button', {
            name: 'Download Version 1 PDF',
            exact: true,
          }),
          bytesA,
          firstName,
        );
        await expect(file).toHaveValue('');
        await file.setInputFiles({
          name: secondName,
          mimeType: 'application/pdf',
          buffer: bytesB,
        });
        // A competing public reference command advances this same Document. The
        // selected PDF intention must conflict, reload, then use the fresh revision.
        const competing = await page.request.post(
          `${origin}/api/documents/${documentId}/versions/${versionId}/representations`,
          {
            headers: { ...identity, 'idempotency-key': randomUUID() },
            data: {
              expectedRevision: 2,
              form: 'other',
              url: 'https://example.test/concurrent-reference',
            },
          },
        );
        expect(competing.status()).toBe(201);
        await documents
          .getByRole('button', { name: 'Preserve PDF', exact: true })
          .click();
        await documents
          .getByRole('button', {
            name: 'Reload Document and Versions',
            exact: true,
          })
          .click();
        await expect(file).toBeVisible();
        await expect(file).toHaveValue('');
        await expect(
          documents.getByRole('button', { name: 'Preserve PDF', exact: true }),
        ).toBeDisabled();
        await file.setInputFiles({
          name: secondName,
          mimeType: 'application/pdf',
          buffer: bytesB,
        });
        await documents
          .getByRole('button', { name: 'Preserve PDF', exact: true })
          .click();
        await expect(
          documents.getByText(secondName, { exact: true }),
        ).toBeVisible();
        // A complete browser reload proves persistence rather than component memory.
        documents = await openDocument(page, title);
        await expect(
          documents.getByText(secondName, { exact: true }),
        ).toBeVisible();
        await expectDownload(
          page,
          documents.getByRole('button', {
            name: 'Download Version 1 PDF',
            exact: true,
          }),
          bytesB,
          secondName,
        );
        await documents
          .getByRole('button', { name: 'PDF history', exact: true })
          .click();
        const history = documents.getByRole('list', {
          name: 'PDF history',
          exact: true,
        });
        await expect(history.getByRole('listitem')).toHaveCount(2);
        await expectDownload(
          page,
          history
            .getByRole('listitem')
            .filter({ has: page.getByText(firstName, { exact: true }) })
            .getByRole('button', {
              name: 'Download Version 1 PDF',
              exact: true,
            }),
          bytesA,
          firstName,
        );
        const dimensions = await page.evaluate(() => ({
          viewport: innerWidth,
          document: document.documentElement.scrollWidth,
        }));
        expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);
        await page.screenshot({
          path: testInfo.outputPath('preserved-questionnaire-pdf.png'),
          fullPage: true,
        });
        await assign({
          request: page.request,
          role: 'reader',
          companyId,
          membershipId,
          active: false,
        });
        documents = await openDocument(page, title);
        await expect(
          documents.getByText(
            'Reading metadata does not grant access to the PDF file.',
          ),
        ).toBeVisible();
        await expect(
          documents.getByRole('button', {
            name: 'Download Version 1 PDF',
            exact: true,
          }),
        ).toHaveCount(0);
        await expect(
          documents.getByText(firstName, { exact: true }),
        ).toHaveCount(0);
        await expect(
          documents.getByText(secondName, { exact: true }),
        ).toHaveCount(0);
        const refused = await page.request.get(
          `${origin}/api/documents/${documentId}/versions/${versionId}/content`,
          { headers: identity },
        );
        expect(refused.status()).toBe(403);
      } finally {
        for (const role of granted)
          await assign({
            request: page.request,
            role,
            companyId,
            membershipId,
            active: false,
          });
      }
    });

    test('names why each refused PDF is refused and what to correct, stores none of them, then preserves a corrected file', async ({
      page,
    }, testInfo) => {
      test.setTimeout(120_000);
      const narrow = testInfo.project.name.endsWith('narrow');
      const companyId = requiredEnvironment('ACCEPTANCE_PRIMARY_COMPANY_ID');
      const membershipId = requiredEnvironment(
        'ACCEPTANCE_PRIMARY_MEMBERSHIP_ID',
      );
      const title = `Refused PDF DEMO ${browserInterface} ${narrow ? 'narrow' : 'desktop'}`;
      const valid = await questionnairePdf();
      const withTrailerEntry = (entry: string) =>
        Buffer.from(
          valid
            .toString('latin1')
            .replace('/Root 1 0 R', `/Root 1 0 R ${entry}`),
          'latin1',
        );
      await registerQuestionnaire(
        page,
        {
          ...ada,
          'x-company-context-id': companyId,
          'idempotency-key': randomUUID(),
        },
        title,
      );
      const granted = new Set<'reader' | 'uploader'>();
      try {
        for (const role of ['reader', 'uploader'] as const) {
          await assign({
            request: page.request,
            role,
            companyId,
            membershipId,
            active: true,
          });
          granted.add(role);
        }
        const documents = await openDocument(page, title);
        const file = documents.getByLabel('Choose the PDF file');
        const preserve = documents.getByRole('button', {
          name: 'Preserve PDF',
          exact: true,
        });
        const refusal = documents.getByRole('alert');
        const pdf = 'application/pdf';
        // The first four never leave the browser; the server names the others.
        const refused: Array<
          [name: string, mimeType: string, buffer: Buffer, text: string]
        > = [
          [
            'notes.txt',
            'text/plain',
            Buffer.from('DEMO notes'),
            'This file is not a PDF. Choose a PDF file, or export the document as PDF first.',
          ],
          [
            'empty.pdf',
            pdf,
            Buffer.alloc(0),
            'This file is empty. Choose the complete PDF.',
          ],
          [
            'large.pdf',
            pdf,
            Buffer.alloc(10 * 1024 * 1024 + 1),
            'This file is larger than 10 MiB, the largest size accepted. Choose a smaller PDF.',
          ],
          [
            'questionnaire.txt',
            pdf,
            valid,
            'The file name must end in .pdf, for example report.pdf. Rename the file, then choose it again.',
          ],
          [
            'renamed-notes.pdf',
            pdf,
            Buffer.from('DEMO notes saved under a PDF name'),
            'This file does not start like a PDF. It may be another kind of file renamed to .pdf. Export the document as PDF again, then choose the new file.',
          ],
          [
            'cut-off.pdf',
            pdf,
            valid.subarray(0, valid.indexOf('%%EOF')),
            'This file does not end like a complete PDF. It may have been cut off while it was downloaded or copied. Get the complete file again, then choose it.',
          ],
          [
            'damaged.pdf',
            pdf,
            Buffer.from('%PDF-1.4\n%%EOF\n'),
            'The content of this PDF cannot be read. The file may be damaged. Export the document as PDF again, then choose the new file.',
          ],
          [
            'protected.pdf',
            pdf,
            withTrailerEntry('/Encrypt << /Filter /Standard >>'),
            'This PDF is protected by a password or by encryption. Save a copy without protection, then choose that copy.',
          ],
        ];
        for (const [name, mimeType, buffer, text] of refused) {
          await file.setInputFiles({ name, mimeType, buffer });
          await preserve.click();
          await expect(refusal, name).toHaveText(text);
          await expect(
            documents.getByText('This Version has no preserved PDF yet.'),
            name,
          ).toBeVisible();
        }
        await refusal.scrollIntoViewIfNeeded();
        const dimensions = await page.evaluate(() => ({
          viewport: innerWidth,
          document: document.documentElement.scrollWidth,
        }));
        expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);
        await page.screenshot({
          path: testInfo.outputPath('refused-questionnaire-pdf.png'),
        });
        // No refusal advanced the Document: the corrected file still fits it.
        await file.setInputFiles({
          name: 'questionnaire-a.pdf',
          mimeType: pdf,
          buffer: valid,
        });
        await preserve.click();
        await expect(
          documents.getByText('questionnaire-a.pdf', { exact: true }),
        ).toBeVisible();
        await expect(refusal).toHaveCount(0);
      } finally {
        for (const role of granted)
          await assign({
            request: page.request,
            role,
            companyId,
            membershipId,
            active: false,
          });
      }
    });

    test('records and corrects a working Case with frozen factual output and functioning exact-original links', async ({
      page,
    }, info) => {
      test.setTimeout(120_000);
      const { workingEvidenceJourney } =
        await import('./working-evidence.acceptance.fixture');
      await workingEvidenceJourney(page, info, browserInterface);
    });

    test('retires actual-App token, response, parser, hash, Blob and recovery work under native authority changes', async ({
      page,
    }, info) => {
      test.setTimeout(120_000);
      const { workingEvidenceLifetimes } =
        await import('./working-evidence-lifetime.acceptance.fixture');
      await workingEvidenceLifetimes(page, info, browserInterface);
    });
  });
}
