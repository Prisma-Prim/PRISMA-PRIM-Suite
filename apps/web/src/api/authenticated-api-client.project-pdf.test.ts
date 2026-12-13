import { afterEach, expect, it, vi } from 'vitest';
import { deterministicBrowserIdentity } from '../access-composition';
import { createAuthenticatedApiClient } from './authenticated-api-client';

afterEach(() => vi.unstubAllGlobals());

it.each([0, 1])(
  'bounds streamed Project ZIPs at 101 MiB with %i extra bytes',
  async (extra) => {
    const chunk = new Uint8Array(1024 * 1024);
    chunk.set([80, 75, 3, 4]);
    let sent = 0;
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (sent < 101) controller.enqueue(chunk);
          else if (extra && sent === 101) controller.enqueue(new Uint8Array(1));
          else controller.close();
          sent++;
        },
        cancel,
      },
      { highWaterMark: 0 },
    );
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(stream, {
          headers: {
            'content-type': 'application/zip',
            ...(extra ? {} : { 'content-length': String(101 * chunk.length) }),
          },
        }),
    );
    const api = await createAuthenticatedApiClient(
      deterministicBrowserIdentity(),
    );
    const result = await api.downloadSelection(
      '/projects/demo/pdf-bundle',
      '{}',
    );
    expect(result.status).toBe(extra ? 'error' : 'ok');
    if (result.status === 'ok')
      expect(result.value.size).toBe(101 * chunk.length);
    else expect(cancel).toHaveBeenCalledOnce();
  },
);

it('cancels a Project ZIP declared above 101 MiB before reading it', async () => {
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array>({ cancel });
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(stream, {
        headers: {
          'content-type': 'application/zip',
          'content-length': String(101 * 1024 ** 2 + 1),
        },
      }),
  );
  const api = await createAuthenticatedApiClient(
    deterministicBrowserIdentity(),
  );
  expect(
    (await api.downloadSelection('/projects/demo/pdf-bundle', '{}')).status,
  ).toBe('error');
  expect(cancel).toHaveBeenCalledOnce();
});
