import type { AudioTrackPreference } from "../../../../shared/audioTrackPreference";
import type { Language } from "../../../../shared/uiLanguages";
import { languageName, useI18n } from "../../i18n";
import { SelectMenu, SettingRow } from "../ui";

/** Settings → Playback: dub in the profile language or keep the video's original audio. */
export function AudioTrackSetting({ value, language, onChange }: { value: AudioTrackPreference; language: Language; onChange: (next: AudioTrackPreference) => void }) {
  const { t } = useI18n();
  return <SettingRow label={t("audioTrackPreference")} description={t("audioTrackPreferenceHint")}>
    <SelectMenu
      label={t("audioTrackPreference")}
      value={value}
      options={[
        { value: "dubbed" as const, label: t("audioTrackPreferenceDubbed", { language: languageName(language) }) },
        { value: "original" as const, label: t("audioTrackPreferenceOriginal") },
      ]}
      onChange={onChange}
    />
  </SettingRow>;
}
