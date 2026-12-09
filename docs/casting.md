# Casting to a TV

The watch page shows a Cast button when the browser finds a Google Cast
device (Chromecast, Google TV, Android TV or a TV with Chromecast built in).
The TV plays the video from YT Zero itself, so the browser can be closed or
used for something else while it plays. Pausing and resuming on the TV and
stopping the cast are available from the same button. When casting stops, the
player on the page jumps to the position the TV reached. While the watch page
stays open, the TV's progress is saved to the watch history.

## What can be cast

- Downloaded videos. A download in a format older devices cannot decode
  (AV1/Opus) is converted to H.264/AAC first, the same way as for iOS; the
  first cast of such a video waits for that conversion.
- Videos that are not downloaded, through the server's direct stream, when
  yt-dlp is installed. This uses the same path as the native TV apps.
- Live streams, through the server's live stream.

The YouTube embed itself cannot be cast: YouTube's casting protocol is not
available to other sites. Child profiles follow the same restrictions as for
native playback, so their server streams cannot be cast.

## Requirements

- **A Chromium browser** (Chrome, Edge) on desktop or Android. Safari, Firefox
  and iOS do not support Google Cast in the browser.
- **HTTPS.** Chrome only offers casting to pages served over HTTPS (or from
  `localhost`, which a TV cannot reach).
- **An address the TV can reach.** The TV requests the media from the same
  address the browser uses. Opening YT Zero as `localhost` or `127.0.0.1`
  cannot be cast; use its LAN or public address instead.
- **Reverse proxies with their own login** (Authelia, Authentik forward-auth,
  basic auth) must let the TV through. The TV sends no cookies; its requests go
  to `/api/videos/<id>/…` and carry a `media_ticket` query parameter. Allow
  those requests to bypass the proxy login — YT Zero checks the ticket itself.

The Cast button loads Google's Cast sender library from `www.gstatic.com`
only in Chromium browsers on secure pages.

## How access works

Starting a cast exchanges the browser's session for a media ticket bound to
the profile, the video and that session. The ticket allows only reading that
video's media, stops working when the session ends (logout, expiry, profile
change), and expires after six hours. Stopping the cast from YT Zero revokes it
immediately. Tickets live only in the server's memory and are never stored or
included in backups. On instances without login, a ticket stops working as
soon as login is enabled.

## AirPlay

In Safari (macOS, iPhone, iPad) the watch page shows an AirPlay button when an
Apple TV or AirPlay-capable TV is available. It uses the same media tickets and
sources as Google Cast, so the same address and reverse-proxy requirements
apply; HTTPS is not required. Stopping AirPlay opens Safari's device picker,
where you can switch playback back to this device.
