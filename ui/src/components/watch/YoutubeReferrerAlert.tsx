import { AlertTriangle } from "lucide-react";
import { useI18n } from "../../i18n";
import { Alert } from "../ui";

const DOCS_URL = "https://github.com/Pelski/ytzero/blob/main/docs/youtube-error-153-safari-cloudflare.md";

export default function YoutubeReferrerAlert() {
  const { t } = useI18n();
  return (
    <Alert className="youtube-referrer-alert-layout" variant="warning" icon={<AlertTriangle />} title={t("youtubeReferrerErrorTitle")}>
      {t("youtubeReferrerErrorHint")}{" "}
      <a href={DOCS_URL} target="_blank" rel="noopener noreferrer">{t("youtubeReferrerErrorDocsLink")}</a>
    </Alert>
  );
}
