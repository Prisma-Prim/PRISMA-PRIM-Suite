import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  openCoverageWorld,
  rows,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';
import { fieldContract } from './form-model-contract.js';
import { AUDIT_FORM_FAMILIES, currentFormModel } from './form-models.js';

/**
 * Each field of the form model carries its writing contract (agent audit
 * assistance PRD §8): the value format, bounds and validation codes an agent
 * needs to propose a value PRISMA accepts, read from the same field
 * definitions PRISMA validates a draft against.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000003950';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: field contracts in the form model',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let selectionId = '';

    async function announcedFields(family: string) {
      const model = await world.formModel(selectionId, family);
      return new Map(rows(model.fields).map((field) => [field.key, field]));
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_form_contract',
        workspaceId: WORKSPACE_ID,
      });
      selectionId = await world.select(await world.fixture.approvedTeamCase());
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('announces the writing contract of every field of every family', async () => {
      for (const family of AUDIT_FORM_FAMILIES) {
        const definitions = currentFormModel(family).fields;
        const fields = await announcedFields(family);

        expect([...fields.keys()], family).toEqual(
          definitions.map(({ key }) => key),
        );
        for (const definition of definitions)
          expect(
            fields.get(definition.key),
            `${family} ${definition.key}`,
          ).toMatchObject(fieldContract(definition));
      }
    });

    it('states numeric bounds, language list limits and the human judgement code', async () => {
      const application = await announcedFields('certification-application');
      const plan = await announcedFields('stage-1-plan');

      expect(application.get('totalHeadcount')).toMatchObject({
        format: 'integer',
        minimum: 1,
        maximum: 100000,
        maxDecimals: null,
      });
      expect(application.get('effectiveFte')).toMatchObject({
        format: 'decimal',
        minimum: 0,
        maximum: 100000,
        maxDecimals: 1,
        zeroAllowed: false,
      });
      expect(application.get('auditLanguages')).toMatchObject({
        format: 'language_list',
        maxItems: 5,
        itemMaxLength: 40,
      });
      expect(plan.get('remoteDays')).toMatchObject({
        format: 'decimal',
        maxDecimals: 2,
        zeroAllowed: true,
      });
      expect(plan.get('sentToClientOn')).toMatchObject({
        format: 'iso_date',
        checks: ['human_judgement_field'],
      });
    });
  },
);
