/**
 * Wire primitives shared by tool inputs and rebuilt tool outputs. Each codec
 * pairs the JSON Schema advertised to agents with the runtime reader that
 * enforces it, so the published contract and its check stay together.
 */
export type JsonSchema = Record<string, unknown>;

export type ObjectSchema = {
  type: 'object';
  properties: Record<string, JsonSchema>;
  required: string[];
  additionalProperties: false;
};

/** An invalid value, with the path of keys and indexes that leads to it. */
export class InvalidAuditAgentValue extends Error {
  constructor(readonly path: readonly string[] = []) {
    super('The audit agent protocol value is invalid.');
  }

  /** The same failure, one level further from the value. */
  within(segment: string): InvalidAuditAgentValue {
    return new InvalidAuditAgentValue([segment, ...this.path]);
  }

  /** The RFC 6901 JSON Pointer of the invalid value; '' is the whole value. */
  get pointer(): string {
    return this.path
      .map(
        (segment) => `/${segment.replace(/~/gu, '~0').replace(/\//gu, '~1')}`,
      )
      .join('');
  }
}

export function invalidValue(): never {
  throw new InvalidAuditAgentValue();
}

/** Reads one member, naming it in any failure underneath it. */
function member<T>(segment: string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof InvalidAuditAgentValue) throw error.within(segment);
    throw error;
  }
}

export interface Codec<T> {
  readonly schema: JsonSchema;
  read(value: unknown): T;
}

export interface ObjectCodec<T> extends Codec<T> {
  readonly schema: ObjectSchema;
}

function wellFormed(value: string): boolean {
  return Buffer.from(value, 'utf8').toString('utf8') === value;
}

/** At least one character that is not white space, as JavaScript `trim` sees it. */
const NON_BLANK = '\\S';

/**
 * Lengths count UTF-16 code units, as PRISMA does (`String.length`). JSON
 * Schema `maxLength` counts code points, never more: the advertised bound
 * accepts everything this reader accepts. `nonBlank` refuses text that is
 * only white space, as PRISMA refuses it.
 */
export function text({
  minLength = 1,
  maxLength,
  pattern,
  nonBlank = false,
}: {
  minLength?: number;
  maxLength: number;
  pattern?: string;
  nonBlank?: boolean;
}): Codec<string> {
  if (nonBlank && pattern !== undefined)
    throw new Error('A non-blank text has no other pattern.');
  const schemaPattern = nonBlank ? NON_BLANK : pattern;
  const expression = pattern === undefined ? null : new RegExp(pattern, 'u');
  return {
    schema: {
      type: 'string',
      minLength,
      maxLength,
      ...(schemaPattern === undefined ? {} : { pattern: schemaPattern }),
    },
    read(value) {
      if (typeof value !== 'string' || !wellFormed(value)) invalidValue();
      if (
        value.length < minLength ||
        value.length > maxLength ||
        (expression !== null && !expression.test(value)) ||
        (nonBlank && !value.trim())
      )
        invalidValue();
      return value;
    },
  };
}

const UUID_PATTERN =
  '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const UUID_EXPRESSION = new RegExp(UUID_PATTERN, 'u');

/** PRISMA identifiers and idempotency keys, in canonical lowercase spelling. */
export const uuid: Codec<string> = {
  schema: { type: 'string', pattern: UUID_PATTERN },
  read(value) {
    if (typeof value !== 'string' || !UUID_EXPRESSION.test(value))
      invalidValue();
    return value.toLowerCase();
  },
};

export function integer(minimum: number, maximum: number): Codec<number> {
  return {
    schema: { type: 'integer', minimum, maximum },
    read(value) {
      if (
        typeof value !== 'number' ||
        !Number.isSafeInteger(value) ||
        value < minimum ||
        value > maximum
      )
        invalidValue();
      return value;
    },
  };
}

export function oneOf<const T extends string>(values: readonly T[]): Codec<T> {
  return {
    schema: { type: 'string', enum: [...values] },
    read(value) {
      const match = values.find((candidate) => candidate === value);
      if (match === undefined) invalidValue();
      return match;
    },
  };
}

export const trueLiteral: Codec<true> = {
  schema: { type: 'boolean', const: true },
  read(value) {
    if (value !== true) invalidValue();
    return value;
  },
};

export const boolean: Codec<boolean> = {
  schema: { type: 'boolean' },
  read(value) {
    if (typeof value !== 'boolean') invalidValue();
    return value;
  },
};

/** Present-and-null is a value; an absent required key stays invalid. */
export function nullable<T>(codec: Codec<T>): Codec<T | null> {
  return {
    schema: { anyOf: [codec.schema, { type: 'null' }] },
    read(value) {
      return value === null ? null : codec.read(value);
    },
  };
}

export function array<T>(
  item: Codec<T>,
  { minItems = 0, maxItems }: { minItems?: number; maxItems: number },
): Codec<T[]> {
  return {
    schema: { type: 'array', items: item.schema, minItems, maxItems },
    read(value) {
      if (
        !Array.isArray(value) ||
        value.length < minItems ||
        value.length > maxItems
      )
        invalidValue();
      return value.map((entry: unknown, index) =>
        member(String(index), () => item.read(entry)),
      );
    },
  };
}

const TIMESTAMP_PATTERN =
  '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$';
const TIMESTAMP_EXPRESSION = new RegExp(TIMESTAMP_PATTERN, 'u');

/** An instant only in its canonical UTC `toISOString` spelling. */
export const timestamp: Codec<string> = {
  schema: { type: 'string', pattern: TIMESTAMP_PATTERN },
  read(value) {
    if (
      typeof value !== 'string' ||
      !TIMESTAMP_EXPRESSION.test(value) ||
      Number.isNaN(Date.parse(value)) ||
      new Date(value).toISOString() !== value
    )
      invalidValue();
    return value;
  },
};

/** A JSON object's own entries; prototype keys never become reachable. */
function entries(value: unknown): Map<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    invalidValue();
  return new Map(Object.entries(value));
}

export interface FieldReader<K extends string> {
  required<T>(key: K, codec: Codec<T>): T;
  optional<T>(key: K, codec: Codec<T>): T | undefined;
}

/**
 * An object codec. `reject` refuses undeclared keys (tool arguments: no
 * argument can smuggle authority or configuration). `drop` ignores them
 * (upstream replies): `build` rebuilds the value from declared keys only.
 */
export function record<P extends Record<string, Codec<unknown>>, T>(
  properties: P,
  build: (fields: FieldReader<Extract<keyof P, string>>) => T,
  {
    unknownKeys,
    optional = [],
  }: {
    unknownKeys: 'reject' | 'drop';
    optional?: readonly Extract<keyof P, string>[];
  },
): ObjectCodec<T> {
  const schema: ObjectSchema = {
    type: 'object',
    properties: Object.fromEntries(
      Object.entries(properties).map(([key, codec]): [string, JsonSchema] => [
        key,
        codec.schema,
      ]),
    ),
    required: Object.keys(properties).filter(
      (key) => !optional.some((name) => name === key),
    ),
    additionalProperties: false,
  };
  return {
    schema,
    read(value) {
      const fields = entries(value);
      if (unknownKeys === 'reject')
        for (const key of fields.keys())
          if (!Object.hasOwn(properties, key))
            throw new InvalidAuditAgentValue([key]);
      return build({
        required: (key, codec) =>
          member(key, () => codec.read(fields.get(key))),
        optional: (key, codec) =>
          fields.has(key)
            ? member(key, () => codec.read(fields.get(key)))
            : undefined,
      });
    },
  };
}

export function dictionary<T>(
  key: Codec<string>,
  item: Codec<T>,
  maxProperties: number,
): Codec<Record<string, T>> {
  return {
    schema: {
      type: 'object',
      propertyNames: key.schema,
      additionalProperties: item.schema,
      maxProperties,
    },
    read(value) {
      const fields = entries(value);
      if (fields.size > maxProperties) invalidValue();
      return Object.fromEntries(
        Array.from(fields, ([name, entry]): [string, T] =>
          member(name, () => [key.read(name), item.read(entry)]),
        ),
      );
    },
  };
}

/** Exactly one of two closed object shapes, chosen by a discriminating key. */
export function eitherOf<A, B>(
  discriminator: string,
  first: { readonly tag: string; readonly codec: ObjectCodec<A> },
  second: { readonly tag: string; readonly codec: ObjectCodec<B> },
): Codec<A | B> {
  return {
    schema: { oneOf: [first.codec.schema, second.codec.schema] },
    read(value) {
      const tag = entries(value).get(discriminator);
      if (tag === first.tag) return first.codec.read(value);
      if (tag === second.tag) return second.codec.read(value);
      throw new InvalidAuditAgentValue([discriminator]);
    },
  };
}
