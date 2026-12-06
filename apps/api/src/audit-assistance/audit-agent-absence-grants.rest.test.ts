import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_OWNER,
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * Absence is established only from a dossier the reader sees whole (agent
 * audit assistance PRD §6): a member whose grants hide a document family of
 * the dossier never gets `absenceEstablished`, whether or not such a piece
 * exists, so the answer reveals nothing about pieces the member cannot see.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004501';
/** Reads the Case and its Project sources, not its received audit sources. */
const NARROW_READER = 'audit-agent-narrow-reader';
const FULL_FAMILY_GRANTS = [
  '/company-mission-deliverable-access-assignments',
  '/company-received-contract-access-assignments',
] as const;

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: absence needs grants over the whole dossier',
  { timeout: 240_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';

    async function findings(subject: string) {
      const selection = await world.select(caseId, { subject });
      return json(
        await world.agent(`/selections/${selection}/findings`, { subject }),
        200,
      );
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_absence_grants',
        workspaceId: WORKSPACE_ID,
        additionalSubjects: [NARROW_READER],
      });
      // Project sources are filed by a document project organizer.
      await world.fixture.grant(
        CERTIFICATION_OWNER,
        '/company-document-project-organizer-assignments',
      );
      for (const path of [
        '/company-context-assignments',
        '/company-director-client-assignments',
        '/company-project-assignments',
        '/company-certification-reader-assignments',
        '/company-document-registrar-assignments',
        '/company-document-content-reader-assignments',
      ])
        await world.fixture.grant(NARROW_READER, path);
      const { clientId, entityId, projectId } = await world.clientProject({
        name: 'Fictional Partly Hidden Dairy',
      });
      caseId = await world.openCase({ projectId, entityId, facts: null });
      await world.projectSource({
        projectId,
        clientId,
        title: 'Fictional questionnaire',
        bytes: await fictionalPdf([
          [
            'FICTIONAL QUESTIONNAIRE - no official value',
            'Legal name: Lactis Demo SRL',
          ],
        ]),
      });
      // A received audit source: hidden from the narrow reader.
      await world.attachPdf({
        caseId,
        role: 'evidence',
        title: 'Fictional received register',
        clientId,
        bytes: await fictionalPdf([
          [
            'FICTIONAL REGISTER - no official value',
            'Address: str. Ascunsa 4, or. Demo',
          ],
        ]),
      });
      await world.readAll(await world.select(caseId));
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('never establishes absence for a reader whose grants hide part of the dossier', async () => {
      const narrow = await findings(NARROW_READER);
      // Every piece the reader sees is read; the received source is hidden.
      expect(narrow).toMatchObject({
        dossierState: 'complete',
        absenceEstablished: false,
      });
      const address = rows(narrow.fields).find(
        (entry) => entry.field === 'address',
      );
      expect(address).toMatchObject({
        evidence: 'not_establishable',
        candidates: [],
      });
    });

    it('establishes absence once the reader holds every family of the dossier', async () => {
      // The owner sees the received source, but not yet every family.
      expect(await findings(CERTIFICATION_OWNER)).toMatchObject({
        dossierState: 'complete',
        absenceEstablished: false,
      });
      for (const path of FULL_FAMILY_GRANTS)
        await world.fixture.grant(CERTIFICATION_OWNER, path);
      const full = await findings(CERTIFICATION_OWNER);
      expect(full).toMatchObject({
        dossierState: 'complete',
        absenceEstablished: true,
      });
      expect(
        rows(full.fields).find((entry) => entry.field === 'taxId'),
      ).toMatchObject({ evidence: 'none_in_readable' });
    });
  },
);
