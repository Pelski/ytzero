import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "./utils";
import "./SwatchPicker.css";

export interface SwatchPickerOption<T extends string> {
  value: T;
  label: ReactNode;
  description?: ReactNode;
  /** Decorative preview; the picker draws the frame, selection ring and labels around it. */
  swatch: ReactNode;
}

/** A radio group of visual swatches with a label and a one-line description. Arrow keys move and select. */
export function SwatchPicker<T extends string>({ value, options, onChange, label, className }: { value: T; options: readonly SwatchPickerOption<T>[]; onChange: (value: T) => void; label: string; className?: string }) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = Math.max(0, options.findIndex((option) => option.value === value));

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    buttons.current[next]?.focus();
    onChange(options[next].value);
  };

  return <div className={cx("ui-swatch-picker", className)} role="radiogroup" aria-label={label}>
    {options.map((option, index) => <button
      type="button"
      role="radio"
      key={option.value}
      ref={(element) => { buttons.current[index] = element; }}
      aria-checked={index === selected && option.value === value}
      tabIndex={index === selected ? 0 : -1}
      className="ui-swatch-picker__option"
      onClick={() => onChange(option.value)}
      onKeyDown={(event) => onKeyDown(event, index)}
    >
      <span className="ui-swatch-picker__swatch" aria-hidden="true">{option.swatch}</span>
      <span className="ui-swatch-picker__label">{option.label}</span>
      {option.description && <span className="ui-swatch-picker__description">{option.description}</span>}
    </button>)}
  </div>;
}
