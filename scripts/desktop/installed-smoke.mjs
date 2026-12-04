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

const root = resolve(process.argv[2]);
const { launchDesktop } = await import(
  pathToFileURL(join(root, 'desktop', 'launch.mjs'))
);
const temporary = await mkdtemp(join(tmpdir(), 'PRISMA installation smoke '));
const profile = join(temporary, 'original');

async function verifyScanner() {
  const signatures = join(profile, 'scanner-signatures');
  const { DesktopDocumentScanner, desktopVirusDefinitionsPresent } =
    await import(
      pathToFileURL(
        join(root, 'api', 'dist', 'desktop', 'desktop-document-scanner.js'),
      )
    );
  const deadline = Date.now() + 240_000;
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
  const require = createRequire(join(root, 'api', 'package.json'));
  const { PDFDocument } = require('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const executable = join(
    root,
    'scanner',
    process.platform === 'win32' ? 'clamscan.exe' : join('bin', 'clamscan'),
  );
  const valid = await new DesktopDocumentScanner({
    executable,
    signatures,
  }).scan(Buffer.from(await pdf.save()));
  assert.equal(
    valid?.outcome,
    'clean',
    'The bundled ClamAV must scan with current official definitions.',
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
try {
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
    await verifyScanner();
  });
  async function checkCompany(request, headers, actor) {
    assert.equal(actor.internalUserId, ownerId);
    const reopened = await request(`/api/companies/${companyId}`, { headers });
    assert.equal(reopened.status, 200);
    assert.equal((await reopened.json()).displayName, 'First local Company');
  }
  await inApp(profile, checkCompany);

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
  await inApp(restored, checkCompany);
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
    'The installed runtime admits the local owner and preserves a real Company across restart and cold restore.',
  );
} finally {
  await rm(temporary, { recursive: true, force: true });
}
