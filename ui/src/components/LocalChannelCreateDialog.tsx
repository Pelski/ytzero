import { useEffect, useState } from "react";
import { FolderPlus } from "lucide-react";
import { api } from "../api";
import { emit, emitToast } from "../events";
import { useI18n } from "../i18n";
import { Alert, Button, Dialog, Field, Input } from "./ui";

export default function LocalChannelCreateDialog({ open, onOpenChange, onCreated }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const { t } = useI18n();
  const [folder, setFolder] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    setFolder("");
    setName("");
    setError("");
  }, [open]);
  const create = async () => {
    if (!folder.trim() || saving) return;
    setSaving(true);
    setError("");
    try {
      await api.createLocalChannel(folder.trim(), name.trim());
      emit("channels-changed");
      emitToast(t("localChannelScanSuccess"), "scheduled");
      onOpenChange(false);
      onCreated();
    } catch {
      setError(t("localChannelCreateError"));
    } finally {
      setSaving(false);
    }
  };
  return <Dialog open={open} onOpenChange={onOpenChange} title={t("localChannelCreate")} closeLabel={t("close")} busy={saving} dismissible={!saving}
    footer={<>
      <Button onClick={() => onOpenChange(false)} disabled={saving}>{t("cancel")}</Button>
      <Button variant="primary" leadingIcon={<FolderPlus />} onClick={() => void create()} disabled={saving || !folder.trim()}>{t("localChannelCreateAction")}</Button>
    </>}>
    {error && <Alert variant="danger">{error}</Alert>}
    <Field label={t("localChannelFolder")} hint={t("localChannelFolderHint")}>
      <Input value={folder} onChange={(event) => setFolder(event.target.value)} placeholder="/data/local-channels/Courses" autoComplete="off" />
    </Field>
    <Field label={t("localChannelName")} hint={t("localChannelNameHint")}>
      <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={200} />
    </Field>
  </Dialog>;
}
