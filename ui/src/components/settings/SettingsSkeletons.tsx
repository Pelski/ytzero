import type { ReactNode } from "react";
import { useI18n } from "../../i18n";
import {
  SectionHeader,
  SettingRowSkeleton,
  SettingsListSkeleton,
  SettingsSection,
  SettingsSectionSkeleton,
  SettingsSkeleton,
  SettingsSkeletonBar,
  Text,
  type SettingControlSkeleton,
} from "../ui";
import { cx } from "../ui/utils";
import { ClusterSettingsSkeleton } from "./ClusterSettings";
import { ProfileManagementListSkeleton } from "./ProfileSettings";
import { PlaylistSettingsListSkeleton } from "./SettingsEditors";
import "./SettingsSkeletons.css";

/** Single status region for a settings loading placeholder; everything inside stays decorative. */
export function SettingsPanelSkeleton({ children, className }: { children: ReactNode; className?: string }) {
  const { t } = useI18n();
  return <SettingsSkeleton label={t("loading")} className={className}>{children}</SettingsSkeleton>;
}

function HintSkeleton({ width = "64%" }: { width?: string }) {
  return <Text tone="secondary" aria-hidden="true"><SettingsSkeletonBar className="ui-settings-skeleton__bar--text" width={width} /></Text>;
}

type ToolbarField = "grow" | "select" | "button" | "swatch" | "label";

/** Mirrors the add-form toolbars (`.form-row`) above settings lists. */
function ToolbarSkeleton({ fields }: { fields: readonly ToolbarField[] }) {
  return <div className="form-row settings-skeleton-toolbar" aria-hidden="true">
    {fields.map((field, index) => field === "label"
      ? <SettingsSkeletonBar key={index} width={44} />
      : <span key={index} className={cx("skeleton settings-skeleton-toolbar__field", `settings-skeleton-toolbar__field--${field}`)} />)}
  </div>;
}

function RowActionsSkeleton({ count }: { count: number }) {
  return <div className="settings-skeleton-actions">
    {Array.from({ length: count }, (_, index) => <span key={index} className="skeleton settings-skeleton-actions__button" />)}
  </div>;
}

function SkeletonRows({ rows, className, row }: { rows: number; className?: string; row: (index: number) => ReactNode }) {
  return <table className={cx("list-table", className)} aria-hidden="true">
    <tbody>{Array.from({ length: rows }, (_, index) => <tr key={index}>{row(index)}</tr>)}</tbody>
  </table>;
}

/** Mirrors the followed/unfollowed channel table: avatar, name, tag button, follow button, actions. */
export function ChannelListSkeleton({ rows = 8 }: { rows?: number }) {
  return <SkeletonRows rows={rows} className="list-table--channels" row={(index) => <>
    <td className="shrink"><span className="skeleton ch-avatar" /></td>
    <td><SettingsSkeletonBar className="settings-skeleton-cell-title" width={`${index % 3 === 0 ? 34 : index % 3 === 1 ? 46 : 28}%`} /></td>
    <td className="shrink"><span className="skeleton settings-skeleton-cell-button settings-skeleton-cell-button--tag" /></td>
    <td className="shrink"><span className="skeleton settings-skeleton-cell-button settings-skeleton-cell-button--follow" /></td>
    <td className="shrink"><RowActionsSkeleton count={2} /></td>
  </>} />;
}

/** Mirrors the followed playlist rows: thumbnail, title with channel, video count, sync/unfollow buttons. */
export function FollowedPlaylistListSkeleton({ rows = 5 }: { rows?: number }) {
  return <SettingsListSkeleton rows={rows} media="thumb" meta actions={[88, 108]} />;
}

function TagChipSkeleton({ index }: { index: number }) {
  return <span className="skeleton settings-skeleton-chip" style={{ width: 58 + (index % 3) * 18 }} />;
}

/** Mirrors TagRow: chip, usage counts, filter/hide toggles, edit/delete. */
export function TagListSkeleton({ rows = 6 }: { rows?: number }) {
  return <SkeletonRows rows={rows} row={(index) => <>
    <td><TagChipSkeleton index={index} /></td>
    <td className="muted"><SettingsSkeletonBar width={120} height={10} /></td>
    <td className="shrink"><RowActionsSkeleton count={2} /></td>
    <td className="shrink"><RowActionsSkeleton count={2} /></td>
  </>} />;
}

/** Mirrors RuleRow: pattern with match summary, target tag chip, edit/delete. */
export function RuleListSkeleton({ rows = 6 }: { rows?: number }) {
  return <SkeletonRows rows={rows} row={(index) => <>
    <td><SettingsSkeletonBar width={`${index % 2 ? 36 : 48}%`} /></td>
    <td className="shrink"><TagChipSkeleton index={index} /></td>
    <td className="shrink"><RowActionsSkeleton count={2} /></td>
  </>} />;
}

/** Mirrors FilterRuleGroups: an uppercase group heading above a rule table. */
export function FilterRuleGroupsSkeleton({ groups = 2, rows = 3 }: { groups?: number; rows?: number }) {
  return <>
    {Array.from({ length: groups }, (_, group) => <div className="settings-skeleton-rule-group" key={group}>
      <SectionHeader title={<SettingsSkeletonBar width={group === 0 ? 110 : 150} height={11} />} variant="uppercase" />
      <SkeletonRows rows={rows} row={(index) => <>
        <td><SettingsSkeletonBar width={`${index % 2 ? 40 : 54}%`} /></td>
        <td className="shrink"><span className="skeleton settings-skeleton-chip" style={{ width: 84 }} /></td>
        <td className="shrink"><RowActionsSkeleton count={2} /></td>
      </>} />
    </div>)}
  </>;
}

/** Mirrors the plugin list: name, description and permission badges beside a configure button and switch. */
export function PluginListSkeleton({ rows = 4 }: { rows?: number }) {
  return <div className="plugin-settings-list" aria-hidden="true">
    {Array.from({ length: rows }, (_, index) => <div className="plugin-settings-row" key={index}>
      <div className="plugin-settings-main">
        <SettingsSkeletonBar width={`${index % 2 ? 150 : 190}px`} height={14} />
        <SettingsSkeletonBar className="settings-skeleton-plugin-description" width="min(560px, 88%)" height={11} />
        <div className="settings-skeleton-plugin-badges">
          {Array.from({ length: 1 + (index % 3) }, (_, badge) => <span key={badge} className="skeleton settings-skeleton-badge" />)}
        </div>
      </div>
      <div className="plugin-settings-actions">
        <span className="skeleton settings-skeleton-cell-button settings-skeleton-cell-button--configure" />
        <span className="skeleton settings-skeleton-switch" />
      </div>
    </div>)}
  </div>;
}

/** Mirrors the external-videos groups: channel header with actions above thumbnail rows. */
export function ExternalGroupsSkeleton({ groups = 2, rows = 3 }: { groups?: number; rows?: number }) {
  return <div className="external-groups" aria-hidden="true">
    {Array.from({ length: groups }, (_, group) => <div className="external-group" key={group}>
      <div className="external-group-header">
        <span className="skeleton external-ch-avatar" />
        <span className="external-ch-name"><SettingsSkeletonBar width={group ? 150 : 190} height={13} /></span>
        <span className="skeleton settings-skeleton-cell-button settings-skeleton-cell-button--follow settings-skeleton-external-action" />
        <span className="skeleton settings-skeleton-cell-button settings-skeleton-cell-button--configure" />
      </div>
      <div className="external-video-list">
        {Array.from({ length: rows }, (_, row) => <div className="external-video-row" key={row}>
          <span className="skeleton external-thumb" />
          <span className="external-title-cell"><SettingsSkeletonBar width={`${row % 2 ? 52 : 68}%`} height={12} /></span>
          <span className="skeleton settings-skeleton-actions__button" />
        </div>)}
      </div>
    </div>)}
  </div>;
}

/** Mirrors the log viewer lines inside the log viewport. */
export function LogViewerSkeleton({ rows = 12 }: { rows?: number }) {
  return <div className="logs-viewer settings-skeleton-logs" aria-hidden="true">
    {Array.from({ length: rows }, (_, index) => <div className="settings-skeleton-log-line" key={index}>
      <SettingsSkeletonBar width={150} height={10} />
      <SettingsSkeletonBar width={38} height={10} />
      <SettingsSkeletonBar width={`${60 + (index % 4) * 14}px`} height={10} />
      <SettingsSkeletonBar width={`${35 + ((index * 7) % 5) * 11}%`} height={10} />
    </div>)}
  </div>;
}

/** Mirrors the release groups of the changelog. */
export function ChangelogReleasesSkeleton({ releases = 3 }: { releases?: number }) {
  return <div className="settings-release-groups" aria-hidden="true">
    <section className="settings-release-group">
      <SectionHeader title={<SettingsSkeletonBar width={120} height={11} />} variant="subtle" />
      <div className="settings-release-list">
        {Array.from({ length: releases }, (_, index) => <article className="settings-release" key={index}>
          <header className="settings-release-head">
            <div>
              <SettingsSkeletonBar width={index % 2 ? 90 : 120} height={13} />
              <SettingsSkeletonBar className="settings-skeleton-release-date" width={76} height={10} />
            </div>
            <div className="settings-release-actions"><span className="skeleton settings-skeleton-cell-button settings-skeleton-cell-button--github" /></div>
          </header>
          <ul className="settings-skeleton-release-notes">
            {Array.from({ length: 2 + (index % 2) }, (_, note) => <li key={note}><SettingsSkeletonBar width={`${88 - note * 17}%`} height={10} /></li>)}
          </ul>
        </article>)}
      </div>
    </section>
  </div>;
}

/** Mirrors the changelog tab header: current version with update button, automatic-check row, then releases. */
function ChangelogViewSkeleton() {
  return <div className="settings-changelog" aria-hidden="true">
    <SectionHeader
      className="settings-changelog-head"
      title={<SettingsSkeletonBar className="ui-settings-skeleton__bar--title" width={130} />}
      description={<SettingsSkeletonBar className="ui-settings-skeleton__bar--text" width={110} />}
      actions={<span className="skeleton ui-settings-skeleton__action ui-settings-skeleton__action--md" style={{ width: 168 }} />}
    />
    <SettingRowSkeleton control="select" />
    <SectionHeader className="settings-changelog-list-head" title={<SettingsSkeletonBar className="ui-settings-skeleton__bar--title" width={110} />} description={<SettingsSkeletonBar className="ui-settings-skeleton__bar--text" width={260} />} variant="subtle" />
    <ChangelogReleasesSkeleton />
  </div>;
}

function AdvancedHeadSkeleton() {
  return <div className="settings-advanced-head settings-skeleton-advanced-head" aria-hidden="true">
    <SettingsSkeletonBar className="ui-settings-skeleton__bar--text" width="min(420px, 60%)" />
    <span className="skeleton ui-settings-skeleton__action ui-settings-skeleton__action--md" style={{ width: 108 }} />
  </div>;
}

const NOTIFICATION_ROWS = 7;

/** Notification preferences: master switch, category switches, delivery settings and the collapsed overrides section. */
function NotificationSettingsLayout() {
  return <div className="settings-skeleton-stack">
    <SettingsSectionSkeleton title={false} rows={1} />
    <SettingsSectionSkeleton description rows={NOTIFICATION_ROWS} />
    <SettingsSectionSkeleton description rows={4} controls={["select", "input", "switch", "input"]} />
    <SettingsSectionSkeleton description collapsible rows={0} />
  </div>;
}

function PublicSharingLayout() {
  return <div className="settings-skeleton-stack">
    <SettingsSectionSkeleton rows={1} />
    <SettingsSectionSkeleton description rows={0}>
      <SettingsListSkeleton rows={3} media="icon" meta actions={[96]} />
    </SettingsSectionSkeleton>
  </div>;
}

function InvidiousClientsLayout() {
  return <>
    <SettingsSectionSkeleton description rows={1} />
    <SettingsSectionSkeleton description rows={2} controls={["input"]} rowDescriptions={false} />
    <SettingsSectionSkeleton description rows={0}>
      <SettingsListSkeleton rows={2} media="icon" actions={[88]} />
      <SettingRowSkeleton control="input" description={false} />
    </SettingsSectionSkeleton>
  </>;
}

const AUTH_METHODS = 5;

function AuthSettingsLayout() {
  return <SettingsSection className="auth-settings">
    <HintSkeleton width="34%" />
    <div className="settings-skeleton-auth-step" aria-hidden="true"><SettingsSkeletonBar width={80} height={12} /></div>
    <div className="settings-skeleton-auth-grid" aria-hidden="true">
      {Array.from({ length: AUTH_METHODS }, (_, index) => <div className="skeleton settings-skeleton-auth-card" key={index} />)}
    </div>
  </SettingsSection>;
}

function ProfilesLayout() {
  return <>
    <SettingsSection>
      <HintSkeleton width="58%" />
      <SettingRowSkeleton />
      <div className="ui-form-actions ui-form-actions--between profile-management-toolbar" aria-hidden="true">
        <div className="profile-management-toolbar__access">
          <span className="skeleton ui-settings-skeleton__action ui-settings-skeleton__action--md" style={{ width: 170 }} />
          <span className="skeleton ui-settings-skeleton__action ui-settings-skeleton__action--md" style={{ width: 150 }} />
        </div>
        <span className="skeleton ui-settings-skeleton__action ui-settings-skeleton__action--md" style={{ width: 118 }} />
      </div>
      <ProfileManagementListSkeleton />
    </SettingsSection>
    <SettingsSectionSkeleton rows={1} />
    <SettingsSection className="child-lock-panel">
      <div className="child-lock-header" aria-hidden="true">
        <span className="skeleton settings-skeleton-lock-icon" />
        <div className="settings-skeleton-lock-copy">
          <SettingsSkeletonBar width={150} height={12} />
          <SettingsSkeletonBar width="min(420px, 88%)" height={10} />
        </div>
      </div>
      <HintSkeleton width="52%" />
      <ToolbarSkeleton fields={["grow", "grow", "button"]} />
    </SettingsSection>
  </>;
}

type SectionShape = { rows: number; controls?: readonly (SettingControlSkeleton | "none")[]; description?: boolean; title?: boolean };

function SettingsSectionsSkeleton({ sections, children }: { sections: readonly SectionShape[]; children?: ReactNode }) {
  return <div className="settings-display-groups">
    {sections.map((section, index) => <SettingsSectionSkeleton key={index} rows={section.rows} controls={section.controls} description={section.description} title={section.title ?? true} className="settings-display-group" />)}
    {children}
  </div>;
}

const DISPLAY_VIEWS: Record<string, readonly SectionShape[]> = {
  display: [{ rows: 6, controls: ["input", "input", "select", "select", "select", "segmented"] }],
  "display:feed": [
    { rows: 10, controls: ["switch", "switch", "select", "switch", "select", "switch", "switch", "select", "select", "select"] },
    { rows: 3, description: true, controls: ["select", "select", "switch"] },
  ],
  "display:playback": [{ rows: 18, controls: ["select", "select", "segmented", "segmented", "switch", "switch", "switch", "select", "select", "switch", "select", "select", "input", "select", "input", "input", "switch", "button"] }],
  "display:subtitles": [{ rows: 4, controls: ["switch", "select", "select", "select"] }],
  "display:screenshots": [{ rows: 3, controls: ["select", "input", "input"] }],
  "display:privacy": [{ rows: 2 }, { rows: 3, controls: ["switch", "select", "switch"] }],
  "display:navigation": [{ rows: 1 }],
};

function DisplaySkeleton({ view }: { view: string }) {
  return <SettingsSectionsSkeleton sections={DISPLAY_VIEWS[view] ?? DISPLAY_VIEWS.display}>
    {view === "display:navigation" && <SettingsSection className="settings-display-group"><SettingsListSkeleton rows={7} media="icon" description={false} actions={[30, 30]} /></SettingsSection>}
  </SettingsSectionsSkeleton>;
}

function ListViewSkeleton({ hint, toolbar, children }: { hint?: boolean; toolbar?: readonly ToolbarField[]; children: ReactNode }) {
  return <SettingsSection>
    {hint && <HintSkeleton />}
    {toolbar && <ToolbarSkeleton fields={toolbar} />}
    {children}
  </SettingsSection>;
}

function PlaylistsViewSkeleton() {
  return <SettingsSection className="playlist-settings-section" title={<SettingsSkeletonBar className="ui-settings-skeleton__bar--title" width={130} />} description={<SettingsSkeletonBar className="ui-settings-skeleton__bar--text" width="min(460px, 80%)" />}>
    <div className="playlist-settings-toolbar" aria-hidden="true">
      <span className="skeleton settings-skeleton-toolbar__field settings-skeleton-toolbar__field--search" />
      <div className="playlist-settings-toolbar-actions">
        <span className="skeleton ui-settings-skeleton__action ui-settings-skeleton__action--sm" style={{ width: 112 }} />
        <span className="skeleton ui-settings-skeleton__action ui-settings-skeleton__action--sm" style={{ width: 128 }} />
      </div>
    </div>
    <PlaylistSettingsListSkeleton />
  </SettingsSection>;
}

function SettingsViewContent({ view }: { view: string }) {
  switch (view) {
    case "channels":
      return <ListViewSkeleton hint toolbar={["grow", "button"]}><ToolbarSkeleton fields={["grow"]} /><ChannelListSkeleton /></ListViewSkeleton>;
    case "channels:playlists":
      return <ListViewSkeleton><FollowedPlaylistListSkeleton /></ListViewSkeleton>;
    case "channels:filters":
      return <ListViewSkeleton hint toolbar={["grow", "select", "select", "select", "select", "button"]}><FilterRuleGroupsSkeleton /></ListViewSkeleton>;
    case "tags":
      return <ListViewSkeleton hint toolbar={["grow", "swatch", "button"]}><TagListSkeleton /></ListViewSkeleton>;
    case "tags:rules":
      return <ListViewSkeleton hint toolbar={["grow", "select", "select", "label", "select", "button"]}><RuleListSkeleton /></ListViewSkeleton>;
    case "playlists":
      return <PlaylistsViewSkeleton />;
    case "notifications":
      return <NotificationSettingsLayout />;
    case "plugins":
      return <SettingsSection><div className="settings-skeleton-alert" aria-hidden="true"><span className="skeleton settings-skeleton-alert__block" /></div><PluginListSkeleton /></SettingsSection>;
    case "sharing":
      return <PublicSharingLayout />;
    case "clients":
      return <InvidiousClientsLayout />;
    case "profiles":
      return <ProfilesLayout />;
    case "auth":
      return <AuthSettingsLayout />;
    case "cluster":
      return <ClusterSettingsSkeleton />;
    case "advanced":
      return <SettingsSection><ChangelogViewSkeleton /></SettingsSection>;
    case "advanced:logs":
      return <SettingsSection><AdvancedHeadSkeleton /><LogViewerSkeleton /></SettingsSection>;
    case "advanced:external":
      return <SettingsSection><AdvancedHeadSkeleton /><ExternalGroupsSkeleton /></SettingsSection>;
    case "advanced:dangerous":
      return <SettingsSection><SettingRowSkeleton control="button" /><SettingRowSkeleton control="button" /><SettingRowSkeleton control="button" /></SettingsSection>;
    default:
      return view.startsWith("display") ? <DisplaySkeleton view={view} /> : <SettingsSectionSkeleton rows={4} />;
  }
}

/** Loading placeholder for one settings view (`tab` or `tab:section`), mirroring what that view renders once loaded. */
export function SettingsViewSkeleton({ view }: { view: string }) {
  return <SettingsPanelSkeleton><SettingsViewContent view={view} /></SettingsPanelSkeleton>;
}

export function NotificationSettingsSkeleton() { return <SettingsViewSkeleton view="notifications" />; }
export function PublicSharingSettingsSkeleton() { return <SettingsViewSkeleton view="sharing" />; }
export function InvidiousClientSettingsSkeleton() { return <SettingsViewSkeleton view="clients" />; }
export function AuthSettingsSkeleton() { return <SettingsViewSkeleton view="auth" />; }

/** Channel technical settings dialog: status, playback and feed sections of select rows. */
export function ChannelSettingsDialogSkeleton() {
  return <SettingsPanelSkeleton>
    <SettingsSectionSkeleton rows={1} controls={["select"]} rowDescriptions={false} />
    <SettingsSectionSkeleton rows={2} controls={["select"]} rowDescriptions={false} />
    <SettingsSectionSkeleton rows={4} controls={["select", "select", "button", "select"]} rowDescriptions={false} />
  </SettingsPanelSkeleton>;
}

/** Feed builder section: interval, recipe sequence and system section rows. */
export function FeedBuilderSettingsSkeleton() {
  return <SettingsPanelSkeleton><SettingsSectionSkeleton description rows={4} controls={["select", "segmented", "switch", "switch"]} /></SettingsPanelSkeleton>;
}

/** TubeArchivist connection form: server URL and token fields, then the action buttons. */
export function TubeArchivistSettingsSkeleton() {
  return <SettingsPanelSkeleton>
    <SettingsSectionSkeleton description rows={2} controls={["input"]}>
      <div className="ui-form-actions ui-form-actions--end" aria-hidden="true">
        {[104, 92, 76].map((width) => <span key={width} className="skeleton ui-settings-skeleton__action ui-settings-skeleton__action--md" style={{ width }} />)}
      </div>
    </SettingsSectionSkeleton>
  </SettingsPanelSkeleton>;
}
