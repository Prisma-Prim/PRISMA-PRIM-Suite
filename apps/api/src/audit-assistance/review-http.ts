import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { requireBoundedIdempotencyKey } from '../access/access-command-validation.js';
import type { HumanChannelRefusal } from './review-contract.js';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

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

export function idempotencyKey(value: string | undefined): string {
  return requireBoundedIdempotencyKey(value, 200);
}
