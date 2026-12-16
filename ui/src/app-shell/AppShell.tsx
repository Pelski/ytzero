import { useCallback, useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { type Video } from "../api";
import { normalizeScheduledProgressPlacement } from "../../../shared/scheduledProgressPlacement";
import AppRoutes from "../AppRoutes";
import ChildLockScreen from "../components/ChildLockScreen";
import ChildNowWatching from "../components/ChildNowWatching";
import SecurityUpdateBanner from "../components/SecurityUpdateBanner";
import { Toast } from "../components/ui";
import { DeArrowProvider } from "../dearrow";
import { ENHANCE_CONFIGURATION_ELEMENT_ID, serializeEnhanceConfiguration } from "../enhanceBridge";
import { splitNavItems } from "../nav";
import type { PlaybackQueueContext } from "../playbackQueue";
import { AppNameContext } from "../useDocumentTitle";
import AppBootstrap from "./AppBootstrap";
import AppSidebar from "./AppSidebar";
import AppTopBar from "./AppTopBar";
import { useAppPreferences } from "./useAppPreferences";
import { useAppToast } from "./useAppToast";
import { useNavigationActivity } from "./useNavigationActivity";
import { usePluginRoutes } from "./usePluginRoutes";
import { useProfileSession } from "./useProfileSession";
import { useSidebarVisibility } from "./sidebarVisibility";
import { useRemoteNavigationBindings } from "./RemoteNavigation";
import { resolveShortcutBindings } from "../keyboardShortcuts";
import { useI18n } from "../i18n";
import { normalizeChannelOpenSyncMode } from "../../../shared/channelSyncModes";
import { createWatchRoutePreview } from "../pages/watchRuntime";
import { SeasonalBackdrop } from "../seasonal/SeasonalEffects";
import "../AppShell.css";

export default function AppShell({ isAdmin }: { isAdmin: boolean }) {
  const { ready: i18nReady } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();
  const preferences = useAppPreferences();
  const plugins = usePluginRoutes();
  const profile = useProfileSession();
  const activity = useNavigationActivity();
  const { showToast, toast } = useAppToast();

  useSidebarVisibility(location.pathname);
  useRemoteNavigationBindings(useMemo(() => resolveShortcutBindings(preferences.appSettings?.keyboard_shortcuts), [preferences.appSettings?.keyboard_shortcuts]));

  const play = useCallback((video: Video, playbackQueue?: PlaybackQueueContext) => navigate(
    `/watch/${video.video_id}`,
    { state: { playbackQueue, watchPreview: createWatchRoutePreview(video) } },
  ), [navigate]);

  if (!i18nReady || !preferences.ready || !plugins.ready || !profile.ready) {
    return <AppBootstrap />;
  }

  const { visible: allNavItems, hidden: allHiddenNavItems } = splitNavItems(preferences.navConfig);
  const shortsEnabled = preferences.appSettings?.show_shorts !== "disabled";
  const pluginRouteVisible = (path: string) => !plugins.knownPluginRoutes.has(path) || plugins.enabledPluginRoutes?.has(path);
  const childRouteVisible = (path: string) =>
    !(profile.childStatus?.hide_shorts && path === "/shorts")
    && !(profile.childStatus?.hide_live && path === "/live")
    && !(profile.childStatus?.is_child && (path === "/downloads" || path === "/insights"));
  const shortsRouteVisible = (path: string) => shortsEnabled || path !== "/shorts";
  const navItems = allNavItems.filter((item) => pluginRouteVisible(item.to) && childRouteVisible(item.to) && shortsRouteVisible(item.to));
  const hiddenNavItems = allHiddenNavItems.filter((item) => pluginRouteVisible(item.to) && childRouteVisible(item.to) && shortsRouteVisible(item.to));

  return (
    <AppNameContext.Provider value={preferences.appName}>
      <DeArrowProvider
        titlesEnabled={preferences.appSettings?.dearrow_titles_enabled === "1"}
        thumbnailsEnabled={preferences.appSettings?.dearrow_thumbnails_enabled === "1"}
      >
        {preferences.appSettings && (
          <script id={ENHANCE_CONFIGURATION_ELEMENT_ID} type="application/json">
            {serializeEnhanceConfiguration(preferences.appSettings)}
          </script>
        )}
        <div className="layout">
          <AppTopBar
            appName={preferences.appName}
            appIconColor={preferences.appIconColor}
            isAdmin={isAdmin}
            isChildProfile={profile.childStatus?.is_child === true}
            profilePermissions={preferences.profilePermissions}
            feedSort={preferences.feedSort}
            onFeedSortChange={preferences.changeFeedSort}
            incognito={profile.incognito}
            onIncognitoChange={profile.changeIncognito}
          />
          <div className="layout-body">
            <AppSidebar
              downloadSummary={activity.downloadSummary}
              hiddenNavItems={hiddenNavItems}
              liveCount={activity.liveCount}
              navItems={navItems}
              newCompletedDownloads={activity.newCompletedDownloads}
              onPlay={play}
            />
            <main className="main" data-remote-start>
              <div className="content">
                {isAdmin && location.pathname === "/" && <SecurityUpdateBanner />}
                <AppRoutes appIconColor={preferences.appIconColor} childStatus={profile.childStatus}
                  channelOpenSync={normalizeChannelOpenSyncMode(preferences.appSettings?.channel_open_sync)}
                  enabledPluginRoutes={plugins.enabledPluginRoutes}
                  feedSort={preferences.feedSort}
                  keepWatchedInFeed={preferences.appSettings?.keep_watched_in_feed === "1"}
                  feedDayDividers={preferences.appSettings?.feed_day_dividers === "1"}
                  scheduledProgressPlacement={normalizeScheduledProgressPlacement(preferences.appSettings?.scheduled_progress_placement)}
                  isAdmin={isAdmin}
                  onPlay={play}
                  profilePermissions={preferences.profilePermissions}
                  shortsEnabled={shortsEnabled}
                  showTopChannels={preferences.appSettings?.show_top_channels !== "0"}
                  showToast={showToast}
                />
              </div>
            </main>
          </div>
          <SeasonalBackdrop />
          {toast && <Toast message={toast.message} variant={toast.variant} />}
          {preferences.appSettings && preferences.appSettings.child_watching_monitor_enabled !== "0" && <ChildNowWatching />}
          {profile.childStatus?.locked && <ChildLockScreen status={profile.childStatus} />}
        </div>
      </DeArrowProvider>
    </AppNameContext.Provider>
  );
}
