import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_OWNER,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from '../audit-assistance/audit-agent-coverage.test-support.js';
import { CERTIFICATION_READER } from '../certification/certification.test-support.js';
import { openLiveAgent, type LiveAgent } from './live-agent.test-support.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const workspaceId = '00000000-0000-4000-8000-000000001748';
const legalName = 'Fictional Mill SRL';

describe.skipIf(!databaseUrl)(
  'Named audit dossier discovery through MCP',
  () => {
    let world: CoverageWorld;
    let agent: LiveAgent;
    let namedCase: string;

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_agent_names',
        workspaceId,
      });
      agent = await openLiveAgent({
        origin: world.origin,
        workspaceId,
        companyId: world.fixture.companyId,
        subject: CERTIFICATION_OWNER,
      });
      const earlier = await world.clientProject({ name: 'Fictional Bakery' });
      for (let index = 0; index < 26; index++)
        await world.openCase({
          ...earlier,
          facts: null,
          orderReference: `A-${String(index).padStart(2, '0')}`,
        });
      const mill = await world.clientProject({ name: 'Fictional Mill' });
      namedCase = await world.openCase({
        ...mill,
        facts: null,
        orderReference: 'Z-MILL',
      });
    }, 240_000);

    afterAll(async () => {
      await agent?.close();
      await world?.close();
    });

    it('finds a unique authorized Case beyond the first unfiltered page from its legal name alone', async () => {
      const first = await agent.value('list_audit_dossiers', {});
      expect(first.truncated).toBe(true);
      expect(rows(first.items).map((item) => item.caseId)).not.toContain(
        namedCase,
      );
      const result = await agent.value('list_audit_dossiers', {
        legalName: legalName.toLowerCase(),
      });
      expect(result).toMatchObject({
        items: [
          {
            caseId: namedCase,
            clientName: legalName,
            orderReference: 'Z-MILL',
          },
        ],
        nextAction: 'select_dossier',
        truncated: false,
        nextCursor: null,
      });
    });

    it('gives both matching references and Projects and asks the member without selecting', async () => {
      const company = await world.clientProject({ name: 'Fictional Orchard' });
      const secondProject = text(
        (
          await world.fixture.created(
            await world.fixture.call(CERTIFICATION_OWNER, '/projects', {
              method: 'POST',
              body: {
                title: 'Second orchard project',
                clientAccountId: company.clientId,
              },
            }),
          )
        ).id,
      );
      await world.openCase({ ...company, facts: null, orderReference: 'O-1' });
      await world.openCase({
        ...company,
        projectId: secondProject,
        facts: null,
        orderReference: 'O-2',
      });
      const choices = await agent.value('list_audit_dossiers', {
        legalName: 'Fictional Orchard SRL',
      });
      expect(choices).toMatchObject({
        items: [
          {
            orderReference: 'O-1',
            projectId: company.projectId,
            projectName: 'Certification ISO 22000 — Fictional Orchard',
          },
          {
            orderReference: 'O-2',
            projectId: secondProject,
            projectName: 'Second orchard project',
          },
        ],
        nextAction: 'ask_member',
        truncated: false,
        nextCursor: null,
      });
      const selections = await world.fixture.databasePool.query<{
        total: number;
      }>('SELECT count(*)::int AS total FROM audit_agent_selections');
      expect(selections.rows[0]?.total).toBe(0);
    });

    it('keeps pages bounded and binds the cursor to both search filters', async () => {
      const filters = {
        legalName: 'Fictional Bakery SRL',
        orderReference: 'A-',
      };
      const first = await agent.value('list_audit_dossiers', filters);
      const cursor = text(first.nextCursor);
      expect(rows(first.items)).toHaveLength(25);
      expect(first.nextAction).toBe('ask_member');
      const last = await agent.value('list_audit_dossiers', {
        ...filters,
        cursor,
      });
      expect(last).toMatchObject({
        items: [{ orderReference: 'A-25' }],
        nextAction: 'ask_member',
        nextCursor: null,
      });
      for (const changed of [
        { legalName },
        { orderReference: 'A-' },
        { ...filters, orderReference: 'A-2' },
      ]) {
        expect(
          await agent.call('list_audit_dossiers', { ...changed, cursor }),
        ).toMatchObject({ ok: false, error: { error: 'invalid_cursor' } });
      }
    });

    it('returns the same empty outcome for absent and other-Company names', async () => {
      const { fixture } = world;
      const other = text(
        (
          await fixture.created(
            await fixture.call(CERTIFICATION_OWNER, '/companies', {
              method: 'POST',
              company: null,
              body: { displayName: 'Fictional Other Company' },
            }),
          )
        ).id,
      );
      for (const path of [
        '/company-project-assignments',
        '/company-director-client-assignments',
        '/company-certification-reader-assignments',
      ]) {
        await fixture.created(
          await fixture.call(CERTIFICATION_OWNER, path, {
            method: 'POST',
            company: null,
            body: {
              companyId: other,
              workspaceMembershipId: fixture.membership(CERTIFICATION_OWNER),
            },
          }),
        );
      }
      const otherAgent = await openLiveAgent({
        origin: world.origin,
        workspaceId,
        companyId: other,
        subject: CERTIFICATION_OWNER,
      });
      try {
        const absent = await otherAgent.value('list_audit_dossiers', {
          legalName: 'No Such Entity',
        });
        expect(absent).toEqual({
          items: [],
          nextAction: 'no_match',
          truncated: false,
          nextCursor: null,
        });
        expect(
          await otherAgent.value('list_audit_dossiers', { legalName }),
        ).toEqual(absent);
      } finally {
        await otherAgent.close();
      }
    });

    it('rechecks the certification reader grant on every named search', async () => {
      const { fixture } = world;
      for (const path of [
        '/company-document-registrar-assignments',
        '/company-document-content-reader-assignments',
      ])
        await fixture.grant(CERTIFICATION_READER, path);
      const reader = await openLiveAgent({
        origin: world.origin,
        workspaceId,
        companyId: fixture.companyId,
        subject: CERTIFICATION_READER,
      });
      try {
        expect(
          await reader.value('list_audit_dossiers', { legalName }),
        ).toMatchObject({ items: [{ caseId: namedCase }] });
        const revoked = await fixture.call(
          CERTIFICATION_OWNER,
          `/company-certification-reader-assignments/${fixture.membership(CERTIFICATION_READER)}/${fixture.companyId}`,
          { method: 'DELETE', company: null },
        );
        expect(revoked.status).toBe(200);
        expect(
          await reader.call('list_audit_dossiers', { legalName }),
        ).toMatchObject({ ok: false, error: { error: 'forbidden' } });
      } finally {
        await reader.close();
      }
    });
  },
);
