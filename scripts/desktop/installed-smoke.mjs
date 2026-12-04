import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2]);
const { launchDesktop } = await import(
  pathToFileURL(join(root, 'desktop', 'launch.mjs'))
);
const profile = await mkdtemp(join(tmpdir(), 'PRISMA installation smoke '));

async function inApp(useApplication) {
  await launchDesktop({
    root,
    profile,
    open: async (origin, key) => {
      const request = (path, options = {}) =>
        fetch(`${origin}${path}`, options);
      const index = await request('/');
      assert.equal(index.status, 200);
      assert.match(await index.text(), /<title>PRISMA-PRIM Suite<\/title>/);
      const handoff = await request('/api/desktop-session', {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ key }),
      });
      assert.equal(handoff.status, 200);
      const { token } = await handoff.json();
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
  await inApp(async (request, headers, actor) => {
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
  });
  await inApp(async (request, headers, actor) => {
    assert.equal(actor.internalUserId, ownerId);
    const reopened = await request(`/api/companies/${companyId}`, { headers });
    assert.equal(reopened.status, 200);
    assert.equal((await reopened.json()).displayName, 'First local Company');
  });
  console.log(
    'The installed runtime admits the local owner and preserves a real Company across restart.',
  );
} finally {
  await rm(profile, { recursive: true, force: true });
}
