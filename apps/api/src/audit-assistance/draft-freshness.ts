interface DraftBinding {
  modelVersion: string;
  caseRevision: number;
  readingSnapshotHash: string;
}

/** Compare the immutable submission with the binding visible to this member now. */
export function draftFreshness(stored: DraftBinding, current: DraftBinding) {
  return {
    modelChanged: stored.modelVersion !== current.modelVersion,
    caseChanged: stored.caseRevision !== current.caseRevision,
    readingChanged: stored.readingSnapshotHash !== current.readingSnapshotHash,
  };
}
