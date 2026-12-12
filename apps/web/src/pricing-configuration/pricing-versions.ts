import type { PricingResponse } from './use-pricing-requests';

type Version = {
  id: string;
  state: 'CURRENT' | 'SCHEDULED' | 'SUPERSEDED';
  versionNumber: number;
};

type Scope<V> = { current: V | null; headVersionNumber: number | null };
type Page<V> = { items: V[]; nextCursor?: string };

export type PricingView<V extends Version, S extends Scope<V>> =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'changing' }
  | {
      kind: 'ready';
      scope: S;
      scheduled: V[];
      versions: V[];
      nextCursor?: string;
      olderPage: 'idle' | 'loading' | 'error';
    };

const loadPasses = 3;

/**
 * A Pricing Rule or Tariff publication, start or end can fall between reads.
 * Retry only a complete but inconsistent pass. The owner's native decoders
 * decide which scope and pages belong to this selection.
 */
export async function readPricingVersions<
  V extends Version,
  S extends Scope<V>,
>({
  signal,
  readScope,
  readPage,
  isScope,
  isPage,
}: {
  signal: AbortSignal;
  readScope: () => Promise<PricingResponse | undefined>;
  readPage: (cursor?: string) => Promise<PricingResponse | undefined>;
  isScope: (value: unknown) => value is S;
  isPage: (value: unknown) => value is Page<V>;
}): Promise<PricingView<V, S> | undefined> {
  for (let pass = 1; pass <= loadPasses; pass += 1) {
    const scopeResult = await readScope();
    if (!scopeResult || signal.aborted) return;
    const pageResult = await readPage();
    if (!pageResult || signal.aborted) return;
    if (
      scopeResult.status !== 200 ||
      !isScope(scopeResult.body) ||
      pageResult.status !== 200 ||
      !isPage(pageResult.body)
    )
      return { kind: 'error' };

    const scope = scopeResult.body;
    const firstPage = pageResult.body;
    // Successors start strictly later. Complete the schedule through the
    // first non-scheduled version, while keeping history on its first page.
    const listed = [...firstPage.items];
    let oldest = listed.at(-1);
    let cursor = firstPage.nextCursor;
    while (cursor && oldest?.state === 'SCHEDULED') {
      const olderThan = oldest.versionNumber;
      const next = await readPage(cursor);
      if (!next || signal.aborted) return;
      if (
        next.status !== 200 ||
        !isPage(next.body) ||
        next.body.items.length === 0 ||
        !next.body.items.every((version) => version.versionNumber < olderThan)
      )
        return { kind: 'error' };
      listed.push(...next.body.items);
      oldest = next.body.items.at(-1);
      cursor = next.body.nextCursor;
    }

    if (
      (firstPage.items[0]?.versionNumber ?? null) === scope.headVersionNumber &&
      listed.every(
        (version) =>
          (version.state === 'CURRENT') === (version.id === scope.current?.id),
      )
    )
      return {
        kind: 'ready',
        scope,
        scheduled: listed
          .filter((version) => version.state === 'SCHEDULED')
          .sort((left, right) => left.versionNumber - right.versionNumber),
        versions: firstPage.items,
        olderPage: 'idle',
        ...(firstPage.nextCursor ? { nextCursor: firstPage.nextCursor } : {}),
      };
  }
  return { kind: 'changing' };
}

export type ValidationKey =
  | 'validation'
  | 'effectiveFromPast'
  | 'effectiveFromNotAdvancing'
  | 'windowGap'
  | 'versionExhausted'
  | 'idempotencyConflict';

// The publication endpoint's named refusals besides the stale head, by status
// and code. Each commits nothing, so it is a definite answer: it resolves an
// unresolved publication, and the kept draft is published again under a new
// key. An idempotency conflict is one of them, since repeating its key could
// only repeat it. Any answer not named here stays uncertain.
export const publicationRejections: ReadonlyMap<string, ValidationKey> =
  new Map([
    ['400:VALIDATION_ERROR', 'validation'],
    ['400:EFFECTIVE_FROM_PAST', 'effectiveFromPast'],
    ['400:EFFECTIVE_FROM_NOT_ADVANCING', 'effectiveFromNotAdvancing'],
    ['409:EFFECTIVE_WINDOW_GAP', 'windowGap'],
    ['409:VERSION_EXHAUSTED', 'versionExhausted'],
    ['409:IDEMPOTENCY_CONFLICT', 'idempotencyConflict'],
  ]);
