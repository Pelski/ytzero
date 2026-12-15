import { canonicalVersionKey, compareVersions, isReleaseNewer } from "./version";
import { hasSecurityFixMarker, stripReleaseMarkers } from "../../shared/releaseMarkers";

export interface GitHubReleaseSummary {
  version: string;
  name: string;
  publishedAt: string;
  url: string;
  notes: string[];
  /** The release description as written on GitHub (GitHub-flavoured Markdown). */
  body: string;
  /** The description carries the `[[security-fix]]` marker. */
  securityFix: boolean;
}

interface GitHubRelease {
  tag_name?: unknown;
  name?: unknown;
  body?: unknown;
  published_at?: unknown;
  html_url?: unknown;
  draft?: unknown;
  prerelease?: unknown;
}

export function releaseNotesFromBody(body: unknown): string[] {
  if (typeof body !== "string") return [];
  return body
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^[-*]\s+/.test(line))
    .map((line) => line.replace(/^[-*]\s+/, ""));
}

const MAX_RELEASE_BODY_CHARS = 20_000;

/** The Markdown release description, bounded so a release cannot bloat the update check response. */
export function releaseBody(body: unknown): string {
  return typeof body === "string" ? stripReleaseMarkers(body.replace(/\r\n?/g, "\n")).slice(0, MAX_RELEASE_BODY_CHARS) : "";
}

export function parseGitHubReleases(value: unknown): GitHubReleaseSummary[] {
  if (!Array.isArray(value)) return [];
  const seenVersions = new Set<string>();
  const releases = value
    .filter((release): release is GitHubRelease => (
      typeof release === "object"
      && release !== null
      && release.draft !== true
      && release.prerelease !== true
      && typeof release.tag_name === "string"
    ))
    .filter((release) => {
      const key = canonicalVersionKey(release.tag_name as string);
      if (key === null || seenVersions.has(key)) return false;
      seenVersions.add(key);
      return true;
    })
    .map((release) => ({
      version: release.tag_name as string,
      name: typeof release.name === "string" && release.name ? release.name : release.tag_name as string,
      publishedAt: typeof release.published_at === "string" ? release.published_at : "",
      url: typeof release.html_url === "string" ? release.html_url : "https://github.com/Pelski/ytzero/releases",
      notes: releaseNotesFromBody(typeof release.body === "string" ? stripReleaseMarkers(release.body) : release.body),
      body: releaseBody(release.body),
      securityFix: typeof release.body === "string" && hasSecurityFixMarker(release.body),
    }));

  return releases.sort((left, right) => compareVersions(right.version, left.version) ?? 0);
}

export function releasesNewerThan(currentVersion: string, releases: GitHubReleaseSummary[]) {
  return releases.filter((release) => isReleaseNewer(currentVersion, release.version) === true);
}

/** The newest not-yet-installed release that fixes a security issue. */
export function pendingSecurityRelease(currentVersion: string, releases: GitHubReleaseSummary[]) {
  return releasesNewerThan(currentVersion, releases).find((release) => release.securityFix) ?? null;
}
