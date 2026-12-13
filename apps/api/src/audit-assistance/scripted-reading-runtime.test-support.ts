import { createHash } from 'node:crypto';
import {
  DOCUMENT_TEXT_PARSER_VERSION,
  extractDocumentText,
  type TextExtraction,
} from '../document-text-extraction/index.js';
import type { ReadingRuntime, ReadingSession } from './reading-runtime.js';

/** The sha256 of a piece's bytes, which scripts its extraction. */
function bytesKey(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** A complete one-page reading of this text, as a parser could return it. */
export function scriptedReading(passage: string): TextExtraction {
  return {
    state: 'complete',
    parserVersion: DOCUMENT_TEXT_PARSER_VERSION,
    passages: [
      {
        locator: 'page:1',
        page: 1,
        text: passage,
        sha256: createHash('sha256').update(passage).digest('hex'),
      },
    ],
    issues: [],
    unitsTotal: 1,
    unitsReadable: 1,
  };
}

/** A failed extraction, including a refusal before the worker starts. */
export function failedReading(
  code: 'time_limit' | 'parser_error' | 'source_size_limit',
): TextExtraction {
  return {
    state: 'failed',
    parserVersion: DOCUMENT_TEXT_PARSER_VERSION,
    passages: [],
    issues: [{ code, locator: null }],
    unitsTotal: 0,
    unitsReadable: 0,
  };
}

/** One held extraction: the test sees it start and decides when it ends. */
export class Hold {
  private markStarted = () => {};
  private open = () => {};
  readonly started = new Promise<void>((resolve) => {
    this.markStarted = resolve;
  });
  readonly released = new Promise<void>((resolve) => {
    this.open = resolve;
  });
  start() {
    this.markStarted();
  }
  release() {
    this.open();
  }
}

type Script =
  | { readonly kind: 'answer'; readonly extraction: TextExtraction }
  | { readonly kind: 'slow'; readonly costMs: number };

/**
 * The reading runtime of the REST test wiring: real extraction on a fake
 * monotonic clock, except for the pieces whose exact bytes a test scripted.
 * Only scripted slowness moves the clock, so every budget decision is
 * deterministic. Every extraction reports the runtime's parser version, which
 * a test may change to stand for a parser upgrade. Production always uses the
 * system runtime; nothing here is reachable from configuration.
 */
export class ScriptedReadingRuntime implements ReadingRuntime {
  private readonly scripts = new Map<string, Script>();
  private readonly once = new Map<string, Script[]>();
  private readonly holds = new Map<string, Hold[]>();
  private readonly started = new Map<string, number>();
  private clock = 0;
  private version = DOCUMENT_TEXT_PARSER_VERSION;
  /** The time limit of every extraction started, in order. */
  readonly timeouts: number[] = [];

  /** The extraction of these exact bytes returns this result. */
  answer(bytes: Uint8Array, extraction: TextExtraction) {
    this.scripts.set(bytesKey(bytes), { kind: 'answer', extraction });
  }

  /** The next extraction of these exact bytes returns this result, once. */
  answerNext(bytes: Uint8Array, extraction: TextExtraction) {
    this.next(bytes, { kind: 'answer', extraction });
  }

  /** As {@link slow}, for the next extraction of these exact bytes only. */
  slowNext(bytes: Uint8Array, costMs: number) {
    this.next(bytes, { kind: 'slow', costMs });
  }

  private next(bytes: Uint8Array, script: Script) {
    const key = bytesKey(bytes);
    this.once.set(key, [...(this.once.get(key) ?? []), script]);
  }

  /**
   * Extracting these exact bytes takes `costMs` on the runtime's clock; at
   * its time limit the worker is terminated, as the real one is.
   */
  slow(bytes: Uint8Array, costMs: number) {
    this.scripts.set(bytesKey(bytes), { kind: 'slow', costMs });
  }

  /**
   * The next extraction of these exact bytes waits, once started, until the
   * test releases it: a step the test keeps running as long as it needs.
   */
  holdNext(bytes: Uint8Array): Hold {
    const hold = new Hold();
    const key = bytesKey(bytes);
    this.holds.set(key, [...(this.holds.get(key) ?? []), hold]);
    return hold;
  }

  /** How many extractions of these exact bytes started. */
  extractions(bytes: Uint8Array): number {
    return this.started.get(bytesKey(bytes)) ?? 0;
  }

  /** Later extractions report this parser version, as an upgraded parser would. */
  useParserVersion(version: string) {
    this.version = version;
  }

  now() {
    return this.clock;
  }

  parserVersion() {
    return this.version;
  }

  session(): ReadingSession {
    return {
      extract: (input) => this.extract(input),
      close: () => Promise.resolve(),
    };
  }

  async extract(input: Parameters<ReadingSession['extract']>[0]) {
    this.timeouts.push(input.timeoutMs);
    const key = bytesKey(input.bytes);
    this.started.set(key, (this.started.get(key) ?? 0) + 1);
    const hold = this.holds.get(key)?.shift();
    if (hold) {
      hold.start();
      await hold.released;
    }
    const extraction = await this.scripted(key, input);
    return { ...extraction, parserVersion: this.version };
  }

  private async scripted(
    key: string,
    input: Parameters<ReadingSession['extract']>[0],
  ): Promise<TextExtraction> {
    const script = this.once.get(key)?.shift() ?? this.scripts.get(key);
    if (!script) return extractDocumentText(input);
    switch (script.kind) {
      case 'answer':
        return script.extraction;
      case 'slow':
        this.clock += Math.min(script.costMs, input.timeoutMs);
        return script.costMs < input.timeoutMs
          ? extractDocumentText(input)
          : failedReading('time_limit');
    }
  }
}
