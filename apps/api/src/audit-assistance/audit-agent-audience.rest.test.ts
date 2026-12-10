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
  ClerkIdentityAdapter,
  ClerkResourceIdentityAdapter,
  clerkGateway,
} from '../identity/clerk-identity.adapter.js';
import {
  createSignedKnowledgeIdentityFixture,
  resourceAudience as knowledgeAudience,
  resourceSubject,
  resourceWebOrigin as webOrigin,
} from '../knowledge/knowledge-resource-identity.test-support.js';

/**
 * A token minted for the agent audience (`AUDIT_AGENT_TOKEN_AUDIENCE`) works
 * only on the agent channel, whatever its transport; the agent channel takes
 * no other audience (agent audit assistance PRD §4). Proven on the real App
 * in Clerk mode with real offline Clerk verification of fictional tokens.
 */

const baseUrl = process.env.TEST_DATABASE_URL;
const AGENT_AUDIENCE = 'https://prisma.example.test/api/audit-agent';
const WORKSPACE_ID = '00000000-0000-4000-8000-000000002401';
const identity = createSignedKnowledgeIdentityFixture();

type Transport = 'Bearer' | 'bearer' | 'bare' | 'cookie';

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
  'Agent-audience tokens outside the agent channel',
  { timeout: 120_000 },
  () => {
    let database: IsolatedPostgresTestDatabase | undefined;
    let pool: Pool | undefined;
    let app: INestApplication | undefined;
    let origin = '';
    let companyId = '';
    const agentToken = () => identity.token({ aud: AGENT_AUDIENCE });
    const webToken = () => identity.token({ aud: undefined });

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

    beforeAll(async () => {
      if (!baseUrl) throw new Error('TEST_DATABASE_URL required.');
      database = await createIsolatedPostgresTestDatabase({
        baseDatabaseUrl: baseUrl,
        namePrefix: 'audit_agent_audience',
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
          ACCESS_BOOTSTRAP_WORKSPACE_NAME: 'Synthetic agent audience Workspace',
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
          displayName: 'Synthetic agent audience Company',
        });
        const id = company.get('id');
        if (typeof id !== 'string') throw new Error('Expected a Company id.');
        companyId = id;
        for (const path of [
          '/company-project-assignments',
          '/company-director-client-assignments',
          '/company-certification-reader-assignments',
          '/company-certification-programme-manager-assignments',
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
      pool = new Pool({ connectionString: database.targetUrl });
      const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(DATABASE)
        .useValue(drizzle({ client: pool }))
        // The production web verifier and agent verifier, each over the real
        // offline Clerk SDK with the fixture's signing key.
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
        expect(
          (
            await call(
              '/access/current-actor',
              credential(webToken(), transport),
            )
          ).status,
          transport,
        ).toBe(200);
      // Clerk reads only the exact `Bearer` scheme; any other is no credential.
      expect(
        (await call('/access/current-actor', credential(webToken(), 'bearer')))
          .status,
      ).toBe(401);
    });

    it('refuses an agent-audience token on native routes, whatever its transport', async () => {
      const statuses: Record<string, number[]> = {};
      for (const transport of ['Bearer', 'bearer', 'bare', 'cookie'] as const) {
        const headers = credential(agentToken(), transport);
        statuses[transport] = [
          (await call('/access/current-actor', headers)).status,
          (
            await call('/companies', headers, {
              displayName: `Agent-made Company ${transport}`,
            })
          ).status,
        ];
      }
      expect(statuses).toEqual({
        Bearer: [401, 401],
        bearer: [401, 401],
        bare: [401, 401],
        cookie: [401, 401],
      });
      const companies = await pool?.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM companies WHERE display_name LIKE 'Agent-made Company%'`,
      );
      expect(companies?.rows[0]?.total).toBe(0);
    });

    it('refuses an agent-audience token on the human channel, whatever its transport', async () => {
      const path = '/audit-assistance/improvement/observations';
      expect((await call(path, credential(webToken(), 'Bearer'))).status).toBe(
        200,
      );
      const statuses: Record<string, number> = {};
      for (const transport of ['Bearer', 'bearer', 'bare', 'cookie'] as const)
        statuses[transport] = (
          await call(path, credential(agentToken(), transport))
        ).status;
      // The human channel's own guard answers 403 to a Bearer agent token
      // before any identity check; every other transport fails identity.
      expect(statuses).toEqual({
        Bearer: 403,
        bearer: 401,
        bare: 401,
        cookie: 401,
      });
    });

    it('refuses an expired agent credential on a named dossier search', async () => {
      const now = Math.floor(Date.now() / 1000);
      const token = identity.token({
        aud: AGENT_AUDIENCE,
        iat: now - 3600,
        nbf: now - 3600,
        exp: now - 600,
      });
      const path = '/audit-agent/dossiers?legalName=Fictional%20Mill%20SRL';
      expect(
        (await call(path, credential(agentToken(), 'Bearer'))).status,
      ).toBe(200);
      expect((await call(path, credential(token, 'Bearer'))).status).toBe(401);
    });

    it('accepts only the agent audience on the agent channel', async () => {
      const path = '/audit-agent/dossiers';
      expect(
        (await call(path, credential(agentToken(), 'Bearer'))).status,
      ).toBe(200);
      expect(
        (
          await call(
            path,
            credential(
              identity.token({
                aud: ['https://other.example.test', AGENT_AUDIENCE],
              }),
              'Bearer',
            ),
          )
        ).status,
      ).toBe(200);
      for (const token of [
        webToken(),
        identity.token({ aud: knowledgeAudience }),
        identity.token({ aud: `${AGENT_AUDIENCE}/other` }),
      ])
        expect((await call(path, credential(token, 'Bearer'))).status).toBe(
          401,
        );
    });
  },
);
