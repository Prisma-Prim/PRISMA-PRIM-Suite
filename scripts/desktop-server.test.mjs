import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { launchDesktop, writeBrowserHandoff } from './desktop/launch.mjs';
import { prepareDesktopDatabase } from './desktop/postgres.mjs';

const database = process.env.PRISMA_DESKTOP_TEST_DATABASE_URL;

test('a truncated launcher file lets startup retry without replacing state before database ownership is established', async (t) => {
  const profile = await mkdtemp(join(tmpdir(), 'PRISMA retry '));
  t.after(() => rm(profile, { recursive: true, force: true }));
  const { dataDirectory } = await prepareDesktopDatabase(profile);
  await mkdir(dataDirectory, { mode: 0o700 });
  const file = join(profile, 'running.json');
  for (const fragment of ['', '{"origin":']) {
    await writeFile(file, fragment, { mode: 0o600 });
    // The existing database guard must still run before any process starts.
    await assert.rejects(
      launchDesktop({ root: profile, profile, open: assert.fail }),
      /identity of the existing PRISMA installation is missing/,
    );
    assert.equal(await readFile(file, 'utf8'), fragment);
  }
});

test('a second launch reopens the existing application and leaves its status intact', async (t) => {
  const profile = await mkdtemp(join(tmpdir(), 'PRISMA reopen '));
  t.after(() => rm(profile, { recursive: true, force: true }));
  const controlKey = randomBytes(32).toString('hex');
  const key = randomBytes(32).toString('hex');
  const server = createServer((request, response) => {
    if (
      request.method !== 'POST' ||
      request.url !== '/api/desktop-session/launcher' ||
      request.headers.authorization !== `Bearer ${controlKey}`
    )
      return response.writeHead(401).end();
    response.end(JSON.stringify({ key }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = `http://127.0.0.1:${server.address().port}`;
  const status = JSON.stringify({ origin, controlKey });
  const file = join(profile, 'running.json');
  await writeFile(file, status, { mode: 0o600 });
  const open = t.mock.fn();
  await launchDesktop({ root: profile, profile, open });
  assert.equal(open.mock.callCount(), 1);
  const [handoff] = open.mock.calls[0].arguments;
  assert.equal(handoff.origin, origin);
  assert.ok((await readFile(handoff.file, 'utf8')).includes(key));
  assert.equal(await readFile(file, 'utf8'), status);
});

test(
  'the compiled desktop API admits the local owner only after a private one-time browser handoff',
  { skip: !database, timeout: 60_000 },
  async (t) => {
    const identity = randomUUID();
    const key = randomBytes(32).toString('hex');
    const controlKey = randomBytes(32).toString('hex');
    const profile = await mkdtemp(join(tmpdir(), 'PRISMA browser smoke '));
    t.after(() => rm(profile, { recursive: true, force: true }));
    const api = fork(
      fileURLToPath(
        new URL('../apps/api/dist/desktop/desktop.main.js', import.meta.url),
      ),
      [],
      {
        cwd: fileURLToPath(new URL('../apps/api', import.meta.url)),
        env: {
          NODE_ENV: 'production',
          DATABASE_URL: database,
          ACCESS_BOOTSTRAP_EXTERNAL_PROVIDER: 'desktop',
          ACCESS_BOOTSTRAP_EXTERNAL_SUBJECT: identity,
          ACCESS_BOOTSTRAP_WORKSPACE_ID: identity,
          ACCESS_BOOTSTRAP_WORKSPACE_NAME: 'Desktop test',
          PRISMA_DESKTOP_ACCOUNT: 'Local test owner',
          PRISMA_DESKTOP_LAUNCH_KEY: key,
          PRISMA_DESKTOP_CONTROL_KEY: controlKey,
          PRISMA_DESKTOP_OPEN_DIRECTORY: profile,
          PRISMA_DESKTOP_WEB_ROOT: fileURLToPath(
            new URL('../apps/web/dist', import.meta.url),
          ),
        },
        execArgv: [],
        stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      },
    );
    const exited = once(api, 'exit');
    t.after(async () => {
      if (api.connected) api.disconnect();
      api.kill();
      await exited;
    });
    const { origin } = await Promise.race([
      once(api, 'message').then(([message]) => message),
      exited.then(([code]) => {
        throw new Error(`Local API exited during startup (${code}).`);
      }),
    ]);
    assert.match(origin, /^http:\/\/127\.0\.0\.1:[0-9]+$/);
    const lookup = `${origin}/api/access/current-actor`;
    const handoff = `${origin}/api/desktop-session`;
    const redeem = (from) =>
      fetch(`${handoff}/open`, {
        method: 'POST',
        headers: { Origin: from },
        body: new URLSearchParams({ key }),
      });

    assert.equal(
      (
        await fetch(lookup, {
          headers: { 'x-test-external-subject': identity },
        })
      ).status,
      401,
    );
    assert.equal((await redeem('https://another-site.invalid')).status, 403);
    const admission = await redeem('null');
    assert.equal(admission.status, 200);
    assert.equal((await redeem('null')).status, 401);
    const token = (await admission.text()).match(
      /'prisma-desktop-session',"([a-f0-9]{64})"/,
    )?.[1];
    assert.ok(token);
    const actor = await fetch(lookup, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(actor.status, 200);
    assert.equal((await actor.json()).displayName, 'Local test owner');

    const reopened = await fetch(`${handoff}/launcher`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${controlKey}` },
    });
    assert.equal(reopened.status, 200);
    const browserKey = (await reopened.json()).key;
    const require = createRequire(
      new URL('../apps/web/package.json', import.meta.url),
    );
    const { chromium } = require('@playwright/test');
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const nonLocalRequests = [];
      page.on('request', (request) => {
        if (
          !request.url().startsWith(`${origin}/`) &&
          !request.url().startsWith('file:')
        )
          nonLocalRequests.push(request.url());
      });
      const recognized = page.waitForResponse(
        (response) => response.url() === lookup,
      );
      const file = await writeBrowserHandoff(profile, origin, browserKey);
      assert.ok(!file.includes(browserKey));
      await page.goto(pathToFileURL(file).href);
      const browserActor = await recognized;
      assert.equal(browserActor.status(), 200);
      assert.equal((await browserActor.json()).displayName, 'Local test owner');
      assert.equal(page.url(), `${origin}/`);
      assert.deepEqual(nonLocalRequests, []);
    } finally {
      await browser.close();
    }
  },
);
