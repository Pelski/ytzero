---
name: release
description: Cut a YT Zero release (container image, native archive, release notes) from a calendar tag such as 2026.12.11. Use when asked to make, prepare, tag or publish a release, or to write release notes for one.
---

# Releasing YT Zero

Releases in `Pelski/ytzero` are **immutable once published**: text, files and the tag can't change afterwards, and a
version number can never be reused. The agent therefore only ever creates a **draft** and pushes the tag; the
**Publish Container Image** workflow builds the image, uploads the native archive and publishes the draft itself. It
fails if the release is already published.

Never run `gh release create` without `--draft`, and never `gh release edit --draft=false`.

## Version and tag

- `YYYY.MM.N`: year, two-digit month, revision from 1 each month. **No `v` prefix.** Examples: `2026.12.10`,
  `2027.01.1`. The workflow rejects anything else.
- Next version: the latest tag (`git tag --sort=-creatordate | head -1`); same month → revision + 1, new month → `.1`.
- Remotes: `github` = `Pelski/ytzero` (public, releases), `private` = Gitea `git.wdomciu.pl/pelski/ytzero` (day-to-day
  work, Renovate). Both must end up on the same `main`.

## 1. Prepare `main`

1. Working tree clean (`git status -sb`). Bring in anything new on `private` first
   (`git fetch private && git log --oneline main..private/main`; rebase onto it).
2. Commit with the eval `commit` namespace (not `git add`/`git commit`); include lockfiles changed by `bun install`
   with `d.take(path)` in the same commit.
3. **Author e-mail must be the GitHub noreply address** or GitHub rejects the push with `GH007`:
   `git config user.email 6849315+Pelski@users.noreply.github.com`. Check before pushing:
   `git log --format='%h %ae %ce' github/main..main`. Renovate commits from Gitea (`renovate@wdomciu.pl`) are fine.
   If a commit carries a private address, rewrite only commits not yet on GitHub
   (`git rebase github/main --rebase-merges -x '<amend --reset-author when %ae is private>'`), confirm the tree is
   unchanged (`git diff <old-sha> main --stat` is empty), then `git push --force-with-lease=main:<old-sha> private main`.
4. Local checks for what changed since the last tag (`git log --oneline <last-tag>..main`): `cd app && bun x tsc --noEmit
   && bun test src`, `cd ui && bun x tsc --noEmit && bun test`, `bun run check:large-files`,
   `bun run check:database-migrations`; for UI copy also `bun test ui/src/i18nCatalog.test.ts ui/src/i18nFormatting.test.ts`.
   Never run `bun run check:precommit` / `check:validate`.
5. Push `main` to `private` and `github` in one go per remote (parallel Gitea runs race on the runner's action cache).
6. Wait until GitHub CI on that exact commit is green. The tag run does not re-run the full test suite, so `Validate`
   is the only full check of what gets released:
   ```sh
   sha=$(git rev-parse main)
   id=$(gh run list -R Pelski/ytzero -w Validate --commit "$sha" -L 1 --json databaseId -q '.[0].databaseId')
   gh run watch "$id" -R Pelski/ytzero --exit-status
   ```
   Red CI: read `gh run view "$id" -R Pelski/ytzero --log-failed`, fix, push, wait again. A test that fails only
   sometimes is a bug to fix (often a random value in the test, e.g. a "tampered" token that can equal the real one),
   not a reason to re-run; repeat it locally (`for i in $(seq 50); do bun test <file> || break; done`).

## 2. Write the notes and get approval

Show the owner the full title and text (markdown code block) **before** creating anything, and use exactly the
approved text. Style, following earlier releases (`gh release view <tag> -R Pelski/ytzero`):

- **Title:** `YYYY.MM.N - <Short name>`, two or three words (`2026.12.10 - Stronger walls`).
- **Opening paragraph:** what the release is about, in plain English, for someone who runs it at home.
- **Sections** as needed: `## Security`, `## Improvements`, `## Fixes`. Bullets start with a **bold short phrase**, then
  one or two sentences on what changes for the user. Not too technical: no internal names, jobs, refactors, CI, agents.
  Mention settings by their place in the UI (Settings → … → *Name*).
- Say what to do when behaviour changes; use `> [!WARNING]` for anything that needs action before updating,
  `> [!IMPORTANT]` for strong advice.
- Reference issues and discussions as `(#123)`; advisories as `GHSA-xxxx-xxxx-xxxx` (the in-app changelog links them).
- A release that fixes a security problem ends with a line `[[security-fix]]`: the app removes the marker from the
  text, flags the release in Settings → Changelog and shows the owner a red notice on the home page.
- English only. Check every claim against the code; nothing that isn't in the tag.

## 3. Draft, tag, let CI publish

```sh
gh release create X --repo Pelski/ytzero --draft --target main --title "X - Short name" --notes-file notes.md
git tag X "$(git rev-parse main)"
git push github X
```

Then watch the tag's run and confirm the result:

```sh
id=$(gh run list -R Pelski/ytzero -w "Publish Container Image" --branch X -L 1 --json databaseId -q '.[0].databaseId')
gh run watch "$id" -R Pelski/ytzero --exit-status
gh release view X -R Pelski/ytzero --json isDraft,assets -q '"draft="+(.isDraft|tostring)+" "+([.assets[].name]|join(","))'
```

Expect `draft=false` and `ytzero-X.tar.gz` plus `ytzero-X.tar.gz.sha256`. Also check the `Validate` run on `main`.

If the run fails before publishing: read `gh run view <id> --log-failed`, fix on `main`, delete the draft
(`gh release delete X --yes`) and the tag (`git tag -d X; git push github :refs/tags/X`), then tag the fixed commit.
Once published, nothing can be replaced: cut the next revision.

## 4. Afterwards

- Report to the owner in Polish: version, title, what was published, run results.
- Security releases: the repository advisories (`gh api repos/Pelski/ytzero/security-advisories`) should be published
  with the new version as the patched one; ask the owner before publishing them.

## Don'ts

- Don't publish a release yourself, and don't create one without `--draft`.
- Don't tag before the owner approved the text, or a commit whose local checks or GitHub `Validate` run aren't green.
- Don't add a `v` to tags; don't reuse a version that was ever published, even if deleted.
- Don't push commits with a private e-mail to `github`.
