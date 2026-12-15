import { useEffect, useState } from "react";
import { ArrowRight, ShieldAlert } from "lucide-react";
import { api } from "../api";
import { useI18n } from "../i18n";
import { ButtonLink } from "./ui";
import "./SecurityUpdateBanner.css";

/**
 * Red strip on the home page telling the owner that an available release fixes a
 * security issue (its GitHub description carries `[[security-fix]]`).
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
  return <div className="security-update-banner" role="alert">
    <ShieldAlert className="security-update-banner__icon" aria-hidden />
    <div className="security-update-banner__copy">
      <strong>{t("securityUpdateTitle")}</strong>
      <span>{t("securityUpdateBody", { version })}</span>
    </div>
    <ButtonLink size="sm" variant="danger" to="/settings?tab=advanced&section=changelog" trailingIcon={<ArrowRight size={14} />}>
      {t("securityUpdateAction")}
    </ButtonLink>
  </div>;
}
