import { performance } from 'node:perf_hooks';
import {
  DOCUMENT_TEXT_PARSER_VERSION,
  extractDocumentText,
  type TextExtraction,
} from '../document-text-extraction/index.js';

/**
 * The reading step's system boundaries: a monotonic clock for its extraction
 * budget, the extraction worker and the parser version its readings carry.
 * Production always uses `SYSTEM_READING_RUNTIME`; only test wiring replaces
 * it, to make time, slowness and a parser upgrade deterministic.
 */
export const READING_RUNTIME = Symbol('READING_RUNTIME');

export interface ReadingRuntime {
  /** Monotonic milliseconds; only differences between two calls are meaningful. */
  now(): number;
  /**
   * The parser version of every extraction this runtime returns. A stored
   * reading of another version is read again.
   */
  parserVersion(): string;
  /** Extracts one piece; its worker is terminated after `timeoutMs`. */
  extract(input: {
    bytes: Uint8Array;
    kind: 'pdf' | 'docx';
    timeoutMs: number;
  }): Promise<TextExtraction>;
}

export const SYSTEM_READING_RUNTIME: ReadingRuntime = {
  now: () => performance.now(),
  parserVersion: () => DOCUMENT_TEXT_PARSER_VERSION,
  extract: (input) => extractDocumentText(input),
};
