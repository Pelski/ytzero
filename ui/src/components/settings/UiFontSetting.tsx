import { useEffect, useMemo, useState } from "react";
import { useI18n } from "../../i18n";
import {
  buildFontFamilyList, canQueryLocalFonts, detectInstalledFonts, GENERIC_UI_FONTS, queryLocalFontFamilies, uiFontStack, UI_FONT_CANDIDATES,
} from "../../uiFonts";
import { Button, Inline, SelectMenu, SettingRow, Text } from "../ui";
import "./UiFontSetting.css";

export function UiFontSetting({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const { t } = useI18n();
  const [detected, setDetected] = useState<string[]>([]);
  const [local, setLocal] = useState<string[]>([]);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [localError, setLocalError] = useState(false);
  const [showAllLoaded, setShowAllLoaded] = useState(false);

  useEffect(() => {
    // Detection draws on a canvas, so it waits until after first paint of the settings page.
    const handle = window.setTimeout(() => setDetected(detectInstalledFonts(UI_FONT_CANDIDATES)), 0);
    return () => window.clearTimeout(handle);
  }, []);

  const families = useMemo(() => buildFontFamilyList(detected, local, value), [detected, local, value]);
  const options = useMemo(() => [
    { value: "", label: t("uiFontDefault"), searchText: t("uiFontDefault") },
    ...GENERIC_UI_FONTS.map((font) => ({
      value: font.value,
      label: <span style={{ fontFamily: font.stack }}>{t(font.labelKey)}</span>,
      searchText: `${t(font.labelKey)} ${font.value}`,
    })),
    ...families.map((name) => ({ value: name, label: <span style={{ fontFamily: uiFontStack(name) }}>{name}</span>, searchText: name })),
  ], [families, t]);

  const showAllFonts = async () => {
    setLoadingLocal(true);
    setLocalError(false);
    try {
      setLocal(await queryLocalFontFamilies());
      setShowAllLoaded(true);
    } catch {
      setLocalError(true);
    } finally {
      setLoadingLocal(false);
    }
  };

  return (
    <>
      <SettingRow label={t("uiFontLabel")} description={t("uiFontHint")}>
        <Inline gap={2} justify="end">
          {value && <Button size="sm" variant="ghost" onClick={() => onChange("")}>{t("uiFontReset")}</Button>}
          <SelectMenu
            label={t("uiFontLabel")}
            value={value}
            options={options}
            onChange={onChange}
            searchable
            searchPlaceholder={t("uiFontSearch")}
            emptyLabel={t("uiFontNoMatches")}
          />
        </Inline>
      </SettingRow>
      <div className="ui-font-setting__extra">
        <p className="ui-font-setting__preview" style={{ fontFamily: uiFontStack(value) }}>{t("uiFontPreview")}</p>
        {canQueryLocalFonts() && !showAllLoaded && (
          <Button size="sm" variant="secondary" disabled={loadingLocal} onClick={showAllFonts}>{t("uiFontShowAll")}</Button>
        )}
        {localError && <Text tone="danger">{t("uiFontShowAllDenied")}</Text>}
      </div>
    </>
  );
}
