/**
 * One request to open an exact version inside its mounted owner. A new object
 * is a new request. The owner ends it once the version is shown, its read
 * failed, or open work refuses it, so it never applies again.
 */
export type VersionOpening = Readonly<{
  versionId: string;
  end: () => void;
}>;
