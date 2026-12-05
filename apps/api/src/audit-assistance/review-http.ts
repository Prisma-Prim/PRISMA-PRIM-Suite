import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { HumanChannelRefusal } from './review-contract.js';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
/** The receipt store's limit, counted as the database counts it (code points). */
const MAX_IDEMPOTENCY_KEY = 200;

/** A 400 of the human channel with its machine code. */
export function refused(code: HumanChannelRefusal, message: string) {
  return new BadRequestException({ code, message });
}

/** A 409 of the human channel with its machine code. */
export function conflict(code: HumanChannelRefusal, message: string) {
  return new ConflictException({ code, message });
}

/** A path identifier: anything but a UUID is the same 404 as a hidden record. */
export function pathId(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value))
    throw new NotFoundException();
  return value.toLowerCase();
}

/**
 * The Idempotency-Key of a human-channel write, trimmed: a missing, blank or
 * overlong key is refused with the coded 400 every other refusal carries.
 */
export function idempotencyKey(value: string | undefined): string {
  const key = value?.trim() ?? '';
  if (!key || [...key].length > MAX_IDEMPOTENCY_KEY)
    throw refused(
      'invalid_idempotency_key',
      `Every write needs an Idempotency-Key of 1 to ${MAX_IDEMPOTENCY_KEY} characters.`,
    );
  return key;
}
