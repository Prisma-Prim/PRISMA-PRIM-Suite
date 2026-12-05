import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * The agent guidance PRISMA derives from a recurring correction carries an
 * English instruction for the agent model. The human channel also states the
 * facts it was generated from (the template, the field and the piece
 * categories), so Clarity renders it in the member's language; a member's own
 * instruction is shown as written. Fictional data only.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004201';
const FAMILY = 'certification-application';
const GENERATED_WORDING =
  'Take Legal name from Case attachment: Application questionnaire; a recurring correction showed other sources were wrong.';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: structured facts of generated guidance',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let reviewId = '';

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_guidance_facts',
        workspaceId: WORKSPACE_ID,
      });
      const caseId = await world.fixture.caseWithApplication();
      await world.attachPdf({
        caseId,
        role: 'questionnaire',
        title: 'Fictional application form',
        bytes: await fictionalPdf([
          [
            'FICTIONAL APPLICATION - no official value',
            'Legal name: Lactis Demo SRL',
          ],
        ]),
      });
      await world.attachPdf({
        caseId,
        role: 'evidence',
        title: 'Fictional invoice',
        bytes: await fictionalPdf([
          ['FICTIONAL INVOICE', 'Legal name: Lactis Trading SRL'],
        ]),
      });
      const selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      const evidence = text(
        rows((await world.pieces(selectionId)).pieces).find(
          (entry) => entry.category === 'case:evidence',
        )?.pieceId,
      );
      const { draftId } = await world.drafted(
        await world.submit({
          selectionId,
          family: FAMILY,
          fields: [
            {
              key: 'declaredLegalName',
              status: 'proposed',
              value: 'Lactis Trading SRL',
              citations: [
                {
                  pieceId: evidence,
                  locator: 'page:1',
                  quote: 'Legal name: Lactis Trading SRL',
                },
              ],
            },
          ],
        }),
      );
      reviewId = text(
        (
          await json(
            await world.human(`/drafts/${draftId}/reviews`, {
              method: 'POST',
              body: {
                expectedRevision: 1,
                fieldKey: 'declaredLegalName',
                decision: 'correct',
                replacementValue: 'Lactis Demo SRL',
                reasonCode: 'wrong_source',
                scope: 'recurring',
              },
            }),
            201,
          )
        ).reviewId,
      );
      await json(
        await world.human('/improvement/rules', {
          method: 'POST',
          body: {
            kind: 'agent_guidance',
            family: FAMILY,
            fieldKey: 'declaredLegalName',
            parameters: { preferPieceCategories: ['case:questionnaire'] },
            instruction: 'Fictional member guidance: read the signed form.',
            sourceReviewIds: [reviewId],
          },
        }),
        201,
      );
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('states the facts of a generated instruction and none for a member’s own', async () => {
      const guidance = rows(
        (await json(await world.human('/improvement/rules'), 200)).rules,
      ).filter((rule) => rule.kind === 'agent_guidance');
      expect(guidance).toHaveLength(2);
      const generated = guidance.find(
        (rule) =>
          rule.instruction !==
          'Fictional member guidance: read the signed form.',
      );
      expect(generated).toMatchObject({
        kind: 'agent_guidance',
        fieldKey: 'declaredLegalName',
        parameters: { preferPieceCategories: ['case:questionnaire'] },
        // The English text handed to agents stays as generated.
        instruction:
          'Take Legal name from Case attachment: Application questionnaire; a recurring correction showed other sources were wrong.',
        generatedInstruction: {
          template: 'take_field_from_category',
          fieldKey: 'declaredLegalName',
          categories: ['case:questionnaire'],
        },
      });
      expect(
        guidance.find(
          (rule) =>
            rule.instruction ===
            'Fictional member guidance: read the signed form.',
        ),
      ).toMatchObject({ generatedInstruction: null });
    });

    it('states no generated instruction for the other kinds', async () => {
      const others = rows(
        (await json(await world.human('/improvement/rules'), 200)).rules,
      ).filter((rule) => rule.kind !== 'agent_guidance');
      expect(others.length).toBeGreaterThan(0);
      for (const rule of others)
        expect(rule).toMatchObject({ generatedInstruction: null });
    });

    it('keeps a member’s own instruction as written, even in the generated wording', async () => {
      const proposed = await json(
        await world.human('/improvement/rules', {
          method: 'POST',
          body: {
            kind: 'agent_guidance',
            family: FAMILY,
            fieldKey: 'declaredLegalName',
            parameters: { preferPieceCategories: ['case:questionnaire'] },
            instruction: GENERATED_WORDING,
            sourceReviewIds: [reviewId],
          },
        }),
        201,
      );
      const guidance = rows(
        (await json(await world.human('/improvement/rules'), 200)).rules,
      ).filter((rule) => rule.instruction === GENERATED_WORDING);
      expect(guidance).toHaveLength(2);
      // Authorship comes from how the rule was made, never from its words.
      expect(
        guidance.find((rule) => rule.ruleId === proposed.ruleId),
      ).toMatchObject({ generatedInstruction: null });
      expect(
        guidance.find((rule) => rule.ruleId !== proposed.ruleId),
      ).toMatchObject({
        generatedInstruction: {
          template: 'take_field_from_category',
          fieldKey: 'declaredLegalName',
          categories: ['case:questionnaire'],
        },
      });
    });

    it('stores an instruction only as agents read it: trimmed, at most 600 characters', async () => {
      const pool = world.fixture.databasePool;
      const { rows: sources } = await pool.query<{ id: string }>(
        `SELECT id FROM audit_improvement_rules
          WHERE workspace_id = $1 AND instruction = $2`,
        [WORKSPACE_ID, 'Fictional member guidance: read the signed form.'],
      );
      const [source] = sources;
      if (!source) throw new Error('No member guidance.');
      // A copy of the member's rule with another instruction, never kept.
      async function store(instruction: string): Promise<string> {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await client.query(
            `INSERT INTO audit_improvement_rules
             SELECT (jsonb_populate_record(NULL::audit_improvement_rules,
               to_jsonb(rule) || jsonb_build_object(
                 'id', gen_random_uuid(), 'lineage_id', gen_random_uuid(),
                 'version', 1, 'instruction', $2::text))).*
               FROM audit_improvement_rules rule WHERE rule.id = $1`,
            [source.id, instruction],
          );
          return 'stored';
        } catch (error) {
          return error instanceof Error &&
            'constraint' in error &&
            typeof error.constraint === 'string'
            ? error.constraint
            : String(error);
        } finally {
          await client.query('ROLLBACK');
          client.release();
        }
      }
      const longest = 'a'.repeat(600);
      expect(await store(longest)).toBe('stored');
      // The MCP server reads at most 600 characters as stored.
      for (const instruction of [` ${longest}`, `${longest} `, `${longest}a`])
        expect(await store(instruction), JSON.stringify(instruction)).toBe(
          'audit_improvement_rules_shape_check',
        );
    });
  },
);
