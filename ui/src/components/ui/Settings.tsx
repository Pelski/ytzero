import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cx } from "./utils";
import { SectionHeader, Text } from "./Layout";
import { List, ListRow } from "./List";
import "./Skeleton.css";
import "./Settings.css";

export function SettingsSection({ title, description, children, className, collapsible = false, defaultOpen = false }: { title?: ReactNode; description?: ReactNode; children: ReactNode; className?: string; collapsible?: boolean; defaultOpen?: boolean }) {
  if (collapsible && title) return <details className={cx("ui-settings-section", "ui-settings-section--collapsible", className)} open={defaultOpen}>
    <summary className="ui-settings-section__summary">
      <SectionHeader title={title} description={description} />
      <ChevronDown aria-hidden="true" />
    </summary>
    <div className="ui-settings-section__body">{children}</div>
  </details>;
  return <section className={cx("ui-settings-section", className)}>{title ? <SectionHeader title={title} description={description} /> : description ? <Text tone="secondary" className="ui-settings-section__description">{description}</Text> : null}<div className="ui-settings-section__body">{children}</div></section>;
}

export function SettingRow({ label, description, children, htmlFor, align = "center", className }: { label: ReactNode; description?: ReactNode; children: ReactNode; htmlFor?: string; align?: "center" | "start"; className?: string }) {
  const Label = htmlFor ? "label" : "div";
  return <div className={cx("ui-setting-row", `ui-setting-row--${align}`, className)}><div className="ui-setting-row__copy"><Label className="ui-control-label" {...(htmlFor ? { htmlFor } : {})}>{label}</Label>{description && <div className="ui-control-description">{description}</div>}</div><div className="ui-setting-row__control">{children}</div></div>;
}

export function FormActions({ children, align = "end", className }: { children: ReactNode; align?: "start" | "end" | "between"; className?: string }) {
  return <div className={cx("ui-form-actions", `ui-form-actions--${align}`, className)}>{children}</div>;
}

/** Status container for settings loading placeholders; children stay decorative. */
export function SettingsSkeleton({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <div className={cx("ui-settings-skeleton", className)} role="status" aria-label={label}>{children}</div>;
}

export function SettingsSkeletonBar({ width, height, className }: { width?: number | string; height?: number; className?: string }) {
  return <span className={cx("skeleton ui-settings-skeleton__bar", className)} aria-hidden="true" style={width != null || height != null ? { height, width } : undefined} />;
}

const settingControlSkeletons = {
  switch: "ui-settings-skeleton__control--switch",
  select: "ui-settings-skeleton__control--select",
  input: "ui-settings-skeleton__control--input",
  button: "ui-settings-skeleton__control--button",
  segmented: "ui-settings-skeleton__control--segmented",
} as const;

export type SettingControlSkeleton = keyof typeof settingControlSkeletons;

/** Mirrors SettingRow: label and description on the left, control on the right. */
export function SettingRowSkeleton({ control = "switch", description = true, align = "center", className }: { control?: SettingControlSkeleton | "none"; description?: boolean; align?: "center" | "start"; className?: string }) {
  return <div className={cx("ui-setting-row", `ui-setting-row--${align}`, "ui-setting-row-skeleton", className)} aria-hidden="true">
    <div className="ui-setting-row__copy">
      <div className="ui-setting-row-skeleton__label"><SettingsSkeletonBar width="min(190px, 60%)" /></div>
      {description && <div className="ui-setting-row-skeleton__description"><SettingsSkeletonBar className="ui-settings-skeleton__bar--text" width="min(330px, 90%)" /></div>}
    </div>
    {control !== "none" && <div className="ui-setting-row__control"><span className={cx("skeleton ui-settings-skeleton__control", settingControlSkeletons[control])} /></div>}
  </div>;
}

/** Mirrors SettingsSection with a title, optional description and a stack of SettingRows. `title` may be real copy or `true` for a placeholder bar. */
export function SettingsSectionSkeleton({ title = true, description = false, rows = 3, controls, rowDescriptions = true, collapsible = false, className, children }: { title?: ReactNode | boolean; description?: boolean; rows?: number; controls?: readonly (SettingControlSkeleton | "none")[]; rowDescriptions?: boolean; collapsible?: boolean; className?: string; children?: ReactNode }) {
  return <SettingsSection
    className={className}
    collapsible={collapsible}
    title={title === true ? <SettingsSkeletonBar className="ui-settings-skeleton__bar--title" /> : title || undefined}
    description={description ? <SettingsSkeletonBar className="ui-settings-skeleton__bar--text" width="min(420px, 80%)" /> : undefined}
  >
    {Array.from({ length: rows }, (_, index) => <SettingRowSkeleton key={index} description={rowDescriptions} control={controls ? controls[index % controls.length] : "switch"} />)}
    {children}
  </SettingsSection>;
}

const listMediaSkeletons = {
  avatar: "ui-settings-skeleton__media--avatar",
  icon: "ui-settings-skeleton__media--icon",
  thumb: "ui-settings-skeleton__media--thumb",
} as const;

/** Mirrors a List of ListRows (media, title, description, trailing actions). `actions` lists the widths of action buttons; a number below 40 renders a square icon button. */
export function SettingsListSkeleton({ rows = 3, media = "avatar", description = true, meta = false, actions = [], size = "sm", className }: { rows?: number; media?: keyof typeof listMediaSkeletons | "none"; description?: boolean; meta?: boolean; actions?: readonly number[]; size?: "sm" | "md"; className?: string }) {
  return <List aria-hidden="true" className={cx("ui-settings-skeleton__list", className)}>
    {Array.from({ length: rows }, (_, index) => <ListRow
      key={index}
      media={media === "none" ? undefined : <span className={cx("skeleton", listMediaSkeletons[media])} />}
      title={<SettingsSkeletonBar className="ui-settings-skeleton__bar--title-line" width={`${index % 2 ? 46 : 58}%`} />}
      description={description ? <SettingsSkeletonBar className="ui-settings-skeleton__bar--text" width={`${index % 2 ? 30 : 38}%`} /> : undefined}
      meta={meta ? <SettingsSkeletonBar width={54} /> : undefined}
      actions={actions.length > 0 ? actions.map((width, action) => <span key={action} className={cx("skeleton ui-settings-skeleton__action", `ui-settings-skeleton__action--${size}`)} style={{ width }} />) : undefined}
    />)}
  </List>;
}
