/**
 * A release description containing this marker ships a security fix: the
 * changelog flags the release and the owner is told to update. The marker is
 * removed from the text people read.
 */
export const SECURITY_FIX_MARKER = "[[security-fix]]";

const MARKER_PATTERN = /[ \t]*\[\[security-fix\]\][ \t]*/gi;

/** A marker between words leaves one space; at a line edge it leaves nothing. */
function markerReplacement(match: string, offset: number, source: string): string {
  const before = source[offset - 1];
  const after = source[offset + match.length];
  return before !== undefined && before !== "\n" && after !== undefined && after !== "\n" ? " " : "";
}

export function hasSecurityFixMarker(body: string): boolean {
  return body.toLowerCase().includes(SECURITY_FIX_MARKER);
}

/** The description without markers, with the blank lines a marker-only line leaves behind collapsed. */
export function stripReleaseMarkers(body: string): string {
  return body.replace(MARKER_PATTERN, markerReplacement).replace(/\n{3,}/g, "\n\n").trim();
}
