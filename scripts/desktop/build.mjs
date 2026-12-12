import { execFile, spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { access, cp, mkdir, readdir, rename, stat } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { assembleOcr } from './ocr-package.mjs';
import { runtimeSources, scannerSource, verifyArchive } from './runtime.mjs';

const execute = promisify(execFile);
const project = fileURLToPath(new URL('../..', import.meta.url));
const windows = process.platform === 'win32';
if (process.platform === 'darwin')
  process.env.MACOSX_DEPLOYMENT_TARGET = '13.5';

function run(command, args) {
  return new Promise((complete, fail) => {
    const child = spawn(command, args, { stdio: 'inherit' });
    child.once('error', fail);
    child.once('close', (code, signal) => {
      if (code === 0) complete();
      else fail(new Error(`${basename(command)} failed (${code ?? signal}).`));
    });
  });
}

async function download(source, destination) {
  const response = await fetch(source.url, {
    signal: AbortSignal.timeout(240_000),
  });
  if (!response.ok || !response.body)
    throw new Error(`Could not download ${source.url} (${response.status}).`);
  await pipeline(
    Readable.fromWeb(response.body),
    createWriteStream(destination, { flags: 'wx' }),
  );
  await verifyArchive(destination, source.sha256);
}

async function findScanner(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (
      entry.isFile() &&
      entry.name === (windows ? 'clamscan.exe' : 'clamscan')
    )
      return path;
    if (entry.isDirectory()) {
      const nested = await findScanner(path);
      if (nested) return nested;
    }
  }
  return undefined;
}

async function stageMacScanner(unpacked, destination) {
  const components = await readdir(unpacked);
  for (const component of components) {
    if (
      !/^clamav-[\d.]+\.macos\.universal-(programs|libraries|documentation)\.pkg$/.test(
        component,
      )
    )
      continue;
    const payload = join(unpacked, component, 'Payload');
    const installedRoot = join(payload, 'usr', 'local', 'clamav');
    const insidePrefix = await stat(installedRoot).then(
      () => true,
      (error) => {
        if (error.code === 'ENOENT') return false;
        throw error;
      },
    );
    await cp(insidePrefix ? installedRoot : payload, destination, {
      recursive: true,
      verbatimSymlinks: true,
      filter: (path) => !path.endsWith('.a'),
    });
  }
  const lib = join(destination, 'lib');
  for (const folder of ['bin', 'sbin', 'lib']) {
    const root = join(destination, folder);
    const entries = await readdir(root, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const path = join(root, entry.name);
      const { stdout: kind } = await execute('/usr/bin/file', ['-b', path]);
      if (!kind.includes('Mach-O') || !/executable|shared library/.test(kind))
        continue;

      const libraryPath = relative(root, lib);
      const portable = libraryPath
        ? `@loader_path/${libraryPath}`
        : '@loader_path';
      const { stdout: flags } = await execute('/usr/bin/otool', ['-l', path]);
      const { stdout: links } = await execute('/usr/bin/otool', ['-L', path]);
      const changes = [];
      if (/\bpath \/usr\/local\/clamav\/lib \(offset /.test(flags)) {
        changes.push('-rpath', '/usr/local/clamav/lib', portable);
      }
      const absoluteLinks = new Set(
        links
          .split('\n')
          .map((line) => line.trim().split(' ')[0])
          .filter((link) => link.startsWith('/usr/local/clamav/lib/')),
      );
      for (const link of absoluteLinks)
        changes.push('-change', link, `${portable}/${basename(link)}`);
      if (changes.length) {
        await run('/usr/bin/install_name_tool', [...changes, path]);
        await run('/usr/bin/codesign', ['--force', '--sign', '-', path]);
      }
    }
  }
}

async function assembleScanner(work, scratch, payload, source) {
  const archive = join(scratch, basename(source.url));
  const unpacked = join(scratch, 'scanner-unpacked');
  await Promise.all([
    download(source, archive),
    download(scannerSource, join(work, basename(scannerSource.url))),
  ]);
  const destination = join(payload, 'scanner');
  if (windows) {
    await mkdir(unpacked);
    await run('tar', ['-xf', archive, '-C', unpacked]);
    const binary = await findScanner(unpacked);
    if (!binary)
      throw new Error(
        'The ClamAV package does not contain its scanner executable.',
      );
    await cp(dirname(binary), destination, {
      recursive: true,
      verbatimSymlinks: true,
      filter: (path) => !/\.(pdb|lib)$/i.test(path),
    });
  } else {
    await run('/usr/sbin/pkgutil', ['--expand-full', archive, unpacked]);
    await stageMacScanner(unpacked, destination);
    await rename(join(destination, 'etc', 'certs'), join(destination, 'certs'));
  }
  await access(join(destination, 'certs', 'clamav.crt'));
  for (const name of ['clamscan', 'freshclam']) {
    await run(join(destination, windows ? `${name}.exe` : join('bin', name)), [
      '--help',
    ]);
  }
}

async function assembleRuntime(scratch, payload) {
  const sources = runtimeSources(process.platform, process.arch);
  const nodeArchive = join(scratch, basename(sources.node.url));
  const pgArchive = join(scratch, basename(sources.postgres.url));
  await Promise.all([
    download(sources.node, nodeArchive),
    download(sources.postgres, pgArchive),
  ]);

  await run('tar', ['-xf', nodeArchive, '-C', scratch]);
  const nodeRoot = join(scratch, sources.node.name);
  const node = join(payload, 'node');
  await mkdir(node);
  await cp(
    windows ? join(nodeRoot, 'node.exe') : join(nodeRoot, 'bin', 'node'),
    join(node, windows ? 'node.exe' : 'node'),
  );
  await cp(join(nodeRoot, 'LICENSE'), join(node, 'LICENSE'));

  await run('tar', ['-xf', pgArchive, '-C', scratch]);
  const pgSource = join(scratch, basename(sources.postgres.url, '.tar.bz2'));
  const pgBuild = join(scratch, 'postgres-build');
  const pgPrefix = join(payload, 'postgres');
  const targetOptions = windows
    ? [
        '--vsenv',
        '-DBISON=win_bison',
        '-DFLEX=win_flex',
        '-Db_vscrt=static_from_buildtype',
      ]
    : [];
  await run('meson', [
    'setup',
    pgBuild,
    pgSource,
    `--prefix=${pgPrefix}`,
    '--buildtype=release',
    '-Dauto_features=disabled',
    ...targetOptions,
  ]);
  await run('meson', ['compile', '-C', pgBuild]);
  await run('meson', ['install', '-C', pgBuild, '--no-rebuild']);
  await cp(join(pgSource, 'COPYRIGHT'), join(pgPrefix, 'COPYRIGHT'));
}

async function signMacExecutables(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await signMacExecutables(path);
      continue;
    }
    if (!entry.isFile() || !((await stat(path)).mode & 0o111)) continue;
    const { stdout } = await execute('/usr/bin/file', ['-b', path]);
    if (stdout.includes('Mach-O'))
      await run('/usr/bin/codesign', ['--force', '--sign', '-', path]);
  }
}

async function packageMac(staging, payload, output) {
  const app = join(staging, 'PRISMA.app');
  const bin = join(app, 'Contents', 'MacOS');
  await mkdir(bin, { recursive: true });
  await cp(
    join(project, 'desktop', 'macos', 'Info.plist'),
    join(app, 'Contents', 'Info.plist'),
  );
  const cpu = process.arch === 'arm64' ? 'arm64' : 'x86_64';
  await run('swiftc', [
    '-target',
    `${cpu}-apple-macosx13.5`,
    join(project, 'desktop', 'macos', 'PRISMA.swift'),
    '-o',
    join(bin, 'PRISMA'),
  ]);
  await signMacExecutables(payload);
  await run('/usr/bin/codesign', ['--force', '--sign', '-', app]);
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
  await run('ln', ['-s', '/Applications', join(staging, 'Applications')]);
  await run('hdiutil', [
    'create',
    '-volname',
    'PRISMA',
    '-srcfolder',
    staging,
    '-format',
    'UDZO',
    output,
  ]);
}

async function packageWindows(payload, output) {
  const csc = join(
    process.env.SystemRoot || 'C:\\Windows',
    'Microsoft.NET',
    'Framework64',
    'v4.0.30319',
    'csc.exe',
  );
  await run(csc, [
    '/nologo',
    '/target:winexe',
    '/platform:x64',
    '/codepage:65001',
    '/reference:System.Windows.Forms.dll',
    `/out:${join(payload, 'PRISMA.exe')}`,
    join(project, 'desktop', 'windows', 'PRISMA.cs'),
  ]);
  const nsis = join(
    process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
    'NSIS',
    'makensis.exe',
  );
  await run(nsis, [
    `/DOUTPUT=${output}`,
    `/DPAYLOAD=${payload}`,
    join(project, 'desktop', 'windows', 'installer.nsi'),
  ]);
}

const [workDirectory, deployedApi] = process.argv.slice(2);
if (!workDirectory || !deployedApi)
  throw new Error(
    'Provide a fresh native work directory and the deployed API directory.',
  );
const work = resolve(workDirectory);
await mkdir(work);
const scratch = join(work, 'build');
const staging = join(work, 'package');
const payload = windows
  ? staging
  : join(staging, 'PRISMA.app', 'Contents', 'Resources');
await mkdir(scratch);
await mkdir(payload, { recursive: true });
await mkdir(join(payload, 'api'));
await cp(
  resolve(deployedApi, 'apps', 'api', 'package.json'),
  join(payload, 'api', 'package.json'),
);
await cp(
  resolve(deployedApi, 'node_modules'),
  join(payload, 'api', 'node_modules'),
  {
    recursive: true,
    filter: (source) =>
      !['.bin', '.modules.yaml', '.pnpm-workspace-state-v1.json'].includes(
        basename(source),
      ),
  },
);
await cp(join(project, 'apps', 'api', 'dist'), join(payload, 'api', 'dist'), {
  recursive: true,
});
await cp(
  join(project, 'apps', 'api', 'drizzle'),
  join(payload, 'api', 'drizzle'),
  { recursive: true },
);
await cp(join(project, 'apps', 'web', 'dist'), join(payload, 'web'), {
  recursive: true,
});
await mkdir(join(payload, 'desktop'));
for (const name of ['launch.mjs', 'postgres.mjs', 'scanner.mjs'])
  await cp(
    join(project, 'scripts', 'desktop', name),
    join(payload, 'desktop', name),
  );
await assembleScanner(
  work,
  scratch,
  payload,
  runtimeSources(process.platform, process.arch).scanner,
);
await assembleRuntime(scratch, payload);
await assembleOcr(scratch, payload, download, run);
const filename = windows
  ? 'PRISMA-Windows-x64.exe'
  : `PRISMA-macOS-${process.arch}.dmg`;
const output = join(work, filename);
if (windows) await packageWindows(payload, output);
else await packageMac(staging, payload, output);
