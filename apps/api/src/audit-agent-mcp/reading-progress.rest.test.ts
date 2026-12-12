import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_OWNER,
  fictionalPdf,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from '../audit-assistance/audit-agent-coverage.test-support.js';
import { openLiveAgent, type LiveAgent } from './live-agent.test-support.js';

/**
 * PRISMA reads a piece at most twice, and its analysis may stop short of a
 * field. Through the prisma-audit-agent MCP server against the real API, an
 * agent sees how many readings each piece had and may still have, and whether
 * the analysis finished each field.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004701';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: reading attempts and analysis completeness through MCP',
  { timeout: 300_000 },
  () => {
    let world: CoverageWorld;
    let agent: LiveAgent;
    let selectionId = '';
    let pieceId = '';
    let beforeReading: Record<string, unknown> = {};
    const processed: Record<string, unknown>[] = [];

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_mcp_attempts',
        workspaceId: WORKSPACE_ID,
      });
      agent = await openLiveAgent({
        origin: world.origin,
        workspaceId: WORKSPACE_ID,
        companyId: world.fixture.companyId,
        subject: CERTIFICATION_OWNER,
      });
      const caseId = await world.fixture.caseWithApplication();
      await world.attachPdf({
        caseId,
        role: 'other',
        title: 'Fictional company sheet',
        bytes: await fictionalPdf([
          [
            'FICTIONAL COMPANY SHEET - no official value',
            'Legal name: Fictional Attempts SRL',
          ],
        ]),
      });
      const listed = rows((await agent.value('list_audit_dossiers', {})).items);
      selectionId = text(
        (
          await agent.value('select_audit_dossier', {
            caseId,
            orderReference: listed.find((entry) => entry.caseId === caseId)
              ?.orderReference,
            idempotencyKey: randomUUID(),
          })
        ).selectionId,
      );
      beforeReading = await agent.value('get_dossier_pieces', { selectionId });
      pieceId = text(
        rows(beforeReading.pieces).find(
          (piece) => piece.documentTitle === 'Fictional company sheet',
        )?.pieceId,
      );
      for (let step = 0; step < 20; step += 1) {
        const receipt = await agent.value('read_dossier_pieces', {
          selectionId,
          idempotencyKey: randomUUID(),
        });
        processed.push(...rows(receipt.processed));
        if (receipt.nextAction === 'reading_finished') break;
      }
    }, 300_000);

    afterAll(async () => {
      await agent?.close();
      await world?.close();
    });

    it('says how many readings each piece had and may still have', async () => {
      expect(
        rows(beforeReading.blockers).find(
          (blocker) => blocker.pieceId === pieceId,
        ),
      ).toEqual({
        pieceId,
        state: 'pending',
        reason: 'not_yet_read',
        attemptsUsed: 0,
        attemptsLeft: 2,
      });
      expect(processed.find((entry) => entry.pieceId === pieceId)).toEqual({
        pieceId,
        state: 'readable',
        reason: null,
        attemptsUsed: 1,
        attemptsLeft: 0,
      });
      const afterReading = await agent.value('get_dossier_pieces', {
        selectionId,
      });
      expect(
        rows(afterReading.pieces).find((piece) => piece.pieceId === pieceId),
      ).toMatchObject({ state: 'readable', attemptsUsed: 1, attemptsLeft: 0 });
    });

    it('says whether the analysis finished each field', async () => {
      const findings = await agent.value('get_dossier_findings', {
        selectionId,
        field: 'legalName',
      });
      expect(rows(findings.fields)).toEqual([
        expect.objectContaining({
          field: 'legalName',
          evidence: 'found',
          analysisComplete: true,
        }),
      ]);
    });
  },
);
