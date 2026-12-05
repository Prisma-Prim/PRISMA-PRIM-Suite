import { Catch, IntrinsicException, type ArgumentsHost } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';

/** What a database failure may log: never a parameter value or row detail. */
interface DatabaseFailure {
  query: string | null;
  sqlState: string | null;
  constraint: string | null;
  table: string | null;
}

const MAX_CAUSE_DEPTH = 10;
const SQLSTATE = /^[0-9A-Z]{5}$/;

function property(value: object, key: string): unknown {
  return key in value ? Reflect.get(value, key) : undefined;
}

function textOf(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * The database failure an exception carries, itself or in its cause chain: a
 * Drizzle query error (its message and `params` hold the bound values) or a
 * PostgreSQL error (its message and `detail` may quote row values).
 */
function databaseFailure(exception: unknown): DatabaseFailure | null {
  const failure: DatabaseFailure = {
    query: null,
    sqlState: null,
    constraint: null,
    table: null,
  };
  let found = false;
  const seen = new Set<object>();
  let current: unknown = exception;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (typeof current !== 'object' || current === null || seen.has(current))
      break;
    seen.add(current);
    if (
      current instanceof DrizzleQueryError ||
      Array.isArray(property(current, 'params'))
    ) {
      found = true;
      failure.query ??= textOf(property(current, 'query'));
    }
    const sqlState = textOf(property(current, 'code'));
    if (
      current instanceof DatabaseError ||
      (sqlState !== null &&
        SQLSTATE.test(sqlState) &&
        textOf(property(current, 'severity')) !== null)
    ) {
      found = true;
      failure.sqlState ??= sqlState;
      failure.constraint ??= textOf(property(current, 'constraint'));
      failure.table ??= textOf(property(current, 'table'));
    }
    current = property(current, 'cause');
  }
  return found ? failure : null;
}

/**
 * The error to log in place of an exception that carries a database failure,
 * or null for any other exception, which logs as before. An HTTP exception
 * keeps its own reply and is never logged, whatever its cause. The logged
 * error names the route, the SQL text with its placeholders, the SQLSTATE,
 * the constraint and the table, and keeps the call frames; it never holds a
 * bound parameter, a PostgreSQL message or detail, or the original cause.
 */
export function databaseFailureLog(
  exception: unknown,
  route: string,
): Error | null {
  if (exception instanceof IntrinsicException) return null;
  let failure: DatabaseFailure | null;
  try {
    failure = databaseFailure(exception);
  } catch {
    // An exception that cannot be inspected is logged as a database failure
    // whose details are unknown: nothing of it reaches the log.
    failure = { query: null, sqlState: null, constraint: null, table: null };
  }
  if (failure === null) return null;
  const message = [
    `Database query failed on ${route}:`,
    `SQLSTATE ${failure.sqlState ?? 'unknown'},`,
    `constraint ${failure.constraint ?? 'none'},`,
    `table ${failure.table ?? 'unknown'}.`,
    `Query: ${failure.query ?? 'unknown'}.`,
    'Parameter values and row details are not logged.',
  ].join(' ');
  const error = new Error(message);
  // Only the call frames: the first stack line repeats the original message.
  const frames =
    exception instanceof Error && typeof exception.stack === 'string'
      ? exception.stack.split('\n').filter((line) => /^\s+at /.test(line))
      : [];
  error.stack = [`Error: ${message}`, ...frames].join('\n');
  return error;
}

/** The request's method and matched route pattern; never its URL or query. */
function routeOf(host: ArgumentsHost): string {
  try {
    if (host.getType() !== 'http') return `a ${host.getType()} context`;
    const request: unknown = host.switchToHttp().getRequest();
    if (typeof request !== 'object' || request === null)
      return 'an unknown route';
    const method = textOf(property(request, 'method')) ?? 'UNKNOWN';
    const route = property(request, 'route');
    const path =
      typeof route === 'object' && route !== null
        ? textOf(property(route, 'path'))
        : null;
    return `${method} ${path ?? '(unmatched route)'}`;
  } catch {
    return 'an unknown route';
  }
}

/**
 * Logs a database failure without the values the request sent: a query's
 * bound parameters and PostgreSQL's row detail carry Client data, and the
 * default handler logs the whole error. The reply is the default handler's,
 * unchanged: the generic 500 for a database failure, and every other
 * exception exactly as before.
 */
@Catch()
export class DatabaseErrorLogFilter extends BaseExceptionFilter {
  override catch(exception: unknown, host: ArgumentsHost): void {
    super.catch(
      databaseFailureLog(exception, routeOf(host)) ?? exception,
      host,
    );
  }
}
