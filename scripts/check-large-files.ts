import { readFile } from "node:fs/promises";

const lineLimits: Record<string, number> = {
  "app/src/routes.ts": 546,
  "app/src/routes/authRoutes.ts": 521,
  "app/src/routes/backupRoutes.ts": 147,
  "app/src/routes/channelPlaylistRoutes.ts": 233,
  "app/src/routes/channelRoutes.ts": 723,
  "app/src/routes/childRoutes.ts": 262,
  "app/src/routes/downloadRoutes.ts": 616,
  "app/src/routes/feedRoutes.ts": 168,
  "app/src/routes/historyRoutes.ts": 64,
  "app/src/routes/importRoutes.ts": 245,
  "app/src/routes/insightRoutes.ts": 65,
  "app/src/routes/libraryRoutes.ts": 157,
  "app/src/routes/pluginRoutes.ts": 86,
  "app/src/routes/profileRoutes.ts": 456,
  "app/src/routes/settingsRoutes.ts": 358,
  "app/src/routes/socialRoutes.ts": 187,
  "app/src/routes/systemRoutes.ts": 157,
  "app/src/routes/tagRoutes.ts": 155,
  "app/src/routes/userPlaylistRoutes.ts": 276,
  "app/src/routes/videoActionRoutes.ts": 217,
  "app/src/routes/videoRoutes.ts": 519,
  "app/src/videoRoutesSupport.ts": 133,
  "app/src/routeCache.ts": 11,
  "ui/src/App.tsx": 26,
  "ui/src/AppRoutes.tsx": 110,
  "ui/src/app-shell/AppBootstrap.tsx": 17,
  "ui/src/app-shell/AppShell.tsx": 125,
  "ui/src/app-shell/AppSidebar.tsx": 100,
  "ui/src/app-shell/AppTopBar.tsx": 162,
  "ui/src/app-shell/SidebarPlaylists.tsx": 126,
  "ui/src/app-shell/SidebarSubscriptions.tsx": 86,
  "ui/src/app-shell/sidebarVisibility.ts": 30,
  "ui/src/app-shell/useAppPreferences.ts": 115,
  "ui/src/app-shell/useAppToast.ts": 23,
  "ui/src/app-shell/useNavigationActivity.ts": 54,
  "ui/src/app-shell/usePluginRoutes.ts": 43,
  "ui/src/app-shell/useProfileSession.ts": 63,
  "ui/src/pages/SettingsPage.tsx": 1347,
  "ui/src/pages/useSettingsPageController.tsx": 1625,
  "ui/src/components/settings/SettingsDisplayView.tsx": 781,
  "ui/src/pages/WatchPage.tsx": 1062,
  "ui/src/pages/useWatchPageController.tsx": 1657,
  "ui/src/pages/WatchPage.css": 1020,
  "ui/src/components/LocalPlayer.css": 336,
  "ui/src/components/VideoCreators.css": 104,
  "ui/src/components/Popconfirm.css": 25,
  "ui/src/components/settings/SettingsDisplayView.css": 83,
  "ui/src/components/VideoCard.css": 690,
  "ui/src/components/VideoThumbnail.css": 100,
  "ui/src/pages/SearchPage.css": 132,
  "app/src/plugins.ts": 1082,
  "app/src/pluginCatalog.ts": 404,
  "ui/src/api.ts": 640,
  "ui/src/apiTypes.ts": 1282,
  "app/src/refresher.ts": 1556,
  "app/src/refreshScheduler.ts": 106,
  "app/src/downloader.ts": 1429,
  "app/src/downloadConfig.ts": 169,
  "app/src/downloadStreaming.ts": 299,
  "app/src/youtube.ts": 1316,
  "app/src/youtubeSearch.ts": 225,
  "app/src/db.ts": 684,
  "app/src/schema.sql": 786,
  "app/src/portableBackup.ts": 682,
  "app/src/portableArchive.ts": 76,
  "ui/src/pages/SettingsPage.css": 1071,
};

// Locale modules are typed message catalogs: every product string legitimately
// adds a line, so file length is not a useful complexity signal for them.
// TypeScript still enforces that every locale implements the English key set.

const failures: string[] = [];
for (const [path, maximum] of Object.entries(lineLimits)) {
  const source = await readFile(new URL(`../${path}`, import.meta.url), "utf8");
  const lines = source.endsWith("\n") ? source.split("\n").length - 1 : source.split("\n").length;
  if (lines > maximum) failures.push(`${path} grew to ${lines} lines (ratchet: ${maximum})`);
}

if (failures.length) {
  console.error("Large-file ratchet failed:\n" + failures.map((failure) => `- ${failure}`).join("\n"));
  process.exit(1);
}
