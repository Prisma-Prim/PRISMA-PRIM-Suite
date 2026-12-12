import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { prepareAgentAuditCase } from './agent-audit-review.acceptance.fixture';
import {
  certificationMembers,
  record,
  text,
} from './certification-journey.acceptance.fixture';
import { openCertificationCase } from './certification-navigation.fixture';

const origin = 'http://127.0.0.1:4174/api';
const { manager, approver } = certificationMembers;
function digest(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function syntheticWave(slot: 'A' | 'B') {
  const directory = process.env.AUDIT_SYNTHETIC_PAIR_DIR;
  if (directory) {
    const wav = await readFile(join(directory, slot + '-original.wav'));
    expect(digest(wav)).toBe(
      slot === 'A'
        ? '0d0c631ae9d06a02272b881975f849191dc961281907f5ca7c30e38ba9ee06fb'
        : '1c6ed3e35fa70ab0f33c7e5327ba5075d6612586e9efd71ab7e0dc80b65d9a67',
    );
    return wav;
  }
  const wav = Buffer.alloc(44 + 1_050_000 * 8, 128);
  Buffer.from(
    '524946460000000057415645666d74201000000001000100401f0000401f0000010008006461746100000000',
    'hex',
  ).copy(wav);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.writeUInt32LE(wav.length - 44, 40);
  wav.fill(slot === 'A' ? 90 : 210, 44 + 1_030_000 * 8, 44 + 1_031_000 * 8);
  return wav;
}

test('Clarity plays only the checked interval, then rejects a stale version and a revoked reader', async ({
  page,
}, info) => {
  test.skip(
    process.env.AUDIT_CASE_AUDIO_ENABLED !== 'true' ||
      process.env.VITE_AUDIT_CASE_AUDIO_ENABLED !== 'true',
    'Private Case audio trial requires both switches.',
  );
  test.setTimeout(180_000);
  const journey = await prepareAgentAuditCase(
    page.request,
    'pcm-' + randomUUID().slice(0, 8),
    'mixed-coverage',
  );
  const path = '/audit-assistance/cases/' + journey.caseId + '/audio';
  const headers = { ...manager, 'x-company-context-id': journey.companyId };
  const uploads = async (slot: 'A' | 'B', previous = 'none') => {
    const wav = await syntheticWave(slot);
    const uploaded = await page.request.post(origin + path, {
      headers: {
        ...headers,
        'idempotency-key': randomUUID(),
        'content-type': 'audio/wav',
        'x-audio-previous-version': previous,
        'x-audio-sha256': digest(wav),
      },
      data: wav,
    });
    expect(uploaded.status(), await uploaded.text()).toBe(201);
    const source = record(await uploaded.json());
    const inspected = await page.request.post(origin + path + '/inspections', {
      headers: { ...headers, 'idempotency-key': randomUUID() },
      data: {
        documentId: text(source.documentId),
        versionId: text(source.versionId),
        sha256: digest(wav),
        clipStartMs: 900_000,
        clipDurationMs: 150_000,
        startMs: 130_000,
        endMs: 144_000,
      },
    });
    expect(inspected.status(), await inspected.text()).toBe(201);
    return {
      slot,
      wav,
      version: text(source.versionId),
      receipt: record(await inspected.json()),
    };
  };
  const observations: object[] = [];
  const files: string[] = [];
  page.on('download', (d) => files.push(d.suggestedFilename()));
  const listen = async (source: Awaited<ReturnType<typeof uploads>>) => {
    const article = await openCertificationCase(page, 'clarity', journey, {
      section: 'Dossier pieces',
    });
    const panel = article.getByRole('region', {
      name: 'Case recording',
      exact: true,
    });
    const play = panel.getByRole('button', {
      name: 'Listen 17:10–17:24',
      exact: true,
    });
    await expect(play).toBeVisible({ timeout: 10_000 });
    await expect(panel).toContainText(digest(source.wav).slice(0, 12));
    await expect(panel).toContainText('02:10');
    expect(
      await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    const capture = async (label: string) =>
      panel.screenshot({
        path: info.outputPath(source.slot + '-' + label + '.png'),
        style:
          '.clarity-topbar, .clarity-bottom-bar { position: static !important; } .clarity-skip-link:not(:focus) { visibility:hidden !important; }',
      });
    await capture('ready');
    const click = async () => {
      const reply = page.waitForResponse(
        (r) => new URL(r.url()).pathname === '/api' + path + '/playback',
      );
      await play.focus();
      await play.press('Enter');
      return reply;
    };
    const response = await click();
    expect(response.status()).toBe(200);
    expect(response.headers()).toMatchObject({
      'x-audio-start-ms': '1030000',
      'x-audio-end-ms': '1044000',
      'content-type': 'audio/wav',
      'cache-control': 'private, no-store',
    });
    const player = panel.locator('audio');
    await expect(player).toHaveAttribute('src', /^blob:/u);
    // Inspect the exact blob consumed by the player. Chromium can evict
    // response bodies from its DevTools history during a long shared shard.
    const excerpt = await player.evaluate(async (el) => {
      if (!(el instanceof HTMLAudioElement) || !el.src.startsWith('blob:'))
        throw new Error('Expected the checked audio blob.');
      const bytes = await (await fetch(el.src)).arrayBuffer();
      const sha256 = async (data: ArrayBuffer) =>
        Array.from(
          new Uint8Array(await crypto.subtle.digest('SHA-256', data)),
          (value) => value.toString(16).padStart(2, '0'),
        ).join('');
      return {
        length: bytes.byteLength,
        sha256: await sha256(bytes),
        pcmSha256: await sha256(bytes.slice(44)),
      };
    });
    expect(excerpt.length).toBe(112044);
    expect(excerpt.pcmSha256).toBe(
      digest(source.wav.subarray(44 + 1_030_000 * 8, 44 + 1_044_000 * 8)),
    );
    expect(excerpt.pcmSha256).toBe(source.receipt.pcmSha256);
    await expect
      .poll(() =>
        player.evaluate(
          (el) =>
            el instanceof HTMLAudioElement &&
            !el.paused &&
            el.duration === 14 &&
            el.currentTime > 0.1,
        ),
      )
      .toBe(true);
    const position = await player.evaluate((el) =>
      el instanceof HTMLAudioElement ? el.currentTime : 0,
    );
    await capture('playing');
    if (source.slot === 'A') {
      await panel.getByRole('button', { name: 'Stop', exact: true }).click();
    } else {
      // Observe a real media event, not a timer or a decoded network payload alone.
      const completed = await player.evaluate(
        (el) =>
          new Promise<boolean>((resolve) => {
            el.addEventListener('ended', () => resolve(true), {
              once: true,
              capture: true,
            });
            window.setTimeout(() => resolve(false), 20_000);
          }),
      );
      expect(completed).toBe(true);
    }
    await expect(panel.locator('audio[src]')).toHaveCount(0);
    observations.push({
      slot: source.slot,
      version: source.version,
      original: digest(source.wav),
      fragment: excerpt.sha256,
      frames: excerpt.length - 44,
      position,
      playback: source.slot === 'A' ? 'stopped' : 'ended',
    });
    return async () => {
      const denied = await click();
      expect(denied.status()).toBe(404);
      await expect(play).toHaveCount(0);
      await expect(panel.locator('audio[src]')).toHaveCount(0);
      await expect(panel.getByRole('alert')).toBeVisible();
      await capture('refused');
      observations.push({ slot: source.slot, refused: denied.status() });
    };
  };
  const a = await uploads('A');
  const stale = await listen(a);
  const b = await uploads('B', a.version);
  await stale();
  const revoked = await listen(b);
  const actor = record(
    await (
      await page.request.get(origin + '/access/current-actor', {
        headers: manager,
      })
    ).json(),
  );
  const removal = await page.request.delete(
    origin +
      '/company-received-audit-source-access-assignments/' +
      text(actor.workspaceMembershipId) +
      '/' +
      journey.companyId,
    { headers: { ...approver, 'idempotency-key': randomUUID() } },
  );
  expect(removal.status(), await removal.text()).toBe(200);
  await revoked();
  expect(files).toEqual([]);
  await writeFile(
    info.outputPath('audio-proof.json'),
    JSON.stringify({ caseId: journey.caseId, observations, files }, null, 2),
  );
});
