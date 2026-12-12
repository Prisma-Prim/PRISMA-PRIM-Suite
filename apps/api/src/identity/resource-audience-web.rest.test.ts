import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../app.module.js';
import { EXTERNAL_IDENTITY_VERIFIER } from '../access/external-identity-verifier.js';
import { DATABASE } from '../database/database.constants.js';
import {
  createIsolatedPostgresTestDatabase,
  type IsolatedPostgresTestDatabase,
} from '../database/isolated-postgres-test-database.js';
import { createPostgresRestTestHarness } from '../database/postgres-rest-test-harness.js';
import {
  createSignedKnowledgeIdentityFixture,
  resourceAudience as KNOWLEDGE_AUDIENCE,
  resourceSubject,
  resourceWebOrigin as webOrigin,
} from '../knowledge/knowledge-resource-identity.test-support.js';
import {
  ClerkIdentityAdapter,
  ClerkResourceIdentityAdapter,
  clerkGateway,
} from './clerk-identity.adapter.js';

/**
 * A token minted for a resource audience serves only that resource's own
 * routes: the Knowledge evidence reads (`KNOWLEDGE_TOKEN_AUDIENCE`) and the
 * agent channel (`AUDIT_AGENT_TOKEN_AUDIENCE`). The ordinary web identity
 * refuses either, whatever carries it, so a token handed to an agent or a
 * Knowledge client never acts as the member's web session. Proven on the
 * real App in Clerk mode with real offline Clerk verification of fictional
 * tokens.
 */

const baseUrl = process.env.TEST_DATABASE_URL;
const AGENT_AUDIENCE = 'https://prisma.example.test/api/audit-agent';
const WORKSPACE_ID = '00000000-0000-4000-8000-000000003601';
const identity = createSignedKnowledgeIdentityFixture();
const TRANSPORTS = ['Bearer', 'bearer', 'bare', 'cookie'] as const;

type Transport = (typeof TRANSPORTS)[number];

/** The credential headers of one transport, as a browser or client sends them. */
function credential(
  token: string,
  transport: Transport,
): Record<string, string> {
  switch (transport) {
    case 'Bearer':
      return { authorization: `Bearer ${token}` };
    case 'bearer':
      return { authorization: `bearer ${token}` };
    case 'bare':
      return { authorization: token };
    case 'cookie':
      return {
        cookie: `__session=${token}; __client_uat=${Math.floor(Date.now() / 1000) - 60}; __clerk_db_jwt=dvb_fictional`,
      };
  }
}

describe.skipIf(!baseUrl)(
  'Resource-audience tokens on ordinary web routes',
  { timeout: 120_000 },
  () => {
    let database: IsolatedPostgresTestDatabase | undefined;
    let pool: Pool | undefined;
    let app: INestApplication | undefined;
    let origin = '';
    let companyId = '';
    const tokens = {
      web: () => identity.token({ aud: undefined }),
      knowledge: () => identity.token({ aud: KNOWLEDGE_AUDIENCE }),
      agent: () => identity.token({ aud: AGENT_AUDIENCE }),
    };

    function call(
      path: string,
      headers: Record<string, string>,
      body?: unknown,
    ) {
      return fetch(`${origin}/api${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          'x-company-context-id': companyId,
          'content-type': 'application/json',
          'idempotency-key': randomUUID(),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    }

    /** The statuses of the ordinary web routes for one token and transport. */
    async function webStatuses(token: string, transport: Transport) {
      const headers = credential(token, transport);
      return [
        (await call('/access/current-actor', headers)).status,
        (
          await call('/companies', headers, {
            displayName: `Resource-made Company ${transport}`,
          })
        ).status,
        (await call('/knowledge/evidence/sources', headers)).status,
      ];
    }

    beforeAll(async () => {
      if (!baseUrl) throw new Error('TEST_DATABASE_URL required.');
      database = await createIsolatedPostgresTestDatabase({
        baseDatabaseUrl: baseUrl,
        namePrefix: 'resource_audience_web',
      });
      // Provision the member, Company and grants in the deterministic test
      // mode, then serve the same database in Clerk mode.
      const provision = await createPostgresRestTestHarness({
        databaseUrl: database.targetUrl,
        environment: {
          NODE_ENV: 'test',
          ACCESS_IDENTITY_MODE: 'test',
          ACCESS_BOOTSTRAP_EXTERNAL_PROVIDER: 'clerk',
          ACCESS_BOOTSTRAP_EXTERNAL_SUBJECT: resourceSubject,
          ACCESS_BOOTSTRAP_WORKSPACE_ID: WORKSPACE_ID,
          ACCESS_BOOTSTRAP_WORKSPACE_NAME:
            'Synthetic resource audience Workspace',
          KNOWLEDGE_EVIDENCE_ENABLED: 'true',
        },
      });
      try {
        const provisionCall = async (path: string, body?: unknown) => {
          const response = await fetch(`${provision.origin}/api${path}`, {
            method: body === undefined ? 'GET' : 'POST',
            headers: {
              'x-test-external-provider': 'clerk',
              'x-test-external-subject': resourceSubject,
              'x-test-display-name': 'Synthetic Reader',
              'x-test-email': 'reader@example.test',
              'content-type': 'application/json',
              'idempotency-key': randomUUID(),
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          });
          expect(response.status, await response.clone().text()).toBe(
            body === undefined ? 200 : 201,
          );
          const value: unknown = await response.json();
          if (!value || typeof value !== 'object')
            throw new Error('Expected a record.');
          return new Map(Object.entries(value));
        };
        const member = await provisionCall('/access/current-actor');
        const company = await provisionCall('/companies', {
          displayName: 'Synthetic resource audience Company',
        });
        const id = company.get('id');
        if (typeof id !== 'string') throw new Error('Expected a Company id.');
        companyId = id;
        for (const path of [
          '/company-project-assignments',
          '/company-director-client-assignments',
          '/company-certification-reader-assignments',
          '/company-certification-programme-manager-assignments',
          '/company-document-registrar-assignments',
          '/company-document-content-reader-assignments',
          '/knowledge/assignments/readers',
        ])
          await provisionCall(path, {
            companyId,
            workspaceMembershipId: member.get('workspaceMembershipId'),
          });
      } finally {
        await provision.close();
      }

      vi.stubEnv('NODE_ENV', 'test');
      vi.stubEnv('ACCESS_IDENTITY_MODE', 'clerk');
      vi.stubEnv('AUDIT_AGENT_ENABLED', 'true');
      vi.stubEnv('AUDIT_AGENT_TOKEN_AUDIENCE', AGENT_AUDIENCE);
      vi.stubEnv('KNOWLEDGE_EVIDENCE_ENABLED', 'true');
      vi.stubEnv('KNOWLEDGE_TOKEN_AUDIENCE', KNOWLEDGE_AUDIENCE);
      pool = new Pool({ connectionString: database.targetUrl });
      const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(DATABASE)
        .useValue(drizzle({ client: pool }))
        // The production web, agent and Knowledge verifiers, each over the
        // real offline Clerk SDK with the fixture's signing key.
        .overrideProvider(EXTERNAL_IDENTITY_VERIFIER)
        .useValue(
          new ClerkIdentityAdapter(clerkGateway(identity.client, webOrigin)),
        )
        .overrideProvider(ClerkResourceIdentityAdapter)
        .useValue(
          new ClerkResourceIdentityAdapter({
            client: identity.client,
            webOrigin,
          }),
        )
        .compile();
      app = module.createNestApplication();
      app.setGlobalPrefix('api');
      await app.init();
      await app.listen(0, '127.0.0.1');
      origin = await app.getUrl();
    }, 240_000);

    afterAll(async () => {
      vi.unstubAllEnvs();
      await app?.close();
      await pool?.end();
      await database?.close();
    });

    it('accepts an ordinary web session token through each Clerk transport', async () => {
      for (const transport of ['Bearer', 'bare', 'cookie'] as const)
        expect(await webStatuses(tokens.web(), transport), transport).toEqual([
          200, 201, 200,
        ]);
    });

    it.each(['knowledge', 'agent'] as const)(
      'refuses a %s-audience token on ordinary web routes, whatever its transport',
      async (audience) => {
        const statuses: Record<string, number[]> = {};
        for (const transport of TRANSPORTS)
          statuses[transport] = await webStatuses(
            tokens[audience](),
            transport,
          );
        expect(statuses).toEqual({
          Bearer: [401, 401, 401],
          bearer: [401, 401, 401],
          bare: [401, 401, 401],
          cookie: [401, 401, 401],
        });
      },
    );

    it('refuses a resource audience named among others on web routes', async () => {
      for (const aud of [
        ['https://other.example.test', KNOWLEDGE_AUDIENCE],
        ['https://other.example.test', AGENT_AUDIENCE],
      ])
        expect(
          await webStatuses(identity.token({ aud }), 'Bearer'),
          aud.join(' '),
        ).toEqual([401, 401, 401]);
    });

    it('refuses a knowledge-audience token on the human channel, whatever its transport', async () => {
      const path = '/audit-assistance/improvement/observations';
      expect(
        (await call(path, credential(tokens.web(), 'Bearer'))).status,
      ).toBe(200);
      const statuses: Record<string, number> = {};
      for (const transport of TRANSPORTS)
        statuses[transport] = (
          await call(path, credential(tokens.knowledge(), transport))
        ).status;
      expect(statuses).toEqual({
        Bearer: 401,
        bearer: 401,
        bare: 401,
        cookie: 401,
      });
    });

    it('does not admit an agent resource token to decide rules in Clarity', async () => {
      const path = '/audit-assistance/improvement/rules/decisions';
      const fixtureCommand = { decision: 'confirm', ruleIds: [randomUUID()] };
      for (const transport of TRANSPORTS) {
        const response = await call(
          path,
          credential(tokens.agent(), transport),
          fixtureCommand,
        );
        expect([401, 403], transport).toContain(response.status);
      }
      const result = await pool?.query<{ total: number }>(
        'SELECT count(*)::int AS total FROM audit_improvement_rule_decisions',
      );
      expect(result?.rows[0]?.total).toBe(0);
    });

    it('serves each audience on its own routes only', async () => {
      const knowledgeRead = '/knowledge/sources';
      const agentRead = '/audit-agent/dossiers';
      const status = async (path: string, token: string) =>
        (await call(path, credential(token, 'Bearer'))).status;
      expect(await status(knowledgeRead, tokens.knowledge())).toBe(200);
      expect(await status(agentRead, tokens.agent())).toBe(200);
      expect(await status(knowledgeRead, tokens.agent())).toBe(401);
      expect(await status(agentRead, tokens.knowledge())).toBe(401);
      expect(await status(knowledgeRead, tokens.web())).toBe(401);
      expect(await status(agentRead, tokens.web())).toBe(401);
    });

    it('wrote no Company for any resource-audience token', async () => {
      const companies = await pool?.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM companies WHERE display_name LIKE 'Resource-made Company%'`,
      );
      // The ordinary web token created one per accepted transport.
      expect(companies?.rows[0]?.total).toBe(3);
    });
  },
);
