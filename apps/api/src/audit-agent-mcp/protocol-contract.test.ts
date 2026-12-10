import { text } from './wire.js';
import { describe, expect, it } from 'vitest';
import {
  bearerEnvironment,
  errorOf,
  json,
  plain,
  withBridge,
} from './bridge.test-support.js';

/**
 * The MCP wire contract against the server's own: an argument the API would
 * refuse is refused before any HTTP call, a value the API can produce is
 * read, and every refusal says what to do next.
 */

const selectionId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5';
const pieceId = 'aaaaaaaa-aaaa-5aaa-8aaa-aaaaaaaaaaa6';
const draftId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9';
const idempotencyKey = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const modelVersion = 'prisma-iso22000-2018-application/v2';

function draft(field: Record<string, unknown>) {
  return {
    selectionId,
    idempotencyKey,
    family: 'certification-application',
    modelVersion,
    caseRevision: 7,
    readingSnapshotHash: 'c'.repeat(64),
    fields: [field],
  };
}

const cited = {
  key: 'declaredLegalName',
  status: 'proposed',
  value: 'SRL Fictivă Exemplu',
  citations: [{ pieceId, locator: 'page:1', quote: 'SRL Fictivă Exemplu' }],
};

function citedWith(citation: Record<string, unknown>) {
  return {
    ...cited,
    citations: [{ ...cited.citations[0], ...citation }],
  };
}

function draftReply(codes: readonly string[]) {
  return {
    draftId,
    revision: 1,
    fields: [
      {
        key: 'declaredLegalName',
        status: 'proposed',
        outcome: 'rejected',
        codes,
      },
    ],
    nativePayloadPreview: {},
  };
}

const ruleCodes = (count: number) =>
  Array.from(
    { length: count },
    (_, index) =>
      `rule_violation:aaaaaaaa-aaaa-4aaa-8aaa-${String(index).padStart(12, '0')}/v1`,
  );

async function toolSchemas() {
  let tools: Record<string, unknown>[] = [];
  await withBridge(
    (response) => json(response, {}),
    async (client) => {
      tools = (await client.listTools()).tools.map((tool) => plain(tool));
    },
  );
  return new Map(tools.map((tool) => [String(tool.name), tool]));
}

/** The JSON Schema at a path of plain property names. */
function at(schema: unknown, ...path: string[]): Record<string, unknown> {
  let node: unknown = schema;
  for (const key of path) node = plain(node)[key];
  return plain(node);
}

describe('item 7: blank citation members and blank values', () => {
  it.each([
    [
      'a draft field key the API cannot store',
      { ...cited, key: 'declared-legal-name' },
    ],
    ['a blank quote', citedWith({ quote: ' ' })],
    ['a tab quote', citedWith({ quote: '\t' })],
    ['a blank locator', citedWith({ locator: '  ' })],
    ['a blank value', { ...cited, value: ' ' }],
    ['a blank rationale', { ...cited, rationale: '\n' }],
  ])('refuses %s before any HTTP call', async (_name, field) => {
    await withBridge(
      (response) => json(response, draftReply([])),
      async (client, requests) => {
        const result = await client.callTool({
          name: 'submit_form_draft',
          arguments: draft(field),
        });
        expect(errorOf(result)).toMatchObject({ error: 'invalid_arguments' });
        expect(requests).toHaveLength(0);
      },
    );
  });

  it('keeps a one-character quote, as the server does', async () => {
    await withBridge(
      (response) => json(response, draftReply([])),
      async (client, requests) => {
        const result = await client.callTool({
          name: 'submit_form_draft',
          arguments: draft(citedWith({ quote: '1' })),
        });
        expect(result.isError).not.toBe(true);
        expect(requests).toHaveLength(1);
      },
    );
  });
});

describe('item 8: stored validation codes', () => {
  it('advertises the forty codes a field stores', async () => {
    const tools = await toolSchemas();
    for (const [tool, path] of [
      ['submit_form_draft', ['properties', 'fields', 'items']],
      [
        'get_draft_reviews',
        ['properties', 'drafts', 'items', 'properties', 'fields', 'items'],
      ],
    ] as const) {
      const codes = at(
        tools.get(tool)?.outputSchema,
        ...path,
        'properties',
        'codes',
      );
      expect(codes.maxItems, tool).toBe(40);
    }
  });

  it('reads forty codes ending with the more_codes marker', async () => {
    const codes = [...ruleCodes(39), 'more_codes:12'];
    await withBridge(
      (response) => json(response, draftReply(codes)),
      async (client) => {
        const result = await client.callTool({
          name: 'submit_form_draft',
          arguments: draft(cited),
        });
        expect(result.isError).not.toBe(true);
        expect(plain(result.structuredContent)).toEqual(draftReply(codes));
      },
    );
  });

  it('refuses a reply with more codes than the server stores', async () => {
    await withBridge(
      (response) => json(response, draftReply(ruleCodes(41))),
      async (client) => {
        const result = await client.callTool({
          name: 'submit_form_draft',
          arguments: draft(cited),
        });
        expect(errorOf(result)).toMatchObject({ error: 'failed' });
      },
    );
  });
});

describe('item 9: lengths in the server unit (UTF-16 code units)', () => {
  // 2001 emoji are 2001 code points but 4002 UTF-16 code units.
  const astral = '😀'.repeat(2001);

  it.each([
    ['a quote', citedWith({ quote: astral })],
    ['a value', { ...cited, value: astral }],
  ])(
    'refuses %s the server would count as too long, before any HTTP call',
    async (_name, field) => {
      await withBridge(
        (response) => json(response, draftReply([])),
        async (client, requests) => {
          const result = await client.callTool({
            name: 'submit_form_draft',
            arguments: draft(field),
          });
          expect(errorOf(result)).toMatchObject({
            error: 'invalid_arguments',
          });
          expect(requests).toHaveLength(0);
        },
      );
    },
  );

  it('sends a quote of exactly the server limit', async () => {
    await withBridge(
      (response) => json(response, draftReply([])),
      async (client, requests) => {
        const result = await client.callTool({
          name: 'submit_form_draft',
          arguments: draft(citedWith({ quote: '😀'.repeat(2000) })),
        });
        expect(result.isError).not.toBe(true);
        expect(requests).toHaveLength(1);
      },
    );
  });
});

describe('item 10: identity, permission and size refusals', () => {
  it.each([
    [401, 'unauthenticated', 'PRISMA_AUDIT_AGENT_BEARER_TOKEN'],
    [403, 'forbidden', 'PRISMA_AUDIT_AGENT_COMPANY_ID'],
    [413, 'too_large', 'shorter'],
  ])(
    'maps upstream status %s to %s with what to do next',
    async (status, code, hint) => {
      await withBridge(
        (response) => json(response, { message: 'upstream detail' }, status),
        async (client) => {
          const error = errorOf(
            await client.callTool({
              name: 'submit_form_draft',
              arguments: draft(cited),
            }),
          );
          expect(error).toMatchObject({ error: code, retryable: false });
          expect(String(error.next)).toContain(hint);
          expect(JSON.stringify(error)).not.toContain('upstream detail');
        },
      );
    },
  );
});

describe('item 11: a write whose outcome is unknown', () => {
  const SAME_KEY = 'the same idempotencyKey';

  it('tells the agent to retry a dropped draft submission with the same key', async () => {
    await withBridge(
      (response) => response.socket?.destroy(),
      async (client) => {
        const error = errorOf(
          await client.callTool({
            name: 'submit_form_draft',
            arguments: draft(cited),
          }),
        );
        expect(error).toMatchObject({ error: 'failed', retryable: true });
        expect(String(error.next)).toContain(SAME_KEY);
      },
    );
  });

  it.each([
    [
      'a server failure',
      (response: Parameters<typeof json>[0]) =>
        json(response, { message: 'boom' }, 500),
    ],
    [
      'an unreadable reply',
      (response: Parameters<typeof json>[0]) =>
        json(response, { draftId: 'not-a-uuid' }),
    ],
  ])(
    'tells the agent to retry the same key after %s on a write',
    async (_name, reply) => {
      await withBridge(reply, async (client) => {
        const error = errorOf(
          await client.callTool({
            name: 'submit_form_draft',
            arguments: draft(cited),
          }),
        );
        expect(String(error.next)).toContain(SAME_KEY);
      });
    },
  );
});

describe('item 12: errors say whether to retry and what to do next', () => {
  it.each([
    [409, { code: 'stale_case' }, 'stale_case', false, 'get_form_model'],
    [409, { code: 'stale_model' }, 'stale_model', false, 'get_form_model'],
    [
      409,
      { code: 'stale_reading' },
      'stale_reading',
      false,
      'get_dossier_findings',
    ],
    [409, { code: 'not_draftable' }, 'not_draftable', false, 'draftable'],
    [
      409,
      { code: 'idempotency_conflict' },
      'idempotency_conflict',
      false,
      'new idempotencyKey',
    ],
    [404, {}, 'not_found_or_not_permitted', false, 'list_audit_dossiers'],
    [503, {}, 'unavailable', true, 'AUDIT_AGENT_ENABLED'],
    [
      400,
      { message: 'Invalid request.' },
      'invalid_request',
      false,
      'arguments',
    ],
  ])(
    'status %s %o answers %s, retryable %s, with a next step',
    async (status, body, code, retryable, hint) => {
      await withBridge(
        (response) => json(response, body, status),
        async (client) => {
          const error = errorOf(
            await client.callTool({
              name: 'submit_form_draft',
              arguments: draft(cited),
            }),
          );
          expect(error).toMatchObject({ error: code, retryable });
          expect(String(error.next)).toContain(hint);
        },
      );
    },
  );

  it('passes the invalid_draft code and its message through as detail', async () => {
    await withBridge(
      (response) =>
        json(
          response,
          {
            code: 'invalid_draft',
            message: 'Blank citation quote at fields[0].citations[1].quote.',
          },
          400,
        ),
      async (client) => {
        const error = errorOf(
          await client.callTool({
            name: 'submit_form_draft',
            arguments: draft(cited),
          }),
        );
        expect(error).toMatchObject({
          error: 'invalid_draft',
          retryable: false,
          detail: 'Blank citation quote at fields[0].citations[1].quote.',
        });
        expect(String(error.next)).toContain('new idempotencyKey');
      },
    );
  });

  it('names the failing argument with a JSON pointer', async () => {
    await withBridge(
      (response) => json(response, draftReply([])),
      async (client, requests) => {
        const error = errorOf(
          await client.callTool({
            name: 'submit_form_draft',
            arguments: draft(citedWith({ quote: 'x'.repeat(4001) })),
          }),
        );
        expect(error).toMatchObject({
          error: 'invalid_arguments',
          argument: '/fields/0/citations/0/quote',
          retryable: false,
        });
        expect(String(error.next)).toContain('/fields/0/citations/0/quote');
        expect(requests).toHaveLength(0);
      },
    );
  });

  it.each([
    ['an unknown argument', { selectionId, extra: true }, '/extra'],
    ['a missing argument', {}, '/selectionId'],
  ])('points at %s', async (_name, args, pointer) => {
    await withBridge(
      (response) => json(response, {}),
      async (client) => {
        const error = errorOf(
          await client.callTool({
            name: 'get_dossier_pieces',
            arguments: args,
          }),
        );
        expect(error).toMatchObject({
          error: 'invalid_arguments',
          argument: pointer,
        });
      },
    );
  });
});

describe('item 12b: findings name engine fields and filter by form family', () => {
  it('lists the engine fields a findings call can name, and forwards a family filter', async () => {
    const tools = await toolSchemas();
    const field = at(
      tools.get('get_dossier_findings')?.inputSchema,
      'properties',
      'field',
    );
    expect(field.enum).toEqual(
      expect.arrayContaining(['legalName', 'address', 'scope', 'auditDate']),
    );
    await withBridge(
      (response) =>
        json(response, {
          readingSnapshotHash: 'c'.repeat(64),
          dossierState: 'complete',
          absenceEstablished: true,
          untrusted: true,
          fields: [],
          truncated: false,
          nextCursor: null,
        }),
      async (client, requests) => {
        const result = await client.callTool({
          name: 'get_dossier_findings',
          arguments: { selectionId, family: 'stage-1-plan' },
        });
        expect(result.isError).not.toBe(true);
        expect(
          Object.fromEntries(
            new URL(requests[0]?.url ?? '', 'http://bridge.test').searchParams,
          ),
        ).toEqual({ family: 'stage-1-plan' });
      },
    );
  });
});

describe('item 13: write keys and a flat draft field schema', () => {
  it('declares every idempotencyKey as a described UUID', async () => {
    const tools = await toolSchemas();
    for (const name of [
      'select_audit_dossier',
      'read_dossier_pieces',
      'submit_form_draft',
    ]) {
      const key = at(
        tools.get(name)?.inputSchema,
        'properties',
        'idempotencyKey',
      );
      expect(key.format, name).toBe('uuid');
      expect(String(key.description), name).toContain('same');
    }
  });

  it('asks for citations of originals in the draft tool description', async () => {
    const tools = await toolSchemas();
    const description = String(tools.get('submit_form_draft')?.description);
    expect(description).toContain('original');
    expect(description).toContain('technical cop');
    expect(description).toContain('generated');
  });

  it('describes a draft field as one object, without oneOf', async () => {
    const tools = await toolSchemas();
    const item = at(
      tools.get('submit_form_draft')?.inputSchema,
      'properties',
      'fields',
      'items',
    );
    expect(JSON.stringify(item)).not.toContain('oneOf');
    expect(item.type).toBe('object');
    expect(Object.keys(plain(item.properties)).sort()).toEqual([
      'citations',
      'key',
      'rationale',
      'status',
      'value',
    ]);
  });
});

describe('item 16: the declared client label', () => {
  const withoutClientLabel = (origin: string) =>
    Object.fromEntries(
      Object.entries(bearerEnvironment(origin)).filter(
        ([name]) => name !== 'PRISMA_AUDIT_AGENT_CLIENT_LABEL',
      ),
    );
  const listed = { items: [], truncated: false, nextCursor: null };

  it.each([
    ['fictional-agent-client', 'fictional-agent-client/1'],
    ['Fictional Agent (beta)', 'Fictional-Agent--beta-/1'],
  ])(
    'declares the MCP client %s as %s when no label is configured',
    async (clientName, label) => {
      await withBridge(
        (response) => json(response, listed),
        async (client, requests) => {
          await client.callTool({ name: 'list_audit_dossiers', arguments: {} });
          expect(requests[0]?.headers['x-agent-client']).toBe(label);
        },
        { environment: withoutClientLabel, clientName },
      );
    },
  );

  it('keeps the configured label over the MCP client name', async () => {
    await withBridge(
      (response) => json(response, listed),
      async (client, requests) => {
        await client.callTool({ name: 'list_audit_dossiers', arguments: {} });
        expect(requests[0]?.headers['x-agent-client']).toBe(
          'contract-client/1',
        );
      },
      { clientName: 'fictional-agent-client' },
    );
  });
});

describe('item 20: every active guidance rule', () => {
  /** A form model whose family has this many active guidance rules. */
  const formModel = (rules: number) => ({
    family: 'certification-application',
    modelVersion,
    draftable: true,
    notDraftableReason: null,
    certificationBodyLayout: 'unqualified',
    caseRevision: 7,
    readingSnapshotHash: 'c'.repeat(64),
    ruleSetFingerprint: 'd'.repeat(64),
    fields: [
      {
        key: 'legalName',
        type: 'text',
        maxLength: 200,
        evidence: 'cited',
        enumValues: null,
        engineField: 'legalName',
        format: 'single_line_text',
        minLength: 1,
        minimum: null,
        maximum: null,
        maxDecimals: null,
        zeroAllowed: null,
        maxItems: null,
        itemMaxLength: null,
        checks: [
          'invalid_value',
          'missing_citation',
          'citation_not_found',
          'quote_mismatch',
          'value_not_in_citation',
          'generated_source',
          'technical_copy_evidence',
          'value_spelling_differs',
          'contradiction',
          'comparison_incomplete',
          'possible_omission',
          'regression',
          'rule_violation',
          'rule_flag',
        ],
      },
    ],
    nativeValues: { legalName: null },
    nativeStep: { state: 'recorded', validationAct: 'no_validation_act' },
    guidance: Array.from({ length: rules }, (_, index) => ({
      ruleId: `aaaaaaaa-aaaa-4aaa-8aaa-${String(index).padStart(12, '0')}`,
      version: 1,
      fieldKey: 'legalName',
      preferPieceCategories: ['case:questionnaire'],
      instruction: null,
    })),
  });

  it('reads every active guidance rule PRISMA returns, past two hundred', async () => {
    await withBridge(
      (response) => json(response, formModel(201)),
      async (client) => {
        const result = await client.callTool({
          name: 'get_form_model',
          arguments: { selectionId, family: 'certification-application' },
        });
        expect(
          result.isError,
          JSON.stringify(result.structuredContent),
        ).not.toBe(true);
        expect(plain(result.structuredContent).guidance).toHaveLength(201);
      },
    );
  });

  it('returns a null fingerprint when the member lacks family authority', async () => {
    await withBridge(
      (response) =>
        json(response, {
          ...formModel(0),
          draftable: false,
          notDraftableReason: 'no_family_authority',
          ruleSetFingerprint: null,
        }),
      async (client) => {
        const result = await client.callTool({
          name: 'get_form_model',
          arguments: { selectionId, family: 'certification-application' },
        });
        expect(result.isError).not.toBe(true);
        expect(result.structuredContent).toMatchObject({
          draftable: false,
          notDraftableReason: 'no_family_authority',
          ruleSetFingerprint: null,
          guidance: [],
        });
      },
    );
  });
});

it('confines preparation brief quotations to eligible evidence and 240 Unicode code points', async () => {
  const shape = (await toolSchemas()).get('get_audit_preparation_brief');
  const draft = at(
    shape,
    'outputSchema',
    'properties',
    'families',
    'items',
    'properties',
    'draft',
  );
  const [present] = Array.isArray(draft.anyOf) ? draft.anyOf : [];
  const citation = at(
    present,
    'properties',
    'fields',
    'items',
    'properties',
    'citations',
    'items',
  );
  expect(at(citation, 'properties', 'provenance').enum).toEqual([
    'as_uploaded',
    'declared_original',
    'declared_technical_copy',
  ]);
  expect(at(citation, 'properties', 'quote').maxLength).toBe(240);
  expect(
    text({ maxLength: 240, codePoints: true }).read('😀'.repeat(240)),
  ).toBe('😀'.repeat(240));
  expect(() =>
    text({ maxLength: 240, codePoints: true }).read('a'.repeat(241)),
  ).toThrow();
});
