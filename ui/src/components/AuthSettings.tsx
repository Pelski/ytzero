import { useCallback, useEffect, useState } from "react";
import "./AuthSettings.css";
import { startRegistration } from "@simplewebauthn/browser";
import { Check, ChevronDown, ChevronUp, Copy, KeyRound, Plus, TriangleAlert, Trash2 } from "lucide-react";
import { api, type AuthConfig, type AuthConfigUpdate, type AuthMethod, type TemporaryProfileCredential } from "../api";
import { useI18n, type I18nKey } from "../i18n";
import Popconfirm from "./Popconfirm";
import { AuthSettingsSkeleton } from "./settings/SettingsSkeletons";
import { Button, Checkbox, Dialog, Field, FormActions, IconButton, Input, SelectMenu, SettingsSection, Text } from "./ui";

const METHODS: { id: AuthMethod; label: I18nKey; desc: I18nKey }[] = [
  { id: "none", label: "authMethodNone", desc: "authMethodNoneDesc" },
  { id: "shared", label: "authMethodShared", desc: "authMethodSharedDesc" },
  { id: "per_profile", label: "authMethodPerProfile", desc: "authMethodPerProfileDesc" },
  { id: "oidc", label: "authMethodOidc", desc: "authMethodOidcDesc" },
  { id: "proxy_header", label: "authMethodProxy", desc: "authMethodProxyDesc" },
];

export default function AuthSettings({ showToast }: { showToast: (m: string) => void }) {
  const { t } = useI18n();
  const [cfg, setCfg] = useState<AuthConfig | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [selected, setSelected] = useState<AuthMethod>("none");

  // editable drafts
  const [sharedUser, setSharedUser] = useState("");
  const [sharedPw, setSharedPw] = useState("");
  const [oidc, setOidc] = useState<AuthConfig["oidc"] | null>(null);
  const [oidcSecret, setOidcSecret] = useState("");
  const [proxyHeader, setProxyHeader] = useState("");
  const [proxyGroupsHeader, setProxyGroupsHeader] = useState("");
  const [proxyLogout, setProxyLogout] = useState("");
  const [proxyRoleMappings, setProxyRoleMappings] = useState<AuthConfig["proxy"]["role_mappings"]>({ mappings: [], fallback_role_uuid: null });
  const [oidcMapDraft, setOidcMapDraft] = useState<Record<number, string>>({});
  const [proxyMapDraft, setProxyMapDraft] = useState<Record<number, string>>({});
  const [generatedCredentials, setGeneratedCredentials] = useState<TemporaryProfileCredential[]>([]);
  const [generatingProfileId, setGeneratingProfileId] = useState<number | null>(null);
  const [test, setTest] = useState<{ ok: boolean; msg: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [countdown, setCountdown] = useState(0);

  // Initial load: seed every editable draft from the saved config. Runs once.
  const load = useCallback(() => {
    api
      .authConfig()
      .then((c) => {
        setCfg(c);
        setSelected(c.method);
        setSharedUser(c.shared.username);
        setOidc(c.oidc);
        setProxyHeader(c.proxy.header);
        setProxyGroupsHeader(c.proxy.groups_header);
        setProxyLogout(c.proxy.logout_url);
        setProxyRoleMappings(c.proxy.role_mappings);
        setOidcMapDraft(Object.fromEntries(c.profiles.map((p) => [p.id, p.oidc_subject])));
        setProxyMapDraft(Object.fromEntries(c.profiles.map((p) => [p.id, p.proxy_match])));
      })
      .catch(() => setForbidden(true));
  }, []);
  useEffect(load, [load]);

  // Refresh only the status indicators (password_set, passkeys, …) after a save —
  // without resetting the selected method, the active subtab, or the user's drafts.
  const refreshCfg = useCallback(() => {
    return api.authConfig().then((next) => { setCfg(next); return next; }).catch(() => null);
  }, []);

  // While the activation modal is open, gate the confirm button behind a 5s
  // countdown so the change can't be applied without reading the warning.
  useEffect(() => {
    if (!confirming) return;
    setCountdown(5);
    const id = setInterval(() => setCountdown((n) => (n <= 1 ? 0 : n - 1)), 1000);
    return () => clearInterval(id);
  }, [confirming]);

  if (forbidden) return <Text tone="secondary">{t("primaryOnlyHint")}</Text>;
  if (!cfg || !oidc) return <AuthSettingsSkeleton />;

  const buildUpdate = (): AuthConfigUpdate => ({
    shared: { username: sharedUser, ...(sharedPw ? { password: sharedPw } : {}) },
    oidc: {
      issuer: oidc.issuer,
      client_id: oidc.client_id,
      scopes: oidc.scopes,
      mode: oidc.mode,
      claim: oidc.claim,
      autocreate: oidc.autocreate,
      logout_url: oidc.logout_url,
      groups_claim: oidc.groups_claim,
      admin_group: oidc.admin_group,
      role_mappings: oidc.role_mappings,
      ...(oidcSecret ? { client_secret: oidcSecret } : {}),
    },
    proxy: { header: proxyHeader, groups_header: proxyGroupsHeader, logout_url: proxyLogout, role_mappings: proxyRoleMappings },
    profiles: cfg.profiles.map((p) => ({
      id: p.id,
      ...(selected === "oidc" ? { oidc_subject: oidcMapDraft[p.id] ?? "" } : {}),
      ...(selected === "proxy_header" ? { proxy_match: proxyMapDraft[p.id] ?? "" } : {}),
    })),
  });

  // Save only persists; it must not change the selected method, the tab, or any
  // other in-progress draft (only the just-saved secret inputs are cleared).
  const save = async () => {
    try {
      await api.saveAuthConfig(buildUpdate());
      setSharedPw("");
      setOidcSecret("");
      showToast(t("authSaved"));
      refreshCfg();
    } catch (e: any) {
      showToast(e?.message ?? t("loginError"));
    }
  };

  const runTest = async () => {
    await api.saveAuthConfig(buildUpdate());
    const r = await api.testOidc();
    setTest({ ok: r.ok, msg: r.ok ? `${t("authTestOk")} — ${r.authorization_endpoint ?? ""}` : `${t("authTestFailed")}: ${r.error ?? ""}` });
    refreshCfg();
  };

  const addSharedPasskey = async () => {
    try {
      const { options, flowId } = await api.passkeyRegisterOptions("shared");
      const resp = await startRegistration({ optionsJSON: options });
      await api.passkeyRegisterVerify(flowId, resp);
      showToast(t("authSaved"));
      refreshCfg();
    } catch {
      showToast(t("loginError"));
    }
  };

  const doActivate = async () => {
    try {
      await api.saveAuthConfig(buildUpdate());
      await api.setAuthMethod(selected);
      // The session model changes — reload so the auth gate re-evaluates.
      window.location.replace("/");
    } catch (e: any) {
      setConfirming(false);
      showToast(e?.message ?? t("loginError"));
    }
  };

  const generateProfileCredential = async (id: number) => {
    if (generatingProfileId !== null) return;
    setGeneratingProfileId(id);
    try {
      const result = await api.generateProfileCredential(id);
      setGeneratedCredentials([result.credential]);
      await refreshCfg();
      showToast(t("authCredentialsGenerated"));
    } catch (error: any) {
      showToast(error?.message ?? t("loginError"));
    } finally {
      setGeneratingProfileId(null);
    }
  };

  // Methods that map each profile to a per-profile identifier — every profile
  // must be filled (and unique) before the method can be activated.
  const requiresMapping =
    selected === "per_profile" || selected === "proxy_header" || (selected === "oidc" && oidc.mode === "mapped");
  const mappingIssues = (() => {
    if (!requiresMapping) return null;
    const valueOf = (id: number) =>
      (selected === "per_profile" ? cfg.profiles.find((profile) => profile.id === id)?.username ?? "" : selected === "proxy_header" ? proxyMapDraft[id] ?? "" : oidcMapDraft[id] ?? "").trim();
    const missing = cfg.profiles.filter((p) => !valueOf(p.id)).map((p) => p.name);
    const seen = new Map<string, true>();
    const dups = new Set<string>();
    for (const p of cfg.profiles) {
      const v = valueOf(p.id);
      if (!v) continue;
      if (seen.has(v)) dups.add(v);
      else seen.set(v, true);
    }
    const credMissing =
      selected === "per_profile"
        ? cfg.profiles.filter((p) => !p.has_password && !p.has_passkey).map((p) => p.name)
        : [];
    const ok = missing.length === 0 && dups.size === 0 && credMissing.length === 0;
    return { ok, missing, duplicates: [...dups], credMissing };
  })();
  const externalMappingDraft = selected === "proxy_header" ? proxyRoleMappings : selected === "oidc" && oidc.mode === "mapped" ? oidc.role_mappings : null;
  const externalRoleMappingsInvalid = externalMappingDraft ? externalMappingDraft.mappings.some((mapping, index, mappings) =>
    !mapping.group.trim() || !mapping.role_uuid || mappings.findIndex((candidate) => candidate.group.trim() === mapping.group.trim()) !== index
  ) : false;
  const blockActivate = Boolean(mappingIssues && !mappingIssues.ok) || externalRoleMappingsInvalid;

  return (
    <SettingsSection className="auth-settings">
      <Text tone="secondary">
        {t("authCurrentMethod")}: <strong>{t(METHODS.find((m) => m.id === cfg.method)!.label)}</strong>
      </Text>

      {/* Step 1 — method cards */}
      <h3 className="auth-step-title">{t("authStep1")}</h3>
      <div className="auth-method-grid">
        {METHODS.map((m) => (
          <button
            key={m.id}
            className={`auth-method-card${selected === m.id ? " selected" : ""}`}
            onClick={() => setSelected(m.id)}
          >
            <div className="auth-method-card-head">
              <span className="auth-method-card-name">{t(m.label)}</span>
              {cfg.method === m.id && <span className="auth-method-active"><Check size={13} /> {t("authActive")}</span>}
            </div>
            <span className="auth-method-card-desc">{t(m.desc)}</span>
          </button>
        ))}
      </div>

      {selected !== "none" && selected !== cfg.method && (
        <div className="auth-lockout-warn">{t("authLockoutWarn")}</div>
      )}

      {/* Step 2 — per-method configuration */}
      {selected !== "none" && <h3 className="auth-step-title">{t("authStep2")}</h3>}

      {selected === "shared" && (
        <div className="auth-config-block">
          <Field label={t("authSharedUsername")}><Input value={sharedUser} onChange={(e) => setSharedUser(e.target.value)} /></Field>
          <Field label={`${t("authPassword")}${cfg.shared.password_set ? ` (${t("authPasswordSet")})` : ""}`}><Input type="password" value={sharedPw} onChange={(e) => setSharedPw(e.target.value)} autoComplete="new-password" /></Field>
          <PasskeyList passkeys={cfg.shared.passkeys} onAdd={addSharedPasskey} onDeleted={load} showToast={showToast} />
        </div>
      )}

      {selected === "per_profile" && (
        <div className="auth-config-block">
          <Text tone="secondary">{t("authPerProfileGeneratedHint")}</Text>
          <table className="auth-profile-table">
            <thead><tr><th>{t("profileName")}</th><th>{t("authUsername")}</th><th>{t("authPassword")}</th><th>{t("authCredentialAction")}</th></tr></thead>
            <tbody>
              {cfg.profiles.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td><code>{p.username || "—"}</code></td>
                  <td>{p.has_password ? t("authPasswordSet") : t("authPasswordPending")}</td>
                  <td>
                    {p.has_password ? (
                      <Popconfirm message={t("authRegenerateCredentialsConfirm")} onConfirm={() => generateProfileCredential(p.id)}>
                        <Button size="sm" disabled={generatingProfileId !== null}>
                          <KeyRound size={15} /> {t("authRegenerateCredentials")}
                        </Button>
                      </Popconfirm>
                    ) : (
                      <Button size="sm" disabled={generatingProfileId !== null} onClick={() => generateProfileCredential(p.id)}>
                        <KeyRound size={15} /> {t("authGenerateCredentials")}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected === "oidc" && (
        <div className="auth-config-block">
          <Field label={t("authOidcIssuer")}><Input value={oidc.issuer} onChange={(e) => setOidc({ ...oidc, issuer: e.target.value })} placeholder="https://id.example.com" /></Field>
          <Text tone="secondary">{t("authOidcIssuerHint")}</Text>
          <Field label={t("authOidcClientId")}><Input value={oidc.client_id} onChange={(e) => setOidc({ ...oidc, client_id: e.target.value })} /></Field>
          <Field label={t("authOidcClientSecret")}><Input type="password" value={oidcSecret} placeholder={cfg.oidc.client_secret_set ? t("authOidcSecretKeep") : ""} onChange={(e) => setOidcSecret(e.target.value)} /></Field>
          <Field label={t("authOidcScopes")}><Input value={oidc.scopes} onChange={(e) => setOidc({ ...oidc, scopes: e.target.value })} /></Field>
          <Field label={t("authOidcRedirectUri")}><Input readOnly value={cfg.oidc.redirect_uri} onFocus={(e) => e.target.select()} /></Field>
          <Text tone="secondary">{t("authOidcRedirectUriHint")}</Text>
          <Field label={t("authOidcMode")}>
            <SelectMenu label={t("authOidcMode")} value={oidc.mode} options={[{ value: "mapped", label: t("authOidcModeMapped") }, { value: "gateway", label: t("authOidcModeGateway") }]} onChange={(mode) => setOidc({ ...oidc, mode })} />
          </Field>
          {oidc.mode === "mapped" && (
            <>
              <Field label={t("authOidcClaim")}><Input value={oidc.claim} onChange={(e) => setOidc({ ...oidc, claim: e.target.value })} /></Field>
              <Checkbox label={t("authOidcAutocreate")} checked={oidc.autocreate} onChange={(e) => setOidc({ ...oidc, autocreate: e.target.checked })} />
              <MappingTable profiles={cfg.profiles} label={t("authOidcSubject")} draft={oidcMapDraft} setDraft={setOidcMapDraft} />
            </>
          )}
          <Field label={t("authOidcGroupsClaim")}><Input value={oidc.groups_claim} onChange={(e) => setOidc({ ...oidc, groups_claim: e.target.value })} placeholder="groups" /></Field>
          <Field label={t("authOidcAdminGroup")}><Input value={oidc.admin_group} onChange={(e) => setOidc({ ...oidc, admin_group: e.target.value })} /></Field>
          <Text tone="secondary">{t("authOidcAdminGroupHint")}</Text>
          {oidc.mode === "mapped" && <ExternalRoleMappingEditor roles={cfg.roles} value={oidc.role_mappings} onChange={(role_mappings) => setOidc({ ...oidc, role_mappings })} />}
          <Field label={t("authOidcLogoutUrl")}><Input value={oidc.logout_url} onChange={(e) => setOidc({ ...oidc, logout_url: e.target.value })} /></Field>
          <div className="form-row">
            <Button disabled={externalRoleMappingsInvalid} onClick={runTest}>{t("authTestConnection")}</Button>
            {test && <span className={test.ok ? "auth-test-ok" : "auth-test-fail"}>{test.msg}</span>}
          </div>
        </div>
      )}

      {selected === "proxy_header" && (
        <div className="auth-config-block">
          <Field label={t("authProxyHeader")}><Input value={proxyHeader} onChange={(e) => setProxyHeader(e.target.value)} /></Field>
          <Text tone="secondary">{t("authProxyHeaderHint")}</Text>
          <Text tone="secondary">{t("authProxyCurrentValue")}: <code>{cfg.proxy.current_header_value || "—"}</code></Text>
          <MappingTable profiles={cfg.profiles} label={t("authProxyMatch")} draft={proxyMapDraft} setDraft={setProxyMapDraft} />
          <Field label={t("authProxyGroupsHeader")}><Input value={proxyGroupsHeader} onChange={(e) => setProxyGroupsHeader(e.target.value)} /></Field>
          <Text tone="secondary">{t("authProxyGroupsHeaderHint")}</Text>
          <Text tone="secondary">{t("authProxyCurrentGroupsValue")}: <code>{cfg.proxy.current_groups_header_value || "—"}</code></Text>
          <ExternalRoleMappingEditor roles={cfg.roles} value={proxyRoleMappings} onChange={setProxyRoleMappings} />
          <Field label={t("authLogoutUrl")}><Input value={proxyLogout} onChange={(e) => setProxyLogout(e.target.value)} /></Field>
        </div>
      )}

      {/* Step 3 — save + activate */}
      {mappingIssues && !mappingIssues.ok && (
        <div className="auth-lockout-warn">
          <div>{t("authMappingIncomplete")}</div>
          <ul className="auth-mapping-issues">
            {mappingIssues.missing.length > 0 && <li>{t("authMappingMissing", { names: mappingIssues.missing.join(", ") })}</li>}
            {mappingIssues.credMissing.length > 0 && <li>{t("authMappingCredMissing", { names: mappingIssues.credMissing.join(", ") })}</li>}
            {mappingIssues.duplicates.length > 0 && <li>{t("authMappingDuplicate", { values: mappingIssues.duplicates.join(", ") })}</li>}
          </ul>
        </div>
      )}
      {externalRoleMappingsInvalid && <div className="auth-lockout-warn">{t("authRoleMappingIncomplete")}</div>}
      {selected !== "none" && (
        <FormActions className="auth-actions">
          <Button disabled={externalRoleMappingsInvalid} onClick={save}>{t("authSave")}</Button>
          <Button variant="primary" disabled={blockActivate} onClick={() => setConfirming(true)}>{t("authActivate")}</Button>
        </FormActions>
      )}
      {selected === "none" && cfg.method !== "none" && (
        <FormActions className="auth-actions">
          <Button variant="primary" onClick={() => setConfirming(true)}>{t("authActivate")}</Button>
        </FormActions>
      )}

      <Dialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("authActivateConfirmTitle")}
        closeLabel={t("close")}
        className="auth-confirm-dialog"
        footer={
          <FormActions>
            <Button onClick={() => setConfirming(false)}>{t("close")}</Button>
            <Button variant="primary" disabled={countdown > 0} onClick={doActivate}>
              {countdown > 0 ? `${t("authActivate")} (${countdown})` : t("authActivate")}
            </Button>
          </FormActions>
        }
      >
          <div className="auth-confirm-content">
            <div className="auth-confirm-icon"><TriangleAlert size={34} strokeWidth={2.25} /></div>
            <p className="auth-confirm-msg">{t("authActivateConfirmMsg")}</p>
            <div className="auth-confirm-note">
              <div className="auth-confirm-note-label">{t("authActivateConfirmRecovery")}</div>
              <code className="auth-confirm-code">YTZERO_AUTH_DISABLE=1</code>
            </div>
          </div>
      </Dialog>
      <Dialog
        open={generatedCredentials.length > 0}
        onOpenChange={(open) => { if (!open) setGeneratedCredentials([]); }}
        title={t("authGeneratedCredentialsTitle")}
        closeLabel={t("close")}
        footer={<Button variant="primary" onClick={() => setGeneratedCredentials([])}>{t("authCredentialsSaved")}</Button>}
      >
        <Text tone="secondary">{t("authGeneratedCredentialsHint")}</Text>
        <div className="auth-generated-credentials">
          {generatedCredentials.map((credential) => (
            <div key={credential.id} className="auth-generated-credential">
              <strong>{credential.name}</strong>
              <code>{credential.username}</code>
              <code>{credential.password}</code>
            </div>
          ))}
        </div>
        <Button onClick={() => void navigator.clipboard.writeText(generatedCredentials.map((item) => `${item.name}\n${t("authUsername")}: ${item.username}\n${t("authPassword")}: ${item.password}`).join("\n\n"))}><Copy size={15} /> {t("copyAll")}</Button>
      </Dialog>
    </SettingsSection>
  );
}

function ExternalRoleMappingEditor({
  roles, value, onChange,
}: {
  roles: AuthConfig["roles"];
  value: AuthConfig["oidc"]["role_mappings"];
  onChange: (value: AuthConfig["oidc"]["role_mappings"]) => void;
}) {
  const { t } = useI18n();
  const roleLabel = (role: AuthConfig["roles"][number]) => {
    if (role.is_system && role.name === "Standard") return t("permissionGroupStandard");
    if (role.is_system && role.name === "Restricted") return t("permissionGroupRestricted");
    if (role.name === "Migrated policy") return t("permissionGroupMigrated");
    return role.name;
  };
  const roleOptions = roles.map((role) => ({ value: role.uuid, label: roleLabel(role) }));
  const updateMapping = (index: number, next: Partial<(typeof value.mappings)[number]>) => onChange({
    ...value,
    mappings: value.mappings.map((mapping, mappingIndex) => mappingIndex === index ? { ...mapping, ...next } : mapping),
  });
  const moveMapping = (index: number, offset: -1 | 1) => {
    const target = index + offset;
    if (target < 0 || target >= value.mappings.length) return;
    const mappings = [...value.mappings];
    [mappings[index], mappings[target]] = [mappings[target]!, mappings[index]!];
    onChange({ ...value, mappings });
  };
  return <div className="auth-role-mappings">
    <div className="auth-role-mappings-head">
      <div>
        <strong>{t("authRoleMappingsTitle")}</strong>
        <Text tone="secondary">{t("authRoleMappingsHint")}</Text>
      </div>
      <Button leadingIcon={<Plus />} disabled={roles.length === 0} onClick={() => onChange({ ...value, mappings: [...value.mappings, { group: "", role_uuid: roles[0]?.uuid ?? "" }] })}>{t("authAddRoleMapping")}</Button>
    </div>
    {value.mappings.length === 0 ? <Text tone="secondary">{t("authNoRoleMappings")}</Text> : <div className="auth-role-mapping-list">
      {value.mappings.map((mapping, index) => <div className="auth-role-mapping-row" key={index}>
        <Input value={mapping.group} placeholder={t("authExternalGroupPlaceholder")} aria-label={t("authExternalGroup")} onChange={(event) => updateMapping(index, { group: event.target.value })} />
        <SelectMenu value={mapping.role_uuid} options={roleOptions} label={t("authMappedRole")} align="start" floating onChange={(role_uuid) => updateMapping(index, { role_uuid })} />
        <div className="auth-role-mapping-actions">
          <IconButton label={t("moveUp")} icon={<ChevronUp />} disabled={index === 0} onClick={() => moveMapping(index, -1)} />
          <IconButton label={t("moveDown")} icon={<ChevronDown />} disabled={index === value.mappings.length - 1} onClick={() => moveMapping(index, 1)} />
          <IconButton label={t("authDeleteRoleMapping")} icon={<Trash2 />} onClick={() => onChange({ ...value, mappings: value.mappings.filter((_, mappingIndex) => mappingIndex !== index) })} />
        </div>
      </div>)}
    </div>}
    <Field label={t("authRoleMappingFallback")}>
      <SelectMenu
        value={value.fallback_role_uuid ?? "manual"}
        options={[{ value: "manual", label: t("authRoleMappingManualFallback") }, ...roleOptions]}
        label={t("authRoleMappingFallback")}
        align="start"
        floating
        onChange={(next) => onChange({ ...value, fallback_role_uuid: next === "manual" ? null : next })}
      />
    </Field>
  </div>;
}

function MappingTable({
  profiles, label, draft, setDraft,
}: { profiles: AuthConfig["profiles"]; label: string; draft: Record<number, string>; setDraft: (d: Record<number, string>) => void }) {
  const { t } = useI18n();
  return (
    <table className="auth-profile-table">
      <thead><tr><th>{t("profileName")}</th><th>{label}</th></tr></thead>
      <tbody>
        {profiles.map((p) => (
          <tr key={p.id}>
            <td>{p.name}</td>
            <td><Input value={draft[p.id] ?? ""} onChange={(e) => setDraft({ ...draft, [p.id]: e.target.value })} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PasskeyList({
  passkeys, onAdd, onDeleted, showToast,
}: { passkeys: AuthConfig["shared"]["passkeys"]; onAdd: () => void; onDeleted: () => void; showToast: (m: string) => void }) {
  const { t } = useI18n();
  const del = async (id: number) => {
    try { await api.deletePasskey(id); onDeleted(); } catch { showToast(t("loginError")); }
  };
  return (
    <div className="auth-passkeys">
      <div className="auth-passkeys-head">
        <span>{t("authPasskeys")}</span>
        <Button onClick={onAdd}><KeyRound size={15} /> {t("authRegisterPasskey")}</Button>
      </div>
      {passkeys.length === 0 ? (
        <Text tone="secondary">{t("authNoPasskeys")}</Text>
      ) : (
        <ul className="auth-passkey-list">
          {passkeys.map((k) => (
            <li key={k.id}>
              <KeyRound size={14} />
              <span>{k.label || `#${k.id}`}</span>
              <Popconfirm message={t("authDeletePasskeyConfirm")} onConfirm={() => del(k.id)}>
                <IconButton label={t("authDeletePasskey")}><Trash2 size={14} /></IconButton>
              </Popconfirm>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
