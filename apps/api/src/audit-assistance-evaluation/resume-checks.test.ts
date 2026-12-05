import { describe, expect, it } from 'vitest';
import {
  repeatedPieces,
  rereadAfter,
  resumeChecks,
  type ProcessedPiece,
} from './resume-checks.js';

function piece(
  pieceId: string,
  state = 'readable',
  reason: string | null = null,
): ProcessedPiece {
  return { pieceId, state, reason };
}

describe('the resume checks', () => {
  it('allow the one retry of a piece whose reading failed transiently', () => {
    for (const reason of ['time_limit', 'parser_error'])
      expect(
        repeatedPieces([piece('a', 'failed', reason), piece('b'), piece('a')]),
      ).toEqual([]);
    // The retry may fail again: it is still the one retry.
    expect(
      repeatedPieces([
        piece('a', 'failed', 'time_limit'),
        piece('a', 'failed', 'time_limit'),
      ]),
    ).toEqual([]);
  });

  it('flag any other repeat: a finished piece, a deterministic failure, a third reading', () => {
    expect(repeatedPieces([piece('a'), piece('a')])).toEqual([piece('a')]);
    for (const reason of [
      'no_native_text',
      'text_not_storable',
      'source_unavailable',
    ])
      expect(
        repeatedPieces([piece('a', 'failed', reason), piece('a')]),
      ).toEqual([piece('a')]);
    expect(
      repeatedPieces([
        piece('a', 'failed', 'time_limit'),
        piece('a', 'failed', 'time_limit'),
        piece('a'),
      ]),
    ).toEqual([piece('a')]);
    expect(repeatedPieces([piece('a', 'partial'), piece('a')])).toEqual([
      piece('a'),
    ]);
  });

  it('let a resuming client read again only a piece that failed transiently', () => {
    const retried = piece('a');
    const again = piece('b');
    expect(
      rereadAfter(
        [piece('a', 'failed', 'time_limit'), piece('b')],
        [piece('c'), retried, again],
      ),
    ).toEqual([again]);
  });

  it('count a retried piece once against the uploads, and its two receipts as one piece', () => {
    const checks = resumeChecks('R', {
      uploads: 2,
      receipts: [
        { key: 'k1', processed: [piece('a', 'failed', 'time_limit')] },
        { key: 'k2', processed: [piece('b'), piece('a')] },
      ],
      readings: ['ra', 'rb'],
      steps: [
        { processed: [piece('a', 'failed', 'time_limit')] },
        { processed: [piece('b'), piece('a')] },
      ],
    });
    expect(checks.filter((check) => !check.met)).toEqual([]);
    // A piece never processed is still missing, whatever the retries.
    expect(
      resumeChecks('R', {
        uploads: 3,
        receipts: [
          { key: 'k1', processed: [piece('a', 'failed', 'time_limit')] },
          { key: 'k2', processed: [piece('b'), piece('a')] },
        ],
        readings: ['ra', 'rb'],
        steps: [],
      })
        .filter((check) => !check.met)
        .map((check) => check.subject),
    ).toEqual([
      'R: each piece processed by one step receipt, or two for the one retry of a transient failure',
      'R: one reading per piece',
    ]);
  });
});
