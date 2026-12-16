import type { Directory } from "./contract.ts";
import { groupName, groupOf, profileOf } from "./order.ts";

const primary = new Map([
  ["claude-code", "Claude Code"], ["codex", "Codex"], ["acp-kimi-code", "Kimi Code"],
  ["acp-antigravity", "Google Antigravity"], ["pi", "Pi"],
]);
const aliases = new Set(["opus", "sonnet", "haiku", "fable"]);
type Provider = { id: string; displayName: string; enabled: boolean };
type Agent = Directory["agents"][number];
type Source = {
  id: string; displayName: string; routeProviderId?: string;
  supportedReasoningEfforts?: { reasoningEffort: string }[];
};
type Result = { models: Source[]; modelLoadError?: { code: string } | null };

function describe(agent: string, model: Source) {
  const name = model.displayName || model.id;
  const pi = agent === "pi";
  const provider = pi ? model.routeProviderId || model.id.split("/")[0] : "";
  const group = groupOf(provider, name);
  const local = ["omlx", "lmstudio", "ollama"].includes(provider);
  const family = agent === "acp-kimi-code" ? "Kimi" : profileOf(
    provider === "gateway" && group === "yandex" ? name.split("·")[1].trim() : name,
  ).family;
  return {
    id: model.id, name, family,
    service: pi ? groupName(provider === "neuraldeep-free" ? provider : group) : "",
    access: !pi ? "Аккаунт" : local ? "Локально" : provider === "gateway" ? "Шлюз" : "API",
    efforts: model.supportedReasoningEfforts?.map(item => item.reasoningEffort) ?? [],
  };
}

export async function collectAgents(
  catalog: Provider[], available: { id: string; available: boolean }[] | null,
  load: (providerId: string) => Promise<Result>,
): Promise<Agent[]> {
  const ids = new Set([...primary.keys(), ...catalog.map(item => item.id)]);
  return Promise.all([...ids].map(async (id): Promise<Agent> => {
    const item = catalog.find(provider => provider.id === id);
    const base = { id, name: primary.get(id) ?? item?.displayName ?? id, primary: primary.has(id), models: [] };
    if (!item) return { ...base, status: "missing" };
    if (!item.enabled) return { ...base, status: "disabled" };
    if (!available) return { ...base, status: "failed" };
    if (!available.some(row => row.id === id && row.available)) return { ...base, status: "unavailable" };
    if (!base.primary) return { ...base, status: "enabled" };
    try {
      const { models, modelLoadError } = await load(id);
      if (modelLoadError) return { ...base, status: modelLoadError.code === "auth_required" ? "auth" : "failed" };
      const rows = models.filter(m => id !== "claude-code" || !aliases.has(m.id)
        || !models.some(other => other.id.startsWith("claude-" + m.id + "-")));
      return { ...base, status: rows.length ? "ready" : "empty", models: rows.map(m => describe(id, m)) };
    } catch {
      return { ...base, status: "failed" };
    }
  }));
}
