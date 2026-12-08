import { useI18n } from "../../i18n";
import { SURFACE_TINT_STRENGTH_MAX, SURFACE_TINT_STRENGTH_MIN } from "../../surfaceTint";
import { ColorPicker, SettingRow, Slider, Switch } from "../ui";
import "./SurfaceTintSetting.css";

const HEX = /^#[0-9a-f]{6}$/i;

/** Optional colour wash on cards. The page itself is never tinted; the cards on screen are the preview. */
export function SurfaceTintSetting({ color, strength, fallbackColor, onChange }: { color: string; strength: number; fallbackColor: string; onChange: (patch: { color?: string; strength?: number }) => void }) {
  const { t } = useI18n();
  return <>
    <SettingRow label={t("surfaceTintLabel")} description={t("surfaceTintHint")}>
      <Switch checked={color !== ""} ariaLabel={t("surfaceTintLabel")} onCheckedChange={(on) => onChange({ color: on ? (HEX.test(fallbackColor) ? fallbackColor.toLowerCase() : "#3ea6ff") : "" })} />
    </SettingRow>
    {color !== "" && <>
      <SettingRow label={t("surfaceTintColor")}>
        <ColorPicker label={t("surfaceTintColor")} value={color} onChange={(next) => onChange({ color: next.toLowerCase() })} />
      </SettingRow>
      <SettingRow label={t("surfaceTintStrength")}>
        <div className="surface-tint-strength">
          <Slider aria-label={t("surfaceTintStrength")} min={SURFACE_TINT_STRENGTH_MIN} max={SURFACE_TINT_STRENGTH_MAX} step={1} value={strength} onChange={(next) => onChange({ strength: next })} />
          <output>{strength}%</output>
        </div>
      </SettingRow>
    </>}
  </>;
}
