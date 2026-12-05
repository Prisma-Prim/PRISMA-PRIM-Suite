import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from '../audit-assistance/audit-agent-coverage.test-support.js';
import {
  AUDIT_AGENT_TOOLS,
  RECORDED_ANSWER_SCHEMA,
  type AuditAgentRestCall,
} from './protocol.js';

/**
 * The MCP server rebuilds each tool result from the fields its output schema
 * declares and drops every other one: a field the API adds and the MCP
 * server does not declare never reaches the agent, without any error. Each
 * agent route is called here with the very request its MCP tool makes, on a
 * dossier where blocking pieces, findings, drafts and a human correction
 * exist, and every member of each actual reply must be one the tool reads.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004801';
const PASSAGE = 'Numar total de angajati: 1 250 persoane.';
const FAMILY = 'certification-application';

type Json = Record<string, unknown>;

function plain(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

/** JSON pointers of the reply members no branch of the schema declares. */
function unread(schema: unknown, value: unknown, path: string): string[] {
  const node = plain(schema);
  const branches = Array.isArray(node.anyOf)
    ? node.anyOf
    : Array.isArray(node.oneOf)
      ? node.oneOf
      : null;
  if (branches) {
    if (value === null) return [];
    const results = branches
      .filter((branch) => plain(branch).type !== 'null')
      .map((branch) => unread(branch, value, path));
    const [first = [], ...others] = results;
    return first.filter((member) =>
      others.every((result) => result.includes(member)),
    );
  }
  if (Array.isArray(value))
    return value.flatMap((entry, index) =>
      unread(node.items, entry, `${path}/${String(index)}`),
    );
  if (value === null || typeof value !== 'object') return [];
  const properties = plain(node.properties);
  const dictionary = node.additionalProperties;
  return Object.entries(value).flatMap(([key, member]) => {
    if (key in properties)
      return unread(properties[key], member, `${path}/${key}`);
    if (dictionary && typeof dictionary === 'object')
      return unread(dictionary, member, `${path}/${key}`);
    return [`${path}/${key}`];
  });
}

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: the MCP server reads every field the API sends',
  { timeout: 300_000 },
  () => {
    let world: CoverageWorld;
    const replies: { tool: string; schema: unknown; reply: Json }[] = [];

    /** Sends one agent channel call as the MCP server sends it. */
    async function send(rest: AuditAgentRestCall, status: number) {
      const path = rest.path.replace(/^\/api\/audit-agent/u, '');
      const response =
        rest.method === 'GET'
          ? await world.agent(
              rest.query.length > 0
                ? `${path}?${new URLSearchParams(rest.query.map(([key, value]) => [key, value])).toString()}`
                : path,
            )
          : await world.agent(path, {
              method: 'POST',
              key: rest.idempotencyKey,
              body: rest.body,
            });
      return json(response, status);
    }

    function toolNamed(name: string) {
      const tool = AUDIT_AGENT_TOOLS.find(
        (entry) => entry.definition.name === name,
      );
      if (!tool) throw new Error(`No tool ${name}.`);
      return tool;
    }

    /** Calls the route an MCP tool calls, with the request the tool makes. */
    async function call(name: string, args: Json, status = 200) {
      const tool = toolNamed(name);
      if (tool.kind !== 'rest') throw new Error(`${name} is not one call.`);
      const reply = await send(tool.prepare(args).rest, status);
      replies.push({ tool: name, schema: tool.definition.outputSchema, reply });
      return reply;
    }

    /** Answers a rule question with the two calls answer_rule_question makes. */
    async function answer(args: Json) {
      const tool = toolNamed('answer_rule_question');
      if (tool.kind !== 'rule_answer') throw new Error('No answer tool.');
      const prepared = tool.prepare(args);
      const question = prepared.readQuestion(
        await send(prepared.question, 200),
      );
      if (question === null) throw new Error('No pending question.');
      const reply = await send(
        prepared.record(question, prepared.relayedAnswer ?? 'never', 'relayed'),
        201,
      );
      replies.push({
        tool: 'answer_rule_question',
        schema: RECORDED_ANSWER_SCHEMA,
        reply,
      });
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_mcp_reply_fields',
        workspaceId: WORKSPACE_ID,
      });
      const caseId = await world.fixture.approvedTeamCase();
      await world.attachPdf({
        caseId,
        role: 'plan',
        title: 'Fictional questionnaire',
        bytes: await fictionalPdf([
          ['FICTIONAL QUESTIONNAIRE - no official value', PASSAGE],
        ]),
      });

      const listed = rows((await call('list_audit_dossiers', {})).items);
      const selectionId = text(
        (
          await call(
            'select_audit_dossier',
            {
              caseId,
              orderReference: listed.find((entry) => entry.caseId === caseId)
                ?.orderReference,
              idempotencyKey: randomUUID(),
            },
            201,
          )
        ).selectionId,
      );
      // Before reading, every piece blocks.
      await call('get_dossier_pieces', { selectionId });
      for (let step = 0; step < 20; step += 1) {
        const receipt = await call('read_dossier_pieces', {
          selectionId,
          idempotencyKey: randomUUID(),
        });
        if (receipt.nextAction === 'reading_finished') break;
      }
      const pieceId = text(
        rows((await call('get_dossier_pieces', { selectionId })).pieces).find(
          (piece) => piece.documentTitle === 'Fictional questionnaire',
        )?.pieceId,
      );
      await call('get_dossier_findings', { selectionId });
      await call('get_dossier_findings', { selectionId, family: FAMILY });
      await call('search_dossier_text', {
        selectionId,
        query: 'total de angajati',
      });
      await call('list_piece_passages', { selectionId, pieceId });
      await call('read_dossier_passage', {
        selectionId,
        pieceId,
        locator: 'page:1',
      });
      const model = await call('get_form_model', {
        selectionId,
        family: FAMILY,
      });
      const draftId = text(
        (
          await call(
            'submit_form_draft',
            {
              selectionId,
              family: FAMILY,
              modelVersion: model.modelVersion,
              caseRevision: model.caseRevision,
              readingSnapshotHash: model.readingSnapshotHash,
              idempotencyKey: randomUUID(),
              fields: [
                {
                  key: 'totalHeadcount',
                  status: 'proposed',
                  value: '1250',
                  citations: [{ pieceId, locator: 'page:1', quote: PASSAGE }],
                },
                { key: 'effectiveFte', status: 'to_complete' },
              ],
            },
            201,
          )
        ).draftId,
      );
      // A person accepts one field and corrects the other.
      for (const body of [
        {
          expectedRevision: 1,
          fieldKey: 'totalHeadcount',
          decision: 'accept',
        },
        {
          expectedRevision: 2,
          fieldKey: 'effectiveFte',
          decision: 'correct',
          replacementValue: '38,5',
          reasonCode: 'omission',
        },
      ])
        await json(
          await world.human(`/drafts/${draftId}/reviews`, {
            method: 'POST',
            body: { scope: 'case_exception', ...body },
          }),
          201,
        );
      await call('get_draft_reviews', { selectionId });
      // The correction makes PRISMA suggest a rule, asked of the member.
      const [question] = rows(
        (await call('list_rule_questions', { language: 'fr' })).questions,
      );
      const ruleIds: unknown = question?.ruleIds;
      const ruleId = text(Array.isArray(ruleIds) ? ruleIds[0] : undefined);
      await answer({
        ruleId,
        idempotencyKey: randomUUID(),
        language: 'fr',
        relayedAnswer: 'not_now',
      });
    }, 300_000);

    afterAll(async () => {
      await world?.close();
    });

    it.each(AUDIT_AGENT_TOOLS.map((tool) => tool.definition.name))(
      'reads every field of the %s reply',
      (name) => {
        const answered = replies.filter((entry) => entry.tool === name);
        expect(answered.length, name).toBeGreaterThan(0);
        expect(
          answered.flatMap(({ schema, reply }) => unread(schema, reply, '')),
        ).toEqual([]);
      },
    );

    it('saw the fields that only some replies carry', () => {
      const listedDrafts = replies.filter(
        (entry) => entry.tool === 'get_draft_reviews',
      );
      const reviewed = rows(rows(listedDrafts[0]?.reply.drafts)[0]?.fields);
      expect(
        reviewed.find((field) => field.key === 'effectiveFte')?.review,
      ).toMatchObject({ decision: 'correct', replacementValue: '38.5' });
      const blocked = replies.find(
        (entry) =>
          entry.tool === 'get_dossier_pieces' &&
          rows(entry.reply.blockers).length > 0,
      );
      expect(blocked, 'a listing with blocking pieces').toBeDefined();
    });
  },
);
