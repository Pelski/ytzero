import { authMethod } from "./auth";
import { getSetting } from "./db";

/** True when the Child Lock is configured: a PIN gates shared settings for non-administrators. */
export function isChildLockEnabled(): boolean {
  return getSetting("child_lock_enabled") === "1" && Boolean(getSetting("child_lock_pin_hash"));
}

/** Delegation is safe only when authentication binds a request to one profile. */
export function canDelegateProfileAdmins(): boolean {
  const method = authMethod();
  if (method === "per_profile" || method === "proxy_header") return true;
  return method === "oidc" && (getSetting("auth_oidc_mode") || "mapped") === "mapped";
}
