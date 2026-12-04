import { execFile, fork } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  postgresEnvironment,
  prepareDesktopDatabase,
  startDesktopPostgres,
} from './postgres.mjs';

const execute = promisify(execFile);
const secret = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

function profileDirectory() {
  if (process.platform === 'darwin')
    return join(homedir(), 'Library', 'Application Support', 'PRISMA');
  if (process.platform === 'win32')
    return join(
      process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'),
      'PRISMA',
    );
  throw new Error('This package requires macOS or Windows.');
}

async function localOwner(profile) {
  const file = join(profile, 'installation-id');
  // An existing installation keeps the same Workspace and Internal User
  // even when a new copy of the application replaces the executable files.
  try {
    await writeFile(file, `${randomUUID()}\n`, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const id = (await readFile(file, 'utf8')).trim();
  if (!uuid.test(id))
    throw new Error('The PRISMA installation identity is invalid.');
  return id;
}

function localOrigin(value) {
  return (
    typeof value === 'string' &&
    /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(value)
  );
}

async function openBrowser(origin, key) {
  const url = `${origin}/#open=${key}`;
  const command =
    process.platform === 'darwin'
      ? '/usr/bin/open'
      : join(
          process.env.SystemRoot || 'C:\\Windows',
          'System32',
          'rundll32.exe',
        );
  const args =
    process.platform === 'darwin'
      ? [url]
      : ['url.dll,FileProtocolHandler', url];
  await execute(command, args, { windowsHide: true, timeout: 10_000 });
}

async function openRunningApplication(statusFile, open) {
  let running;
  try {
    running = JSON.parse(await readFile(statusFile, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  if (
    !running ||
    !localOrigin(running.origin) ||
    !secret.test(running.controlKey)
  )
    throw new Error('PRISMA startup state is invalid.');
  let response;
  try {
    response = await fetch(`${running.origin}/api/desktop-session/launcher`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${running.controlKey}` },
      redirect: 'error',
      signal: AbortSignal.timeout(3_000),
    });
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return false;
    throw error;
  }
  if (!response.ok)
    throw new Error('PRISMA could not reopen the running application.');
  const { key } = await response.json();
  if (typeof key !== 'string' || !secret.test(key))
    throw new Error('PRISMA could not reopen the running application.');
  await open(running.origin, key);
  return true;
}

export async function launchDesktop({ root, profile, open = openBrowser }) {
  await prepareDesktopDatabase(profile);
  const statusFile = join(profile, 'running.json');
  if (await openRunningApplication(statusFile, open)) return;

  const database = await startDesktopPostgres(
    profile,
    join(root, 'postgres', 'bin'),
  );
  const apiRoot = join(root, 'api');
  try {
    const installationId = await localOwner(profile);
    const launchKey = randomBytes(32).toString('hex');
    const controlKey = randomBytes(32).toString('hex');
    const env = {
      ...postgresEnvironment(),
      NODE_ENV: 'production',
      DATABASE_URL: database.url,
      ACCESS_BOOTSTRAP_EXTERNAL_PROVIDER: 'desktop',
      ACCESS_BOOTSTRAP_EXTERNAL_SUBJECT: installationId,
      ACCESS_BOOTSTRAP_WORKSPACE_ID: installationId,
      ACCESS_BOOTSTRAP_WORKSPACE_NAME: 'PRISMA',
      PRISMA_DESKTOP_WEB_ROOT: join(root, 'web'),
      PRISMA_DESKTOP_ACCOUNT: userInfo().username,
      PRISMA_DESKTOP_LAUNCH_KEY: launchKey,
      PRISMA_DESKTOP_CONTROL_KEY: controlKey,
    };

    await execute(
      process.execPath,
      [join(apiRoot, 'dist', 'desktop', 'desktop-migrate.main.js')],
      { cwd: apiRoot, env, windowsHide: true, timeout: 120_000 },
    );
    const api = fork(join(apiRoot, 'dist', 'desktop', 'desktop.main.js'), [], {
      cwd: apiRoot,
      env,
      execArgv: [],
      windowsHide: true,
    });
    const exited = new Promise((resolveExit) => {
      api.once('exit', resolveExit);
      api.once('error', () => resolveExit(-1));
    });
    let stop;
    const requestedStop = new Promise((resolveStop) => {
      stop = resolveStop;
    });
    const ready = new Promise((resolveOrigin) => {
      api.on('message', (message) => {
        if (localOrigin(message?.origin)) resolveOrigin(message.origin);
        if (message?.event === 'stop') stop();
      });
    });
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    let ownsStatus = false;
    try {
      const origin = await Promise.race([
        ready,
        exited,
        requestedStop,
        delay(60_000, undefined, { ref: false }),
      ]);
      if (!localOrigin(origin))
        throw new Error('PRISMA could not start the local server.');
      await writeFile(statusFile, JSON.stringify({ origin, controlKey }), {
        mode: 0o600,
      });
      ownsStatus = true;
      await open(origin, launchKey);
      const exitCode = await Promise.race([exited, requestedStop]);
      if (typeof exitCode === 'number' && exitCode !== 0)
        throw new Error('The PRISMA local server stopped unexpectedly.');
    } finally {
      process.removeListener('SIGINT', stop);
      process.removeListener('SIGTERM', stop);
      if (api.connected) api.disconnect();
      if (
        await Promise.race([
          exited.then(() => false),
          delay(5_000, true, { ref: false }),
        ])
      ) {
        api.kill();
        await exited;
      }
      if (ownsStatus) await rm(statusFile);
    }
  } finally {
    await database.stop();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await launchDesktop({
      root: fileURLToPath(new URL('..', import.meta.url)),
      profile: profileDirectory(),
    });
  } catch {
    // The native launcher displays its local error dialog without printing
    // one-time keys, environment values or database connection strings.
    process.exitCode = 1;
  }
}
