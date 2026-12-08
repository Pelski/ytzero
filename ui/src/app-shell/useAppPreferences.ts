import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api, type AppSettings, type ProfilePermissions } from "../api";
import { emit, subscribe } from "../events";
import { parseNavConfig, type NavConfigEntry } from "../nav";
import { queueSettingWrite } from "../settingsWriteQueue";
import { applyVideoCardSize } from "../videoCardSize";
import { applySurfaceMaterial } from "../surfaceMaterial";
import { applySurfaceTint } from "../surfaceTint";
import { applyUiFont } from "../uiFonts";
import { setSeasonalPreferences } from "../seasonalTheme";
import { applyWatchedStyle, parseWatchedStyle } from "../watchedStyle";
const DEFAULT_PROFILE_PERMISSIONS: ProfilePermissions = {
  profile_id: 0,
  group_id: 0,
  overrides: {},
  effective: ["channels", "followed_playlists", "tags", "filters", "playlists"],
  admin_only_areas: ["imports", "appearance", "feed", "navigation", "playback", "plugins", "profiles"],
};
export function useAppPreferences() {
  const location = useLocation();
  const navigate = useNavigate();
  const [appName, setAppName] = useState("YT Zero");
  const [appIconColor, setAppIconColor] = useState("#0a5fff");
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [navConfig, setNavConfig] = useState<NavConfigEntry[]>(() => parseNavConfig(null));
  const [profilePermissions, setProfilePermissions] = useState<ProfilePermissions>(DEFAULT_PROFILE_PERMISSIONS);
  const [settingsReady, setSettingsReady] = useState(false);
  const [permissionsReady, setPermissionsReady] = useState(false);
  const removingLegacyFeedSortRef = useRef(false);

  const loadSettings = useCallback((fresh = false) => {
    api.settings({ fresh }).then((result) => {
      const settings = result.settings;
      setAppSettings(settings);
      setAppName(settings.app_name || "YT Zero");
      setAppIconColor(settings.app_icon_color || "#0a5fff");
      applyVideoCardSize(settings.grid_size);
      emit("video-card-size-applied");
      applyWatchedStyle(parseWatchedStyle(settings.watched_style));
      applyUiFont(settings.ui_font);
      applySurfaceMaterial(settings.surface_material);
      applySurfaceTint(settings.surface_tint, settings.surface_tint_strength);
      setSeasonalPreferences(settings);
      document.documentElement.dataset.videoCardActions = ["always", "bar_always", "on_demand", "delay", "off"].includes(settings.video_card_actions) ? settings.video_card_actions : "hover";
      document.documentElement.dataset.videoCardPreview = ["off", "downloaded"].includes(settings.video_card_preview) ? settings.video_card_preview : "all";
      document.documentElement.dataset.videoCardSwipeDevices = settings.video_card_swipe_devices || '{"version":1,"devices":["desktop","tablet","mobile"]}';
      document.documentElement.dataset.videoCardActionButtons = settings.video_card_action_buttons;
      emit("card-actions");
      const rawNavConfig = settings.sidebar_nav;
      const nextNavConfig = parseNavConfig(rawNavConfig);
      if (!rawNavConfig && settings.shorts_tab === "1" && settings.show_shorts !== "disabled") {
        const shortsEntry = nextNavConfig.find((entry) => entry.key === "/shorts");
        if (shortsEntry) shortsEntry.hidden = false;
      }
      setNavConfig(nextNavConfig);
    }).catch(() => {}).finally(() => setSettingsReady(true));
  }, []);

  const feedSort: "published" | "arrival" = appSettings?.feed_sort === "arrival" ? "arrival" : "published";
  const changeFeedSort = useCallback((next: "published" | "arrival") => {
    setAppSettings((current) => current ? { ...current, feed_sort: next } : current);
    queueSettingWrite("feed_sort", { feed_sort: next }, { onError: () => loadSettings(true) });
    if (location.pathname === "/" && new URLSearchParams(location.search).has("sort")) {
      removingLegacyFeedSortRef.current = true;
      const params = new URLSearchParams(location.search);
      params.delete("sort");
      navigate({ pathname: "/", search: params.toString() }, { replace: true });
    }
  }, [loadSettings, location.pathname, location.search, navigate]);

  useEffect(() => {
    if (location.pathname !== "/" || !appSettings) return;
    const legacyArrival = new URLSearchParams(location.search).get("sort") === "arrival";
    if (!legacyArrival) {
      removingLegacyFeedSortRef.current = false;
      return;
    }
    if (removingLegacyFeedSortRef.current) {
      removingLegacyFeedSortRef.current = false;
      return;
    }
    if (feedSort !== "arrival") changeFeedSort("arrival");
  }, [location.pathname, location.search, appSettings, feedSort, changeFeedSort]);

  useEffect(() => loadSettings(), [loadSettings]);
  useEffect(() => {
    api.profilePermissions()
      .then((result) => setProfilePermissions(result.permissions))
      .catch(() => {})
      .finally(() => setPermissionsReady(true));
  }, []);
  useEffect(() => {
    const events = ["app-name-changed", "sidebar-nav-changed", "watched-style-changed", "video-card-size-changed", "feed-visibility-settings-changed",
      "video-card-actions-changed", "player-settings-changed", "child-watching-settings-changed", "top-channels-changed", "shorts-settings-changed"];
    const unsubscribes = events.map((event) => subscribe(event, () => loadSettings(true)));
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }, [loadSettings]);

  useEffect(() => {
    const href = `/favicon.svg?color=${encodeURIComponent(appIconColor)}`;
    document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]').forEach((link) => { link.href = href; });
  }, [appIconColor]);

  return {
    appIconColor,
    appName,
    appSettings,
    changeFeedSort,
    feedSort,
    navConfig,
    profilePermissions,
    ready: settingsReady && permissionsReady,
  };
}
