import { inspect } from 'node:util';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { describe, expect, it } from 'vitest';
import { databaseFailureLog } from './database-error-log.filter.js';

/**
 * What the global filter logs in place of an exception: a database failure
 * without any value it carries, anywhere in its cause chain; any other
 * exception exactly as before (null: the default handler logs it unchanged).
 */

const MARKER = 'FICTIONAL-UNIT-MARKER-7731';
const ROUTE = 'POST /api/companies';
const QUERY = 'insert into "companies" ("id", "display_name") values ($1, $2)';

function postgresError(fields: Partial<DatabaseError> = {}) {
  const error = new DatabaseError(
    `new row for relation "companies" violates check constraint "probe" (${MARKER})`,
    120,
    'error',
  );
  Object.assign(error, {
    severity: 'ERROR',
    code: '23514',
    detail: `Failing row contains (1, Company ${MARKER}).`,
    schema: 'public',
    table: 'companies',
    constraint: 'probe',
    ...fields,
  });
  return error;
}

/** Everything the console logger would print for the logged error. */
function printed(error: Error | null) {
  if (!error) throw new Error('Expected a redacted log entry.');
  return inspect(error, { depth: 10 });
}

describe('databaseFailureLog', () => {
  it('logs a Drizzle query failure without its parameters or PostgreSQL text', () => {
    const output = printed(
      databaseFailureLog(
        new DrizzleQueryError(
          QUERY,
          ['3f1c', `Company ${MARKER}`],
          postgresError(),
        ),
        ROUTE,
      ),
    );
    expect(output).not.toContain(MARKER);
    expect(output).toContain(
      `Database query failed on ${ROUTE}: SQLSTATE 23514, constraint probe, table companies. Query: ${QUERY}.`,
    );
    expect(output).not.toContain('cause');
  });

  it('logs a PostgreSQL error alone with its code, constraint and table only', () => {
    const output = printed(databaseFailureLog(postgresError(), ROUTE));
    expect(output).not.toContain(MARKER);
    expect(output).toContain(
      'SQLSTATE 23514, constraint probe, table companies. Query: unknown.',
    );
  });

  it('finds the failure deep in a cause chain, whatever wraps it', () => {
    const wrapped = new Error(`Saving Company ${MARKER} failed`, {
      cause: new Error('Transaction failed', {
        cause: new DrizzleQueryError(QUERY, [MARKER], postgresError()),
      }),
    });
    const output = printed(databaseFailureLog(wrapped, ROUTE));
    expect(output).not.toContain(MARKER);
    expect(output).toContain(`Query: ${QUERY}.`);
    // A structural driver error is a database failure too.
    const structural = Object.assign(new Error(`bad value ${MARKER}`), {
      severity: 'ERROR',
      code: '22P02',
    });
    expect(printed(databaseFailureLog(structural, ROUTE))).not.toContain(
      MARKER,
    );
    const bound = Object.assign(new Error(`params: ${MARKER}`), {
      query: QUERY,
      params: [MARKER],
    });
    expect(printed(databaseFailureLog(bound, ROUTE))).not.toContain(MARKER);
  });

  it('logs its own stack, never a line of the original one', () => {
    // Drizzle's message opens its stack and quotes the bound values, so a
    // value line shaped like a call frame reads as one there.
    const original = new DrizzleQueryError(
      QUERY,
      [`Company\n    at ${MARKER}`],
      postgresError(),
    );
    expect(original.stack).toContain(`\n    at ${MARKER}`);
    const logged = databaseFailureLog(original, ROUTE);
    expect(logged?.stack?.split('\n')[0]).toBe(`Error: ${logged?.message}`);
    expect(printed(logged)).not.toContain(MARKER);
  });

  it('leaves every HTTP exception and every other error to the default handler', () => {
    const cause = new DrizzleQueryError(QUERY, [MARKER], postgresError());
    for (const exception of [
      new ConflictException('Taken.', { cause }),
      new NotFoundException(),
      new BadRequestException({ code: 'invalid', message: 'Invalid.' }),
      new Error('Unrelated failure'),
      Object.assign(new Error('Connection refused'), { code: 'ECONNREFUSED' }),
      'a thrown string',
      null,
    ])
      expect(databaseFailureLog(exception, ROUTE)).toBeNull();
  });

  it('stops at a cyclic cause chain', () => {
    const first = new Error('first');
    const second = new Error('second', { cause: first });
    Object.assign(first, { cause: second });
    expect(databaseFailureLog(first, ROUTE)).toBeNull();
  });
});
