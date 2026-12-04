import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  link,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const host = '127.0.0.1';
const user = 'prisma';
const commandTimeout = 60_000;

const inheritedEnvironment = new Set([
  'comspec',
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

async function ownedProcess(database, port) {
  const file = (
    await readFile(join(database.dataDirectory, 'postmaster.pid'), 'utf8')
  ).split(/\r?\n/);
  const [pid, directory, startedAt, boundPort] = file;
  if (
    !/^[1-9][0-9]*$/.test(pid) ||
    !directory ||
    (await realpath(directory)) !== (await realpath(database.dataDirectory)) ||
    boundPort !== String(port) ||
    file[7]?.trim() !== 'ready'
  ) {
    throw new Error(
      'PRISMA could not confirm ownership of the database process.',
    );
  }
  return `${pid}:${startedAt}`;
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
  const control = executable(bin, 'pg_ctl');
  // pg_ctl uses a restricted process token on Windows, even when the caller
  // belongs to the Administrators group. This never registers a service.
  const sockets =
    process.platform === 'win32' ? '' : ' -c unix_socket_directories=';
  await execute(
    control,
    [
      '-D',
      database.dataDirectory,
      '-l',
      join(resolve(profileDirectory), 'postgres.log'),
      '-o',
      `-h ${host} -p ${port}${sockets}`,
      '-w',
      '-t',
      '50',
      'start',
    ],
    options,
  );
  const processIdentity = await ownedProcess(database, port);

  let stopping;
  return {
    url: `postgresql://${user}:${database.password}@${host}:${port}/postgres`,
    stop() {
      stopping ??= (async () => {
        if (!(await fileStatus(join(database.dataDirectory, 'postmaster.pid'))))
          return;
        if ((await ownedProcess(database, port)) !== processIdentity) {
          throw new Error(
            'PRISMA could not confirm ownership of the database process.',
          );
        }
        await execute(
          control,
          [
            '-D',
            database.dataDirectory,
            '-m',
            'fast',
            '-w',
            '-t',
            '50',
            'stop',
          ],
          options,
        );
      })();
      return stopping;
    },
  };
}
