/**
 * Header the web UI adds to every API request. A page on another origin cannot
 * add a custom header without a CORS preflight, which the API never answers, so
 * its presence tells the server that a browser request came from the app's own
 * pages even when the server cannot compare the request's origin with its host
 * (plain-HTTP deployments send no Fetch Metadata, and some reverse proxies
 * rewrite the Host header).
 */
export const BROWSER_REQUEST_HEADER = "X-YTZero-Client";
