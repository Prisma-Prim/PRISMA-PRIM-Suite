import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AGENT_READ_LIMITS } from '../audit-assistance/audit-agent-pages.js';
import { MAX_READING_ATTEMPTS } from '../audit-assistance/dossier-pieces.js';
import { boundedCodes } from '../audit-assistance/draft-validation.js';
import { fieldContract } from '../audit-assistance/form-model-contract.js';
import {
  FORM_MODELS,
  nativeFieldValues,
} from '../audit-assistance/form-models.js';
import { applicationFacts as sampleFacts } from '../certification/certification.test-support.js';
import { applicationFacts } from '../certification/certification.validation.js';
import { AGENT_QUESTION_LIMIT } from '../audit-assistance/improvement-questions.js';
import {
  AUDIT_AGENT_TOOLS,
  RECORDED_ANSWER_SCHEMA,
  RULE_ANSWERS,
} from './protocol.js';

/**
 * Three declarations of the agent channel must agree, each at most as strict
 * as the next: what the server produces, what the MCP server reads, and what
 * the OpenAPI contract declares (server ≤ MCP ≤ OpenAPI). An MCP argument is
 * likewise never one the contract refuses.
 */

type Schema = Record<string, unknown>;

function plain(value: unknown): Schema {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value));
}

function isLoader(value: unknown): value is (text: string) => unknown {
  return typeof value === 'function';
}

/** The contract, parsed with the YAML reader of the locked API toolchain. */
function readContract(): Schema {
  const api = createRequire(resolve('package.json'));
  const cli = createRequire(api.resolve('@nestjs/cli/package.json'));
  const checker = createRequire(cli.resolve('fork-ts-checker-webpack-plugin'));
  const config = createRequire(checker.resolve('cosmiconfig'));
  const load: unknown = plain(config('js-yaml')).load;
  if (!isLoader(load)) throw new Error('No YAML reader.');
  return plain(load(readFileSync(resolve('openapi.yaml'), 'utf8')));
}

const CONTRACT = readContract();

function dereferenced(schema: unknown): Schema {
  let node = plain(schema);
  for (let depth = 0; depth < 10; depth += 1) {
    const reference = node.$ref;
    if (typeof reference !== 'string') break;
    let target: unknown = CONTRACT;
    for (const key of reference.replace(/^#\//u, '').split('/'))
      target = plain(target)[key];
    node = plain(target);
  }
  return node;
}

const AGENT = '/api/audit-agent';
const SELECTION = `${AGENT}/selections/{selectionId}`;
/** The REST route and success status of every MCP tool. */
const ROUTES: Record<string, readonly [string, string, string]> = {
  list_audit_dossiers: ['get', `${AGENT}/dossiers`, '200'],
  select_audit_dossier: ['post', `${AGENT}/selections`, '201'],
  get_dossier_pieces: ['get', `${SELECTION}/pieces`, '200'],
  read_dossier_pieces: ['post', `${SELECTION}/reading-steps`, '200'],
  get_dossier_findings: ['get', `${SELECTION}/findings`, '200'],
  search_dossier_text: ['get', `${SELECTION}/search`, '200'],
  list_piece_passages: ['get', `${SELECTION}/pieces/{pieceId}/passages`, '200'],
  read_dossier_passage: ['get', `${SELECTION}/passages`, '200'],
  get_form_model: ['get', `${SELECTION}/form-models/{family}`, '200'],
  submit_form_draft: ['post', `${SELECTION}/drafts`, '201'],
  get_draft_reviews: ['get', `${SELECTION}/drafts`, '200'],
  list_rule_questions: ['get', `${AGENT}/rule-questions`, '200'],
  answer_rule_question: ['post', `${AGENT}/rule-questions/answers`, '201'],
};
/**
 * The one tool that is not one call: it reads the question with the call of
 * list_rule_questions, then posts the member's answer to its own route.
 */
const ANSWER_TOOL = 'answer_rule_question';
/** MCP arguments renamed in the query. */
const QUERY_NAMES: Record<string, Record<string, string>> = {
  search_dossier_text: { query: 'q' },
};

function operation(tool: string): Schema {
  const [method, path] = ROUTES[tool] ?? [];
  return plain(plain(plain(CONTRACT.paths)[path ?? ''])[method ?? '']);
}

function tool(name: string) {
  const found = AUDIT_AGENT_TOOLS.find(
    (entry) => entry.definition.name === name,
  );
  if (!found) throw new Error(`No tool ${name}.`);
  return found.definition;
}

/** A schema without its null alternative, and whether it had one. */
function nonNull(schema: Schema): { schema: Schema; nullable: boolean } {
  const anyOf = schema.anyOf ?? schema.oneOf;
  if (Array.isArray(anyOf)) {
    const others = anyOf.filter((entry) => plain(entry).type !== 'null');
    if (others.length < anyOf.length && others.length === 1)
      return { schema: dereferenced(others[0]), nullable: true };
  }
  if (Array.isArray(schema.type) && schema.type.includes('null')) {
    const types = schema.type.filter((entry) => entry !== 'null');
    const enumValues = Array.isArray(schema.enum)
      ? schema.enum.filter((entry) => entry !== null)
      : undefined;
    return {
      schema: {
        ...schema,
        type: types.length === 1 ? types[0] : types,
        ...(enumValues ? { enum: enumValues } : {}),
      },
      nullable: true,
    };
  }
  return { schema, nullable: false };
}

const BOUNDS = ['maxLength', 'maxItems', 'maximum', 'maxProperties'] as const;

/**
 * Every value the MCP schema `inner` accepts, the contract schema `outer`
 * declares: same members and required members, no tighter bound, no enum
 * value missing, null only where declared.
 */
function within(
  inner: Schema,
  outerSchema: unknown,
  path: string,
  problems: string[],
): void {
  const outerRaw = dereferenced(outerSchema);
  if (Object.keys(outerRaw).length === 0) {
    problems.push(`${path}: not declared`);
    return;
  }
  const mcp = nonNull(inner);
  const contract = nonNull(outerRaw);
  if (mcp.nullable && !contract.nullable)
    problems.push(`${path}: null not declared`);
  const m = mcp.schema;
  const o = contract.schema;
  if (
    typeof m.type === 'string' &&
    typeof o.type === 'string' &&
    m.type !== o.type &&
    !(m.type === 'integer' && o.type === 'number')
  )
    problems.push(`${path}: type ${m.type} declared ${o.type}`);
  for (const bound of BOUNDS) {
    const mine = m[bound];
    const theirs = o[bound];
    if (typeof mine === 'number' && typeof theirs === 'number' && theirs < mine)
      problems.push(`${path}: ${bound} ${mine} declared ${theirs}`);
  }
  if (Array.isArray(m.enum) && Array.isArray(o.enum)) {
    const declared: unknown[] = o.enum;
    for (const value of m.enum)
      if (!declared.includes(value))
        problems.push(`${path}: enum value ${String(value)} not declared`);
  }
  if (m.type === 'array')
    within(plain(m.items), o.items, `${path}[]`, problems);
  if (m.type === 'object') {
    if (m.additionalProperties && typeof m.additionalProperties === 'object')
      within(
        plain(m.additionalProperties),
        o.additionalProperties,
        `${path}{}`,
        problems,
      );
    const properties = plain(m.properties);
    const declared = plain(o.properties);
    const required: unknown[] = Array.isArray(o.required) ? o.required : [];
    for (const key of Object.keys(properties)) {
      within(plain(properties[key]), declared[key], `${path}.${key}`, problems);
      const mcpRequired: unknown[] = Array.isArray(m.required)
        ? m.required
        : [];
      if (mcpRequired.includes(key) && !required.includes(key))
        problems.push(`${path}.${key}: not declared required`);
    }
  }
}

/** The contract's schema of a query parameter of an operation. */
function queryParameter(op: Schema, name: string): unknown {
  const parameters: unknown[] = Array.isArray(op.parameters)
    ? op.parameters
    : [];
  return parameters
    .map(dereferenced)
    .find((entry) => entry.in === 'query' && entry.name === name)?.schema;
}

function requestBody(op: Schema): unknown {
  return plain(
    plain(plain(dereferenced(op.requestBody).content)['application/json']),
  ).schema;
}

describe('agent channel parity: server ≤ MCP ≤ OpenAPI', () => {
  it('routes every MCP tool to one contract operation', () => {
    expect(
      AUDIT_AGENT_TOOLS.map((entry) => entry.definition.name).sort(),
    ).toEqual(Object.keys(ROUTES).sort());
    const missing = Object.keys(ROUTES).filter(
      (name) => Object.keys(operation(name)).length === 0,
    );
    expect(missing).toEqual([]);
  });

  it('declares in the contract every reply the MCP server reads', () => {
    const problems: string[] = [];
    for (const name of Object.keys(ROUTES)) {
      const status = ROUTES[name]?.[2] ?? '200';
      const reply = plain(
        plain(
          plain(plain(plain(operation(name).responses)[status]).content)[
            'application/json'
          ],
        ),
      ).schema;
      const read =
        name === ANSWER_TOOL ? RECORDED_ANSWER_SCHEMA : tool(name).outputSchema;
      within(plain(read), reply, name, problems);
    }
    expect(problems).toEqual([]);
  });

  it('sends only arguments the contract accepts', () => {
    const problems: string[] = [];
    for (const name of Object.keys(ROUTES)) {
      if (name === ANSWER_TOOL) continue;
      const op = operation(name);
      const input = plain(tool(name).inputSchema);
      const body = requestBody(op);
      for (const [key, schema] of Object.entries(plain(input.properties))) {
        // Path segments and the Idempotency-Key header are not body or query.
        if (
          key === 'idempotencyKey' ||
          (ROUTES[name]?.[1] ?? '').includes(`{${key}}`)
        )
          continue;
        const declared =
          body === undefined
            ? queryParameter(op, QUERY_NAMES[name]?.[key] ?? key)
            : plain(dereferenced(body).properties)[key];
        within(plain(schema), declared, `${name}(${key})`, problems);
      }
    }
    expect(problems).toEqual([]);
  });

  it('asks for a question and records an answer only as the contract allows', () => {
    const found = AUDIT_AGENT_TOOLS.find(
      (entry) => entry.definition.name === ANSWER_TOOL,
    );
    if (found?.kind !== 'rule_answer') throw new Error('No answer tool.');
    const problems: string[] = [];
    const input = plain(plain(found.definition.inputSchema).properties);
    const list = operation('list_rule_questions');
    for (const key of ['ruleId', 'language'])
      within(
        plain(input[key]),
        queryParameter(list, key),
        `${ANSWER_TOOL}(${key})`,
        problems,
      );
    const body = dereferenced(requestBody(operation(ANSWER_TOOL)));
    const declared = plain(body.properties);
    within(
      plain(input.relayedAnswer),
      declared.answer,
      `${ANSWER_TOOL}(relayedAnswer)`,
      problems,
    );
    const ruleIds = Array.from(
      { length: 20 },
      (_, index) =>
        `cccccccc-cccc-4ccc-8ccc-${String(index).padStart(12, '0')}`,
    );
    const prepared = found.prepare({
      ruleId: ruleIds[0],
      idempotencyKey: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
    });
    const question = prepared.readQuestion({
      language: 'en',
      truncated: false,
      questions: [
        {
          family: 'stage-1-report',
          fieldKey: 'reportDate',
          ruleIds,
          corrections: 1,
          orderReferences: ['CERT-2026-001'],
          reasonCodes: ['wrong_source'],
          sourceCategory: null,
          postponedAt: null,
          text: 'Fictional question.',
          answers: RULE_ANSWERS.map((answer) => ({ answer, label: answer })),
        },
      ],
    });
    if (question === null) throw new Error('No question read.');
    const enumOf = (schema: unknown): unknown[] => {
      const values = dereferenced(schema).enum;
      return Array.isArray(values) ? values : [];
    };
    const required: unknown[] = Array.isArray(body.required)
      ? body.required
      : [];
    for (const answer of RULE_ANSWERS)
      for (const channel of ['elicited', 'relayed'] as const) {
        const call = prepared.record(question, answer, channel);
        const sent = call.method === 'POST' ? plain(call.body) : {};
        if (
          Object.keys(sent).sort().join() !== required.map(String).sort().join()
        )
          problems.push(
            `${answer}/${channel}: body ${Object.keys(sent).join()}`,
          );
        if (!enumOf(declared.answer).includes(sent.answer))
          problems.push(`${answer}: answer not declared`);
        if (!enumOf(declared.channel).includes(sent.channel))
          problems.push(`${channel}: channel not declared`);
        const ids = sent.ruleIds;
        if (
          !Array.isArray(ids) ||
          ids.length > Number(plain(declared.ruleIds).maxItems)
        )
          problems.push(`${answer}/${channel}: ruleIds beyond the contract`);
      }
    expect(problems).toEqual([]);
    // Every question PRISMA lists, the MCP server reads.
    const questions = plain(
      plain(plain(tool('list_rule_questions').outputSchema).properties)
        .questions,
    );
    expect(questions.maxItems).toBeGreaterThanOrEqual(AGENT_QUESTION_LIMIT);
  });

  it('reads every page size and bound the server uses', () => {
    const output = (name: string, ...path: string[]) => {
      let node: unknown = tool(name).outputSchema;
      for (const key of path) node = nonNull(plain(plain(node)[key])).schema;
      return plain(node);
    };
    const L = AGENT_READ_LIMITS;
    const pieces = output('get_dossier_pieces', 'properties', 'pieces');
    const piece = output('get_dossier_pieces', 'properties', 'pieces', 'items');
    const field = output(
      'get_dossier_findings',
      'properties',
      'fields',
      'items',
      'properties',
    );
    const hit = output(
      'search_dossier_text',
      'properties',
      'hits',
      'items',
      'properties',
    );
    const passage = output(
      'list_piece_passages',
      'properties',
      'passages',
      'items',
      'properties',
    );
    const processed = output(
      'read_dossier_pieces',
      'properties',
      'processed',
      'items',
      'properties',
    );
    const pairs: [string, unknown, number][] = [
      [
        'dossiers',
        output('list_audit_dossiers', 'properties', 'items').maxItems,
        L.dossiers,
      ],
      ['pieces', pieces.maxItems, L.pieces],
      [
        'blockers',
        output('get_dossier_pieces', 'properties', 'blockers').maxItems,
        L.blockers,
      ],
      ['issues', plain(plain(piece.properties).issues).maxItems, L.pieceIssues],
      [
        'issueCounts',
        plain(plain(piece.properties).issueCounts).maxItems,
        L.pieceIssueCodes,
      ],
      [
        'locators',
        plain(plain(piece.properties).locators).maxItems,
        L.pieceLocators,
      ],
      [
        'piece attemptsUsed',
        plain(plain(piece.properties).attemptsUsed).maximum,
        MAX_READING_ATTEMPTS,
      ],
      [
        'piece attemptsLeft',
        plain(plain(piece.properties).attemptsLeft).maximum,
        MAX_READING_ATTEMPTS,
      ],
      [
        'processed attemptsUsed',
        plain(processed.attemptsUsed).maximum,
        MAX_READING_ATTEMPTS,
      ],
      [
        'processed attemptsLeft',
        plain(processed.attemptsLeft).maximum,
        MAX_READING_ATTEMPTS,
      ],
      ['candidates', plain(field.candidates).maxItems, L.findingCandidates],
      ['comparisons', plain(field.comparisons).maxItems, L.findingComparisons],
      [
        'passages',
        output('list_piece_passages', 'properties', 'passages').maxItems,
        L.passages,
      ],
      ['preview', plain(passage.preview).maxLength, L.passagePreview],
      [
        'passage part',
        output('read_dossier_passage', 'properties', 'text').maxLength,
        L.passagePart,
      ],
      [
        'hits',
        output('search_dossier_text', 'properties', 'hits').maxItems,
        L.searchHits,
      ],
      ['before', plain(hit.before).maxLength, L.searchContext],
      ['after', plain(hit.after).maxLength, L.searchContext],
      // A match: the query's words and at most 20 white spaces per gap.
      ['match', plain(hit.match).maxLength, 20 * L.searchQuery],
      [
        'codes',
        output(
          'submit_form_draft',
          'properties',
          'fields',
          'items',
          'properties',
          'codes',
        ).maxItems,
        boundedCodes(Array.from({ length: 500 }, () => 'code')).length,
      ],
    ];
    const short = pairs
      .filter(([, mcp, server]) => typeof mcp !== 'number' || mcp < server)
      .map(([name, mcp, server]) => `${name}: MCP ${String(mcp)} < ${server}`);
    expect(short).toEqual([]);
    const query = plain(
      plain(tool('search_dossier_text').inputSchema.properties).query,
    );
    expect(query.maxLength).toBeLessThanOrEqual(L.searchQuery);
  });

  it('reads the longest native value the native validation allows', () => {
    const accepts = (value: Record<string, unknown>) => {
      try {
        applicationFacts(sampleFacts(value));
        return true;
      } catch {
        return false;
      }
    };
    const sites = (count: number, address: number, activity: number) =>
      Array.from({ length: count }, (_, index) => ({
        address: `${String(index).padStart(3, '0')} ${'A'.repeat(address - 4)}`,
        activity: 'B'.repeat(activity),
      }));
    const largest = (fits: (size: number) => boolean) => {
      let size = 4;
      while (size < 100_000 && fits(size + 1)) size += 1;
      return size;
    };
    const address = largest((size) => accepts({ sites: sites(1, size, 4) }));
    const activity = largest((size) => accepts({ sites: sites(1, 4, size) }));
    const count = largest((size) => accepts({ sites: sites(size, 4, 4) }));
    const facts = applicationFacts(
      sampleFacts({ sites: sites(count, address, activity) }),
    );
    const longest = nativeFieldValues({
      family: 'certification-application',
      value: facts,
    }).sites;
    const native = nonNull(
      plain(
        plain(
          plain(plain(tool('get_form_model').outputSchema).properties)
            .nativeValues,
        ).additionalProperties,
      ),
    ).schema;
    expect(longest?.length).toBe(20 * (500 + 3 + 500) + 19);
    expect(native.maxLength).toBeGreaterThanOrEqual(longest?.length ?? 0);
  });

  it('reads every format, bound and validation code PRISMA states for a field', () => {
    const field = nonNull(
      plain(
        plain(
          plain(plain(tool('get_form_model').outputSchema).properties).fields,
        ).items,
      ),
    ).schema;
    const property = (name: string) =>
      nonNull(plain(plain(field.properties)[name])).schema;
    const enumOf = (schema: Schema): unknown[] =>
      Array.isArray(schema.enum) ? schema.enum : [];
    const contracts = FORM_MODELS.flatMap((model) =>
      model.fields.map(fieldContract),
    );
    const formats = enumOf(property('format'));
    const checks = enumOf(plain(property('checks').items));
    const counts = ['maxDecimals', 'maxItems', 'itemMaxLength'] as const;
    expect(
      contracts.flatMap((contract) => [
        ...(formats.includes(contract.format) ? [] : [contract.format]),
        ...contract.checks.filter((code) => !checks.includes(code)),
        ...(contract.checks.length > Number(property('checks').maxItems)
          ? ['checks: too many']
          : []),
        ...counts.flatMap((name) => {
          const value = contract[name];
          const maximum = Number(property(name).maximum);
          return value !== null && value > maximum
            ? [`${name}: ${String(value)}`]
            : [];
        }),
      ]),
    ).toEqual([]);
  });
});
