import { Check, ChevronRight, LoaderCircle, Settings } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../i18n";
import type { AudioEnhanceMode } from "../playerAudioEnhanceMode";
import { qualityLabel, type DirectAudioTrack, type DirectQuality } from "../playerQuality";
import { SLEEP_TIMER_MINUTES, sleepMinutesLeft, type SleepTimerValue } from "../playerSleepTimer";
import { FloatingPopover, Menu, MenuHeader, MenuItem, ScrollArea, Switch } from "./ui";
import "./PlayerSettingsMenu.css";

type Panel = "main" | "quality" | "audio" | "sleep";

export interface PlayerSettingsMenuProps {
  /** Direct streams only: quality rows (one per resolution) the browser can play. */
  quality?: {
    loading: boolean;
    rows: DirectQuality[];
    /** What plays now: the viewer's pick, else the default stream's quality. */
    active: DirectQuality | null;
    /** The viewer has not picked a row, so the server's default stream plays. */
    auto: boolean;
    /** The default stream's quality, shown next to Auto. */
    autoQuality: DirectQuality | null;
    preferAv1: boolean;
    /** Offer the codec switch only when some resolution exists in both codecs. */
    canChooseCodec: boolean;
    onSelect: (quality: DirectQuality | null) => void;
    onPreferAv1: (on: boolean) => void;
  };
  /** Direct streams of videos with several audio languages. */
  audio?: {
    tracks: DirectAudioTrack[];
    selected: string | null;
    onSelect: (track: DirectAudioTrack) => void;
  };
  /** Stable volume and Voice boost; left out when the sound cannot be processed. */
  enhance?: { mode: AudioEnhanceMode; onChange: (patch: Partial<AudioEnhanceMode>) => void };
  sleep: { endsAt: number | null; atEnd: boolean; onSet: (value: SleepTimerValue) => void };
  /** Lets the player keep its controls on screen while the menu is open. */
  onOpenChange?: (open: boolean) => void;
}

function languageName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** A row's right side: an optional value, a check when it is the active choice, or a chevron into a sub-panel. */
function RowEnd({ children, checked, chevron }: { children?: ReactNode; checked?: boolean; chevron?: boolean }) {
  return (
    <span className="lp-settings-end">
      {children != null && <span className="lp-settings-value">{children}</span>}
      {checked && <Check size={15} />}
      {chevron && <ChevronRight size={15} />}
    </span>
  );
}

/**
 * The player's gear: Quality, Audio track, Sleep timer, Stable volume and Voice
 * boost. Opens upward, works in fullscreen, moves keyboard focus into the menu
 * and back to the gear on Escape or after a choice.
 */
export default function PlayerSettingsMenu({ quality, audio, enhance, sleep, onOpenChange }: PlayerSettingsMenuProps) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<Panel>("main");
  const [now, setNow] = useState(() => Date.now());
  const triggerRef = useRef<HTMLButtonElement>(null);
  const keyboardRef = useRef(false);

  useEffect(() => {
    if (!open || sleep.endsAt === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [open, sleep.endsAt]);

  // The callback changes with `panel`, so React calls it again for each panel and
  // keyboard users land on its first control. One frame later: the popover is
  // still hidden while it is positioned, and hidden elements cannot take focus.
  // While the surface fades out it stays mounted; it must not take focus back from the gear.
  const focusFirstControl = useCallback((element: HTMLElement | null) => {
    if (!element || !open) return;
    requestAnimationFrame(() => element.querySelector<HTMLElement>('button:not([disabled]), [tabindex]:not([tabindex="-1"])')?.focus({ preventScroll: true }));
  }, [panel, open]);

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next) setPanel("main");
    onOpenChange?.(next);
  };
  const choose = (apply: () => void) => {
    apply();
    changeOpen(false);
    // Mouse and touch users keep the player's shortcuts: a focused gear button would swallow them.
    if (keyboardRef.current) triggerRef.current?.focus({ preventScroll: true });
  };

  const sleepValue = sleep.atEnd
    ? t("playerSleepEndOfVideo")
    : sleep.endsAt === null ? t("playerSleepOff") : t("playerSleepMinutesLeft", { count: sleepMinutesLeft(sleep.endsAt, now) });
  const qualityValue = quality?.active
    ? `${quality.auto ? `${t("playerQualityAuto")} · ` : ""}${qualityLabel(quality.active)}`
    : t("playerQualityAuto");
  const trackLabel = (track: DirectAudioTrack) => {
    const language = languageName(track.id, locale);
    return track.original ? t("playerAudioTrackOriginal", { language }) : language;
  };
  const selectedTrack = audio?.tracks.find((track) => track.id === audio.selected);

  return (
    <div className="lp-sub-menu-wrap">
      <FloatingPopover
        open={open}
        onOpenChange={changeOpen}
        align="end"
        preferTop
        className="lp-sub-menu lp-settings-menu"
        trigger={
          <button ref={triggerRef} className="lp-btn lp-settings-trigger" aria-label={t("playerSettings")} aria-haspopup="menu">
            <Settings size={19} />
          </button>
        }
      >
        <div className="lp-settings-panel" ref={focusFirstControl} onKeyDownCapture={() => { keyboardRef.current = true; }} onPointerDownCapture={() => { keyboardRef.current = false; }}>
          {panel === "main" && (
            <>
              <ScrollArea className="lp-sub-menu-list-wrap" viewportClassName="lp-sub-menu-list">
                <Menu>
                  {quality && (
                    <MenuItem onClick={() => setPanel("quality")} suffix={<RowEnd chevron>{quality.loading ? <LoaderCircle className="spin" size={14} /> : qualityValue}</RowEnd>}>
                      {t("playerQuality")}
                    </MenuItem>
                  )}
                  {audio && (
                    <MenuItem onClick={() => setPanel("audio")} suffix={<RowEnd chevron>{selectedTrack ? languageName(selectedTrack.id, locale) : null}</RowEnd>}>
                      {t("playerAudioTrack")}
                    </MenuItem>
                  )}
                  <MenuItem onClick={() => setPanel("sleep")} suffix={<RowEnd chevron>{sleepValue}</RowEnd>}>
                    {t("playerSleepTimer")}
                  </MenuItem>
                </Menu>
              </ScrollArea>
              {enhance && (
                <div className="lp-settings-switches">
                  <div className="lp-settings-switch">
                    <span>{t("playerStableVolume")}</span>
                    <Switch checked={enhance.mode.stableVolume} onCheckedChange={(on) => enhance.onChange({ stableVolume: on })} ariaLabel={t("playerStableVolume")} />
                  </div>
                  <div className="lp-settings-switch">
                    <span>{t("playerVoiceBoost")}</span>
                    <Switch checked={enhance.mode.voiceBoost} onCheckedChange={(on) => enhance.onChange({ voiceBoost: on })} ariaLabel={t("playerVoiceBoost")} />
                  </div>
                </div>
              )}
            </>
          )}
          {panel === "quality" && quality && (
            <>
              <MenuHeader onBack={() => setPanel("main")} backLabel={t("playerSettings")}>{t("playerQuality")}</MenuHeader>
              <ScrollArea className="lp-sub-menu-list-wrap" viewportClassName="lp-sub-menu-list">
                <Menu>
                  <MenuItem
                    selected={quality.auto}
                    onClick={() => choose(() => quality.onSelect(null))}
                    suffix={<RowEnd checked={quality.auto}>{quality.autoQuality ? qualityLabel(quality.autoQuality) : null}</RowEnd>}
                  >
                    {t("playerQualityAuto")}
                  </MenuItem>
                  {quality.rows.map((row) => {
                    const selected = !quality.auto && quality.active?.resolution === row.resolution;
                    return (
                      <MenuItem key={row.id} selected={selected} onClick={() => choose(() => quality.onSelect(row))} suffix={<RowEnd checked={selected}>{row.codec === "av01" ? "AV1" : null}</RowEnd>}>
                        {qualityLabel(row)}
                      </MenuItem>
                    );
                  })}
                  {quality.rows.length === 0 && !quality.loading && <MenuItem disabled>{t("playerQualityUnavailable")}</MenuItem>}
                </Menu>
              </ScrollArea>
              {quality.canChooseCodec && (
                <div className="lp-settings-switches">
                  <div className="lp-settings-switch">
                    <span>{t("playerQualityPreferAv1")}</span>
                    <Switch checked={quality.preferAv1} onCheckedChange={quality.onPreferAv1} ariaLabel={t("playerQualityPreferAv1")} />
                  </div>
                  <p className="lp-settings-hint">{t("playerQualityPreferAv1Hint")}</p>
                </div>
              )}
            </>
          )}
          {panel === "audio" && audio && (
            <>
              <MenuHeader onBack={() => setPanel("main")} backLabel={t("playerSettings")}>{t("playerAudioTrack")}</MenuHeader>
              <ScrollArea className="lp-sub-menu-list-wrap" viewportClassName="lp-sub-menu-list">
                <Menu>
                  {audio.tracks.map((track) => (
                    <MenuItem key={track.id} selected={track.id === audio.selected} onClick={() => choose(() => audio.onSelect(track))}>
                      {trackLabel(track)}
                    </MenuItem>
                  ))}
                </Menu>
              </ScrollArea>
            </>
          )}
          {panel === "sleep" && (
            <>
              <MenuHeader onBack={() => setPanel("main")} backLabel={t("playerSettings")}>{t("playerSleepTimer")}</MenuHeader>
              <ScrollArea className="lp-sub-menu-list-wrap" viewportClassName="lp-sub-menu-list">
                <Menu>
                  <MenuItem selected={sleep.endsAt === null && !sleep.atEnd} onClick={() => choose(() => sleep.onSet(null))}>
                    {t("playerSleepOff")}
                  </MenuItem>
                  {SLEEP_TIMER_MINUTES.map((minutes) => (
                    <MenuItem key={minutes} onClick={() => choose(() => sleep.onSet(minutes))}>
                      {t("playerSleepMinutes", { count: minutes })}
                    </MenuItem>
                  ))}
                  <MenuItem selected={sleep.atEnd} onClick={() => choose(() => sleep.onSet("end"))}>
                    {t("playerSleepEndOfVideo")}
                  </MenuItem>
                </Menu>
              </ScrollArea>
            </>
          )}
        </div>
      </FloatingPopover>
    </div>
  );
}
