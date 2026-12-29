import { TvSwitch } from "../components/TvSwitch";
import { TvPageHeading } from "../components/TvPageHeading";
import { useEffect, useRef, useState } from "react";
import { focusWhenReady, useContentFocusAllowed } from "../focus";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import type { Translate } from "../i18n";
import { type FocusDestination, TVFocusGuideView, type TvView, focusTag } from "../tvTypes";
import { colors, typography, screenPadding } from "../theme";
import { TvButton } from "../components/TvButton";
import { TvSettingRow, TvSettingsSection } from "../components/TvSettingsSection";

type SystemProfilesSettings = {
  available: boolean; enabled: boolean; canRemember: boolean; canLink: boolean;
  linkedName: string | null; isCurrentLinked: boolean;
  onEnabledChange: (enabled: boolean) => Promise<void>; onLinkCurrent: () => Promise<void>;
};
type Props = { feedDayDividers: { enabled: boolean; onChange: (enabled: boolean) => Promise<void> } | null; systemProfiles: SystemProfilesSettings; openDetails: boolean; onOpenDetailsChange: (value: boolean) => Promise<void>; focusRequest: number; instanceUrl: string; profileFocusTarget: FocusDestination; onPrimaryFocusTarget: (target: TvView | null) => void; onChangeInstance: () => Promise<void>; onSignOut: () => Promise<void>; t: Translate };
export function SettingsScreen({ feedDayDividers, systemProfiles, openDetails, onOpenDetailsChange, focusRequest, instanceUrl, profileFocusTarget, onPrimaryFocusTarget, onChangeInstance, onSignOut, t }: Props) {
  const contentFocusAllowed = useContentFocusAllowed();
  const handledFocusRequest = useRef<number | null>(null);
  const [connection, setConnection] = useState<TvView | null>(null);
  const [session, setSession] = useState<TvView | null>(null);
  const [dayDividers, setDayDividers] = useState<TvView | null>(null);
  const [preference, setPreference] = useState<TvView | null>(null);
  const [systemToggle, setSystemToggle] = useState<TvView | null>(null);
  const [systemLink, setSystemLink] = useState<TvView | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    onPrimaryFocusTarget(connection);
    return () => onPrimaryFocusTarget(null);
  }, [connection, onPrimaryFocusTarget]);
  useEffect(() => {
    if (!contentFocusAllowed || !connection || handledFocusRequest.current === focusRequest) return;
    return focusWhenReady(connection, () => { handledFocusRequest.current = focusRequest; });
  }, [connection, contentFocusAllowed, focusRequest]);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setFailed(false);
    try { await action(); } catch { setFailed(true); } finally { setBusy(false); }
  };
  return <TVFocusGuideView autoFocus style={styles.screen}>
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <TvPageHeading title={t("deviceSettingsTitle")} />
      <TvSettingsSection title={t("connection")}><TvSettingRow title={t("currentInstance")} detail={instanceUrl}>
        <TvButton ref={setConnection} deferPress label={t("changeInstance")} accessibilityState={{ busy }} nextFocusUp={focusTag(profileFocusTarget)} nextFocusDown={focusTag(session ?? undefined)} onPress={() => void run(onChangeInstance)} />
      </TvSettingRow></TvSettingsSection>
      <TvSettingsSection title={t("session")}><TvSettingRow title={t("signOut")} detail={t("signOutHint")}>
        <TvButton ref={setSession} label={t("signOut")} variant="danger" accessibilityState={{ busy }} nextFocusUp={focusTag(connection ?? undefined)} nextFocusDown={focusTag(dayDividers ?? preference ?? undefined)} onPress={() => void run(onSignOut)} />
      </TvSettingRow></TvSettingsSection>
      {feedDayDividers ? <TvSettingsSection title={t("navToday")}><TvSwitch ref={setDayDividers} label={t("feedDayDividers")} description={t("feedDayDividersHint")}
        value={feedDayDividers.enabled} busy={busy} nextFocusUp={session ?? undefined} nextFocusDown={preference ?? undefined}
        onValueChange={(value) => void run(() => feedDayDividers.onChange(value))} /></TvSettingsSection> : null}
      <TvSettingsSection title={t("devicePlayback")}><TvSwitch ref={setPreference} label={t("openDetailsFirst")} description={t("openDetailsFirstHint")} value={openDetails} busy={busy} nextFocusUp={dayDividers ?? session ?? undefined} nextFocusDown={systemToggle ?? undefined} onValueChange={(value) => void run(() => onOpenDetailsChange(value))} /></TvSettingsSection>
      {systemProfiles.available ? <TvSettingsSection title={t("appleProfilesTitle")}>
        <TvSwitch ref={setSystemToggle} label={t("appleProfilesAutomatic")} value={systemProfiles.enabled}
          description={!systemProfiles.canLink ? t("appleProfilesUpdateServer") : !systemProfiles.canRemember ? t("appleProfilesAddUsers") : t("appleProfilesAutomaticHint")}
          busy={busy} disabled={(!systemProfiles.enabled && (!systemProfiles.canRemember || !systemProfiles.canLink))}
          nextFocusUp={preference ?? undefined} nextFocusDown={systemLink ?? undefined}
          onValueChange={(value) => void run(() => systemProfiles.onEnabledChange(value))} />
        {systemProfiles.enabled ? <View style={styles.profileLink}>
          <TvSettingRow title={`${t("appleProfilesLinked")}: ${systemProfiles.linkedName ?? t("appleProfilesNotLinked")}`} detail={t("appleProfilesLinkHint")}>
            {systemProfiles.isCurrentLinked ? null : <TvButton ref={setSystemLink} label={t("appleProfilesLinkCurrent")}
              accessibilityState={{ busy }} disabled={!systemProfiles.canRemember || !systemProfiles.canLink}
              nextFocusUp={focusTag(systemToggle ?? undefined)} onPress={() => void run(async () => {
                await systemProfiles.onLinkCurrent();
                requestAnimationFrame(() => systemToggle?.requestTVFocus());
              })} />}
          </TvSettingRow>
        </View> : null}
      </TvSettingsSection> : null}
      {failed ? <Text style={styles.error}>{t("cannotConnect")}</Text> : null}
    </ScrollView>
  </TVFocusGuideView>;
}
const styles = StyleSheet.create({
  profileLink: { marginTop: 16 },
  screen: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: screenPadding + 20, paddingTop: 150, paddingBottom: 90 },
  description: { color: colors.textMuted, fontSize: 23, lineHeight: 33, maxWidth: 1000, marginBottom: 48 },
  error: { color: colors.danger, fontSize: typography.caption.fontSize, marginBottom: 20 },
});
