/** PRISMA and its MCP adapter compare the full Client Legal Entity name literally. */
export function foldedLegalName(value: string): string {
  return value.trim().toLowerCase();
}

/** A continuation already has visible matches on the preceding page. */
export function namedSearchAction(
  matchesOnPage: number,
  hasOtherMatches: boolean,
) {
  if (hasOtherMatches || matchesOnPage > 1) return 'ask_member';
  return matchesOnPage === 1 ? 'select_dossier' : 'no_match';
}
