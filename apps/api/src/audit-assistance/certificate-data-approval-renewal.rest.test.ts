import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { certificateReleaseCommands } from '../certification/certification-release.test-support.js';
import {
  CERTIFICATION_OWNER,
  openCoverageWorld,
  record,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * The certificate-data form model states the native step as the native
 * release view does (agent audit assistance PRD §6.1): a client opinion
 * recorded after the draft approval makes that approval need renewal, so the
 * step is `recorded`, not `validated`, until the draft is approved again.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000003401';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: certificate data approval renewal',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_certificate_renewal',
        workspaceId: WORKSPACE_ID,
      });
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('reads a newer client opinion as an approval to renew', async () => {
      const release = certificateReleaseCommands(() => world.fixture);
      const caseId = await release.approved('AGENT-RENEWAL-0001');
      const selectionId = await world.select(caseId);
      const step = async () =>
        record(
          (await world.formModel(selectionId, 'certificate-data')).nativeStep,
        ).state;
      expect(await step()).toBe('validated');

      const draftVersionId = record(
        (await release.read(caseId)).release,
      ).currentDraftId;
      await release.ok(caseId, CERTIFICATION_OWNER, 'client-opinion', {
        draftVersionId,
        outcome: 'skipped',
        skipReason: 'texts_already_agreed',
        note: 'Corrected reference to the agreed form.',
        businessDate: '2026-11-06',
        reason: 'Correct the client opinion reference.',
      });
      expect(
        record((await release.read(caseId)).release).issuanceBlockers,
      ).toContain('approval_missing');
      expect(await step()).toBe('recorded');
    });
  },
);
