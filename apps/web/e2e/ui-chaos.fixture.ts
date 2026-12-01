import {
  expect,
  test as base,
  type Locator,
  type Page,
  type Request,
  type TestInfo,
  type Frame,
  type ConsoleMessage,
  type Route,
  type CDPSession,
} from '@playwright/test';
import { basename } from 'node:path';
import { removeRoute } from './route-removal';
import {
  CHAOS_SEED_VARIABLE,
  chaosReplayCommand,
  createChaosPlan,
  parseChaosSeed,
} from '../../../scripts/ui-chaos.mjs';

export { expect };

/**
 * Seeded UI chaos (#1376, stage 2 of #1155). An acceptance journey opts in by
 * importing `test` from this file instead of `@playwright/test`. Without the
 * seed that `pnpm verify:journey --chaos` sets, nothing changes. With it, the
 * journey's page gets the seed's perturbations (response delays, a slowed CPU,
 * double submits, back then forward after a section change), and the journey
 * also fails on a console or page error, or on a loading state still shown
 * once the network is idle. The failure names the seed and the command that
 * replays it. The delays add up, so the journey's own time limit stretches
 * by CHAOS_TIMEOUT_FACTOR; the runner lengthens each assertion's wait.
 */
const journeyTest = base.extend<{ chaosOwner: 'journey' | 'sequence' }>({
  chaosOwner: ['journey', { option: true }],
  page: async ({ page, chaosOwner }, use, testInfo) => {
    const value = process.env[CHAOS_SEED_VARIABLE];
    if (value === undefined || chaosOwner === 'sequence') {
      await use(page);
      return;
    }
    const seed = parseChaosSeed(value);
    if (seed === null)
      throw new Error(
        `${CHAOS_SEED_VARIABLE} must be a whole number from 1 to 2147483647.`,
      );
    const chaos = await startChaos(page, testInfo, seed);
    try {
      await use(page);
      await chaos.finish();
    } finally {
      await chaos.dispose();
    }
  },
});
const CHAOS_TIMEOUT_FACTOR = 3;
const setJourneyTimeout = journeyTest.setTimeout;
journeyTest.setTimeout = (timeout: number) =>
  setJourneyTimeout(
    process.env[CHAOS_SEED_VARIABLE] === undefined
      ? timeout
      : timeout * CHAOS_TIMEOUT_FACTOR,
  );
export const test = journeyTest;

/**
 * The page's API requests still pending in its current document. A new
 * document drops the previous one's requests, and under an interception
 * Playwright never reports their end, so they leave the set when the main
 * frame commits the new document.
 */
export function pendingApiRequests(page: Page): ReadonlySet<Request> {
  return observeApiRequests(page).pending;
}

export function observeApiRequests(
  page: Page,
  includes: (request: Request) => boolean = () => true,
) {
  const pending = new Set<Request>();
  let lastActivity = Date.now();
  let navigating = false;
  const requested = (request: Request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame())
      navigating = true;
    else if (
      new URL(request.url()).pathname.startsWith('/api/') &&
      includes(request)
    ) {
      pending.add(request);
      lastActivity = Date.now();
    }
  };
  const navigated = (frame: Frame) => {
    if (frame !== page.mainFrame() || !navigating) return;
    navigating = false;
    pending.clear();
    lastActivity = Date.now();
  };
  const finished = (request: Request) => {
    if (pending.delete(request)) lastActivity = Date.now();
  };
  page.on('request', requested);
  page.on('framenavigated', navigated);
  page.on('requestfinished', finished);
  page.on('requestfailed', finished);
  return {
    pending,
    isIdle: (held?: Request) =>
      (pending.size === 0 ||
        (held !== undefined && pending.size === 1 && pending.has(held))) &&
      Date.now() - lastActivity >= IDLE_MILLISECONDS,
    restartQuietPeriod() {
      lastActivity = Date.now();
    },
    dispose() {
      page.off('request', requested);
      page.off('framenavigated', navigated);
      page.off('requestfinished', finished);
      page.off('requestfailed', finished);
      pending.clear();
    },
  };
}

type ExpectedFailure = { request: Request; reason: string; observed?: string };
const expectedFailures = new WeakMap<Page, ExpectedFailure[]>();

/** Only the exact request deliberately failed by a native fixture is eligible. */
export function expectApiFailure(input: {
  page: Page;
  request: Request;
  reason: string;
}) {
  expectedFailures
    .get(input.page)
    ?.push({ request: input.request, reason: input.reason });
}

/** Chromium's resource line for an HTTP 4xx answer: a deliberate refusal. */
const DELIBERATE_REFUSAL =
  /^Failed to load resource: the server responded with a status of 4\d\d\b/u;
/** The network counts as idle after this long without any request event. */
const IDLE_MILLISECONDS = 500;
export const IDLE_DEADLINE_MILLISECONDS = 15_000;
/** Rendering after the last response gets this long to drop its loading state. */
const LOADING_DEADLINE_MILLISECONDS = 10_000;

type Click = Locator['click'];
type ClickOwner = { click: Click };
type ClickTarget = { kind: 'submit' | 'section' | 'other'; name: string };

// Playwright exposes no hook around a journey's clicks. The supported
// contract used here is the public Locator.click method, shared by every
// locator through its prototype; it is checked before it is wrapped.
function isClickOwner(value: unknown): value is ClickOwner {
  return (
    typeof value === 'object' &&
    value !== null &&
    'click' in value &&
    typeof value.click === 'function'
  );
}

function wait(milliseconds: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
}

async function clickTarget(locator: Locator): Promise<ClickTarget> {
  try {
    return await locator.evaluate(
      (element): ClickTarget => {
        if (
          element instanceof HTMLButtonElement &&
          element.type === 'submit' &&
          element.form !== null
        )
          return { kind: 'submit', name: element.textContent?.trim() ?? '' };
        if (
          element instanceof HTMLAnchorElement &&
          element.closest('nav') !== null &&
          element.hash !== '' &&
          element.origin === window.location.origin &&
          element.pathname === window.location.pathname
        )
          return { kind: 'section', name: element.hash };
        return { kind: 'other', name: '' };
      },
      undefined,
      { timeout: 1_000 },
    );
  } catch {
    // Not attached yet, or not one element: the journey's own click decides.
    return { kind: 'other', name: '' };
  }
}

async function visibleLoadingStates(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    for (const element of document.querySelectorAll('[aria-busy="true"]'))
      if (element.checkVisibility())
        found.push(`aria-busy ${element.tagName.toLowerCase()}`);
    // The interface names a pending state like "Loading Clients…" or
    // "Checking summary availability…", always ending with an ellipsis.
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
    );
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim() ?? '';
      if (
        /^\p{Lu}\p{Ll}+ing\b.*…$/u.test(text) &&
        node.parentElement?.checkVisibility()
      )
        found.push(text);
    }
    return found;
  });
}

declare global {
  interface Window {
    __prismaRecordSandboxHtml?: (owner: string, html: string) => Promise<void>;
    __prismaSandboxHistory?: {
      owner: string;
      flush: () => Promise<void>;
      disconnect: () => void;
    };
  }
}
const sandboxRecorders = new WeakMap<
  Page,
  { owner: string; record: (html: unknown) => void }
>();
const sandboxBindingPages = new WeakSet<Page>();
let sandboxHistorySequence = 0;

/** Record every srcdoc before a replacement can hide a genuinely blocked script. */
function installSandboxHistory(owner: string) {
  if (window !== window.top) return;
  window.__prismaSandboxHistory?.disconnect();
  const publish = window.__prismaRecordSandboxHtml;
  if (typeof publish !== 'function')
    throw new Error('Missing sandbox history binding.');
  const send = publish;
  const seen = new Set<string>();
  const pending = new Set<Promise<void>>();
  let failed = false;
  function remember(html: string | null) {
    if (html === null || seen.has(html)) return;
    seen.add(html);
    const result = send(owner, html);
    pending.add(result);
    void result.then(
      () => pending.delete(result),
      () => {
        failed = true;
        pending.delete(result);
      },
    );
  }
  function collect(element: Element) {
    if (element instanceof HTMLIFrameElement)
      remember(element.getAttribute('srcdoc'));
    for (const frame of element.querySelectorAll('iframe'))
      remember(frame.getAttribute('srcdoc'));
  }
  function changed(records: MutationRecord[]) {
    for (const record of records) {
      if (record.type === 'attributes') remember(record.oldValue);
      if (record.target instanceof Element) collect(record.target);
      for (const node of [...record.addedNodes, ...record.removedNodes])
        if (node instanceof Element) collect(node);
    }
  }
  const observer = new MutationObserver(changed);
  observer.observe(document, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['srcdoc'],
    attributeOldValue: true,
  });
  window.__prismaSandboxHistory = {
    owner,
    async flush() {
      changed(observer.takeRecords());
      await Promise.all([...pending]);
      if (failed) throw new Error('Sandbox source history was not recorded.');
    },
    disconnect: () => observer.disconnect(),
  };
  if (document.documentElement) collect(document.documentElement);
}

export async function startChaos(
  page: Page,
  testInfo: TestInfo,
  seed: number,
  options: { attachmentName?: string } = {},
) {
  const journey = basename(testInfo.file).replace(
    /\.acceptance\.spec\.ts$/u,
    '',
  );
  const replay = chaosReplayCommand(journey, seed);
  const project = testInfo.project.name;
  const plan = createChaosPlan({ seed, scope: `${project} ${testInfo.title}` });
  testInfo.annotations.push({
    type: 'ui-chaos',
    description: `seed ${seed}; ${plan.describe()}; replay: ${replay}`,
  });
  console.log(
    `UI chaos seed ${seed} (${project}): ${plan.describe()}. Replay: ${replay}`,
  );

  let session: CDPSession | undefined;
  if (plan.cpuThrottleRate > 1) {
    session = await page.context().newCDPSession(page);
    await session.send('Emulation.setCPUThrottlingRate', {
      rate: plan.cpuThrottleRate,
    });
  }

  const errors: string[] = [];
  const sandboxTraceChecks: {
    message: string;
    location: ReturnType<ConsoleMessage['location']>;
  }[] = [];
  const trace = testInfo.project.use.trace;
  const traceMode = typeof trace === 'string' ? trace : trace?.mode;
  const snapshotTracing =
    (traceMode === 'on' || traceMode === 'retain-on-failure') &&
    (typeof trace !== 'object' || trace.snapshots !== false);
  const sandboxSources = new Set<string>();
  let sourceHistoryValid = true;
  let sourceScript: string | undefined;
  const sourceOwner = String(++sandboxHistorySequence);
  if (snapshotTracing) {
    sandboxRecorders.set(page, {
      owner: sourceOwner,
      record: (html) => {
        if (typeof html === 'string') sandboxSources.add(html);
        else sourceHistoryValid = false;
      },
    });
    if (!sandboxBindingPages.has(page)) {
      await page.exposeFunction(
        '__prismaRecordSandboxHtml',
        (owner: unknown, html: unknown) => {
          const current = sandboxRecorders.get(page);
          if (current && owner === current.owner) current.record(html);
        },
      );
      sandboxBindingPages.add(page);
    }
    session ??= await page.context().newCDPSession(page);
    await session.send('Page.enable');
    const script = await session.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(${installSandboxHistory.toString()})(${JSON.stringify(sourceOwner)})`,
    });
    sourceScript = script.identifier;
    await page.evaluate(installSandboxHistory, sourceOwner);
  }

  const deliberate: ExpectedFailure[] = [];
  expectedFailures.set(page, deliberate);
  const consoleMessage = (message: ConsoleMessage) => {
    if (message.type() !== 'error' || DELIBERATE_REFUSAL.test(message.text()))
      return;
    if (
      snapshotTracing &&
      message.text() ===
        "Blocked script execution in 'about:srcdoc' because the document's frame is sandboxed and the 'allow-scripts' permission is not set." &&
      message.location().columnNumber === 0 &&
      ((message.location().url === 'about:srcdoc' &&
        message.location().lineNumber >= 0) ||
        (message.location().url === '' && message.location().lineNumber > 0))
    ) {
      sandboxTraceChecks.push({
        message: `console error: ${message.text()}`,
        location: message.location(),
      });
      return;
    }
    const controlledNetworkFailure =
      /^Failed to load resource: (?:net::ERR_[A-Z_]+\b|the server responded with a status of 5\d\d\b)/u.test(
        message.text(),
      );
    const expected = controlledNetworkFailure
      ? deliberate.find(
          (entry) =>
            entry.observed === undefined &&
            entry.request.url() === message.location().url,
        )
      : undefined;
    if (expected) expected.observed = message.text();
    else errors.push(`console error: ${message.text()}`);
  };
  const pageError = (error: Error) => {
    errors.push(`uncaught page error: ${error.message}`);
  };
  page.on('console', consoleMessage);
  page.on('pageerror', pageError);

  const observer = observeApiRequests(page);
  const inFlight = observer.pending;
  let lastActivity = Date.now();
  const touch = () => {
    lastActivity = Date.now();
  };
  page.on('request', touch);
  page.on('requestfinished', touch);
  page.on('requestfailed', touch);

  // Registered before the journey's own routes, so theirs run first and fall
  // back here with their header overrides. The API handles each request when
  // the page sends it, so the server sees the page's own order; only the
  // answer comes back late.
  const delayResponse = async (route: Route) => {
    const request = route.request();
    const delay = plan.responseDelay({
      method: request.method(),
      url: request.url(),
      companyContextId: request.headers()['x-company-context-id'],
    });
    let response;
    try {
      response = await route.fetch();
    } catch {
      // No answer at all, as when the page closes: the request fails.
      await route.abort().catch(() => undefined);
      return;
    }
    await wait(delay);
    // The page may have dropped the request meanwhile; the late answer then
    // reaches nobody.
    await route.fulfill({ response }).catch(() => undefined);
  };
  await page.route('**/api/**', delayResponse);

  const prototype: unknown = Object.getPrototypeOf(page.locator('body'));
  if (!isClickOwner(prototype))
    throw new Error('UI chaos needs the Playwright Locator click method.');
  const click = prototype.click;
  const chaosClick = async function (
    this: Locator,
    options?: Parameters<Click>[0],
  ) {
    if (this.page() !== page) return click.call(this, options);
    const target = await clickTarget(this);
    if (target.kind === 'submit') {
      const handle = await this.elementHandle({ timeout: 1_000 }).catch(
        () => null,
      );
      await click.call(this, options);
      if (handle === null) return;
      if (plan.doubleSubmit(target.name)) {
        // The same button again at once, as the second click of a double
        // click: a button the first click disabled or removed takes nothing.
        const outcome = await handle
          .evaluate((button) => {
            if (!button.isConnected) return 'button gone';
            if (button instanceof HTMLButtonElement && button.disabled)
              return 'button disabled';
            if (!(button instanceof HTMLElement)) return 'not a button';
            button.click();
            return 'clicked again';
          })
          .catch(() => 'page changed');
        plan.log.push({ kind: 'double-submit-outcome', outcome });
      }
      await handle.dispose();
      return;
    }
    if (target.kind === 'section') {
      const before = await page.evaluate(() => window.location.href);
      await click.call(this, options);
      const after = await page.evaluate(() => window.location.href);
      if (after !== before && plan.backAndForward(target.name)) {
        await page.goBack();
        await page.goForward();
        plan.log.push({
          kind: 'back-and-forward-outcome',
          url: await page.evaluate(() => window.location.href),
        });
      }
      return;
    }
    return click.call(this, options);
  };
  prototype.click = chaosClick;

  return {
    async dispose() {
      if (snapshotTracing && !page.isClosed()) {
        await page.evaluate(async (owner) => {
          const history = window.__prismaSandboxHistory;
          if (history?.owner !== owner) return;
          const flushed = history.flush();
          history.disconnect();
          await flushed;
          delete window.__prismaSandboxHistory;
        }, sourceOwner);
        if (session && sourceScript)
          await session.send('Page.removeScriptToEvaluateOnNewDocument', {
            identifier: sourceScript,
          });
      }
      if (sandboxRecorders.get(page)?.owner === sourceOwner)
        sandboxRecorders.delete(page);
      if (prototype.click === chaosClick) prototype.click = click;
      page.off('console', consoleMessage);
      page.off('pageerror', pageError);
      page.off('request', touch);
      page.off('requestfinished', touch);
      page.off('requestfailed', touch);
      observer.dispose();
      if (expectedFailures.get(page) === deliberate)
        expectedFailures.delete(page);
      if (!page.isClosed()) {
        await removeRoute(page, '**/api/**', delayResponse);
        if (session)
          await session.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      }
      if (session) {
        try {
          await session.detach();
        } catch (error) {
          if (!page.isClosed()) throw error;
        }
      }
    },
    async finish(result?: { check: boolean }) {
      // A journey that already failed keeps its own error first.
      const checked =
        result?.check ?? testInfo.status === testInfo.expectedStatus;
      const states: string[] = [];
      if (checked) {
        const deadline = Date.now() + IDLE_DEADLINE_MILLISECONDS;
        while (
          (inFlight.size > 0 ||
            Date.now() - lastActivity < IDLE_MILLISECONDS) &&
          Date.now() < deadline
        )
          await wait(100);
        if (inFlight.size > 0)
          states.push(
            `${inFlight.size} API requests still pending after ${IDLE_DEADLINE_MILLISECONDS / 1000} s`,
          );
        else {
          let loading = await visibleLoadingStates(page);
          const loadingDeadline = Date.now() + LOADING_DEADLINE_MILLISECONDS;
          while (loading.length > 0 && Date.now() < loadingDeadline) {
            await wait(250);
            loading = await visibleLoadingStates(page);
          }
          states.push(
            ...loading.map(
              (state) =>
                `loading state still shown with the network idle: ${state}`,
            ),
          );
        }
      }
      // Read after the waits: a late answer can still raise an error.
      // Snapshot instrumentation itself can emit this diagnostic. Qualify once
      // after settling, without recursively inspecting frames from console events.
      if (snapshotTracing) {
        try {
          await page.evaluate(async (owner) => {
            const history = window.__prismaSandboxHistory;
            if (!history || history.owner !== owner)
              throw new Error('Missing current sandbox source history.');
            await history.flush();
          }, sourceOwner);
        } catch {
          sourceHistoryValid = false;
        }
      }
      const sandboxProof =
        sandboxTraceChecks.length === 0 || !sourceHistoryValid
          ? {
              qualified: false,
              previews: 0,
              observedSources: sandboxSources.size,
            }
          : await page
              .locator('iframe')
              .evaluateAll(
                (frames, observed: string[]) => {
                  const current: string[] = [];
                  for (const frame of frames) {
                    const html = frame.getAttribute('srcdoc');
                    if (frame.getAttribute('sandbox') !== '' || html === null)
                      return {
                        qualified: false,
                        previews: frames.length,
                        observedSources: observed.length,
                      };
                    current.push(html);
                  }
                  const sources = [...observed, ...current];
                  const inert =
                    sources.length > 0 &&
                    sources.every((html) => {
                      const preview = new DOMParser().parseFromString(
                        html,
                        'text/html',
                      );
                      if (
                        preview.querySelector(
                          'script,iframe,object,embed,meta[http-equiv="refresh"]',
                        )
                      )
                        return false;
                      return Array.from(preview.querySelectorAll('*')).every(
                        (element) =>
                          Array.from(element.attributes).every(
                            (attribute) =>
                              !/^on/iu.test(attribute.name) &&
                              !/javascript\s*:/iu.test(attribute.value),
                          ),
                      );
                    });
                  return {
                    qualified: inert,
                    previews: frames.length,
                    observedSources: observed.length,
                  };
                },
                [...sandboxSources],
              )
              .catch(() => ({
                qualified: false,
                previews: 0,
                observedSources: sandboxSources.size,
              }));
      const sandboxTraceDiagnostics = sandboxTraceChecks.map((diagnostic) => ({
        ...diagnostic,
        ...sandboxProof,
      }));
      const allErrors = [
        ...errors,
        ...sandboxTraceDiagnostics
          .filter((proof) => !proof.qualified)
          .map((proof) => proof.message),
      ];
      const problems = checked ? [...allErrors, ...states] : [];
      await testInfo.attach(options.attachmentName ?? 'ui-chaos.json', {
        contentType: 'application/json',
        body: JSON.stringify(
          {
            seed,
            replay,
            project,
            plan: plan.describe(),
            errors: allErrors,
            sandboxTraceDiagnostics,
            expectedFailures: deliberate.map((entry) => ({
              method: entry.request.method(),
              path: new URL(entry.request.url()).pathname,
              reason: entry.reason,
              observed: entry.observed ?? null,
            })),
            pending: [...inFlight].map(
              (request) =>
                `${request.method()} ${new URL(request.url()).pathname}`,
            ),
            log: plan.log,
          },
          null,
          2,
        ),
      });
      if (problems.length > 0)
        throw new Error(
          `UI chaos seed ${seed} (${project}): ${problems.join('; ')}. Replay: ${replay}`,
        );
    },
  };
}
