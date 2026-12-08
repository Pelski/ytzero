import { RotateCcw } from "lucide-react";
import { useI18n, type I18nKey } from "../../i18n";
import {
  ATMOSPHERE_THEMES, DEFAULT_SEASONAL_SCHEDULE, EVENT_THEMES, SEASONAL_EASTER_MAX_DAYS, SEASONS_BACKDROP_SCHEDULE, seasonalThemeFor, seasonalWindowFor,
  type SeasonalEasterWindow, type SeasonalTheme, type SeasonalThemeSchedule, type SeasonalWindowRule,
} from "../../../../shared/seasonalTheme";
import { Button, DayMonthField, IconButton, Inline, SelectMenu, SettingRow, Switch } from "../ui";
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

  const now = new Date();
  const row = (theme: SeasonalTheme) => {
    const active = seasonalWindowFor(theme, schedule);
    // An inactive row keeps its controls (disabled, showing the window it would use) so every row has the same shape.
    const rule = active ?? DEFAULT_SEASONAL_SCHEDULE[theme] ?? suggestedRule(theme, now);
    const off = active === null;
    const name = themeLabel(theme);
    const customised = theme in schedule;
    return (
      <li className={`seasonal-schedule__row${off ? " seasonal-schedule__row--off" : ""}`} key={theme}>
        <Switch checked={!off} onCheckedChange={(on) => toggle(theme, on)} ariaLabel={t("seasonalScheduleAutomatic", { theme: name })} />
        <span className="seasonal-schedule__name">{name}</span>
        <div className="seasonal-schedule__window">
          {"before" in rule ? <>
            <SelectMenu size="sm" label={`${name}: ${t("seasonalScheduleBefore")}`} value={rule.before} options={DAY_OPTIONS} floating disabled={off} className="seasonal-schedule__day"
              onChange={(before) => set(theme, { ...(rule as SeasonalEasterWindow), before })} />
            <span className="seasonal-schedule__unit">{t("seasonalScheduleBefore")}</span>
            <span aria-hidden="true" />
            <SelectMenu size="sm" label={`${name}: ${t("seasonalScheduleAfter")}`} value={rule.after} options={DAY_OPTIONS} floating disabled={off} className="seasonal-schedule__day"
              onChange={(after) => set(theme, { ...(rule as SeasonalEasterWindow), after })} />
            <span className="seasonal-schedule__unit">{t("seasonalScheduleAfter")}</span>
          </> : <>
            <DayMonthField className="seasonal-schedule__date" label={`${name}: ${t("seasonalScheduleFrom")}`} value={rule.from} locale={language} disabled={off} onChange={(from) => set(theme, { from, to: rule.to })} />
            <span className="seasonal-schedule__dash" aria-hidden="true">–</span>
            <DayMonthField className="seasonal-schedule__date" label={`${name}: ${t("seasonalScheduleTo")}`} value={rule.to} locale={language} disabled={off} onChange={(to) => set(theme, { from: rule.from, to })} />
          </>}
        </div>
        <IconButton className="seasonal-schedule__reset" size="sm" variant="ghost" icon={<RotateCcw size={15} />} label={`${t("seasonalScheduleRowReset")}: ${name}`}
          disabled={!customised} aria-hidden={!customised || undefined} tabIndex={customised ? undefined : -1} onClick={() => set(theme, undefined)} />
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
