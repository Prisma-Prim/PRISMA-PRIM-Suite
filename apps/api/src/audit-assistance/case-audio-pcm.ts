import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  BadRequestException,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { pathId } from './review-http.js';

const HEADER = 44;
const FRAMES_PER_MS = 8;
const MAX_DURATION_MS = 20 * 60 * 1000;
const MAX_BYTES = HEADER + MAX_DURATION_MS * FRAMES_PER_MS;
const MAX_CLIP_MS = 180_000;
const MAX_WINDOW_MS = 30_000;

export function audioDigest(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Intentionally one canonical format; reject even extra metadata chunks. */
function waveHeader(frames: number) {
  const b = Buffer.alloc(HEADER);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + frames, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); // Linear PCM
  b.writeUInt16LE(1, 22); // Mono
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write('data', 36);
  b.writeUInt32LE(frames, 40);
  return b;
}

function canonical(b: Buffer) {
  const frames = b.length - HEADER;
  return (
    frames > 0 &&
    b.length <= MAX_BYTES &&
    frames % FRAMES_PER_MS === 0 &&
    b.subarray(0, HEADER).equals(waveHeader(frames))
  );
}

export async function receiveAudio(request: IncomingMessage) {
  if (
    request.headers['content-type'] !== 'audio/wav' ||
    request.headers['content-encoding'] !== undefined
  )
    throw new UnsupportedMediaTypeException();
  const length = request.headers['content-length'];
  if (
    length !== undefined &&
    (!/^\d+$/u.test(length) || Number(length) > MAX_BYTES)
  )
    throw new PayloadTooLargeException();
  const digest = request.headers['x-audio-sha256'];
  if (typeof digest !== 'string' || !/^[0-9a-f]{64}$/u.test(digest))
    throw new BadRequestException();
  const chunks: Buffer[] = [];
  let size = 0;
  const timer = setTimeout(() => request.destroy(), 20_000);
  try {
    for await (const raw of request) {
      const chunk: unknown = raw;
      if (!Buffer.isBuffer(chunk)) throw new BadRequestException();
      size += chunk.length;
      if (size > MAX_BYTES) throw new PayloadTooLargeException();
      chunks.push(chunk);
    }
  } catch (e: unknown) {
    if (e instanceof PayloadTooLargeException) throw e;
    throw new BadRequestException();
  } finally {
    clearTimeout(timer);
  }
  const content = Buffer.concat(chunks, size);
  if (
    !request.complete ||
    !canonical(content) ||
    audioDigest(content) !== digest
  )
    throw new BadRequestException();
  return {
    content,
    durationMs: (size - HEADER) / FRAMES_PER_MS,
    sha256: digest,
  };
}

export function checkedFrames(recording: {
  content: Buffer;
  durationMs: number;
  sha256: string;
}) {
  const { content, durationMs, sha256 } = recording;
  if (
    !Buffer.isBuffer(content) ||
    !canonical(content) ||
    content.length !== HEADER + durationMs * FRAMES_PER_MS ||
    audioDigest(content) !== sha256
  )
    throw new NotFoundException();
  return content.subarray(HEADER);
}

function ms(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

const SPAN_FIELDS = [
  'documentId',
  'versionId',
  'sha256',
  'clipStartMs',
  'clipDurationMs',
  'startMs',
  'endMs',
];

/** The caller requests a window. Only a server-side read may issue a receipt. */
export function requestedWindow(input: unknown) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).length !== SPAN_FIELDS.length ||
    !SPAN_FIELDS.every((k) => Object.hasOwn(input, k))
  )
    throw new BadRequestException();
  const fields = new Map<string, unknown>(Object.entries(input));
  const sha256 = fields.get('sha256');
  const clipStartMs = fields.get('clipStartMs');
  const clipDurationMs = fields.get('clipDurationMs');
  const startMs = fields.get('startMs');
  const endMs = fields.get('endMs');
  if (
    typeof sha256 !== 'string' ||
    !/^[0-9a-f]{64}$/u.test(sha256) ||
    !ms(clipStartMs) ||
    !ms(clipDurationMs) ||
    clipDurationMs > MAX_CLIP_MS ||
    clipStartMs > MAX_DURATION_MS - clipDurationMs ||
    !ms(startMs) ||
    !ms(endMs) ||
    startMs >= endMs ||
    endMs > clipDurationMs ||
    endMs - startMs > MAX_WINDOW_MS
  )
    throw new BadRequestException();
  return {
    documentId: pathId(fields.get('documentId')),
    versionId: pathId(fields.get('versionId')),
    sha256,
    clipStartMs,
    clipDurationMs,
    startMs,
    endMs,
  };
}

interface Interval {
  startMs: number;
  endMs: number;
}

function framesIn(pcm: Buffer, span: Interval) {
  const { startMs, endMs } = span;
  if (
    !ms(startMs) ||
    !ms(endMs) ||
    startMs >= endMs ||
    endMs > pcm.length / FRAMES_PER_MS ||
    endMs - startMs > MAX_WINDOW_MS
  )
    throw new NotFoundException();
  return pcm.subarray(startMs * FRAMES_PER_MS, endMs * FRAMES_PER_MS);
}

/** Hash every decoded unsigned PCM frame, never a request, label or summary. */
export function observe(
  pcm: Buffer,
  span: Interval & { clipStartMs: number; clipDurationMs: number },
) {
  if (span.clipStartMs + span.clipDurationMs > pcm.length / FRAMES_PER_MS)
    throw new BadRequestException();
  const original = {
    startMs: span.clipStartMs + span.startMs,
    endMs: span.clipStartMs + span.endMs,
  };
  const samples = framesIn(pcm, original);
  return { original, frames: samples.length, pcmSha256: audioDigest(samples) };
}

export function playbackWave(pcm: Buffer, span: Interval) {
  const samples = framesIn(pcm, span);
  return Buffer.concat([waveHeader(samples.length), samples]);
}
