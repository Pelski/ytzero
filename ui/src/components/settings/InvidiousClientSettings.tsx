import { useCallback, useEffect, useState } from "react";
import { Copy, KeyRound, LoaderCircle, Trash2 } from "lucide-react";
import { useI18n } from "../../i18n";
import Popconfirm from "../Popconfirm";
import { Alert, Button, Dialog, EmptyState, IconButton, Input, InputGroup, List, ListRow, SettingRow, SettingsSection, Stack, Switch } from "../ui";
import { formatAppDate } from "../../dateTime";
import { invidiousClientApi, type InvidiousStatus } from "./invidiousClientApi";

export default function InvidiousClientSettings() {
  const { t, locale, timeZone } = useI18n();
  const [status, setStatus] = useState<InvidiousStatus | null>(null);
  const [error, setError] = useState(false);
  const [working, setWorking] = useState(false);
  const [label, setLabel] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const [copyResult, setCopyResult] = useState<{ id: string; ok: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus(await invidiousClientApi.status());
      setError(false);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const perform = async (task: () => Promise<void>) => {
    setWorking(true);
    setError(false);
    try {
      await task();
      await load();
    } catch {
      await load();
      setError(true);
    } finally {
      setWorking(false);
    }
  };

  const copy = async (id: string, value: string) => {
    let ok = true;
    try {
      if (!navigator.clipboard) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(value);
    } catch {
      const area = document.createElement("textarea");
      area.value = value;
      document.body.appendChild(area);
      area.select();
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      area.remove();
    }
    setCopyResult({ id, ok });
  };

  const formatDate = (value: string) => formatAppDate(value, locale, timeZone, { dateStyle: "medium", timeStyle: "short" });

  if (!status && !error) return <SettingsSection><LoaderCircle className="spin" aria-label={t("loading")} /></SettingsSection>;

  const readOnlyField = (id: string, value: string, ariaLabel: string) => <Stack>
    <InputGroup suffix={<IconButton icon={<Copy />} label={t("invidiousCopy")} onClick={() => void copy(id, value)} />}>
      <Input readOnly value={value} aria-label={ariaLabel} onFocus={(event) => event.currentTarget.select()} />
    </InputGroup>
    {copyResult?.id === id && <Alert variant={copyResult.ok ? "success" : "danger"}>{t(copyResult.ok ? "invidiousCopied" : "invidiousCopyFailed")}</Alert>}
  </Stack>;

  return <>
    <SettingsSection title={t("invidiousTitle")} description={t("invidiousDescription")}>
      {error && <Alert variant="danger">{t("invidiousError")}{!status && <div><Button size="sm" onClick={() => void load()}>{t("reload")}</Button></div>}</Alert>}
      {status?.can_manage && <SettingRow label={t("invidiousEnable")} description={t("invidiousEnableHint")}>
        <Switch
          checked={status.enabled}
          disabled={working || status.environment_managed}
          ariaLabel={t("invidiousEnable")}
          onCheckedChange={(enabled) => void perform(async () => { await invidiousClientApi.setEnabled(enabled); })}
        />
      </SettingRow>}
      {status?.can_manage && status.environment_managed && <Alert variant="info">{t("invidiousEnvironmentManaged")}</Alert>}
      {status && !status.enabled && <Alert variant="warning">{t("invidiousDisabledNotice")}{!status.environment_managed && <> {t("invidiousDisabledAdminHint")}</>}</Alert>}
    </SettingsSection>
    {status && <>
      <SettingsSection title={t("invidiousConnectTitle")} description={t("invidiousConnectHint")}>
        <SettingRow label={t("invidiousServerUrl")}>{readOnlyField("server", status.server_url, t("invidiousServerUrl"))}</SettingRow>
        <SettingRow label={t("invidiousUsername")}>{readOnlyField("username", status.username, t("invidiousUsername"))}</SettingRow>
      </SettingsSection>
      <SettingsSection title={t("invidiousTokensTitle")} description={t("invidiousTokensHint")}>
        {!status.tokens_allowed ? <Alert variant="info">{t("invidiousRestricted")}</Alert> : <>
          {status.tokens.length === 0 ? <EmptyState compact icon={<KeyRound />} title={t("invidiousTokensEmpty")} description={t("invidiousTokensEmptyHint")} /> : <List>
            {status.tokens.map((token) => <ListRow
              key={token.id}
              media={<KeyRound />}
              title={token.label || t("invidiousTokenUnnamed")}
              description={<>{t("invidiousTokenCreated", { date: formatDate(token.created_at) })} · {token.last_used_at ? t("invidiousTokenLastUsed", { date: formatDate(token.last_used_at) }) : t("invidiousTokenNeverUsed")}</>}
              actions={<Popconfirm message={t("invidiousTokenRevokeConfirm")} onConfirm={() => void perform(async () => { await invidiousClientApi.revokeToken(token.id); })}>
                <Button size="sm" variant="danger" disabled={working} leadingIcon={<Trash2 />}>{t("invidiousTokenRevoke")}</Button>
              </Popconfirm>}
            />)}
          </List>}
          {status.tokens.length >= status.max_tokens
            ? <Alert variant="info">{t("invidiousTokenLimit", { count: status.max_tokens })}</Alert>
            : <SettingRow label={t("invidiousTokenLabel")} htmlFor="invidious-token-label">
              <Stack>
                <Input id="invidious-token-label" value={label} maxLength={60} placeholder={t("invidiousTokenLabelPlaceholder")} onChange={(event) => setLabel(event.target.value)} />
                <Button variant="primary" disabled={working} leadingIcon={<KeyRound />} onClick={() => void perform(async () => {
                  const token = await invidiousClientApi.createToken(label);
                  setLabel("");
                  setCopyResult(null);
                  setCreated(token.token);
                })}>{t("invidiousTokenCreate")}</Button>
              </Stack>
            </SettingRow>}
        </>}
      </SettingsSection>
    </>}
    {created && <Dialog
      open
      onOpenChange={(open) => { if (!open) setCreated(null); }}
      title={t("invidiousTokenDialogTitle")}
      closeLabel={t("close")}
      dismissible={false}
      footer={<Button variant="primary" onClick={() => setCreated(null)}>{t("invidiousTokenDone")}</Button>}
    >
      <Stack>
        <Alert variant="warning">{t("invidiousTokenOnce")}</Alert>
        {readOnlyField("token", created, t("invidiousTokenDialogTitle"))}
      </Stack>
    </Dialog>}
  </>;
}
