import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, RotateCcw } from "lucide-react";
import { api, type RemovedDownload } from "../api";
import { useI18n } from "../i18n";
import { handleVideoThumbnailError, videoThumbnail } from "../img";
import { subscribeServerEvent } from "../serverEvents";
import Popconfirm from "./Popconfirm";
import Tooltip from "./Tooltip";
import { formatVideoDuration } from "./VideoCard";
import { Button, IconButton, RevealRegion, SectionHeader } from "./ui";

/** Videos whose copies were removed. Automation skips them until the mark is cleared. */
export default function RemovedDownloads({ shortsEnabled }: { shortsEnabled: boolean }) {
  const { t } = useI18n();
  const [items, setItems] = useState<RemovedDownload[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.removedDownloads().then((result) => { setItems(result.items); setCanManage(result.can_manage); }).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    return subscribeServerEvent("downloads", load);
  }, [load]);

  const forget = (videoIds?: string[]) => {
    setBusy(true);
    setItems((current) => videoIds ? current.filter((item) => !videoIds.includes(item.video_id)) : []);
    api.forgetRemovedDownloads(videoIds).catch(() => {}).finally(() => { setBusy(false); load(); });
  };

  const visible = items.filter((item) => shortsEnabled || item.is_short !== 1);
  if (visible.length === 0) return null;
  return (
    <section className="dl-section">
      <SectionHeader
        title={t("Removed downloads ({count})", { count: visible.length })}
        description={t("Automation skips videos whose copies were removed. Clear the mark to let your rules download them again.")}
        actions={<>
          {canManage && <Popconfirm message={t("Clear the removed mark for all {count} videos?", { count: visible.length })} confirmLabel={t("Clear all marks")} confirmVariant="primary" onConfirm={() => forget(visible.map((item) => item.video_id))}>
            <Button size="sm" disabled={busy} leadingIcon={<RotateCcw />}>{t("Clear all marks")}</Button>
          </Popconfirm>}
          <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen((value) => !value)} trailingIcon={<ChevronDown className={`dl-folder-chevron${open ? " open" : ""}`} />}>
            {open ? t("showLess") : t("downloadsShowAll")}
          </Button>
        </>}
      />
      <RevealRegion open={open}>
        <div className="dl-list">
          {visible.map((item) => (
            <div key={item.video_id} className="dl-row">
              <Link to={`/watch/${item.video_id}`} className="dl-thumb" title={item.title}>
                <img src={videoThumbnail(item.thumbnail)} alt="" loading="lazy" onError={handleVideoThumbnailError} />
                {item.duration && <span className="duration-badge">{formatVideoDuration(item.duration)}</span>}
              </Link>
              <div className="dl-info">
                <Link to={`/watch/${item.video_id}`} className="dl-title" title={item.title}>{item.title}</Link>
                <div className="dl-meta"><Link to={`/channel/${item.channel_id}`} className="dl-channel">{item.channel_title}</Link></div>
              </div>
              {canManage && <div className="dl-actions">
                <Tooltip text={t("Allow automatic download again")}>
                  <IconButton label={t("Allow automatic download again")} disabled={busy} onClick={() => forget([item.video_id])}><RotateCcw /></IconButton>
                </Tooltip>
              </div>}
            </div>
          ))}
        </div>
      </RevealRegion>
    </section>
  );
}
