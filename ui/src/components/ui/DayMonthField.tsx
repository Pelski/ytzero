import { useMemo } from "react";
import { cx } from "./utils";
import type { ButtonSize } from "./Button";
import { SelectMenu } from "./Selection";
import "./DayMonthField.css";

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; // February offers the 29th: it is a valid yearly date

const pad = (value: number) => String(value).padStart(2, "0");

/** A recurring calendar day without a year, as "MM-DD": a month menu and a day menu. */
export function DayMonthField({ value, onChange, label, locale, size = "sm", disabled, className }: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  locale?: string;
  size?: ButtonSize;
  disabled?: boolean;
  className?: string;
}) {
  const [month, day] = /^(\d{2})-(\d{2})$/.test(value) ? [Number(value.slice(0, 2)), Number(value.slice(3))] : [1, 1];
  const months = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
    return Array.from({ length: 12 }, (_, index) => ({ value: index + 1, label: format.format(Date.UTC(2024, index, 1)) }));
  }, [locale]);
  const days = Array.from({ length: DAYS_IN_MONTH[month - 1] ?? 31 }, (_, index) => ({ value: index + 1, label: String(index + 1) }));
  return (
    <span className={cx("ui-day-month", className)} role="group" aria-label={label}>
      <SelectMenu size={size} disabled={disabled} label={`${label}: ${months[month - 1]?.label}`} value={day} options={days} className="ui-day-month__day"
        onChange={(next) => onChange(`${pad(month)}-${pad(next)}`)} align="start" floating />
      <SelectMenu size={size} disabled={disabled} label={`${label}: ${months[month - 1]?.label}`} value={month} options={months} className="ui-day-month__month"
        onChange={(next) => onChange(`${pad(next)}-${pad(Math.min(day, DAYS_IN_MONTH[next - 1]))}`)} align="start" floating />
    </span>
  );
}
