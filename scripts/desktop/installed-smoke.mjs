import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { verifyInstalledOcr } from './ocr-smoke.mjs';

const root = resolve(process.argv[2]);
const { launchDesktop } = await import(
  pathToFileURL(join(root, 'desktop', 'launch.mjs'))
);
const { initialSignatureUpdateTimeout } = await import(
  pathToFileURL(join(root, 'desktop', 'scanner.mjs'))
);
const { DesktopDocumentScanner, desktopVirusDefinitionsPresent } = await import(
  pathToFileURL(
    join(root, 'api', 'dist', 'desktop', 'desktop-document-scanner.js'),
  )
);
const temporary = await mkdtemp(join(tmpdir(), 'PRISMA installation smoke '));
const profile = join(temporary, 'original');
const signatures = join(profile, 'scanner-signatures');

async function waitForLocalSignatures() {
  const deadline = Date.now() + initialSignatureUpdateTimeout;
  while (
    Date.now() < deadline &&
    !(await desktopVirusDefinitionsPresent(signatures))
  ) {
    await delay(1_000);
  }
  if (!(await desktopVirusDefinitionsPresent(signatures))) {
    const report = await readFile(
      join(profile, 'scanner-update.log'),
      'utf8',
    ).catch(() => 'No scanner update log.');
    const diagnostic = report
      .split(/\r?\n/)
      .slice(-12)
      .join('; ')
      .replace(/https?:\/\/[^\s"']+\?[^\s"']+/g, '[temporary download URL]');
    throw new Error(
      `The bundled scanner did not obtain its official definitions. ${diagnostic}`,
    );
  }
}

// Exercise the installed scanner independently of the API upload limit.
async function verifyLargeScan(original) {
  // Whitespace before startxref preserves every object and cross-reference offset.
  const trailer = original.lastIndexOf('startxref');
  assert.ok(trailer > 0);
  const bytes = Buffer.concat([
    original.subarray(0, trailer),
    Buffer.alloc(25 * 1024 * 1024 - original.length, 0x20),
    original.subarray(trailer),
  ]);
  const file = join(temporary, 'large-original.pdf');
  await writeFile(file, bytes);
  const scanner = new DesktopDocumentScanner({
    executable: join(
      root,
      'scanner',
      process.platform === 'win32' ? 'clamscan.exe' : 'bin/clamscan',
    ),
    signatures,
  });
  const previous = process.env.CVD_CERTS_DIR;
  try {
    process.env.CVD_CERTS_DIR = join(root, 'scanner', 'certs');
    const verdict = await scanner.scan(await readFile(file));
    assert.equal(
      verdict.outcome,
      'clean',
      'ClamAV must accept the 25 MiB PDF.',
    );
    assert.equal(verdict.engine, 'ClamAV (local)');
    assert.ok(
      (await readFile(file)).equals(bytes),
      'The original PDF changed.',
    );
  } finally {
    if (previous === undefined) delete process.env.CVD_CERTS_DIR;
    else process.env.CVD_CERTS_DIR = previous;
  }
  console.log(
    'The installed ClamAV scanned a 25 MiB PDF and left its bytes unchanged.',
  );
}

async function inApp(profile, useApplication) {
  await launchDesktop({
    root,
    profile,
    open: async ({ origin, file }) => {
      const request = (path, options = {}) =>
        fetch(`${origin}${path}`, options);
      const index = await request('/');
      assert.equal(index.status, 200);
      assert.match(await index.text(), /<title>PRISMA-PRIM Suite<\/title>/);
      const key = (await readFile(file, 'utf8')).match(
        /name="key" value="([a-f0-9]{64})"/,
      )?.[1];
      assert.ok(key);
      const handoff = await request('/api/desktop-session/open', {
        method: 'POST',
        headers: { Origin: 'null' },
        body: new URLSearchParams({ key }),
      });
      assert.equal(handoff.status, 200);
      const token = (await handoff.text()).match(
        /'prisma-desktop-session',"([a-f0-9]{64})"/,
      )?.[1];
      assert.ok(token);
      const headers = { Authorization: `Bearer ${token}` };
      const actor = await request('/api/access/current-actor', { headers });
      assert.equal(actor.status, 200);
      try {
        await useApplication(request, headers, await actor.json());
      } finally {
        const signOut = await request('/api/desktop-session', {
          method: 'DELETE',
          headers: { ...headers, Origin: origin },
        });
        assert.equal(signOut.status, 204);
      }
    },
  });
}

let companyId;
let ownerId;
let contentPath;
let documentBytes;
const sourceFile = join(temporary, 'original-work-file.pdf');
try {
  await verifyInstalledOcr(root, temporary);
  await inApp(profile, async (request, headers, actor) => {
    ownerId = actor.internalUserId;
    assert.ok(ownerId);
    const created = await request('/api/companies', {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        'Idempotency-Key': randomUUID(),
      },
      body: JSON.stringify({ displayName: 'First local Company' }),
    });
    assert.equal(created.status, 201);
    companyId = (await created.json()).id;
    assert.ok(companyId);
    const company = { ...headers, 'X-Company-Context-Id': companyId };
    const register = async (path, body, requestHeaders) => {
      const response = await request(`/api${path}`, {
        method: 'POST',
        headers: {
          ...requestHeaders,
          'Content-Type': 'application/json',
          'Idempotency-Key': randomUUID(),
        },
        body: JSON.stringify(body),
      });
      assert.equal(response.status, 201, path);
      return response.json();
    };
    for (const grant of [
      'document-registrar',
      'document-content-reader',
      'document-content-uploader',
    ]) {
      await register(
        `/company-${grant}-assignments`,
        {
          companyId,
          workspaceMembershipId: actor.workspaceMembershipId,
        },
        headers,
      );
    }
    const client = await register(
      '/clients',
      { displayName: 'Local test client' },
      company,
    );
    const document = await register(
      '/documents',
      {
        clientId: client.id,
        title: 'Local test questionnaire',
        purpose: 'Qualification of local PDF import',
        url: 'https://example.test/fixture',
      },
      company,
    );
    const versionsPath = `/api/documents/${document.id}/versions`;
    contentPath = `${versionsPath}/${document.version.id}/content`;

    const require = createRequire(join(root, 'api', 'package.json'));
    const { PDFDocument } = require('pdf-lib');
    const pdf = await PDFDocument.create();
    pdf.addPage();
    documentBytes = Buffer.from(await pdf.save());
    await writeFile(sourceFile, documentBytes);
    await waitForLocalSignatures();
    const upload = await request(
      `${contentPath}?expectedRevision=1&fileName=original-work-file.pdf`,
      {
        method: 'POST',
        headers: {
          ...company,
          'Content-Type': 'application/pdf',
          'Idempotency-Key': randomUUID(),
        },
        body: await readFile(sourceFile),
      },
    );
    assert.equal(
      upload.status,
      201,
      'The installed API accepts a PDF after a native local scan.',
    );
    const versions = await request(versionsPath, { headers: company });
    assert.equal(versions.status, 200);
    const preserved = (await versions.json()).versions.find(
      (version) => version.id === document.version.id,
    );
    assert.equal(preserved.pdfContent.scan.engine, 'ClamAV (local)');
    assert.deepEqual(await readFile(sourceFile), documentBytes);
    await verifyLargeScan(documentBytes);
  });
  async function checkRestoredContent(request, headers, actor) {
    assert.equal(actor.internalUserId, ownerId);
    const reopened = await request(`/api/companies/${companyId}`, { headers });
    assert.equal(reopened.status, 200);
    assert.equal((await reopened.json()).displayName, 'First local Company');
    const pdf = await request(contentPath, {
      headers: { ...headers, 'X-Company-Context-Id': companyId },
    });
    assert.equal(pdf.status, 200);
    assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), documentBytes);
  }
  await inApp(profile, checkRestoredContent);

  const backup = join(temporary, 'cold-copy');
  const restored = join(temporary, 'restored');
  await mkdir(backup, { mode: 0o700 });
  await mkdir(restored, { mode: 0o700 });
  const durable = ['installation-id', 'postgres-password', 'postgres'];
  for (const name of durable) {
    await cp(join(profile, name), join(backup, name), {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
  }
  await rename(profile, join(temporary, 'original-unavailable'));
  for (const name of durable) {
    await cp(join(backup, name), join(restored, name), {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
  }
  await inApp(restored, checkRestoredContent);
  await assert.rejects(
    cp(join(backup, 'installation-id'), join(restored, 'installation-id'), {
      errorOnExist: true,
      force: false,
    }),
    { code: 'ERR_FS_CP_EEXIST' },
  );
  await writeFile(join(restored, 'installation-id'), `${randomUUID()}\n`);
  await assert.rejects(
    launchDesktop({
      root,
      profile: restored,
      open: () => {
        throw new Error(
          'An unrelated installation must never reach the browser.',
        );
      },
    }),
    /belongs to a different installation identity/,
  );
  console.log(
    'The installed runtime imports a PDF with the local scanner and reopens its exact bytes after restart and cold restore.',
  );
} finally {
  await rm(temporary, { recursive: true, force: true });
}
