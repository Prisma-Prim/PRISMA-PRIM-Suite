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

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004601';
const READER = 'audit-reading-replay-reader';
const CASE_GRANT = '/company-certification-reader-assignments';
const RECEIVED_SOURCE_GRANT =
  '/company-received-audit-source-access-assignments';
const PROJECT_SOURCE = 'Fictional questionnaire';
const RECEIVED_SOURCE = 'Fictional received register';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: reading replay under live visibility',
  { timeout: 240_000 },
  () => {
    let world: CoverageWorld;
    let selectionId: string;
    let projectPieceId: string;
    let receivedPieceId: string;
    let original: Record<string, unknown>;
    const key = randomUUID();

    function step(stepKey: string) {
      return world.agent(`/selections/${selectionId}/reading-steps`, {
        subject: READER,
        method: 'POST',
        body: { maxPieces: 2 },
        key: stepKey,
      });
    }

    async function pieces() {
      return json(
        await world.agent(`/selections/${selectionId}/pieces`, {
          subject: READER,
        }),
        200,
      );
    }

    async function revoke(path: string) {
      const { fixture } = world;
      const response = await fixture.call(
        CERTIFICATION_OWNER,
        `${path}/${fixture.membership(READER)}/${fixture.companyId}`,
        { method: 'DELETE', company: null },
      );
      expect(response.status).toBe(200);
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'reading_replay_visibility',
        workspaceId: WORKSPACE_ID,
        additionalSubjects: [READER],
      });
      await world.fixture.grant(
        CERTIFICATION_OWNER,
        '/company-document-project-organizer-assignments',
      );
      for (const path of [
        '/company-context-assignments',
        '/company-director-client-assignments',
        '/company-project-assignments',
        CASE_GRANT,
        '/company-document-registrar-assignments',
        '/company-document-content-reader-assignments',
        '/company-document-content-uploader-assignments',
        RECEIVED_SOURCE_GRANT,
      ])
        await world.fixture.grant(READER, path);

      const { clientId, entityId, projectId } = await world.clientProject({
        name: 'Fictional Replay Dairy',
      });
      const caseId = await world.openCase({ projectId, entityId, facts: null });
      await world.projectSource({
        projectId,
        clientId,
        title: PROJECT_SOURCE,
        bytes: await fictionalPdf([['FICTIONAL QUESTIONNAIRE']]),
      });
      await world.attachPdf({
        caseId,
        role: 'evidence',
        title: RECEIVED_SOURCE,
        clientId,
        bytes: await fictionalPdf([['FICTIONAL RECEIVED REGISTER']]),
      });
      selectionId = await world.select(caseId, { subject: READER });
      const initialPieces = rows((await pieces()).pieces);
      expect(initialPieces).toHaveLength(2);
      projectPieceId = text(
        initialPieces.find((piece) => piece.documentTitle === PROJECT_SOURCE)
          ?.pieceId,
      );
      receivedPieceId = text(
        initialPieces.find((piece) => piece.documentTitle === RECEIVED_SOURCE)
          ?.pieceId,
      );
      original = await json(await step(key), 200);
      expect(
        rows(original.processed)
          .map((piece) => text(piece.pieceId))
          .sort(),
      ).toEqual([projectPieceId, receivedPieceId].sort());
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('replays only visible pieces and current dossier progress after a source grant is revoked', async () => {
      await revoke(RECEIVED_SOURCE_GRANT);
      try {
        const listing = await pieces();
        expect(rows(listing.pieces).map((piece) => piece.pieceId)).toEqual([
          projectPieceId,
        ]);
        const replay = await json(await step(key), 200);
        const fresh = await json(await step(randomUUID()), 200);
        expect(replay).toEqual({
          ...original,
          processed: rows(original.processed).filter(
            (piece) => piece.pieceId === projectPieceId,
          ),
          counts: listing.counts,
          dossierState: listing.dossierState,
          remaining: fresh.remaining,
          nextAction: fresh.nextAction,
        });
      } finally {
        await world.fixture.grant(READER, RECEIVED_SOURCE_GRANT);
      }
      expect(await json(await step(key), 200)).toEqual(original);
    });

    it('answers a replay like a fresh step after the Case read grant is revoked', async () => {
      await revoke(CASE_GRANT);
      try {
        const fresh = await json(await step(randomUUID()), 404);
        expect(await json(await step(key), 404)).toEqual(fresh);
      } finally {
        await world.fixture.grant(READER, CASE_GRANT);
      }
    });
  },
);
