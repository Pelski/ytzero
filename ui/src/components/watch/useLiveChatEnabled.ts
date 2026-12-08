import { useEffect, useState } from "react";
import { api } from "../../api";
import { subscribe } from "../../events";

const LIVE_CHAT_PLUGIN_ID = "live-chat";

/** Whether the live-chat plugin is on, following enable/disable without a reload. */
export function useLiveChatEnabled(): boolean | null {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = (fresh = false) => {
      api.plugins({ fresh })
        .then(({ plugins }) => { if (!cancelled) setEnabled(Boolean(plugins.find((plugin) => plugin.id === LIVE_CHAT_PLUGIN_ID)?.enabled)); })
        .catch(() => { if (!cancelled) setEnabled(false); });
    };
    load();
    const unsubscribe = subscribe("plugins-changed", () => load(true));
    return () => { cancelled = true; unsubscribe(); };
  }, []);
  return enabled;
}
