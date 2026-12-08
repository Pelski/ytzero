import { useI18n, type I18nKey } from "../../i18n";
import {
  ATMOSPHERE_THEMES, DEFAULT_SEASONAL_SCHEDULE, EVENT_THEMES, SEASONAL_EASTER_MAX_DAYS, SEASONS_BACKDROP_SCHEDULE, seasonalThemeFor, seasonalWindowFor,
  type SeasonalEasterWindow, type SeasonalTheme, type SeasonalThemeSchedule, type SeasonalWindowRule,
} from "../../../../shared/seasonalTheme";
import { Button, DayMonthField, Inline, SelectMenu, SettingRow, Switch, Text } from "../ui";
import "./SeasonalScheduleSettings.css";

const pad = (value: number) => String(value).padStart(2, "0");
const DAY_OPTIONS = Array.from({ length: SEASONAL_EASTER_MAX_DAYS + 1 }, (_, value) => ({ value, label: String(value) }));

/** A window to start from when a theme without a built-in one is switched on: the whole current month. */
function suggestedRule(theme: SeasonalTheme, now: Date): SeasonalWindowRule {
  const preset = (SEASONS_BACKDROP_SCHEDULE as Record<string, SeasonalWindowRule | undefined>)[theme];
  if (preset) return preset;
  if (theme === "easter") return { before: 1, after: 1 };
  const month = now.getMonth() + 1;
  return { from: `${pad(month)}-01`, to: `${pad(month)}-${pad(new Date(now.getFullYear(), month, 0).getDate())}` };
}

export function SeasonalScheduleSettings({ schedule, hidden, onChange, themeLabel }: {
  schedule: SeasonalThemeSchedule;
  hidden: readonly SeasonalTheme[];
  onChange: (schedule: SeasonalThemeSchedule) => void;
  themeLabel: (theme: SeasonalTheme) => string;
}) {
  const { t, language, timeZone } = useI18n();
  const today = seasonalThemeFor(new Date(), timeZone, { schedule, hidden });
  const set = (theme: SeasonalTheme, rule: SeasonalWindowRule | null | undefined) => {
    const next = { ...schedule };
    if (rule === undefined) delete next[theme];
    else next[theme] = rule;
    onChange(next);
  };
  const toggle = (theme: SeasonalTheme, on: boolean) => {
    const builtIn = DEFAULT_SEASONAL_SCHEDULE[theme];
    if (on) set(theme, builtIn ? undefined : suggestedRule(theme, new Date()));
    else set(theme, builtIn ? null : undefined);
  };

  const row = (theme: SeasonalTheme) => {
    const rule = seasonalWindowFor(theme, schedule);
    const name = themeLabel(theme);
    return (
      <li className="seasonal-schedule__row" key={theme}>
        <Switch className="seasonal-schedule__name" checked={rule !== null} onCheckedChange={(on) => toggle(theme, on)} label={name} ariaLabel={t("seasonalScheduleAutomatic", { theme: name })} />
        <div className="seasonal-schedule__window">
          {rule && "before" in rule && <>
            <SelectMenu size="sm" label={t("seasonalScheduleBefore")} value={rule.before} options={DAY_OPTIONS} floating className="seasonal-schedule__days"
              onChange={(before) => set(theme, { ...(rule as SeasonalEasterWindow), before })} />
            <Text as="span" tone="muted">{t("seasonalScheduleBefore")}</Text>
            <SelectMenu size="sm" label={t("seasonalScheduleAfter")} value={rule.after} options={DAY_OPTIONS} floating className="seasonal-schedule__days"
              onChange={(after) => set(theme, { ...(rule as SeasonalEasterWindow), after })} />
            <Text as="span" tone="muted">{t("seasonalScheduleAfter")}</Text>
          </>}
          {rule && "from" in rule && <>
            <DayMonthField label={t("seasonalScheduleFrom")} value={rule.from} locale={language} onChange={(from) => set(theme, { from, to: rule.to })} />
            <Text as="span" tone="muted">–</Text>
            <DayMonthField label={t("seasonalScheduleTo")} value={rule.to} locale={language} onChange={(to) => set(theme, { from: rule.from, to })} />
          </>}
          {theme in schedule && <Button size="sm" variant="ghost" onClick={() => set(theme, undefined)}>{t("seasonalScheduleRowReset")}</Button>}
        </div>
      </li>
    );
  };

  const group = (key: I18nKey, themes: readonly SeasonalTheme[]) => {
    const visible = themes.filter((theme) => !hidden.includes(theme));
    return visible.length === 0 ? null : (
      <>
        <li className="seasonal-schedule__heading" role="presentation">{t(key)}</li>
        {visible.map(row)}
      </>
    );
  };

  return (
    <>
      <SettingRow label={t("seasonalScheduleLabel")} description={t("seasonalScheduleHint")}>
        <Inline gap={2} justify="end" wrap>
          <Button size="sm" variant="secondary" onClick={() => onChange({ ...schedule, ...SEASONS_BACKDROP_SCHEDULE })}>{t("seasonalSchedulePreset")}</Button>
          <Button size="sm" variant="ghost" disabled={Object.keys(schedule).length === 0} onClick={() => onChange({})}>{t("seasonalScheduleReset")}</Button>
        </Inline>
      </SettingRow>
      <p className="seasonal-schedule__today">{today ? t("seasonalScheduleToday", { theme: themeLabel(today) }) : t("seasonalScheduleTodayNone")}</p>
      <ul className="seasonal-schedule">
        {group("seasonalScheduleEvents", EVENT_THEMES)}
        {group("seasonalScheduleAtmospheres", ATMOSPHERE_THEMES)}
      </ul>
    </>
  );
}
