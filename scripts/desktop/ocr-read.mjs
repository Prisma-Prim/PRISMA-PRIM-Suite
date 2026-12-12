// The installed reader depends only on the bundled Node runtime and its sibling files.
import { createHash } from 'node:crypto';
import { lstat, open } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import {
  isMainThread,
  parentPort,
  Worker,
  workerData,
} from 'node:worker_threads';
import { crc32 } from 'node:zlib';

const coreHash =
  '775a35df6f2ae100e02609443e6bd5cafcd07983dd6175454ca4a432a7730687';
const local = (...parts) => join(import.meta.dirname, ...parts);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const unavailable = (reason) => ({ status: 'unavailable', reason });

async function read(path, limit) {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size < 1 || stat.size > limit)
    throw new Error('Invalid input.');
  const file = await open(path, 'r');
  try {
    const bytes = Buffer.alloc(stat.size + 1);
    const { bytesRead } = await file.read(bytes);
    if (bytesRead !== stat.size) throw new Error('Input changed.');
    return bytes.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

function isPage(bytes) {
  if (
    bytes.length < 57 ||
    bytes.readBigUInt64BE(0) !== 0x89504e470d0a1a0an ||
    bytes.readUInt32BE(8) !== 13 ||
    bytes.toString('latin1', 12, 16) !== 'IHDR'
  )
    return false;
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (
    !width ||
    !height ||
    width * height > 9_000_000 ||
    Math.max(width, height) > 10000
  )
    return false;
  let image = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const end = offset + 8 + length;
    if (
      end + 4 > bytes.length ||
      crc32(bytes.subarray(offset + 4, end)) !== bytes.readUInt32BE(end)
    )
      return false;
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    if (type === 'acTL' || (type === 'IHDR' && offset !== 8)) return false;
    if (type === 'IDAT') image = true;
    if (type === 'IEND')
      return image && length === 0 && end + 4 === bytes.length;
    offset = end + 4;
  }
  return false;
}

async function transcribe(core, bytes, lang, data) {
  const module = await core({ print: () => {}, printErr: () => {} });
  module.FS.writeFile(lang + '.traineddata', data);
  module.FS.writeFile('/input', bytes);
  const api = new module.TessBaseAPI();
  try {
    if (api.Init(null, lang, 1, null) !== 0)
      return unavailable('model_unavailable');
    api.SetPageSegMode(6);
    if (api.SetImageFile(1, 0) !== 0) return unavailable('invalid_image');
    const suggestion = api.GetUTF8Text().trim();
    if (!/[\p{L}\p{N}]/u.test(suggestion))
      return unavailable('unreadable_page');
    if (suggestion.length > 16000) return unavailable('text_limit');
    return { suggestion };
  } finally {
    api.End();
    module.destroy(api);
  }
}

const sol = 'gpt-6.2-sol';

// Only the trusted application can provide a page-scoped connection. The CLI
// cannot supply credentials, a remote address or an authorization flag.
async function assisted(connection, bytes, language, localCheck) {
  const fallback = (reason) => ({ ...localCheck, fallback: reason });
  const sourceSha256 = sha256(bytes);
  let status;
  try {
    status = await connection?.status({ sourceSha256, language });
  } catch {
    return fallback('connection_unavailable');
  }
  if (status?.state !== 'connected') return fallback('disconnected');
  if (
    !Array.isArray(status.models) ||
    !status.models.some((entry) => entry?.id === sol)
  )
    return fallback('sol_unavailable');
  if (
    status.imageGrant?.model !== sol ||
    status.imageGrant.sourceSha256 !== sourceSha256 ||
    typeof connection.readImage !== 'function'
  )
    return fallback('image_not_authorized');
  let reply;
  try {
    // The adapter must enforce authorization again at dispatch and bound the
    // request. Never resend an interrupted image or substitute another model.
    reply = await connection.readImage({
      model: sol,
      sourceSha256,
      language,
      png: bytes,
    });
  } catch {
    return fallback('sol_interrupted');
  }
  if (
    reply?.model !== sol ||
    reply.sourceSha256 !== sourceSha256 ||
    typeof reply.suggestion !== 'string' ||
    reply.suggestion.length > 16000 ||
    !/[\p{L}\p{N}]/u.test(reply.suggestion)
  )
    return fallback('sol_invalid');
  const agreement =
    localCheck.status !== 'unverified'
      ? 'unavailable'
      : normalize(reply.suggestion) === normalize(localCheck.suggestion)
        ? 'match'
        : 'different';
  return {
    status: 'unverified',
    model: sol,
    language,
    sourceSha256,
    suggestion: reply.suggestion,
    localCheck,
    agreement,
  };
}

const normalize = (text) => text.normalize('NFC').replace(/\s+/gu, ' ').trim();

export async function readOcrPage(path, language, connection) {
  return readPage([path, language], connection);
}

async function readPage([path, language, variant, ...extra], connection) {
  if (
    !path ||
    extra.length ||
    !['ro', 'ru'].includes(language) ||
    (variant !== undefined && !['fast', 'best', 'compare'].includes(variant))
  )
    return unavailable('invalid_request');
  // One snapshot serves every reading, even if a network share changes.
  const bytes = await read(path, 8 * 1024 * 1024).catch(() => null);
  if (!bytes || !isPage(bytes)) return unavailable('invalid_image');
  const localCheck = await run([bytes, language, variant ?? 'best']).catch(() =>
    unavailable('engine_unavailable'),
  );
  if (variant !== undefined || !connection) return localCheck;
  return assisted(connection, bytes, language, localCheck);
}

async function recognize([bytes, language, variant]) {
  const lang = language === 'ro' ? 'ron' : 'rus';
  const manifest = JSON.parse(await read(local('models.json'), 16384));
  const models = new Map();
  for (const name of variant === 'compare' ? ['best', 'fast'] : [variant]) {
    const data = await read(
      local(name, lang + '.traineddata'),
      32 * 1024 * 1024,
    ).catch(() => null);
    if (!data) return unavailable('model_missing');
    if (sha256(data) !== manifest[name]?.[lang])
      return unavailable('model_mismatch');
    models.set(name, data);
  }
  const pathToCore = local('core.cjs');
  if (sha256(await read(pathToCore, 5 * 1024 * 1024)) !== coreHash)
    return unavailable('engine_mismatch');
  const core = createRequire(import.meta.url)(pathToCore);
  const suggestions = {};
  for (const [name, data] of models) {
    const result = await transcribe(core, bytes, lang, data);
    if (!result.suggestion) return result;
    suggestions[name] = result.suggestion;
  }
  const metadata = {
    status: 'unverified',
    language,
    variant,
    sourceSha256: sha256(bytes),
    engine: 'tesseract.js-core/6.1.2',
  };
  if (variant !== 'compare')
    return { ...metadata, suggestion: suggestions[variant] };
  const agreement =
    normalize(suggestions.fast) === normalize(suggestions.best)
      ? 'match'
      : 'different';
  return { ...metadata, suggestions, agreement };
}

async function run(args) {
  const worker = new Worker(new URL(import.meta.url), {
    workerData: args,
    stdout: true,
    stderr: true,
    resourceLimits: { maxOldGenerationSizeMb: 256 },
  });
  const result = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(unavailable('timeout')), 30000);
    worker.once('message', resolve);
    worker.once('error', () => resolve(unavailable('engine_unavailable')));
    worker.once('exit', () => {
      clearTimeout(timer);
      resolve(unavailable('engine_unavailable'));
    });
  });
  await worker.terminate();
  return result;
}

if (!isMainThread) {
  parentPort.postMessage(
    await recognize(workerData).catch(() => unavailable('engine_unavailable')),
  );
} else if (import.meta.main) {
  const result = await readPage(process.argv.slice(2)).catch(() =>
    unavailable('engine_unavailable'),
  );
  process.stdout.write(JSON.stringify(result) + '\n');
  process.exitCode = result.status === 'unverified' ? 0 : 1;
}
