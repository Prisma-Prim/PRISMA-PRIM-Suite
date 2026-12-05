import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOCUMENT_TEXT_PARSER_VERSION } from '../document-text-extraction/index.js';
import {
  CERTIFICATION_OWNER,
  fictionalPdf,
  openCoverageWorld,
  record,
  rows,
  text,
  viewField,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';
import { ScriptedReadingRuntime } from './scripted-reading-runtime.test-support.js';

/**
 * A piece keeps one identity across parser versions (agent audit assistance
 * contract, piece identity): a new parser version reads the piece again, but
 * the draft citations already made of it stay resolvable in human review.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004201';
const PASSAGE = 'Legal name: Lactis Demo SRL';
const UPGRADED_PARSER = `${DOCUMENT_TEXT_PARSER_VERSION}-upgrade-test`;

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: a piece identity across a parser upgrade',
  { timeout: 240_000 },
  () => {
    let world: CoverageWorld;
    const runtime = new ScriptedReadingRuntime();
    let caseId = '';
    let selectionId = '';
    let projectId = '';
    let bytes = new Uint8Array();

    async function listed() {
      return rows((await world.pieces(selectionId)).pieces);
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_piece_identity',
        workspaceId: WORKSPACE_ID,
        readingRuntime: runtime,
      });
      // Project sources are filed by a document project organizer.
      await world.fixture.grant(
        CERTIFICATION_OWNER,
        '/company-document-project-organizer-assignments',
      );
      const created = await world.clientProject({
        name: 'Fictional Upgraded Dairy',
      });
      projectId = created.projectId;
      caseId = await world.openCase({
        projectId,
        entityId: created.entityId,
        facts: null,
      });
      bytes = await fictionalPdf([
        ['FICTIONAL QUESTIONNAIRE - no official value', PASSAGE],
      ]);
      await world.projectSource({
        projectId,
        clientId: created.clientId,
        title: 'Fictional questionnaire',
        bytes,
      });
      selectionId = await world.select(caseId);
      await world.readAll(selectionId);
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('keeps a cited piece resolvable in review after a parser upgrade, and reads it again', async () => {
      const [before] = await listed();
      const pieceId = text(before?.pieceId);
      expect(before).toMatchObject({ state: 'readable' });
      const { draftId, fields } = await world.drafted(
        await world.submit({
          selectionId,
          family: 'certification-application',
          fields: [
            {
              key: 'declaredLegalName',
              status: 'proposed',
              value: 'Lactis Demo SRL',
              citations: [{ pieceId, locator: 'page:1', quote: PASSAGE }],
            },
          ],
        }),
      );
      expect(fields.declaredLegalName?.outcome).not.toBe('rejected');
      const cited = async () =>
        rows(
          viewField(await world.draftView(caseId, draftId), 'declaredLegalName')
            .citations,
        );
      expect(await cited()).toEqual([
        expect.objectContaining({
          pieceId,
          // The passage is the cited page's text.
          passage: expect.objectContaining({
            text: expect.stringContaining(PASSAGE),
          }),
        }),
      ]);

      runtime.useParserVersion(UPGRADED_PARSER);
      // Same piece, to be read again by the new parser.
      expect(await listed()).toEqual([
        expect.objectContaining({ pieceId, state: 'pending' }),
      ]);
      expect(await cited()).toEqual([
        expect.objectContaining({ pieceId, passage: null }),
      ]);

      const extractions = runtime.extractions(bytes);
      const steps = await world.readAll(selectionId);
      expect(steps.flatMap((step) => rows(step.processed))).toEqual([
        expect.objectContaining({ pieceId, state: 'readable' }),
      ]);
      expect(runtime.extractions(bytes)).toBe(extractions + 1);
      expect(await cited()).toEqual([
        expect.objectContaining({
          pieceId,
          passage: expect.objectContaining({
            text: expect.stringContaining(PASSAGE),
          }),
        }),
      ]);
      // Each parser version keeps its own reading.
      const readings = await world.fixture.databasePool.query<{
        parser: string;
      }>(
        'SELECT parser_version AS parser FROM audit_piece_readings WHERE project_id = $1 ORDER BY parser_version',
        [projectId],
      );
      expect(readings.rows.map((row) => row.parser)).toEqual([
        DOCUMENT_TEXT_PARSER_VERSION,
        UPGRADED_PARSER,
      ]);
      expect(record((await world.pieces(selectionId)).counts)).toMatchObject({
        readable: 1,
        pending: 0,
      });
    });
  },
);
