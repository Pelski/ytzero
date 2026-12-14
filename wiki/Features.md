## Screens

| | |
| --- | --- |
| ![Main feed](https://raw.githubusercontent.com/Pelski/ytzero/main/docs/assets/feed.png) | ![Tags and rules](https://raw.githubusercontent.com/Pelski/ytzero/main/docs/assets/tags.png) |
| ![Standard player](https://raw.githubusercontent.com/Pelski/ytzero/main/docs/assets/video-standard.png) | ![Theater player](https://raw.githubusercontent.com/Pelski/ytzero/main/docs/assets/video-theater.png) |

The app is designed around a few primary workflows:

- **Today** — the main inbox for fresh videos.
- **Live** — currently live and upcoming streams.
- **Scheduled** — videos saved into time-based buckets.
- **Liked** — videos you marked as liked.
- **History** — watched videos.
- **Pulse** — local viewing patterns for all profiles combined or a selected profile (hidden in the sidebar by default).
- **Rejected** — archived videos.
- **Subscriptions** — followed channels with recent activity.
- **Settings** — channels, tags, rules, playlists, appearance, feed, navigation, playback, privacy integrations, plugins, profiles, logs, child lock, authentication, and advanced options.

## Full feature list

- **Subscription inbox** — all new videos from followed channels in one feed.
- **Channel import** — add channels manually, import OPML, or import `subscriptions.csv` from Google Takeout. See [Importing Subscriptions](Importing-Subscriptions).
- **Folder-backed local channels** — an administrator can open **Subscriptions → Create local channel**, enter an absolute folder path on the YT Zero server, and scan direct MP4, M4V, or WebM files into a normal channel. Re-scan from the channel page after adding/removing files; local playback uses protected byte-range streaming with per-profile watch progress, history, tags, playlists, and Watch later. Files remain in the folder and are never uploaded or fetched from YouTube. The folder path and local video state stay on this installation, outside portable backups; back up/mount the media folder separately. Browser uploads, automatic rescanning, nested folders, and thumbnail generation are not supported.
- **Search type-ahead** — search offers followed channels by their displayed name (including a custom name) and opens the channel directly; suggestions for restricted child profiles remain within their own followed channels. Optional **YouTube search suggestions** under Settings → Plugins sends typed queries to YouTube only when enabled, with a per-profile language and result count.
- **Live and upcoming streams** — dedicated live view with automatic status refresh. Each profile can optionally hide live and Upcoming entries from the main feed while keeping them in the Live tab.
- **Watch later buckets** — schedule videos for Today, Tonight, Tomorrow, Tomorrow evening, or Weekend.
- **Archive flow** — reject videos, restore them later, and keep the main feed clean.
- **Feed sorting and cleanup** — sort the main inbox by YouTube publication time or when YT Zero first found the video, then bulk-preview and reject or mark matching items watched by date, channel, tag, and visibility.
- **Watch history and progress** — record watched videos and resume partially watched videos.
- **Incognito mode** — disable history, progress, and viewing-insight writes for the current browser tab; existing history can also be removed item by item.
- **Pulse** — compare actual playback time across profiles, channels, tags, days and hours; see daily trends, a weekday/hour heatmap, content mix, profile shares, most-watched videos, and time actually saved by automatic SponsorBlock skips. The view is kept under **More** by default and is unavailable to child profiles. All calculations stay on the YT Zero server.
- **Liked videos** — mark videos as liked and browse them from a dedicated view.
- **Tags** — tag videos and channels; channel tags are inherited by their videos.
- **Bulk channel tagging** — on Subscriptions, choose multiple channels and tags to add or remove together; existing video tags inherit these changes while manual video tags stay untouched.
- **Automatic tag rules** — apply tags by matching title or description text.
- **Filter rules** — automatically reject matching videos, or keep only matching videos for selected channels.
- **User playlists** — create local playlists, choose icons, add videos manually, and populate playlists with rules.
- **Profiles** — multiple isolated profiles on one install. See [Profiles](Profiles).
- **Authentication** — None, shared login, per-profile login, OIDC, or proxy headers, with password and passkey support. See [Authentication](Authentication).
- **Child lock** — protect household settings with a 6-digit PIN while leaving personal tags, filters, and playlists available by default. Children can add channels only during an unlocked settings session and with sufficient profile permissions. See [Child Lock](Child-Lock).
- **Child profiles** — daily watch-time limits, parent-approved extensions, subscribed-content-only mode, optional Shorts and live-stream blocking, permission-filtered settings, and hidden app-provided YouTube links. See [Child Lock](Child-Lock#child-profiles).
- **Child activity panel** — adult profiles can see what children are watching, check remaining time, open the video locally, stop watching immediately, and unlock a child profile.
- **Channel pages** — browse regular videos, Shorts, public playlists, channel metadata, and channel-specific tags. **Sync** refreshes the channel's RSS feed (roughly the latest 15 uploads); **Full sync** is available in its dropdown for scanning older history and playlists.
- **Video context and sharing** — inspect creators and collaborators, copy or share a local/YouTube link, include the current timestamp in watch and public-share links, and capture frames with the local player or YT Zero Enhance.
- **Public sharing** — optional, default-off bearer links for individual videos, personal playlists, and followed YouTube playlists. Public links bypass normal sign-in and require careful proxy and logging configuration; read [Public Sharing](Public-Sharing) before enabling them.
- **Theater view** — distraction-light player layout for watching.
- **Internationalization** — English, Polish, German, French, Spanish,
  Brazilian Portuguese, Russian, Japanese, and Hungarian UI, with saved user preference.
- **Player preferences** — captions, player language, caption language, preferred quality, default playback speed, optional autoplay on opening a video (subject to browser policy), and Shorts visibility. The local player's subtitle menu can recheck tracks added later, and downloaded videos can fetch new subtitle sidecars without redownloading the video.
- **Playback languages** — the YouTube player and subtitle defaults follow the profile's interface language unless pinned. Direct streaming, downloads, and on-demand audio can prefer a matching dubbed track when yt-dlp offers one, or keep the original audio (Settings → Playback → Audio track); YouTube's iframe chooses its own audio. Imported video titles preserve the uploader's original title alongside localized display metadata.
- **List continuation** — after a video ends, continue from the feed, history, liked videos, a playlist, or another compatible list that opened it; either play automatically or wait for confirmation and choose the list direction.
- **Comments and live chat** — optional on-demand video comments; active YouTube livestreams show the upstream live-chat iframe with a link to open chat on YouTube. YouTube's own embed and sign-in policies still apply.
- **Playback speed** — set a default speed that is applied to every video on load (instead of resetting to 1× each time), with an optional per-channel override. Profiles can add up to 16 custom selector values from 0.1× to 4× under **Settings → Playback**, including values such as 2.3×. The per-channel override can be set from either the channel page or the speed control in the player, and both places stay in sync (changing the speed in the player saves it as that channel's default). The override wins over the global default; clearing it falls back to the global default. Local/download playback and YT Zero Enhance support custom values; the standard YouTube iframe may round a value it does not expose through its API. The setting is stored per profile and does not apply to the Shorts player.
- **Custom display** — rename the app, change grid density, show or hide top channels, and reorder or hide sidebar items.
- **Shorts tab** — dedicated Shorts view that shows only Shorts from channels you follow, filterable by tag. Watched Shorts are marked in the grid.
- **Shorts player** — a full-screen vertical player for browsing Shorts one at a time. Navigate with on-screen arrows, keyboard arrows, or swipe; Space pauses and resumes. The next and previous Shorts are preloaded for instant playback.
- **SponsorBlock** — optional integration with [SponsorBlock](https://sponsor.ajay.app) to automatically skip sponsored segments, intros, outros, interaction reminders, and more. Configurable per category.
- **DeArrow** — optional integration with [DeArrow](https://dearrow.ajay.app/) that replaces clickbait titles and thumbnails on video cards with community-created alternatives. Titles and thumbnails can be enabled separately under **Settings → Privacy**, and both are off by default. A trusted community timestamp is retained; otherwise DeArrow may supply an untimed clean frame. Missing/failed thumbnail requests keep the original image. Hover or focus the card to reveal the original-title/thumbnail switch. Stored library metadata is never changed.
- **Per-channel refresh schedules** — adaptive refresh remains active, while predictable channels can receive additional day-and-time checks from their channel settings.
- **YT-DLP Integration (plugin)** — download videos to local files and play them in YT Zero's own player: scheduled downloads, previewable automation rules, playlist-wide actions, a priority queue, selectable sidecar metadata and subtitles, per-profile cookies, smart retention, and a dedicated Downloads tab. It can also direct-stream a progressive MP4 without creating a file, including fallback before mounting a YouTube iframe when the uploader explicitly disables embedding (older videos with unknown embed status retain the runtime fallback). Disabled by default. See [YT-DLP Integration](YT-DLP-Integration).
- **TubeArchivist Integration (plugin)** — import an existing TubeArchivist catalog into the normal feed, identify locally available archive media on video cards, deduplicate it by YouTube ID, play protected media through YT Zero's local player, show archived comments and subtitles, and synchronize watched state in both directions with durable retries. Disabled by default and intentionally has no separate library page. See [TubeArchivist Integration](TubeArchivist-Integration).
- **Fullscreen in landscape (mobile)** — optional setting under **Settings → Playback**: rotating the phone to landscape on the watch page enters fullscreen automatically. Not available in Safari on iOS or in an iPhone PWA (Apple doesn't let pages enter fullscreen); there it works only for downloaded videos via the native player.
- **Temporary videos** — open videos from YouTube search even when they are not from followed channels, then review or clear them later.
- **Notifications** — receive in-app update and download-failure notices with direct links to the affected destination.
- **Application logs** — inspect live backend logs from the settings UI and pause or resume automatic scrolling.
- **Changelog and update checks** — inspect bundled and newer release notes, check GitHub for updates manually, or choose an automatic check interval.
- **Image cache** — local thumbnail and image cache for faster repeat loads.
