import { useEffect, useState } from "react";
import { ArrowRight, ShieldAlert } from "lucide-react";
import { api } from "../api";
import { useI18n } from "../i18n";
import { Alert, ButtonLink } from "./ui";
import "./SecurityUpdateBanner.css";

/**
 * Home-page notice telling the owner that an available release fixes a security
 * issue (its GitHub description carries `[[security-fix]]`).
 */
export default function SecurityUpdateBanner() {
  const { t } = useI18n();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    api.securityUpdate()
      .then((result) => { if (active) setVersion(result.release?.version ?? null); })
      .catch(() => {});
    return () => { active = false; };
  }, []);
  if (!version) return null;
  return <Alert className="security-update-banner" variant="danger" icon={<ShieldAlert />}>
    <span><strong>{t("securityUpdateTitle")}</strong> {t("securityUpdateBody", { version })}</span>
    <ButtonLink size="sm" to="/settings?tab=advanced&section=changelog" trailingIcon={<ArrowRight size={14} />}>
      {t("securityUpdateAction")}
    </ButtonLink>
  </Alert>;
}
