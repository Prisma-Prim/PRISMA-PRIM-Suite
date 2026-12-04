import { once } from 'node:events';
import { createServer } from 'node:http';
import { expect, test as base, type Page } from '@playwright/test';
import { replaceSourceBeforePdfReply } from './document-held-download.fixture';

const pdfPath = '/api/documents/held/content';
const companyId = 'synthetic-company';
type LateEffect = 'none' | 'actor' | 'download';

const test = base.extend<{ proofPage: Page }>({
  proofPage: async ({ page }, use) => {
    const server = createServer((request, response) => {
      switch (request.url) {
        case '/':
          response.writeHead(200, { 'Content-Type': 'text/html' });
          response.end('<!doctype html><title>Held PDF proof</title>');
          break;
        case pdfPath:
          response.writeHead(200, { 'Content-Type': 'application/pdf' });
          response.end('Synthetic immutable PDF bytes');
          break;
        case '/download':
          response.writeHead(200, {
            'Content-Type': 'application/pdf',
            'Content-Disposition': 'attachment; filename="late.pdf"',
          });
          response.end('Synthetic late download');
          break;
        case '/api/replacement':
        case '/api/access/current-actor':
          response.writeHead(200, { 'Content-Type': 'application/json' });
          response.end('{}');
          break;
        default:
          response.writeHead(404);
          response.end();
      }
    });
    const listening = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await listening;
    try {
      const address = server.address();
      if (!address || typeof address === 'string')
        throw new Error('Expected the disposable browser proof server');
      await page.goto(`http://127.0.0.1:${address.port}/`);
      await page.waitForLoadState('networkidle');
      await use(page);
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
    }
  },
});

function holdPdf(
  page: Page,
  replace: () => Promise<void>,
  effect: LateEffect = 'none',
) {
  return replaceSourceBeforePdfReply({
    page,
    path: pdfPath,
    companyId,
    identity: {},
    status: 200,
    beforeRead: async () => {},
    afterCapture: async (response) => {
      expect(await response.text()).toBe('Synthetic immutable PDF bytes');
    },
    start: () =>
      page.evaluate(
        ({ path, company, effect }) => {
          const controller = new AbortController();
          document.addEventListener('retire-pdf', () => controller.abort(), {
            once: true,
          });
          void fetch(path, {
            headers: { 'x-company-context-id': company },
            signal: controller.signal,
          })
            .then(async (reply) => {
              await reply.arrayBuffer();
              if (!reply.ok) return;
              window.setTimeout(() => {
                if (effect === 'actor') void fetch('/api/access/current-actor');
                if (effect === 'download') {
                  const link = document.createElement('a');
                  link.href = '/download';
                  link.download = 'late.pdf';
                  document.body.append(link);
                  link.click();
                }
              }, 150);
            })
            .catch((error: unknown) => {
              if (!controller.signal.aborted) throw error;
            });
        },
        { path: pdfPath, company: companyId, effect },
      ),
    replace,
  });
}

test('completes the held PDF check after a replacement request and a sandboxed subframe commit', async ({
  proofPage,
}) => {
  // Bound the old browser load-state wait so the red run reports its callsite.
  proofPage.setDefaultTimeout(2500);
  await holdPdf(proofPage, async () => {
    await proofPage.evaluate(async () => {
      document.dispatchEvent(new Event('retire-pdf'));
      const replacement = await fetch('/api/replacement');
      await replacement.text();
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', '');
      frame.srcdoc = '<p>Replacement preview</p>';
      const loaded = new Promise<void>((resolve) => {
        frame.addEventListener('load', () => resolve(), { once: true });
      });
      document.body.append(frame);
      await loaded;
    });
  });
});

test('waits for a replacement request to the same URL before releasing the held request', async ({
  proofPage,
}) => {
  let replacementFinished = false;
  let replacementFinishedOnDelivery: boolean | undefined;
  const replacementHeaders = { 'x-synthetic-replacement': 'yes' };
  proofPage.on('response', (response) => {
    const request = response.request();
    if (new URL(request.url()).pathname !== pdfPath) return;
    if (request.headers()['x-synthetic-replacement'])
      replacementFinished = true;
    else replacementFinishedOnDelivery = replacementFinished;
  });
  await proofPage.route(
    (url) => url.pathname === pdfPath,
    async (route) => {
      // Let the usual quiet period elapse while the replacement is still open.
      await new Promise<void>((resolve) => setTimeout(resolve, 750));
      await route.fulfill({
        contentType: 'application/pdf',
        body: 'Replacement',
      });
    },
  );
  await holdPdf(proofPage, async () => {
    const started = proofPage.waitForRequest(
      (request) => request.headers()['x-synthetic-replacement'] === 'yes',
    );
    await proofPage.evaluate(
      ({ path, headers }) => {
        void fetch(path, { headers });
      },
      { path: pdfPath, headers: replacementHeaders },
    );
    await started;
  });
  expect(replacementFinishedOnDelivery).toBe(true);
});

for (const [effect, message] of [
  [
    'actor',
    'An obsolete PDF response cannot replace the current Company Actor',
  ],
  ['download', 'An obsolete PDF response cannot create a browser download'],
] as const) {
  test(`detects a late ${effect} after the held PDF reply is delivered`, async ({
    proofPage,
  }) => {
    await expect(holdPdf(proofPage, async () => {}, effect)).rejects.toThrow(
      message,
    );
  });
}
