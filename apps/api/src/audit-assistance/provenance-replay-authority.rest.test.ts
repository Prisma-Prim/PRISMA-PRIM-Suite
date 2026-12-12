import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_OWNER,
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * A stored provenance receipt is returned only to a member who could still
 * declare it (agent audit assistance PRD §6.1): once the piece is hidden from
 * the member, replaying the declaration's key gets the refusal a fresh
 * declaration gets, and once the piece is visible again the same key replays
 * the same receipt without writing anything new. Fictional data only.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004601';
const DECLARER = 'audit-provenance-declarer';
const SOURCE_ACCESS = '/company-received-audit-source-access-assignments';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: provenance receipt replay under live piece visibility',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let piece = '';
    const key = `provenance-${randomUUID()}`;
    const body = { kind: 'declared_original' };
    let receipt: Record<string, unknown> = {};

    function declare(declarationKey: string) {
      return world.human(`/cases/${caseId}/pieces/${piece}/provenance`, {
        subject: DECLARER,
        method: 'POST',
        body,
        key: declarationKey,
      });
    }

    async function declarations(): Promise<number> {
      const result = await world.fixture.databasePool.query<{ total: number }>(
        'SELECT count(*)::int AS total FROM audit_piece_provenance_declarations',
      );
      return result.rows[0]?.total ?? -1;
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_prov_replay',
        workspaceId: WORKSPACE_ID,
        additionalSubjects: [DECLARER],
      });
      for (const path of [
        '/company-context-assignments',
        '/company-director-client-assignments',
        '/company-project-assignments',
        '/company-certification-reader-assignments',
        '/company-document-registrar-assignments',
        '/company-document-content-reader-assignments',
        '/company-document-content-uploader-assignments',
        SOURCE_ACCESS,
      ])
        await world.fixture.grant(DECLARER, path);
      caseId = await world.fixture.caseWithApplication();
      await world.attachPdf({
        caseId,
        role: 'evidence',
        title: 'Fictional received register',
        bytes: await fictionalPdf([
          [
            'FICTIONAL REGISTER - no official value',
            'Legal name: Lactis Demo SRL',
          ],
        ]),
      });
      const selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      piece = text(rows((await world.pieces(selectionId)).pieces)[0]?.pieceId);
      receipt = await json(await declare(key), 201);
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('refuses the replay once the piece is hidden, as a fresh declaration is refused', async () => {
      const revoked = await world.fixture.call(
        CERTIFICATION_OWNER,
        `${SOURCE_ACCESS}/${world.fixture.membership(DECLARER)}/${world.fixture.companyId}`,
        { method: 'DELETE', company: null },
      );
      expect(revoked.status).toBe(200);
      const before = await declarations();
      const fresh = await declare(`provenance-${randomUUID()}`);
      const replay = await declare(key);
      expect({ fresh: fresh.status, replay: replay.status }).toEqual({
        fresh: 404,
        replay: 404,
      });
      expect(await replay.json()).toEqual(await fresh.json());
      expect(await declarations()).toBe(before);
    });

    it('replays the same receipt once the piece is visible again, writing nothing', async () => {
      await world.fixture.grant(DECLARER, SOURCE_ACCESS);
      const before = await declarations();
      expect(await json(await declare(key), 201)).toEqual(receipt);
      expect(await declarations()).toBe(before);
    });
  },
);
