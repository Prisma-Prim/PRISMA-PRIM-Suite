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
 * accepts everything this reader accepts. Use `codePoints` for scalar-bounded excerpts. `nonBlank` refuses text that is
 * only white space, as PRISMA refuses it.
 */
export function text({
  minLength = 1,
  maxLength,
  pattern,
  nonBlank = false,
  codePoints = false,
}: {
  minLength?: number;
  maxLength: number;
  pattern?: string;
  nonBlank?: boolean;
  codePoints?: boolean;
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
      const length = codePoints ? Array.from(value).length : value.length;
      if (
        length < minLength ||
        length > maxLength ||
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
  schema: { type: 'string', format: 'uuid', pattern: UUID_PATTERN },
  read(value) {
    if (typeof value !== 'string' || !UUID_EXPRESSION.test(value))
      invalidValue();
    return value.toLowerCase();
  },
};

/** A UUID read as `uuid` is, described for agents. */
export function describedUuid(description: string): Codec<string> {
  return {
    schema: { ...uuid.schema, description },
    read: (value) => uuid.read(value),
  };
}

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

/** Any finite JSON number, as PRISMA states a decimal bound. */
export const finiteNumber: Codec<number> = {
  schema: { type: 'number' },
  read(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) invalidValue();
    return value;
  },
};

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

type Shape = Record<string, Codec<unknown>>;
type ShapeKey<P> = Extract<keyof P, string>;
type CodecValue<C> = C extends Codec<infer T> ? T : never;
type ShapeValue<P extends Shape, O extends ShapeKey<P>> = {
  [K in keyof P as K extends O ? never : K]: CodecValue<P[K]>;
} & {
  [K in O]?: CodecValue<P[K]> | undefined;
};

/**
 * The shape supplies both the advertised members and their runtime readers.
 * Inputs reject extra keys; outputs are rebuilt from the same allowlist.
 */
export function record<P extends Shape, const O extends ShapeKey<P> = never>(
  properties: P,
  {
    unknownKeys,
    optional = [],
  }: { unknownKeys: 'reject' | 'drop'; optional?: readonly O[] },
): ObjectCodec<ShapeValue<P, O>> {
  const members = Object.entries<Codec<unknown>>(properties);
  const optionalKeys = new Set<string>(optional);
  const schema: ObjectSchema = {
    type: 'object',
    properties: Object.fromEntries(
      members.map(([key, codec]) => [key, codec.schema]),
    ),
    required: members
      .map(([key]) => key)
      .filter((key) => !optionalKeys.has(key)),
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
      const rebuilt = Object.fromEntries(
        members.map(([key, codec]) => [
          key,
          optionalKeys.has(key) && !fields.has(key)
            ? undefined
            : member(key, () => codec.read(fields.get(key))),
        ]),
      );
      // Every output key and value comes from the same declared codec; the
      // optional set is also shared. fromEntries erases that key/value mapping.
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- The record constructor establishes the full shape above.
      return rebuilt as ShapeValue<P, O>;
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
