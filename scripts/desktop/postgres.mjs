import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const host = '127.0.0.1';
const user = 'prisma';
const commandTimeout = 60_000;

const inheritedEnvironment = new Set([
  'home',
  'homedrive',
  'homepath',
  'lang',
  'path',
  'systemroot',
  'temp',
  'tmp',
  'tmpdir',
  'userprofile',
  'windir',
]);

export function postgresEnvironment(environment = process.env) {
  return Object.fromEntries(
    Object.entries(environment).filter(([name]) =>
      inheritedEnvironment.has(name.toLowerCase()),
    ),
  );
}

async function fileStatus(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
}

function isPrivate(status) {
  return (
    process.platform === 'win32' ||
    (status.uid === process.getuid() && (status.mode & 0o077) === 0)
  );
}

async function publishNewPassword(directory, passwordFile) {
  const pending = join(
    directory,
    `.password-${randomBytes(16).toString('hex')}`,
  );
  await writeFile(pending, `${randomBytes(32).toString('hex')}\n`, {
    flag: 'wx',
    mode: 0o600,
  });
  try {
    await link(pending, passwordFile);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  } finally {
    await rm(pending);
  }
}

export async function prepareDesktopDatabase(profileDirectory) {
  const directory = resolve(profileDirectory);
  await mkdir(directory, { mode: 0o700, recursive: true });
  const profile = await lstat(directory);
  if (!profile.isDirectory() || !isPrivate(profile)) {
    throw new Error(
      'PRISMA requires a private directory in your user profile.',
    );
  }

  const dataDirectory = join(directory, 'postgres');
  const passwordFile = join(directory, 'postgres-password');
  const database = await fileStatus(dataDirectory);
  if (database && (!database.isDirectory() || !isPrivate(database))) {
    throw new Error('PRISMA requires a private directory for its database.');
  }

  if (!(await fileStatus(passwordFile))) {
    if (database) {
      throw new Error('The local database password is missing.');
    }
    await publishNewPassword(directory, passwordFile);
  }
  const passwordStatus = await lstat(passwordFile);
  if (
    !passwordStatus.isFile() ||
    !isPrivate(passwordStatus) ||
    passwordStatus.size !== 65
  ) {
    throw new Error('Invalid database password file in the PRISMA profile.');
  }
  const password = await readFile(passwordFile, 'utf8');
  if (!/^[a-f0-9]{64}\n$/.test(password)) {
    throw new Error('Invalid database password in the PRISMA profile.');
  }
  return {
    dataDirectory,
    existing: database !== undefined,
    passwordFile,
    password: password.slice(0, -1),
  };
}

function executable(bin, name) {
  return resolve(bin, `${name}${process.platform === 'win32' ? '.exe' : ''}`);
}

async function initialize(database, bin, options) {
  if (await fileStatus(database.dataDirectory)) {
    const version = await readFile(
      join(database.dataDirectory, 'PG_VERSION'),
      'utf8',
    );
    if (version.trim() !== '17')
      throw new Error('PRISMA requires a PostgreSQL 17 database.');
    return;
  }

  const pending = await mkdtemp(
    join(dirname(database.dataDirectory), '.postgres-init-'),
  );
  try {
    await execute(
      executable(bin, 'initdb'),
      [
        '-D',
        pending,
        `--username=${user}`,
        `--pwfile=${database.passwordFile}`,
        '--auth=scram-sha-256',
        '--encoding=UTF8',
        '--locale=C',
      ],
      options,
    );
    await rename(pending, database.dataDirectory);
  } finally {
    await rm(pending, { recursive: true, force: true });
  }
}

async function ephemeralPort() {
  const server = createServer();
  await new Promise((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, host, resolveListen);
  });
  const address = server.address();
  await new Promise((res, reject) =>
    server.close((error) => (error ? reject(error) : res())),
  );
  if (!address || typeof address === 'string')
    throw new Error('Unable to allocate a local TCP port.');
  return address.port;
}

async function waitForOwnedPostgres(database, child, port, isRunning) {
  const limit = Date.now() + commandTimeout;
  const pidFile = join(database.dataDirectory, 'postmaster.pid');
  while (isRunning() && Date.now() < limit) {
    try {
      const fields = (await readFile(pidFile, 'utf8')).split(/\r?\n/);
      // Check the instance's PID and startup status before accepting any
      // TCP connection. An unrelated local listener can win the port race.
      if (
        fields[0] === String(child.pid) &&
        fields[3] === String(port) &&
        fields[7]?.trim() === 'ready'
      )
        return;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await delay(50);
  }
  throw new Error('PRISMA could not start its private PostgreSQL instance.');
}

export async function startDesktopPostgres(profileDirectory, bin) {
  const database = await prepareDesktopDatabase(profileDirectory);
  const options = {
    env: postgresEnvironment(),
    windowsHide: true,
    timeout: commandTimeout,
  };
  await initialize(database, bin, options);

  const port = await ephemeralPort();
  const output = await open(
    join(resolve(profileDirectory), 'postgres.log'),
    'a',
    0o600,
  );
  const child = spawn(
    executable(bin, 'postgres'),
    [
      '-D',
      database.dataDirectory,
      '-h',
      host,
      '-p',
      String(port),
      '-c',
      'unix_socket_directories=',
    ],
    {
      env: options.env,
      windowsHide: true,
      stdio: ['ignore', output.fd, output.fd],
    },
  );
  let running = true;
  const completed = new Promise((resolveExit) => {
    const finish = () => {
      running = false;
      resolveExit();
    };
    child.once('error', finish);
    child.once('exit', finish);
  });
  await output.close();

  try {
    await waitForOwnedPostgres(database, child, port, () => running);
  } catch (error) {
    if (running) child.kill();
    await completed;
    throw error;
  }

  let stopping;
  return {
    url: `postgresql://${user}:${database.password}@${host}:${port}/postgres`,
    stop() {
      stopping ??= (async () => {
        if (running) {
          const pid = (
            await readFile(
              join(database.dataDirectory, 'postmaster.pid'),
              'utf8',
            )
          ).split(/\r?\n/)[0];
          if (pid !== String(child.pid))
            throw new Error(
              'PRISMA could not confirm ownership of the database process.',
            );
          await execute(
            executable(bin, 'pg_ctl'),
            ['-D', database.dataDirectory, '-m', 'fast', '-w', 'stop'],
            options,
          );
        }
        await completed;
      })();
      return stopping;
    },
  };
}
