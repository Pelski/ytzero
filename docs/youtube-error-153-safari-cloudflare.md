# YouTube Error 153 in Safari behind Cloudflare

## Symptoms

The embedded YouTube player works correctly in Chrome but fails in Safari with error 153:

> The browser is blocking YouTube player identification.

The issue occurs despite correctly configuring the iframe and HTML referrer policy:

```html
<meta name="referrer" content="strict-origin-when-cross-origin">
```

```html
<iframe referrerpolicy="strict-origin-when-cross-origin">
```

## Root cause

Cloudflare's **Add security headers** Managed Transform automatically adds the following HTTP response header:

```
Referrer-Policy: same-origin
```

In the observed Safari configuration, this conflicts with the referrer policy defined in the HTML document and iframe, preventing proper YouTube player identification.

## Solution

Create a **Response Header Transform Rule** in Cloudflare.

Navigate to **Rules → Transform Rules → Modify Response Header**.

Configure the rule as follows:

| Parameter | Value |
| --- | --- |
| Rule name | YouTube Referrer Policy |
| Expression | `(http.host eq "your-domain.com")` |
| Operation | Set static |
| Header name | `Referrer-Policy` |
| Value | `strict-origin-when-cross-origin` |

Deploy the rule.

**Important:** Use a **Response Header Transform Rule**, not a Request Header Transform Rule. The policy must be modified in the HTTP response received by the browser.

The **Add security headers** Managed Transform can remain enabled, as custom response header transformations are executed afterward.

## Verification

Run:

```sh
curl -sS -D - -o /dev/null https://your-domain.com \
  | grep -i referrer-policy
```

Expected response:

```
referrer-policy: strict-origin-when-cross-origin
```

Reload the page in Safari and verify that the YouTube player works correctly.

## References

- [Cloudflare Managed Transforms](https://developers.cloudflare.com/rules/transform/managed-transforms/)
- [Cloudflare Response Header Transform Rules](https://developers.cloudflare.com/rules/transform/response-header-modification/)
- [YouTube Embedded Player API Requirements](https://developers.google.com/youtube/terms/required-minimum-functionality)
