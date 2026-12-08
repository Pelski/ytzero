import { http } from "../../apiHttp";

export interface InvidiousClientToken {
  id: string;
  label: string;
  created_at: string;
  last_used_at: string | null;
}

export interface InvidiousStatus {
  enabled: boolean;
  environment_managed: boolean;
  can_manage: boolean;
  tokens_allowed: boolean;
  max_tokens: number;
  server_url: string;
  username: string;
  tokens: InvidiousClientToken[];
}

export const invidiousClientApi = {
  status: () => http<InvidiousStatus>("/invidious/status"),
  setEnabled: (enabled: boolean) =>
    http<{ enabled: boolean }>("/invidious/policy", { method: "PUT", body: JSON.stringify({ enabled }) }),
  /** The only response that ever contains the token itself. */
  createToken: (label: string) =>
    http<InvidiousClientToken & { token: string }>("/invidious/tokens", { method: "POST", body: JSON.stringify({ label }) }),
  revokeToken: (id: string) => http<{ ok: true }>(`/invidious/tokens/${encodeURIComponent(id)}`, { method: "DELETE" }),
};
