import { expect, it } from 'vitest';
import { draftFreshness } from './draft-freshness.js';

it('marks a superseded form model while preserving matching Case and reading evidence', () => {
  const submitted = {
    modelVersion: 'prisma-iso22000-2018-application/v1',
    caseRevision: 4,
    readingSnapshotHash: 'a'.repeat(64),
  };
  expect(
    draftFreshness(submitted, {
      ...submitted,
      modelVersion: 'prisma-iso22000-2018-application/v2',
    }),
  ).toEqual({ modelChanged: true, caseChanged: false, readingChanged: false });
});
