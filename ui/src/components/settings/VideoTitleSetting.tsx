import type { VideoTitlePreference } from "../../../../shared/videoTitlePreference";
import { useI18n } from "../../i18n";
import { SelectMenu, SettingRow } from "../ui";

/** Settings → Display: show titles translated into the profile language or as the creator uploaded them. */
export function VideoTitleSetting({ value, onChange }: { value: VideoTitlePreference; onChange: (next: VideoTitlePreference) => void }) {
  const { t } = useI18n();
  return <SettingRow label={t("videoTitlePreference")} description={t("videoTitlePreferenceHint")}>
    <SelectMenu
      label={t("videoTitlePreference")}
      value={value}
      options={[
        { value: "translated" as const, label: t("videoTitlePreferenceTranslated") },
        { value: "original" as const, label: t("videoTitlePreferenceOriginal") },
      ]}
      onChange={onChange}
    />
  </SettingRow>;
}
