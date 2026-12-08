YT Zero can answer the API that [Invidious](https://github.com/iv-org/invidious) defined, so that apps written for
Invidious — [Yattee](https://github.com/yattee/yattee) on iPhone and Apple TV, Clipious on Android and others that
speak the same dialect — can browse and play your library through your server. The app sees your feed, subscriptions
and playlists, and playback goes through YT Zero rather than a public instance.

The API is **off by default**. It is a second front door on a server that is often exposed, and a door nobody opened
should not exist.

## Turn it on

An administrator opens **Settings → Apps & clients** and enables **Invidious API**. Alternatively set the environment
variable `YTZERO_INVIDIOUS_COMPAT` to `1` (on) or `0` (off); when it is set, it overrides the saved choice and the
switch becomes read-only. See [Configuration](Configuration).

## Connect an app

1. Open **Settings → Apps & clients** while signed in as the profile the app should use. Restricted (child) profiles
   cannot use the API, because it serves a library without the limits applied to them.
2. Create a **client token**, preferably one per app or device. The token is shown **once**; YT Zero stores only a
   hash of it, so it cannot be displayed again. Lose it and you create a new one.
3. In the app, add an **Invidious** instance with the server address shown on that page and sign in with the profile's
   username and the token as the password. Apps that offer HTTP Basic Auth fields accept the same pair, and so do
   apps that send the token as `Authorization: Bearer ytz_…`.

Revoking a token signs out every app using it immediately. A profile can hold up to 10 tokens.

If a reverse proxy in front of YT Zero does its own Basic authentication, use the app's account sign-in form instead:
the session cookie it returns carries the token, and YT Zero accepts it on every route. Proxy credentials that are not a
client token are ignored by YT Zero.

### Other ways to authenticate

A request is accepted when it carries a valid client token, or a session the application's own authentication already
issued (the cookie, a paired-device session or a trusted-proxy header), or — when authentication is set to **None** —
nothing at all, exactly like the rest of the application. Following or unfollowing a channel from an app requires a
client token and follows the same rules as the web interface: the profile needs the **Channels** permission and, unless
it is an administrator, the Child Lock must be off (an app cannot enter the Child Lock PIN). While a restore or database
migration is running, follow and unfollow answer `503` with `Retry-After`.

## What works

| Area | Behaviour |
| --- | --- |
| Home, trending, popular | Your own feed, as the web interface composes it, newest first. |
| Search | YouTube search results (first page only), channels and videos. |
| Video | Metadata from the library (a video you have not seen yet is imported first), subtitles, comments, and one stream. |
| Channels | Channels in your library: videos, shorts, live streams and playlists. A channel the library does not know answers 404. |
| Account | Feed, subscriptions (follow/unfollow) and your playlists. |

Playback is a single muxed MP4 per video, relayed from YouTube through your server (or served from your downloads when
the video is downloaded): typically 360p, up to 720p when YouTube offers it as one file. A download is only handed to an
app as H.264/AAC: one in another codec (AV1/VP9 with Opus) is converted first, the same converted copy the web
interface uses on iPhone and iPad, and the video is relayed from YouTube until that copy is ready. Live streams, members-only,
private and unavailable videos are not offered. Separate high-resolution tracks, DASH and HLS are not implemented.

Stream and subtitle URLs are **signed and expire after three hours**. A signature names the profile, the video, the
kind of resource and the expiry, so a link cannot be edited into one for another video and needs no credentials, which
is what a platform media player requires. Each answer is bounded, so a player that asks for "the rest of the file"
receives a chunk and comes back for more. Clients that make one plain request (a downloader) receive the complete file.

The server only ever fetches YouTube for a signed-in profile, and only for ids that are valid YouTube video ids.

## Backups and secrets

Client tokens, their hashes and the link-signing key are secret, machine-bound data: they are not part of a portable
backup. After restoring on another instance, create new tokens. A copy of the `data/` directory (or the PostgreSQL
database) keeps them. See [Backup & Updates](Backup-and-Updates).
