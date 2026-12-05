import { performance } from 'node:perf_hooks';
import {
  extractDocumentText,
  type TextExtraction,
} from '../document-text-extraction/index.js';

/**
 * The reading step's two system boundaries: a monotonic clock for its
 * extraction budget and the extraction worker. Production always uses
 * `SYSTEM_READING_RUNTIME`; only test wiring replaces it, to make time and
 * slowness deterministic.
 */
export const READING_RUNTIME = Symbol('READING_RUNTIME');

export interface ReadingRuntime {
  /** Monotonic milliseconds; only differences between two calls are meaningful. */
  now(): number;
  /** Extracts one piece; its worker is terminated after `timeoutMs`. */
  extract(input: {
    bytes: Uint8Array;
    kind: 'pdf' | 'docx';
    timeoutMs: number;
  }): Promise<TextExtraction>;
}

export const SYSTEM_READING_RUNTIME: ReadingRuntime = {
  now: () => performance.now(),
  extract: (input) => extractDocumentText(input),
};
