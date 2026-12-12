import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { certificateReleaseCommands } from '../certification/certification-release.test-support.js';
import {
  CERTIFICATION_READER,
  CERTIFICATION_APPROVER,
} from '../certification/certification.test-support.js';
import {
  CERTIFICATION_OWNER,
  json,
  openCoverageWorld,
  record,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const familyGrant = '/company-received-audit-source-access-assignments';
const readerGrant = '/company-certification-reader-assignments';
const pilot = 'AUDIT_CASE_AUDIO_ENABLED';
const durationMs = 1_050_000;
const span = { startMs: 130_000, endMs: 144_000 };
const window = { clipStartMs: 900_000, clipDurationMs: 150_000, ...span };
function hash(b: Buffer) {
  return createHash('sha256').update(b).digest('hex');
}
function fixtureWave(slot: 'A' | 'B') {
  // Optional pinned speech pair; otherwise an independent canonical PCM fixture.
  const path = process.env.AUDIT_SYNTHETIC_PAIR_DIR;
  if (path) {
    const wav = readFileSync(join(path, slot + '-original.wav'));
    expect(hash(wav)).toBe(
      slot === 'A'
        ? '0d0c631ae9d06a02272b881975f849191dc961281907f5ca7c30e38ba9ee06fb'
        : '1c6ed3e35fa70ab0f33c7e5327ba5075d6612586e9efd71ab7e0dc80b65d9a67',
    );
    return wav;
  }
  const wav = Buffer.alloc(44 + durationMs * 8, 128);
  Buffer.from(
    '524946460000000057415645666d74201000000001000100401f0000401f0000010008006461746100000000',
    'hex',
  ).copy(wav);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.writeUInt32LE(wav.length - 44, 40);
  wav.fill(slot === 'A' ? 90 : 210, 44 + 1_030_000 * 8, 44 + 1_031_000 * 8);
  return wav;
}
function identity(r: Record<string, unknown>) {
  return {
    documentId: text(r.documentId),
    versionId: text(r.versionId),
    sha256: text(r.sha256),
  };
}
type Identity = ReturnType<typeof identity>;
describe.skipIf(!databaseUrl)(
  'Case audio: real human HTTP channel, native grants, disposable PostgreSQL',
  { timeout: 90_000 },
  () => {
    let world: CoverageWorld;
    let a: string;
    let b: string;
    const waveA = fixtureWave('A');
    const waveB = fixtureWave('B');
    function path(id: string) {
      return '/cases/' + id + '/audio';
    }
    function upload(
      caseId: string,
      bytes: Buffer,
      opt: {
        previous?: string;
        key?: string;
        subject?: string;
        sha256?: string;
        media?: string;
        url?: string;
      } = {},
    ) {
      const subject = opt.subject ?? CERTIFICATION_OWNER;
      return fetch(
        world.origin + '/api' + (opt.url ?? '/audit-assistance' + path(caseId)),
        {
          method: 'POST',
          headers: {
            'x-test-external-provider': 'deterministic-test',
            'x-test-external-subject': subject,
            'x-test-display-name': 'Synthetic ' + subject,
            'x-test-email': subject + '@example.test',
            'x-company-context-id': world.fixture.companyId,
            'content-type': opt.media ?? 'audio/wav',
            'idempotency-key': opt.key ?? randomUUID(),
            'x-audio-previous-version': opt.previous ?? 'none',
            'x-audio-sha256': opt.sha256 ?? hash(bytes),
          },
          body: new Uint8Array(bytes),
        },
      );
    }
    function inspect(
      caseId: string,
      source: Identity,
      opt: { subject?: string; key?: string; change?: object } = {},
    ) {
      return world.human(path(caseId) + '/inspections', {
        method: 'POST',
        subject: opt.subject,
        key: opt.key,
        body: { ...source, ...window, ...opt.change },
      });
    }
    function play(caseId: string, body: object, subject = CERTIFICATION_OWNER) {
      return world.human(path(caseId) + '/playback', {
        method: 'POST',
        body,
        subject,
      });
    }
    async function revoke(subject: string, grant: string) {
      const f = world.fixture;
      expect(
        (
          await f.call(
            CERTIFICATION_OWNER,
            grant + '/' + f.membership(subject) + '/' + f.companyId,
            { method: 'DELETE', company: null },
          )
        ).status,
      ).toBe(200);
    }
    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audio_case',
        workspaceId: '00000000-0000-4000-8000-000000008772',
      });
      a = await world.fixture.agreedCase();
      b = await world.fixture.caseWithApplication();
      for (const grant of [
        '/company-document-registrar-assignments',
        '/company-document-content-reader-assignments',
        familyGrant,
      ])
        await world.fixture.grant(CERTIFICATION_READER, grant);
      vi.stubEnv(pilot, 'true');
    });
    afterAll(async () => {
      vi.unstubAllEnvs();
      await world?.close();
    });
    it('is absent by default and cannot be reached anonymously or with an agent bearer token', async () => {
      vi.stubEnv(pilot, undefined);
      try {
        expect((await world.human(path(a))).status).toBe(404);
        expect((await upload(a, Buffer.alloc(1))).status).toBe(404);
        expect((await play(a, {})).status).toBe(404);
      } finally {
        vi.stubEnv(pilot, 'true');
      }
      expect(
        (await fetch(world.origin + '/api/audit-assistance' + path(a))).status,
      ).toBe(401);
      vi.stubEnv('AUDIT_AGENT_TOKEN_AUDIENCE', 'audio-test-agent');
      const payload = Buffer.from(
        JSON.stringify({ aud: 'audio-test-agent' }),
      ).toString('base64url');
      expect(
        (
          await fetch(world.origin + '/api/audit-assistance' + path(a), {
            headers: { authorization: 'Bearer h.' + payload + '.s' },
          })
        ).status,
      ).toBe(403);
    });
    it('refuses malformed, unsafe, oversized and misidentified uploads without storing a source', async () => {
      expect(
        (await upload(b, Buffer.alloc(44), { media: 'application/pdf' }))
          .status,
      ).toBe(415);
      expect((await upload(b, Buffer.alloc(44))).status).toBe(400);
      const wrong = Buffer.from(waveB);
      wrong.writeUInt16LE(2, 22);
      expect((await upload(b, wrong)).status).toBe(400);
      expect((await upload(b, waveB, { sha256: hash(waveA) })).status).toBe(
        400,
      );
      expect((await upload(b, Buffer.alloc(10 * 1024 * 1024 + 1))).status).toBe(
        413,
      );
      expect(
        (await upload(b, Buffer.alloc(1), { subject: CERTIFICATION_READER }))
          .status,
      ).toBe(404);
      vi.stubEnv('DOCUMENT_MALWARE_SCANNER_ENGINE', 'guardduty');
      try {
        expect((await upload(b, waveA)).status).toBe(503);
      } finally {
        vi.stubEnv('DOCUMENT_MALWARE_SCANNER_ENGINE', 'clamav');
      }
      expect(await json(await world.human(path(b)), 200)).toEqual({
        current: null,
      });
    });
    it('retains the original and plays only verified frames, never changing PDFs, checklist or release state', async () => {
      const revision = await world.caseRevision(a);
      const beforeEvents = await world.fixture.eventCount(a);
      const selected = await world.select(a);
      const review = () =>
        world
          .agent('/selections/' + selected + '/preparation-brief')
          .then((r) => json(r, 200));
      const documents = () =>
        world.fixture
          .call(CERTIFICATION_OWNER, '/certification-cases/' + a + '/documents')
          .then((r) => json(r, 200));
      const existing = await documents();
      const recorded = await review();
      const key = randomUUID();
      const uploaded = await json(await upload(a, waveB, { key }), 201);
      expect(uploaded).toMatchObject({
        revision: 1,
        sha256: hash(waveB),
        durationMs,
        caseId: a,
      });
      const source = identity(uploaded);
      expect(await json(await upload(a, waveB, { key }), 201)).toEqual(
        uploaded,
      );
      expect((await upload(a, waveA, { key })).status).toBe(409);
      expect(await json(await world.human(path(a)), 200)).toEqual({
        current: uploaded,
        inspections: [],
        truncated: false,
      });
      expect(await json(await world.human(path(b)), 200)).toEqual({
        current: null,
      });
      expect((await inspect(b, source)).status).toBe(404);
      expect(
        (await inspect(a, { ...source, versionId: randomUUID() })).status,
      ).toBe(404);
      expect(
        (await inspect(a, { ...source, sha256: hash(waveA) })).status,
      ).toBe(404);
      expect(
        (await inspect(a, source, { change: { inspected: [span] } })).status,
      ).toBe(400);
      expect(
        (await inspect(a, source, { change: { startMs: 0 } })).status,
      ).toBe(400);
      const receiptKey = randomUUID();
      const r = await json(await inspect(a, source, { key: receiptKey }), 201);
      expect(
        await json(await inspect(a, source, { key: receiptKey }), 201),
      ).toEqual(r);
      expect(
        (
          await inspect(a, source, {
            key: receiptKey,
            change: { endMs: 144_001 },
          })
        ).status,
      ).toBe(409);
      const expected = waveB.subarray(44 + 1_030_000 * 8, 44 + 1_044_000 * 8);
      expect(r).toMatchObject({
        ...source,
        scope: 'pcm_bytes_only',
        original: { startMs: 1_030_000, endMs: 1_044_000 },
        pcmSha256: hash(expected),
        frames: 112_000,
      });
      expect(await json(await world.human(path(a)), 200)).toEqual({
        current: uploaded,
        inspections: [r],
        truncated: false,
      });
      expect(
        await json(
          await world.human(path(a), { subject: CERTIFICATION_READER }),
          200,
        ),
      ).toEqual({ current: uploaded, inspections: [], truncated: false });
      const locator = { ...source, clipId: text(r.clipId), ...span };
      const played = await play(a, locator);
      expect(played.status).toBe(200);
      expect(played.headers.get('cache-control')).toContain('no-store');
      expect(played.headers.get('content-type')).toBe('audio/wav');
      expect(played.headers.get('x-audio-start-ms')).toBe('1030000');
      expect(played.headers.get('x-audio-end-ms')).toBe('1044000');
      const returned = Buffer.from(await played.arrayBuffer());
      expect(returned.length).toBe(112044);
      expect(returned.subarray(44).equals(expected)).toBe(true);
      if (process.env.AUDIT_SYNTHETIC_PAIR_DIR)
        expect(hash(returned)).toBe(
          'e6d8bd0ad79f7abbd1563faae07231715c276de3a038981a881c12610f8e5742',
        );
      expect((await play(a, { ...locator, startMs: 129_999 })).status).toBe(
        422,
      );
      expect((await play(a, { ...locator, endMs: 144_001 })).status).toBe(422);
      for (const changed of [
        { sha256: hash(waveA) },
        { clipId: randomUUID() },
        { versionId: randomUUID() },
        { documentId: randomUUID() },
        { inspected: [span] },
      ])
        expect((await play(a, { ...locator, ...changed })).status).toBe(404);
      const denied = await play(b, locator);
      expect(denied.status).toBe(404);
      expect(await denied.text()).toEqual(
        await (await play(b, { ...locator, clipId: randomUUID() })).text(),
      );
      expect((await play(a, locator, CERTIFICATION_READER)).status).toBe(404);
      const stored = await world.fixture.databasePool.query<{
        content: Buffer;
      }>('SELECT content FROM audit_case_audio_versions WHERE case_id=$1', [a]);
      expect(stored.rows.length).toBe(1);
      expect(stored.rows[0]?.content.equals(waveB)).toBe(true);
      await expect(
        world.fixture.databasePool.query(
          'UPDATE audit_case_audio_versions SET content=set_byte(content,99,1) WHERE case_id=$1',
          [a],
        ),
      ).rejects.toThrow();
      await expect(
        world.fixture.databasePool.query(
          'UPDATE audit_case_audio_inspections SET start_ms=1 WHERE case_id=$1',
          [a],
        ),
      ).rejects.toThrow();
      expect(await documents()).toEqual(existing);
      expect(await review()).toEqual(recorded);
      expect(await world.caseRevision(a)).toBe(revision);
      expect(await world.fixture.eventCount(a)).toBe(beforeEvents);
      const pdf = await world.fixture.receivedSource();
      const route =
        '/documents/' +
        pdf.documentId +
        '/versions/' +
        pdf.versionId +
        '/content';
      expect(
        (
          await upload(a, waveA, {
            url: route + '?expectedRevision=3&fileName=original.pdf',
          })
        ).status,
      ).toBe(400);
      const unchanged = await world.fixture.call(CERTIFICATION_OWNER, route);
      expect(unchanged.status).toBe(200);
      expect(unchanged.headers.get('content-type')).toBe('application/pdf');
    });

    it('never promotes a stale proof, including after a same-byte reversion or simultaneous replacements', async () => {
      const c = await world.fixture.caseWithApplication();
      const first = await json(await upload(c, waveA), 201);
      const old = identity(first);
      const r = await json(await inspect(c, old), 201);
      const clipId = text(r.clipId);
      const previous = old.versionId;
      const submissions = await Promise.all([
        upload(c, waveB, { previous }),
        upload(c, waveB, { previous }),
      ]);
      expect(submissions.map((x) => x.status).sort()).toEqual([201, 409]);
      const current = record(
        (await json(await world.human(path(c)), 200)).current,
      );
      expect(current).toMatchObject({
        revision: 2,
        documentId: old.documentId,
        sha256: hash(waveB),
      });
      expect((await play(c, { ...old, clipId, ...span })).status).toBe(404);
      expect(
        (await play(c, { ...identity(current), clipId, ...span })).status,
      ).toBe(404);
      expect((await inspect(c, old)).status).toBe(404);
      expect((await upload(c, waveA, { previous })).status).toBe(409);
      const third = await json(
        await upload(c, waveA, { previous: text(current.versionId) }),
        201,
      );
      expect(await json(await world.human(path(c)), 200)).toEqual({
        current: third,
        inspections: [],
        truncated: false,
      });
      expect(third.sha256).toBe(old.sha256);
      expect(third.versionId).not.toBe(old.versionId);
      expect((await play(c, { ...old, clipId, ...span })).status).toBe(404);
      expect(
        (await play(c, { ...identity(third), clipId, ...span })).status,
      ).toBe(404);
      expect(
        (await upload(c, waveB, { previous: text(third.versionId) })).status,
      ).toBe(409);
      const history = await world.fixture.databasePool.query<{ sha: string }>(
        "SELECT encode(sha256(content), 'hex') AS sha FROM audit_case_audio_versions WHERE case_id=$1 ORDER BY revision",
        [c],
      );
      expect(history.rows.map((row) => row.sha)).toEqual([
        hash(waveA),
        hash(waveB),
        hash(waveA),
      ]);
    });

    it('requires current native family and certification grants even with the reviewer’s own valid receipt', async () => {
      const c = await world.fixture.caseWithApplication();
      const source = identity(await json(await upload(c, waveA), 201));
      const subject = CERTIFICATION_READER;
      const key = randomUUID();
      const r = await json(await inspect(c, source, { subject, key }), 201);
      const locator = { ...source, clipId: r.clipId, ...span };
      expect((await play(c, locator, subject)).status).toBe(200);
      for (const grant of [familyGrant, readerGrant]) {
        await revoke(subject, grant);
        try {
          expect((await world.human(path(c), { subject })).status).toBe(404);
          expect((await play(c, locator, subject)).status).toBe(404);
          expect((await inspect(c, source, { subject, key })).status).toBe(404);
        } finally {
          await world.fixture.grant(subject, grant);
        }
      }
    });

    it('aborts the write if programme authority is revoked during the local scan', async () => {
      const c = await world.fixture.caseWithApplication();
      const grant = '/company-certification-programme-manager-assignments';
      const barrier = world.fixture.holdNextScan();
      const sent = upload(c, waveA);
      try {
        await Promise.race([
          barrier.reached,
          sent.then((response) => {
            throw new Error('Scan skipped: ' + response.status);
          }),
        ]);
        await revoke(CERTIFICATION_OWNER, grant);
        barrier.release();
        expect((await sent).status).toBe(404);
        expect(await json(await world.human(path(c)), 200)).toEqual({
          current: null,
        });
      } finally {
        barrier.release();
        await world.fixture.grant(CERTIFICATION_OWNER, grant);
      }
    });

    it('does not replace a human approval or a PDF, and closes access on actual fixture issuance', async () => {
      const flow = certificateReleaseCommands(() => world.fixture);
      const c = await flow.granted();
      const number = 'AUDIO-ISOLATION';
      await flow.draft(c, number);
      const source = identity(await json(await upload(c, waveB), 201));
      const receipt = await json(await inspect(c, source), 201);
      const body = {
        number,
        issuedOn: '2026-11-06',
        independenceAttested: true,
      };
      const missing = await flow.post(
        c,
        CERTIFICATION_APPROVER,
        'certificate',
        { ...body, attachmentId: await flow.attach(c, 'certificate') },
      );
      expect(missing.status).toBe(409);
      await flow.skip(c);
      await flow.approve(c);
      const wrong = await flow.post(c, CERTIFICATION_APPROVER, 'certificate', {
        ...body,
        attachmentId: source.versionId,
      });
      expect([404, 409]).toContain(wrong.status);
      const certified = await flow.issue(c, number);
      expect(certified.status).toBe('certified');
      expect(
        (await play(c, { ...source, clipId: receipt.clipId, ...span })).status,
      ).toBe(404);
      expect((await world.human(path(c))).status).toBe(404);
      expect(
        (await upload(c, waveA, { previous: source.versionId })).status,
      ).toBe(404);
    });
  },
);
