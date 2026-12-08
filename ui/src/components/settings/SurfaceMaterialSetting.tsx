import { useI18n } from "../../i18n";
import { SURFACE_MATERIALS, SURFACE_MATERIAL_COPY, type SurfaceMaterial } from "../../surfaceMaterial";
import { SettingRow, SwatchPicker } from "../ui";
import "./SurfaceMaterialSetting.css";

/** Each swatch is a miniature card drawn with its own material over a miniature backdrop, so what is shown is what the page gets. */
export function SurfaceMaterialSetting({ value, onChange }: { value: SurfaceMaterial; onChange: (next: SurfaceMaterial) => void }) {
  const { t } = useI18n();
  return <SettingRow label={t("surfaceMaterialLabel")} description={t("surfaceMaterialHint")} align="start" className="surface-material-setting">
    <SwatchPicker
      label={t("surfaceMaterialLabel")}
      value={value}
      onChange={onChange}
      options={SURFACE_MATERIALS.map((id) => ({
        value: id,
        label: t(SURFACE_MATERIAL_COPY[id].label),
        description: t(SURFACE_MATERIAL_COPY[id].hint),
        swatch: <span className="surface-material-swatch" data-surface-material={id}><span className="surface-material-swatch__card"><i /><i /></span></span>,
      }))}
    />
  </SettingRow>;
}
