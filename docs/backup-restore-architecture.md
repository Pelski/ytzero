# Portable backup and restore architecture

Status: design contract for issue #58. This document describes the intended
implementation and is normative for future persistent features.

## Decision summary

YT Zero should support two different backup stories and name them clearly:

1. **Portable backup** in the UI — selective, versioned, safe to inspect and
   restore into another installation. The downloaded file is a ZIP archive
   named `ytzero-backup-YYYY-MM-DD.zip`.
2. **Exact instance backup** — stop YT Zero and copy the `data/` directory. With
   SQLite this captures the database, passkeys, download cookies, cached images,
   and downloaded media exactly as stored on disk. PostgreSQL deployments must
   additionally back up the external database with operator-provided tools.

A single JSON file is not the right container for the portable backup. JSON is
the right representation for its manifest and small sections, while large
collections should use JSON Lines and binary assets should remain files. A ZIP
container lets all of those travel as one file without coupling the portable
format to SQLite's internal schema.

The portable importer must operate on domain objects, never by dumping and
replaying database tables. Tables mix durable preferences, rebuildable cache,
runtime state, and secrets. For example, `plugin_state` contains both a real
Discovery preference (`blocked_terms`) and derived terms (`last_terms`).

## Product surface

The admin-only `/restore` destination is named **Backup and restore** and is
linked from **Settings → Dangerous**. It contains two top-level operations:

- **Export backup** — choose a preset, profiles, and data categories, then
  download the archive.
- **Restore backup** — upload, analyze, choose profile mappings and categories,
  preview the exact changes, then commit.

Child profiles cannot access either operation. In v1, portable export and
restore are admin-only because they can expose or modify other profiles' data
and instance-wide configuration. A current-profile-only export can be added
later without changing the archive format. Owner-only state stays owner-only
during a restore: unless the primary profile runs it, the
`instance.access-control` and `profile.access-control` sections and any source
profile that resolves to the primary profile are skipped with a warning. A
restore never marks the primary profile as a child profile.

## Export presets and categories

Presets are conveniences; the archive records the exact selected sections.

### Configuration only

- instance appearance and non-secret global settings
- enabled plugin list and portable plugin settings
- selected profiles' preferences

### Setup and organization (recommended)

Everything in Configuration only, plus:

- profiles and avatars
- channel subscriptions and per-channel overrides
- followed YouTube playlists
- tags, manual tag assignments, auto-tag rules, and filter rules
- personal playlists, membership, and playlist rules
- shared channel custom names, portable automatic-download overrides, and
  operator-defined publication/refresh schedules

### Full personal data

Everything in Setup and organization, plus:

- queue/archive state, likes, watched flags, and playback progress
- watch history
- video bookmarks, their timestamps, and notes
- optional Insights/Pulse history
- optional Discovery feedback

### Custom

Show the same categories grouped by **Instance** and by profile. Users select
which profiles to export and can enable or disable each category. Dependencies
are selected automatically and explained. For example, playlist membership or
watch history requires a minimal referenced-video index.

Downloaded media is never silently included. It can be many gigabytes and is
not portable across arbitrary download directory layouts. The UI should link
to the exact-instance `data/` backup documentation when the user needs it.
The small `.ytz.json` recovery sidecars stored beside downloaded
media are machine-bound download-library metadata: they are excluded together
with downloaded media from portable backups, but enable safe reconnection after
the entire download directory is moved. Their filenames share the media base so
file managers keep each pair together; older ID-only sidecar names remain
readable. A missing sidecar is backfilled in place for a healthy completed
download whose current database path still exists; this does not re-download
the media. Legacy media without a sidecar may be reconnected only through one
unambiguous known YouTube video ID in its path. Unidentified files are never
treated as disposable application data.
Folder-backed local channels are machine-bound instance data. `local_channels`
stores an administrator-selected, canonical absolute server path and scan time;
`local_videos` stores stable local video identifiers, direct-child filenames,
file size and mtime. The referenced MP4/M4V/WebM files remain in the operator's
folder, not in `data/`; even an exact-instance database backup requires a
separate copy/mount of that folder at the same path. Scanning skips symlinks and
subdirectories; serving a file rechecks the canonical parent and rejects paths
outside it. Local channel/video identifiers use `local:` and are not YouTube
identifiers. Local subscriptions, tag associations, playlists, video state,
history and bookmarks that refer to those IDs are machine-bound personal data:
portable sections omit those relationships and their minimal video seeds.
Restore never invents an empty YouTube channel in place of a local folder;
selective replace retains existing local subscriptions, video state, history,
bookmarks, tag relationships and playlist memberships on the target instance.
The existing portable schema versions stay unchanged because no local-channel
payload is exported. Other YouTube content in the same selected categories
retains its normal portable behavior. Scan results and missing-file flags are
rebuildable catalog state, while the folder path and media themselves cannot be
reconstructed from a portable archive.

## Archive format

Example layout:

```text
manifest.json
instance/settings.json
instance/access-control.json
instance/channels.jsonl
profiles/index.json
profiles/<profile-uuid>/settings.json
profiles/<profile-uuid>/feed-builder.json
profiles/<profile-uuid>/notification-preferences.jsonl
profiles/<profile-uuid>/access-control.json
profiles/<profile-uuid>/downloads.json
profiles/<profile-uuid>/subscriptions.jsonl
profiles/<profile-uuid>/followed-playlists.jsonl
profiles/<profile-uuid>/tags.jsonl
profiles/<profile-uuid>/rules.jsonl
profiles/<profile-uuid>/playlists.jsonl
profiles/<profile-uuid>/video-state.jsonl
profiles/<profile-uuid>/history.jsonl
profiles/<profile-uuid>/bookmarks.jsonl
profiles/<profile-uuid>/analytics/*.jsonl
plugins/<plugin-id>/global.json
plugins/<plugin-id>/profiles/<profile-uuid>.json
plugins/social/activity.json
library/channels.jsonl
library/referenced-videos.jsonl
assets/avatars/<profile-uuid>.<ext>
```

Small bounded documents use JSON. Potentially large sequences use JSONL so the
server can stream export/import without holding the complete backup in memory.
Archive paths are fixed by the format; arbitrary paths from a manifest are not
trusted.

### Manifest

The manifest is the first and only required entry:

```json
{
  "format": "ytzero.portable-backup",
  "formatVersion": 1,
  "createdAt": "2026-07-25T10:30:00.000Z",
  "appVersion": "2026.08.1",
  "sourceInstallationId": "uuid",
  "exportPreset": "setup",
  "profiles": [
    { "id": "profile-uuid", "name": "Default", "isChild": false }
  ],
  "sections": [
    {
      "id": "profile.subscriptions",
      "schemaVersion": 1,
      "profileId": "profile-uuid",
      "path": "profiles/profile-uuid/subscriptions.jsonl",
      "records": 42,
      "bytes": 12345,
      "sha256": "hex"
    }
  ]
}
```

`formatVersion` versions the container and manifest. Every section also has a
`schemaVersion` so it can migrate independently. Importers must reject a newer
unsupported container version, migrate known older section versions, and show
a warning for unknown optional sections. Checksums are integrity checks, not a
digital signature.

Do not export raw local integer primary keys as object identity. YouTube
channel/video/playlist IDs are already portable natural keys. User-created
objects need stable UUIDs (profiles, tags, personal playlists, and any future
entity whose identity must survive re-import). Existing rows receive a UUID
during the migration/backfill. Relationships inside the archive use those
UUIDs.

## Data classification

The following is the current source-of-truth classification. A feature that
adds persistent data must update this list and the backup registry described
below.

Cluster runtime tables are transient state and are never portable:
`auth_flows` contains single-use, five-minute OIDC/WebAuthn challenges and
ten-minute native-TV device pairing requests;
`child_lock_sessions` contains expiring server-side unlock tokens;
`playback_activity` and `child_pin_failures` contain short-lived child-safety
coordination state; and `app_events` is a short-lived cross-replica SSE
notification log. `cluster_instances` is the ephemeral process heartbeat and
safe runtime-configuration snapshot used by the cluster dashboard. The
`downloads.worker_id` and
`downloads.worker_heartbeat_at_ms` fields are transient queue ownership rather
than portable download state. They are intentionally excluded from every
backup section. Durable `auth_sessions`, including profile- or account-scoped
bearer sessions issued to a paired television with a rolling 30-day inactivity
expiry, remain instance-local authentication state and are likewise excluded.
Device codes, bearer tokens, and the television's saved instance URL are never
part of a portable backup.

Bonjour discovery results and health probes are transient device state, cleared
when leaving the instance picker. `YTZERO_DISCOVERY`, `YTZERO_DISCOVERY_NAME`
`YTZERO_DISCOVERY_PORT` and `YTZERO_DISCOVERY_URL` are machine-bound deployment environment variables,
not database settings or portable configuration. DNS-SD publishes only a public
service name, host, port and protocol metadata. No profile, session, device code
or credential is announced. Selecting a result uses the existing device pairing
and secure-store adapters; discovery introduces no persistent entity or backup
section.

Native playback tickets are transient secrets held only in `MediaTicketStore`
process memory. A ticket binds one video and transport to a profile and its
existing TV session, expires after fifteen minutes without renewal, and is
revoked when playback closes. Session revocation or profile switching invalidates
its access. Neither tickets nor their parent session tokens enter a backup,
settings catalogue, diagnostics payload, or persistent file. Restarting the
server requires a new ticket; multi-worker deployments must keep the ticket and
media requests on the issuing worker, as with the existing in-memory HLS jobs.

Cast and AirPlay receivers use the same `MediaTicketStore`. A web session
exchanges itself for a ticket that lives six hours, because the TV keeps
fetching ranges and segments without the browser. It is still bound to that
session (or, on instances without login, revoked once login is enabled) and is
never persisted or exported.

The adaptive YouTube request budget (`youtube_traffic_state` in `settings`) is
machine-bound, rebuildable runtime state. It holds the learned
requests-per-minute rate, the last refused rate, 24 hours of five-minute
request counters and the latest budget adjustments for this server's egress
address. It is not in the portable settings allowlist, is never exported, and a
missing or discarded value restarts learning from the default budget.

The native player's resume position and duration reuse the portable personal
state in `profile.video-state`; completion reuses the existing watched/history
adapters. There is no new serialized shape or backup version. Incognito playback
does not write that personal state (child profiles always retain safety tracking).
Playback buffers, selected tracks and the current play/pause state are transient.
The TV session queue is transient React state, capped at 100 unique video IDs
and cleared on process exit, instance/session/profile changes and incognito
changes. Its ordering, current selection and native AVKit menu are never written
to SecureStore, the database or portable backups. Next/previous resolution uses
the existing versioned playback-context API. Starting playback records history
and the durable source context through the existing profile adapters; the server
continues to exclude `kind: "session"` contexts. Existing feed continuation
preferences remain portable configuration in `profile.settings`. No adapter,
serialized shape or backup version changes for the TV queue.
Reduced motion/transparency follow the device's system preferences and add no
server setting.
Preparation of incompatible native-player files reuses the existing
mobile-playback conversion job. Its bounded in-memory completion cache is
transient, expires after one minute and is invalidated by source mtime/size.
The converted media itself remains in the existing
`mobile-playback` H.264/AAC cache. HTTP 202
preparation status is transient; it adds no new portable entity or setting.

Seek-preview ("trickplay") sprite sheets for downloaded videos are a
rebuildable machine-local cache: `<base>.trickplay-NNN.jpg` and
`<base>.trickplay.json` sit beside the media, are renamed and deleted with it,
are excluded from portable backups together with the media and are generated
again on demand when missing. Whether they are prepared (`downloads_trickplay_enabled`)
and their base interval (`downloads_trickplay_interval`, 10/15/30/60 seconds)
are administrator-owned portable configuration in `instance.downloads`; older
archives without them restore the defaults (10 seconds; on, except on low-power
hosts — two usable cores, or an ARM board with up to four — where previews
start off).

Public sharing is instance-local security state. `public_share_policy` contains
the default-off installation-wide kill switch, while `public_shares` contains
plaintext bearer tokens, owners, targets and the per-link local-media grant.
Neither table is exposed through settings or diagnostics, and neither is
included in any portable backup section. An exact stopped-instance backup (or
the corresponding PostgreSQL database backup) preserves both tables. Access
control groups may carry the separate `public_sharing` capability as portable
configuration; because the normal profile-role defaults omit it, an older
archive with no such capability restores with public sharing denied.

The Invidious-compatible API (`app/src/compat/invidious`) keeps two secret,
machine-bound tables, neither of which is exposed through settings, diagnostics
or any portable backup section. `invidious_compat_policy` holds the default-off
administrator switch (overridden by `YTZERO_INVIDIOUS_COMPAT`, which is itself
never exported) and the random key that signs media and caption links;
`invidious_client_tokens` holds one row per client token with a profile id, a
label, timestamps and the SHA-256 digest of the token. The token itself is
returned once in the creation response and is never stored, logged or
retrievable again; revoking deletes the row. Signed links expire on their own
within three hours. An exact stopped-instance (or PostgreSQL) backup preserves
both tables; a portable restore never recreates tokens, so apps must be given
new ones. `invidiousBackup.test.ts` asserts that a full portable archive
contains no token, digest, signing key or label.

### Portable configuration and organization

- `settings`: only registered, non-secret global settings. Exclude Child Lock
  hashes and every authentication secret or activation setting.
  The configured IANA timezone is portable instance configuration; it controls
  displayed dates, scheduling, local log timestamps, daily rotation, child
  limits, and Insights/Pulse day and hour aggregation without depending on the
  host or browser timezone.
  When the machine-bound `TZ` environment variable contains a valid IANA zone,
  it overrides this portable value at runtime and the saved value remains
  dormant for a future start without `TZ`. The environment override itself is
  never exported or restored.
  Access-control groups, their user-defined order, granted capability keys and the configured
  default group are portable instance configuration in the versioned
  `instance.access-control` section. They use stable group UUIDs. Administrator
  grants remain local and are never exported.
  External identity mappings (OIDC group-to-role rules, trusted-proxy group
  headers and their fallback roles) are instance-local authentication
  configuration and are never exported. They reference access-control groups
  by stable UUID at runtime, are removed when the referenced role is deleted,
  and never overwrite a profile's portable manual role assignment.
  Enabling Child Lock and its PIN remain local and are never exported.
- `user_settings`: registered settings for selected profiles.
  The interface language is portable per-profile presentation configuration. It
  is a bounded code from the application language catalogue; restore accepts
  older archives and normalizes an unknown code to English. The expanded
  catalogue is recorded by `profile.settings` schema v7, while schemas 1–6
  remain readable.
  The YouTube video-title language is portable per-profile presentation
  configuration. It is either `profile` (the default, dynamically following
  the interface language) or a bounded language from the same catalogue.
  Invalid restored values normalize to `profile`. This setting is recorded by
  `profile.settings` schema v8; schemas 1–7 remain readable and retain the
  default when the key is absent.
  Player and caption language preferences are portable per-profile presentation
  configuration. The default `profile` sentinel follows the interface language
  dynamically; explicitly selected language codes remain pinned. Resolve the
  sentinel before constructing YouTube embed/extension settings or download
  subtitle preferences. Older backups retaining explicit `en` stay pinned.
  The custom playback-speed option list is bounded portable per-profile
  presentation configuration. It stores at most 16 unique values from 0.1 to
  4 with up to two decimal places; built-in speeds are omitted from the stored
  list. Restore normalizes invalid data to an empty list. This setting is
  recorded by `profile.settings` schema v9; schemas 1–8 remain readable and use
  the application default when the key is absent.
  `watch_show_comments` is a portable per-profile presentation preference with
  `disabled`, `scroll`, and `auto` modes. Legacy boolean values remain readable:
  `0` maps to disabled and `1` maps to the historical scroll-to-load behavior.
  The enum is recorded by `profile.settings` schema v10; schemas 1–9 remain
  readable. This also includes `feed_sort`, the portable per-profile choice
  between publication and first-seen chronology, and `channel_posts_tab`, the
  opt-in presentation preference for Community Posts on channel pages. Comment
  payloads remain transient; the persisted Community Post catalog and its
  synchronization state are rebuildable cache data. Neither is exported.
  `keep_watched_in_feed` is portable per-profile feed presentation
  configuration. It defaults to disabled. When enabled, completed inbox videos
  remain in the chronological feed and partially watched inbox videos keep their
  chronological position instead of moving to the Continue watching shelf;
  feed continuation likewise includes those partials but still skips completed
  videos. Watched state and archive state stay independent. It is recorded by
  `profile.settings` schema v11.
  Schemas 1–10 remain readable: merge retains the target value when the key is
  absent, while replace uses the disabled application default.
  `watch_autoplay_on_load` is portable per-profile playback configuration in
  `profile.settings` schema v13. It defaults to on, matching the watch page's
  behaviour before the preference existed; the web player attempts playback on
  opening a video, subject to browser policy. Schemas 1–12 remain readable:
  replace uses the enabled default when the key is absent, and merge retains
  the target's existing value.
  `feed_day_dividers` is portable per-profile feed presentation configuration
  in `profile.settings` schema v14. It defaults to off; when enabled the main
  feed is split under day labels for the past week and one Earlier group.
  Restore normalizes any value other than `1` to off. Schemas 1–13 remain
  readable: replace uses the disabled default when the key is absent, and merge
  retains the target's existing value.
  `scheduled_progress_placement` is portable per-profile feed presentation
  configuration in `profile.settings` schema v15: where a scheduled video that
  was started but not finished is listed on the main feed — `scheduled` (the
  Scheduled shelf only, the default and historical behaviour), `continue`
  (Continue watching only) or `both`. Restore normalizes an unknown value to
  `scheduled`. Schemas 1–14 remain readable: replace uses the `scheduled`
  default when the key is absent, and merge retains the target's existing value.
  `watch_comments_limit` is portable per-profile playback configuration in
  `profile.settings` schema v16: how many comments, replies included, the first
  load on a watch page fetches (50, 100, 200, 500 or 1000; default 100). "Load
  more" refetches with a larger limit for that page only and stores nothing.
  Restore normalizes an invalid value to 100. Schemas 1–15 remain readable:
  replace uses the default when the key is absent, and merge retains the
  target's existing value.
  `ui_font` is portable per-profile presentation configuration in
  `profile.settings` schema v17: the interface font family name chosen under
  Display → Appearance (empty = the built-in stack). It is a bare family name,
  never a CSS fragment; restore trims it and falls back to the default for a
  value that is not a plain name (letters, digits, spaces and `-_.'&+`, up to
  100 characters). The font list and detected installed fonts are computed by
  the browser and never exported. The browser also keeps a copy of the last
  applied font in `localStorage` (`uiFont`) only to paint it before settings
  load; that copy is a rebuildable cache, never exported or restored. Schemas
  1–16 remain readable: replace uses the default when the key is absent, and
  merge retains the target's value.
  `surface_material` is portable per-profile presentation configuration in
  `profile.settings` schema v21: how cards and panels are drawn, chosen under
  Display → Appearance. Values: `default` (the flat look; the default), and the
  materials `crystal`, `frost`, `dew`, `silk`, `smoke`, `ember`, `nacre`,
  `onyx` and `brushed`. Restore normalizes any other value to `default`. The
  browser keeps a copy of the last applied material in `localStorage`
  (`surfaceMaterial`) only to paint it before settings load; that copy is a
  rebuildable cache, never exported or restored. Schemas 1–20 remain readable:
  replace uses `default` when the key is absent, and merge retains the target's
  value.
  `surface_tint` and `surface_tint_strength` are portable per-profile
  presentation configuration in `profile.settings` schema v22: an optional light
  colour wash over cards and panels (never the page), independent of the
  material. `surface_tint` is empty (off, the default) or a six-digit hex colour,
  stored lowercase; `surface_tint_strength` is an integer percentage from 2 to 40
  (default 12). Restore lowercases a valid colour and turns anything else off,
  clamps an out-of-range integer into 2–40 and restores an unreadable strength as
  12. The browser keeps a copy of the applied tint in `localStorage`
  (`surfaceTint`) only to paint it before settings load; that copy is a
  rebuildable cache, never exported or restored. Schemas 1–21 remain readable:
  replace uses `""` and 12 when the keys are absent, and merge retains the
  target's values.
  `seasonal_theme` is portable per-profile presentation configuration in
  `profile.settings` schema v20: the seasonal decoration chosen under
  Display → Appearance. Values: `auto` (the default; the theme whose date window
  contains today in the instance time zone), `off`, or a fixed theme shown on
  any day — events `christmas`, `newyear`, `valentines`, `halloween`, `easter`,
  `stpatricks`, `aprilfools`, `earthday`, `starwars`, `pride`, `childrensday`,
  `party`, and atmospheres `winter`, `spring`, `summer`, `autumn`, `rain`,
  `space`, `ocean`, `retro`. Automatic windows: Christmas 24–30 Dec, New Year
  31 Dec–1 Jan, Valentine's 13–14 Feb, St. Patrick's 17 Mar, April Fools' 1 Apr,
  Earth Day 22 Apr, Star Wars Day 4 May, Children's Day 1 Jun, Halloween 25–31
  Oct, and Easter Saturday–Monday (computed per year). Fixed windows never
  overlap; when Easter coincides with one of them the fixed date wins. Restore
  normalizes any other value to `auto`.
  Four companion keys are portable with it. `seasonal_particles` is where the
  particles are drawn: `screen` (over the page), `background` (default, behind
  page content), `topbar` (confined to the top bar) or `off`; any other value
  restores as `background`. `seasonal_logo` (`1` default, `0`) restyles the logo
  mark and adds the small accessory during a theme; any other value restores as
  `1`. `seasonal_theme_hidden` is a JSON array of theme ids the profile never
  wants automatically (they never activate in `auto` and are left out of the
  theme picker unless selected); restore drops unknown ids, collapses
  duplicates and stores the canonical order.
  `seasonal_theme_schedule` customises when each theme is active in `auto`: a
  JSON object (default `{}` = the built-in windows above) mapping a theme id to
  `{"from":"MM-DD","to":"MM-DD"}` (inclusive, may wrap the year end, real
  calendar days only; `02-29` is valid and reads as `02-28` in a non-leap
  year), or `null` for never automatic. Easter takes `{"before":n,"after":m}`
  (0–14 days around Easter Sunday) instead. A theme absent from the object uses
  its built-in window; atmospheres have none but can be given one. Automatic
  resolution is layered: the first non-hidden event whose window contains today
  wins (priority order: Christmas, New Year, Valentine's, St. Patrick's, April
  Fools', Earth Day, Star Wars Day, Children's Day, Halloween, Pride, Party,
  Easter), otherwise the first non-hidden atmosphere (Winter, Spring, Summer,
  Autumn, Rain, Space, Ocean, Retro) whose window contains today, otherwise no
  theme. Restore drops entries with an unknown theme or an invalid window, keeps
  valid ones in canonical order and treats anything unreadable as `{}`. Schemas
  1–19 remain readable: replace uses each default (`background`, `1`, `[]`,
  `{}`) when a key is absent, and merge retains the target's values.
  `channel_open_sync` is portable per-profile configuration for what opening a
  channel page does on its own: `off` (the historical passive behaviour),
  `recent` (a quick pass over the channel's latest uploads), or `full` (the same
  deep history scan as the full-sync action in the channel's dropdown). Restore normalizes an unknown
  value to `off`. It is recorded by `profile.settings` schema v12; schemas 1–11
  remain readable: merge retains the target value when the key is absent, while
  replace uses the `off` application default. The sync cooldowns that keep an
  automatic page-open sync from repeating are runtime behaviour derived from
  channel refresh timestamps, which are rebuildable cache and never exported.
  `audio_track` is portable per-profile playback configuration for which audio
  plays, streams and is downloaded when a video has dubbed tracks: `dubbed` (the
  track in the profile language, the default) or `original` (the source track
  yt-dlp ranks first). Restore normalizes an unknown value to `dubbed`. It is
  recorded by `profile.settings` schema v23; schemas 1–22 remain readable: merge
  retains the target value when the key is absent, while replace uses the
  `dubbed` application default. Audio already in a downloaded file is part of
  that file and is not changed by restoring the setting.
  `video_title` is portable per-profile appearance configuration for which title
  videos show: `translated` (the title localised into the profile language, the
  default) or `original` (the creator's uploaded title, falling back to the
  stored title when none was recorded). Restore normalizes an unknown value to
  `translated`. It is recorded by `profile.settings` schema v24; schemas 1–23
  remain readable: merge retains the target value when the key is absent, while
  replace uses the `translated` application default.
  Feed-builder configuration is portable personal configuration in the separate versioned `profile.feed-builder` section. It references portable tag and personal-playlist UUIDs plus channel and followed-playlist IDs, so that section depends on the corresponding organization sections. Its revision is preserved for optimistic concurrency; expired composed-feed session snapshots are rebuildable cache and are never exported.
  The visibility of the child-watching shortcut is also a portable per-profile
  presentation preference. It defaults to visible; live child activity remains
  transient and is never included in a backup.
  DeArrow title and thumbnail enablement are independent portable per-profile
  presentation settings and both default to disabled. Replacements are fetched
  on demand; they do not overwrite library metadata or become portable profile data.
  The video-card action visibility mode is portable per-profile presentation
  configuration. It defaults to the historical hover behaviour and may instead
  keep actions visible over the thumbnail, show them in an always-visible bar
  below the thumbnail, require the overflow button, delay hover activation by
  three seconds, or leave actions to the video page.
  The versioned video-card action-button configuration is also portable
  per-profile presentation configuration. It stores only the ordered set of
  bounded action identifiers and their visibility; it contains no video or
  playlist identifiers. This shape is part of `profile.settings` schema v3;
  older backups remain valid, with the current value retained on merge or the
  application default used after a replace restore when the key is absent.
  Watch-later scheduling is fixed in first position and has a dedicated
  visibility switch outside the reorderable action list. Restore and remove
  cannot be hidden but may be reordered; playlist, local-download, and
  audio-mode actions are hidden by default.
  The versioned video-card swipe-device configuration is portable per-profile
  presentation configuration. It independently enables the reject/mark-watched
  gesture on desktop, tablet, and mobile devices, with all three enabled by
  default to preserve the historical interaction. It stores no detected device
  data; device classification is computed locally by the browser.
  The video-card hover-preview mode is portable per-profile presentation
  configuration in `profile.settings` schema v4. It selects disabled,
  downloaded-only, or all-video previews and defaults to all videos. Active
  hover state, media buffers, and YouTube player instances are transient and
  never exported. Older backups retain the target value on merge and use the
  application default after a replace restore.
  Keyboard-shortcut overrides are bounded, versioned portable per-profile
  presentation configuration in `profile.settings` schema v5. Only known
  action identifiers and normalized key chords are accepted; defaults are not
  serialized as overrides, so newly introduced actions inherit their current
  defaults. An older backup leaves the target shortcuts unchanged on merge and
  restores application defaults on replace when this key is absent.
  Context-aware continuation preferences are portable configuration: whether
  list playback is disabled, waits for confirmation, or starts automatically,
  plus whether it follows the visible list order or walks it in reverse. The
  active playback queue itself is transient router state and is never exported.
  The session play queue is browser `sessionStorage` state scoped to one tab.
  Its temporary playback context is accepted only while resolving the next or
  previous item; it is never stored on `user_videos`, exported, or restored.
  Sidebar navigation entries may be visible, kept under the overflow disclosure,
  or completely hidden. This bounded tri-state is portable configuration in
  `profile.settings` schema v6. Older backups retain their two-state meaning.
- `notification_preferences`: portable per-profile notification configuration,
  serialized through `profile.notification-preferences` schema v1. It contains
  the profile-wide master switch, category defaults, and explicit overrides
  keyed by stable YouTube channel or playlist IDs. Generated notification rows,
  read state, and deduplication keys remain transient and are not exported.
  Overrides for the `tag_rule` category are keyed by a local auto-tag rule id,
  which is not a portable identity, so those source rows are excluded from the
  archive. A restored installation applies the profile's `tag_rule` category
  default to every rule until the profile overrides one again.
- `notification_delivery`: a secret. Apprise URLs, webhook endpoints, and ntfy
  topics routinely embed bot tokens, chat identifiers, and webhook signatures,
  so a profile's delivery targets and its forwarding switch never leave the
  installation in any category. A restored profile starts with external
  forwarding off and no targets.
- `plugin_notifications_apprise_server_url` and
  `plugin_notifications_ntfy_server_url`: machine-bound provider connection
  settings edited under Notifications. They may contain connection credentials
  and are excluded from every archive.
- `plugin_notifications_public_base_url`: machine-bound deployment metadata
  edited under Notifications and excluded from portable backup. It can be
  reconstructed from the target installation or its `APP_URL` environment
  variable.
- Personal playlist membership is portable organization data. Its source
  addition timestamp and stable playlist position are included in
  `profile.playlists` schema v2. Older schema v1 archives restore membership in
  their serialized order, while existing target membership remains unchanged
  during a merge.
- A personal playlist's offline policy (`none`, automatic download, or
  automatic download with cleanup protection) is portable configuration in
  `profile.playlists` schema v3. Queue entries, media files, and the derived
  playlist-protection rows remain machine-bound runtime state and are rebuilt
  from that policy. Older archives default a newly restored playlist to `none`
  and leave an existing target playlist's policy unchanged during merge.
- A personal playlist's optional download-quality override (`best`, `1440p`,
  `1080p`, `720p`, or `480p`) is portable configuration in
  `profile.playlists` schema v4. `null` inherits the profile download default.
  Older archives inherit for a new or replace restore and leave an existing
  target playlist's override unchanged during merge.
- A followed YouTube playlist's equivalent offline policy is portable
  configuration in `profile.followed-playlists` schema v2. Schema v1 archives
  remain readable and default to no automatic download. Its download queue,
  media files, and profile-scoped protection rows are derived machine-bound
  runtime state and are rebuilt from the policy and fetched playlist membership.
- The equivalent followed-playlist download-quality override is portable
  configuration in `profile.followed-playlists` schema v3, with the same
  inheritance and old-backup merge behavior as personal playlists.
- `user_playlists.video_sort` is portable configuration in `profile.playlists`
  schema v5 (`videoSort`). `null` means the owner never picked an order. Older
  archives keep an existing target playlist's order during merge and leave new
  or replaced playlists without one.
- `user_followed_playlists.video_sort` is portable per-profile configuration owned
  by `profile.followed-playlists` schema v4. Web and TV use this preference for
  browsing and playback; explicit sort query parameters override only a request.
  The existing stable YouTube playlist ID and profile mapping identify the value.
  Merge/replace restore the selected value idempotently. Older v1–v3 archives
  remain supported: a missing value preserves an existing preference during merge
  and defaults to `oldest` for new or replaced follows. An archive excluding this
  section contains no playlist sort preferences and leaves them unchanged.
- A profile's assigned access-control group and explicit allow/deny overrides
  are portable configuration in `profile.access-control`. Merge updates only
  selected mapped profiles; replace clears just their overrides and assignment.
  Older archives carrying `profile_admin_only_areas` are converted to a
  migration group during restore. An archive without an access-control section
  never clears the destination policy during merge.
  This includes the player screenshot format, quality, and filename template;
  they are portable presentation preferences and contain no captured image data.
  It also includes YT Zero Enhance enablement, replacement-control preference,
  frame-step FPS, and screenshot encoding quality. The authenticated watch page
  embeds only these safe presentation values for the browser extension and
  never includes secrets or raw profile records.
- `plugins`: enabled state for known plugins.
- `plugin_settings` and global `plugin_<id>_*` settings: only through each
  plugin's backup adapter and normal value validation.
- `download_settings`: portable configuration owned by the built-in downloads
  feature, serialized through the versioned `profile.downloads` section rather
  than through plugin adapters. The profile's enabled state, automation rules,
  and non-secret per-profile preferences are included. Administrator-owned
  shared settings use domain keys named `downloads_*` and are serialized once
  through `instance.downloads`. Download cookies, downloaded media, queue
  progress, and physical file paths remain excluded.
  The per-profile **Default player** preference is portable configuration in
  `profile.downloads` schema v5. It chooses the YouTube embed or a direct,
  memory-only HLS stream (with a progressive MP4 fallback). Signed source URLs,
  request headers, MP4 indexes, HLS playlists, range buffers, and active player
  state are transient and never exported. Streaming creates no download row or
  media file and does not change the serialized preference. Older archives restore the
  historical `youtube` default.
  Downloads' per-profile **Include Shorts** preference is portable
  configuration. It controls automatic feed and Watch later downloads; manual
  downloads remain an explicit, separate action.
  The per-profile download schedule (enabled state, selected start weekdays,
  start time, and end time) is portable configuration in
  `profile.downloads` schema v2. It uses the instance's portable IANA timezone
  at runtime. Queue membership and active download progress remain transient;
  older schema v1 archives leave an existing target schedule unchanged during
  merge, while a fresh or replace restore uses the disabled default with all
  weekdays and the `23:00`–`07:00` window.
  The per-profile **Download past live streams** preference is portable
  configuration and defaults to disabled. When enabled, completed stream
  archives may be selected by Watch later and automatic download rules;
  active and upcoming streams remain ineligible.
  The per-profile **Pre-download upcoming videos** count
  (`prefetch_next_playlist_video`, 0–10) is portable configuration in
  `profile.downloads` and defaults to 0 (disabled). Schemas v3–v5 stored an
  on/off value; their `0` and `1` restore as "off" and "one video". Schema v6
  allows larger counts. While watching a personal playlist, a YouTube playlist,
  or Watch later, it queues that many following videos; it does not persist the
  playback queue or export download queue membership.
  The downloads domain section includes the per-profile older-device
  compatibility preference as portable configuration. It affects only future
  files, selecting H.264 video and AAC
  audio in an MP4 container; downloaded media itself remains machine-bound and
  excluded from portable backups.
  Restore remains compatible with archives that stored this payload as the
  former `plugins.downloads` profile adapter (schema v4) and used the downloads
  row in `instance.plugins` as its enabled flag.
  Social's instance adapter schema v3 stores its feature toggles and child
  access policy, including the administrator-owned Watch together toggle that
  defaults to disabled. A v2 backup has no Watch together field and therefore
  leaves the target installation's current value unchanged. The removed
  reaction allow-list is ignored when restoring v1; chosen emoji belong to the
  Social activity section instead.
  Social's profile adapter schema v3 also stores a bounded, ordered list of up
  to 6 recently used emoji and the selected emoji skin tone. Both are portable
  per-profile picker preferences, contain no post or profile identifiers, and
  are validated on restore. The recent list replaces the target profile's
  previous list; a v2 backup has no skin-tone field and therefore leaves the
  target profile's current preference unchanged (new profiles default to the
  neutral tone).
- `users`: display name, color, avatar reference, order, and child/adult role.
  Exclude usernames, hashes, OIDC subjects, the OIDC issuer/subject a mapped
  profile is bound to (`oidc_issuer`, `oidc_sub`; machine-bound security state
  that is meaningless for another identity provider), proxy mappings, and PIN
  hashes.
- `user_channels`: subscriptions and portable per-channel playback/caption/
  members-only overrides. The per-channel Shorts main-feed opt-in is portable
  configuration in `profile.subscriptions` schema v2; older v1 archives inherit
  the profile default. The profile-wide Shorts feed mode is portable
  configuration in `profile.settings` schema v2. Its legacy `0` and `1` values
  retain their existing meanings, `selected` enables channel opt-ins, and
  `disabled` removes Shorts content and controls throughout that profile's UI.
- `user_followed_playlists`: followed playlist ID and feed preference.
- `tags`, `channel_tags`, manual `video_tags`, `auto_tag_rules`. Independent
  per-tag feed filtering and filter-bar visibility are portable organization
  configuration in `profile.tags` schema v2. Older v1 backups preserve the
  target filter-bar visibility on merge and use visible tags on replace.
- `filter_rules`.
- `user_playlists`, `user_playlist_videos`, `user_playlist_rules`.
- shared channel choices such as `custom_title` and the explicit automatic
  download threshold override.
- `download_rules`: portable per-profile automation configuration. Rules use
  stable UUIDs and stable YouTube channel/playlist identifiers. Required and
  excluded keywords and the optional minimum/maximum duration bounds
  (`max_duration_seconds`, 0 = no limit; absent in older backups, restored as
  no limit) are configuration; rule previews and queue decisions are
  transient. Merge restore updates matching UUIDs idempotently within the
  mapped profile.
- profile avatars after MIME, size, and image validation. Uploaded and restored
  raster images are normalized to a metadata-free 256×256 WebP asset; this is
  an implementation detail of the existing `profile.avatar` schema v1 section.
  Older PNG/JPEG/WebP archives remain accepted and are normalized during
  restore, while export continues to carry the current binary asset unchanged.
- stable `portable_uuid` values on profiles, tags, personal playlists, and
  bookmarks are
  object identity metadata and travel only through their owning domain section.

### Portable personal state (opt-in)

- `user_videos`: queue/archive state, bucket, show time, progress, watched, and
  liked state. This also includes the versioned resume-playback context: a
  source descriptor and its filters, never a captured list of video IDs.
  Portable contexts reference tags and personal playlists by stable UUID;
  restore drops a context whose referenced source cannot be mapped rather than
  broadening it to a different queue.
- `history`.
- `bookmarks`: one profile-owned return point per video, including a stable
  UUID, playback timestamp, short note, and creation/update timestamps. It is
  serialized through `profile.bookmarks` schema v1; merge is an idempotent
  upsert by target profile and video, while replace clears the selected
  profile's bookmarks before restoring them.
- Social activity is portable personal state in the optional, versioned
  `plugin.social.activity` domain section. It contains stable post and comment
  UUIDs, shared video identifiers, plain-text bodies, arbitrary single-grapheme
  emoji reactions, local comment likes, and resolved profile mentions. Actors and mentioned profiles
  are referenced by portable profile UUID, never local integer IDs. Export is
  limited to selected profiles and posts authored by them; restore is ordered
  (posts, comments, reactions/likes, mentions), idempotent, and skips records
  whose mapped profile or referenced video is unavailable. Merge preserves
  existing activity, while replace removes Social activity owned by mapped
  profiles before restoring it.
- `recommendation_feedback` if Discovery preferences are selected.
- `watch_time_log`, `scheduling_event_log`, `watch_tag_time_log`, and
  `sponsorblock_skip_log` if Insights/Pulse history is selected.
- minimal channel/video metadata for objects referenced by the selected state.
  This is a rehydration seed, not the entire cached feed/library. The referenced
  video record includes both its displayed title and the uploader's title
  (`library.referenced-videos` schema v2); older v1 records without the latter
  remain importable with unknown provenance until the next metadata refresh.

### Rebuildable or transient — never portable by default

- full `videos`, `video_creators`, fetched channel metadata, chapters, channel
  playlist cache, and `channel_playlist_videos`, except minimal referenced
  records described above. `videos.uploader_title` is rebuildable YouTube
  catalog provenance: RSS, oEmbed and player metadata identify the uploader's
  title while translated channel/watch headings determine the display title.
  It is only portable as part of a referenced-video seed. YouTube availability
  tombstones and their last-check timestamps are rebuildable catalog state and
  are not exported; a restored referenced-video seed is checked again by
  normal channel synchronization.
  `videos.embeddable` is nullable rebuildable player-response metadata: unknown
  rows retain NULL, while an explicit YouTube embed refusal selects the direct
  stream before any iframe mounts. This server-specific availability fact is
  not exported in minimal referenced-video records and is fetched again when
  metadata refreshes after restore.
- Shorts classification retry metadata on `videos` (`short_check_attempts`,
  `short_check_attempted_at`, and `short_check_next_attempt_at`) is likewise
  rebuildable local scheduler state. It is never exported, including in minimal
  referenced-video records, and is recreated by normal synchronization.
- `channel_posts` and `channel_post_sync_state`; posts are a shared, normalized
  local catalog fetched again from YouTube, while attempt/success timestamps and
  errors are machine-local scheduler state
- `discovery_recommendations`
- derived Discovery `last_terms`
- `update_check_state`, `notifications` (including derived Social alerts), `bulk_undo`
- adaptive feed scheduler attempt timestamps, detected cadence, and failure
  counters on `channels` (operator-defined publication weekdays and refresh
  time are portable configuration instead)
- pending child time requests and one-day child time extras
- active/expired authentication sessions
- the per-profile transcript language remembered in browser `sessionStorage`;
  it is a transient convenience for the current browser session and is never
  written to server settings, exported, or restored
- uploaded archives and analysis plans in `restore-sessions`; these are
  short-lived staging files for an in-progress portable restore
- active Social Watch together rooms, participant presence, playback
  synchronization state, and session chat messages
- in-progress download jobs, errors, output paths, and temporary playlist-name
  and requested-quality context used to render or select local files
- `user_playlist_download_protections`; these cleanup guards are derived from
  portable playlist policies and local download ownership, then rebuilt rather
  than serialized
- `download_owners`, which is profile-scoped runtime ownership/visibility for
  shared local files and is rebuilt by future download requests rather than
  exported as portable configuration
- image cache, Deno's yt-dlp JavaScript-solver cache, and other network-derived cache
- the yt-dlp update channel, automatic-update interval, and last-attempt timestamp;
  these control a machine-installed executable and remain machine-local. A
  missing channel means nightly; an explicit stable/nightly selection is never
  overwritten or migrated
- the container-managed yt-dlp binary in `/data/bin/yt-dlp` and its adjacent
  pending-channel-reconciliation marker; these are machine-bound executable
  state, excluded from portable backups, but included when an operator makes
  an exact Docker/Railway `/data` backup
- successful transcript payloads cached in memory for 30 minutes, isolated by
  profile, video, and subtitle language; failures are never cached
- `portable_object_mappings` restore bookkeeping and automatic pre-restore
  SQLite safety snapshots (local recovery data, not portable archive content)
- `schema_migrations` database-engine migration bookkeeping and SQLite planner
  statistics (`sqlite_stat*`); both are local implementation metadata and are
  rebuilt or maintained by the active engine rather than exported

### Secrets and machine-bound data — excluded in v1

- Apple TV profile linking is machine-bound device configuration, never a
  server profile setting. `ytzero.tv.system-profiles-enabled.v1` is a default-off
  device switch in Expo SecureStore's user-independent tvOS Keychain.
  `ytzero.tv.preferred-profile.v1` is a versioned UserDefaults record containing
  only a local connection ID and the target profile UUID; tvOS separates it for
  each system user through the Runs as Current User entitlement. It contains no
  Apple identity, profile name, PIN, or authentication token. Unknown versions,
  a different connection ID, or a deleted profile require a new selection.
  The existing `users.portable_uuid` is exposed as `uuid` by the profile API;
  it remains owned by the existing portable profile adapter and confers no access.
- TV connections use versioned SecureStore records:
  `ytzero.tv.connection.v1` contains the normalized origin, local connection ID,
  and an optional **account-scoped** bearer in the user-independent Keychain;
  `ytzero.tv.personal-connection.v1` contains a **profile-scoped** bearer in the
  current tvOS user's Keychain. Both bearer values are secrets. A new instance
  gets a fresh connection ID, so old per-user credentials and links cannot be
  reused for it. Legacy `instance-url` / `access-token` keys migrate only after
  server authentication validates their scope, and are deleted after saving.
  Account sign-out revokes the shared television session; profile sign-out
  preserves other system users' personal sessions. All these keys and mappings
  are excluded from portable and exact server backups. No server backup adapter
  or archive version changes; restoring old archives leaves device state alone.

- The TV thumbnail opening preference (`ytzero.tv.open-details`, SecureStore) is
  machine-bound presentation configuration for that television, shared across
  profiles. Missing or invalid values default to immediate playback. It is never
  sent to the instance and is excluded from portable and exact server backups.
  No server backup adapter or archive shape changes; restoring old backups leaves
  the local preference unchanged. On tvOS it uses the user-independent Keychain;
  the existing preference migrates without changing its value.
- The Apple TV app keeps up to 256 MB of HTTP responses in the system URL cache
  (mostly thumbnails). It is a **rebuildable cache** on that television, which
  tvOS may empty at any time, and never enters a server backup.

- The last active profile id stored in browser `localStorage` is a
  machine-bound presentation convenience. It is scoped to that browser and
  origin, is validated against the current profile list before use, and is
  never included in a portable or exact server-side backup.

- The audio-only playback choice stored in browser `localStorage` is a
  machine-bound playback convenience, namespaced by the active profile. It
  remains local to that browser and origin, is not written to profile settings,
  and is never included in a portable or exact server-side backup.

- The remote-control navigation switch (`ytzero.remoteNavigation` in browser
  `localStorage`: `1` = on, absent = off, the default) is a machine-bound input
  preference: it describes the keyboard or remote in front of this browser, not
  the user. It is never written to profile settings or sent to the server, and
  is excluded from portable and exact server-side backups; restoring a backup
  leaves it unchanged. While it is off no navigation key handler is installed.

- The direct player's gear menu keeps three machine-bound player preferences in
  browser `localStorage`: `ytzero.player.preferAv1` (prefer AV1 over H.264 where
  a resolution has both; `1` = on, `0` or absent = off), `ytzero.player.stableVolume`
  and `ytzero.player.voiceBoost` (Web Audio sound processing; `1` = on, `0` or absent =
  off). They describe this browser's decoders and speakers, not the user, are
  never written to profile settings or sent to the server, and are excluded from
  portable and exact server-side backups; restoring a backup leaves them
  unchanged. The chosen quality and audio track and the sleep timer are
  transient per-page state and are never stored. A mute that the browser forced
  to allow autoplay is not stored either: only the viewer's own mute is kept in
  `localPlayerMuted`.

- Whether the live chat beside a stream is folded away (`ytzero.watch.liveChatCollapsed`
  in browser `localStorage`: `1` = folded, `0` or absent = shown) is a machine-bound
  layout preference for this screen. It is never written to profile settings or
  sent to the server, and is excluded from portable and exact server-side backups;
  restoring a backup leaves it unchanged.

- passwords and PIN hashes
- environment-owned authentication overrides and the `YTZERO_AUTH_PASSWORD`
  secret; they are machine-bound runtime configuration and are never persisted,
  exported, or restored
- OIDC client secret and active authentication configuration, including the
  instance-local choice to hide other profile names in the authenticated
  profile picker
- delegated profile administrator grants; these are instance-local
  authorization policy and are never imported onto another installation
- profile identity mappings, proxy matches, and usernames
- WebAuthn/passkey credentials
- Child Lock secret
- public-share bearer tokens and the installation-wide public-sharing policy
- yt-dlp cookies
- downloaded media paths and files

Portable restore must leave authentication disabled/unmodified and must never
activate an imported auth method. This avoids both credential leakage and a
restore-induced lockout. The analyze screen explicitly lists exclusions. A
future encrypted-secret extension requires a separate threat model and
passphrase-based encryption; it must not be slipped into normal JSON sections.

## Plugin contract

Core backup code must not dump plugin tables. Each plugin registers a namespaced
adapter containing:

```ts
interface BackupSectionDefinition {
  id: string;
  schemaVersion: number;
  scope: "instance" | "profile";
  sensitivity: "normal" | "personal" | "secret";
  dependencies: string[];
  export(context: BackupExportContext): AsyncIterable<unknown> | Promise<unknown>;
  analyze(input: BackupSectionInput): Promise<BackupSectionSummary>;
  restore(context: BackupRestoreContext): Promise<BackupSectionResult>;
}
```

The External notifications adapter exports only the instance-wide provider
choice exposed by the plugin. Provider connection details are edited under
Notifications instead: the Apprise/ntfy server URL is machine-bound and may
contain credentials, while the public app URL is deployment-specific. They are
therefore excluded alongside the secret per-profile targets in
`notification_delivery`. Restoring the plugin recreates the provider choice,
but an administrator must reconnect it and every profile must re-enter its own
targets before anything is forwarded.

The Discovery adapter exports validated settings, `blocked_terms`, and optional
feedback; it does not export generated recommendations or `last_terms`.

The opt-in YouTube search-suggestions plugin exports its validated per-profile
language and display limit as portable configuration through its profile
adapter. Fetched completions are a bounded, short-lived in-memory cache and
are never included in backups. Enabling the plugin sends typed queries to
YouTube; the core local-channel type-ahead never makes an external request.

The opt-in live-chat plugin has no settings of its own: its enabled flag is the
only portable state and travels with `instance.plugins`. Chat messages and the
cached InnerTube credentials the server uses to read them are transient
in-memory data; they are never stored or exported. Enabling the plugin makes the
server request the chat of streams a profile watches from YouTube. Child
profiles never receive chat.

The TubeArchivist adapter exports only its harmless refresh interval and two-way
watched-sync policy. Its server URL is machine-bound, its API token is a secret,
and its catalog rows (including imported watched state), comments/metadata,
media locators, sync generation/errors and directional watched outbox are
rebuildable cache or transient operational state; all of those are excluded.
Restoring an enabled TubeArchivist plugin therefore leaves
it in `configuration_required` state and performs no network request until an
administrator configures local credentials.

The
Downloads adapter exports validated per-profile preferences (including subtitle
languages, automatic subtitles, retention, watched-file cleanup, the
keep-downloads retention override, and liked-file protection) and that profile's
automation rules. These are portable configuration. Instance storage policy
(including output paths/templates, administrator-selected sidecar files and the
physical storage cap) remains administrator-owned operational configuration.
Each profile's YouTube cookies are a separate machine-local secret. The jar may
be rewritten in place by yt-dlp or when a direct YouTube response rotates its
cookies; the cached recognition result is transient process state. Cookie files
and recognition state, paths, media, `download_owners`, queue state, previews
and errors are not exported. Downloads is presented as a
first-class application area while the automatic migration continues to read
older `plugin_downloads_*` keys and assigns legacy jobs and rules to the
primary profile. Ownership backfill is guarded by a durable one-time marker so
later restarts cannot recreate a profile/file relationship that was deliberately
removed after migration.

If a backup contains configuration for a plugin unavailable in the target
version, analysis reports it as skipped. The user can install/enable a
compatible plugin and re-run restore. Unknown plugin payloads are never applied
as opaque database values.

## Restore workflow at `/restore`

### 1. Upload

Accept `.zip`/`.ytzero-backup` archives. Keep this separate from the external
data `/import` wizard: Google Takeout and NewPipe import external YouTube data, while restore
applies trusted YT Zero domain state and has different permissions and conflict
rules.

Uploads are staged under a server-owned temporary directory with a TTL. A full
backup must not be kept only in an in-memory Map. Enforce compressed size,
uncompressed size, entry count, per-entry size, record count, and parse-time
limits. Reject symlinks, absolute paths, `..`, duplicate entries, malformed
UTF-8/JSON/JSONL, unexpected files, and checksum mismatches.

### 2. Analyze (no writes)

Show:

- creation time, source/app/format versions, archive size, and integrity status
- profiles and section counts
- secrets/media intentionally excluded from the archive
- unsupported, skipped, or migrated sections
- conflicts with the destination installation
- whether this appears to be a re-import from the same source

Analysis returns an opaque, expiring restore session ID bound to the uploading
admin. It does not mutate application data.

### 3. Choose destination and scope

Map each source profile to one of:

- create a new profile
- merge into a selected existing profile
- skip

Then select available categories per profile and instance-wide categories.
Dependencies are automatic. Import choices can be narrower than the original
export, which is why the archive must remain sectioned.

### 4. Choose conflict strategy

Default to **Merge safely**. Offer **Replace selected category** only with a
clear destructive warning and only for categories fully represented in the
archive.

Merge rules:

- channels/videos/public YouTube playlists match by YouTube ID
- profiles/tags/personal playlists match by stable portable UUID when known
- on first import, tags may fall back to normalized name within the mapped
  profile; ambiguous playlist names require an explicit choice or are imported
  with a non-destructive renamed copy
- rules deduplicate by normalized semantic content
- history deduplicates by target profile + video + timestamp
- settings apply only known keys, pass through current validators, and let the
  selected archive value win for that key
- plugin values pass through the current plugin definitions; removed or invalid
  values fall back with a warning
- no imported row may refer to a source database integer ID

Repeated restore of the same archive must be idempotent. Persist source
installation/object mappings or stable portable UUIDs so it does not duplicate
profiles, tags, playlists, history, or analytics events.

### 5. Dry-run review

Before enabling Restore, show a summary such as:

```text
Create 1 profile
Update 2 profiles
Add 42 subscriptions; keep 3 existing subscriptions
Create 7 tags and 4 playlists
Restore 1,820 history entries; skip 36 duplicates
Skip authentication, 2 unsupported settings, and downloaded media
```

The dry run and commit use the same parsed plan. Do not independently recompute
user choices in two implementations.

### 6. Commit

- acquire an application-wide restore/maintenance lock
- pause or gate refresh, Discovery, and download workers
- create an automatic pre-restore SQLite safety snapshot
- apply database changes in one transaction where possible
- stage avatar files and atomically rename them only after database success
- roll back database and staged files on any failure
- invalidate in-memory caches and reload settings/plugins after success
- return per-section created/updated/skipped/warning counts

Replacing categories is never implemented as a blind database replacement.
Deletion is scoped to the mapped target profile/category and happens inside the
same transaction as restore. A full instance wipe is not part of v1; an empty
installation restored with Merge safely already produces the expected result.

## API shape

Proposed endpoints:

```text
GET  /api/backup/options
POST /api/backup/export
POST /api/restore/analyze
POST /api/restore/plan
POST /api/restore/commit
DELETE /api/restore/session/:id
```

`/backup/export` receives selected profile UUIDs, category IDs, and the preset
label, then streams the archive as a download. `/restore/analyze` is multipart.
`/restore/plan` records mappings, selected sections, and conflict strategies and
returns the dry-run summary. `/restore/commit` accepts only the restore session
and plan revision, preventing the client from injecting un-analyzed records.

All endpoints require admin authority. Export endpoints must set private/no-store
cache headers. Restore mutations also participate in the Settings/Child Lock
protection layer.

## Compatibility rules for future features

Every feature that creates or changes persistent state must answer all of these
before merge:

1. Is the state configuration, personal state, cache, transient state, secret,
   machine-bound data, or some combination?
2. Which portable backup section owns it?
3. Does its section schema version or migrator need to change?
4. What are its dependencies and stable portable identifiers?
5. How does merge, replace, duplicate detection, and repeated restore behave?
6. Does export selection leak the state when its category is disabled?
7. Are old backups still accepted, with a default or migration for the new
   field?

Adding a column to a portable domain without updating its adapter is a bug.
Adding cache/transient/secret data does not require exporting it, but does
require an explicit classification here so it cannot be included accidentally
by a future generic exporter.

`database-state.json` is machine-bound database-selection metadata. It stores
only the active engine/location fingerprint and a pending migration receipt;
it never stores a database URL or credentials and is excluded from portable
backup. `database_migration_receipts` and `schema_migrations` are engine-local
implementation metadata and are likewise excluded. PostgreSQL physical backup
and point-in-time recovery remain an operator responsibility; the portable
archive is the supported cross-engine domain backup.

SQLite restore creates a local pre-restore database snapshot after checkpointing
the WAL. PostgreSQL restore is protected by its database transaction instead;
operators should retain an independent `pg_dump`/managed snapshot before a
large replace restore.

The operator-selected channel status (`channels.manual_status`) is portable
instance organization/configuration owned by `instance.channels` schema v2.
It uses the stable channel ID, restores idempotently, and a v1 archive leaves
the target's current status unchanged because the field is absent. The update
timestamp is rebuildable audit metadata and is not exported.

The fixed channel publication schedule (`refresh_schedule_days` and
`refresh_schedule_time`) is portable shared configuration owned by
`instance.channels` schema v4. Weekdays use stable `0..6` values and refresh
times are an ordered JSON array interpreted in the app's portable IANA
timezone. A v1/v2 archive leaves an existing schedule unchanged; schema v3's
single `HH:mm` value remains accepted and is normalized to an array on restore.
A v4 archive restores or explicitly clears the complete multi-time schedule.

## Required tests

- round trip: export a multi-profile fixture, restore into a blank database,
  and compare a normalized domain snapshot
- every preset/category exports only its declared data (especially secrets)
- profile mapping: create, merge, and skip
- merge and replace semantics for each section
- importing the same archive twice is idempotent
- restore from every supported older container/section version
- newer required version is rejected; unknown optional section is warned/skipped
- missing dependencies, corrupt checksums, malformed JSONL, and invalid values
- ZIP traversal, symlink, duplicate-entry, zip-bomb, and size-limit cases
- failure halfway through commit leaves database/assets unchanged
- plugin unavailable, setting removed, and plugin section migration cases
- background workers cannot observe or mutate half-restored state
- authentication, passkeys, cookies, sessions, and media never appear in a v1
  portable archive

## Implementation order

1. Add stable portable UUIDs and a section registry with classification tests.
2. Implement streaming export plus manifest/checksums.
3. Implement analyze/session storage and archive security limits.
4. Build `/restore` export and analyze UI with shared settings primitives.
5. Implement profile mapping, plan/dry-run, and merge-only commit.
6. Add automatic safety snapshot and carefully scoped replace strategies.
7. Add optional personal state and analytics sections after configuration/setup
   round-trip tests are stable.

This order intentionally ships a safe, useful configuration/setup backup before
the higher-volume and more destructive restore modes.
