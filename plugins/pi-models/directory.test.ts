import assert from "node:assert/strict";
import { test } from "node:test";
import { collectAgents } from "./directory.ts";

const provider = (id: string, enabled = true) => ({ id, displayName: id, enabled, available: enabled });
const model = (id: string, displayName: string) => ({ id, displayName });
test("disabled and unrelated agents are never started, missing Pi is independent of accounts", async () => {
  const sources = [provider("acp-antigravity", false), provider("other"), provider("codex")];
  const loaded: string[] = [];
  const agents = await collectAgents(sources, sources, async id => {
    loaded.push(id);
    return { models: [model("gpt-6", "GPT-6")] };
  });
  assert.deepEqual(loaded, ["codex"]);
  assert.deepEqual(agents.map(a => a.status), ["missing", "ready", "missing", "disabled", "missing", "enabled"]);
  assert.equal(agents[1].models[0].family, "GPT");
});
test("aliases are collapsed only if a concrete Claude version is present", async () => {
  const items = [provider("claude-code")];
  const agents = await collectAgents(items, items, async () => ({ models: [
    model("opus", "Opus alias"), model("claude-opus-5", "Opus 5"), model("sonnet", "Sonnet"),
  ] }));
  assert.deepEqual(agents[0].models.map(m => m.id), ["claude-opus-5", "sonnet"]);
});
test("Kimi routes retain their IDs and access methods, and local models are distinct", async () => {
  const items = [provider("pi"), provider("acp-kimi-code")];
  const agents = await collectAgents(items, items, async id => ({ models: id !== "pi"
    ? [model("kimi-code/k3", "K3")] : [model("cloudru/k3", "Kimi K3"), model("neuraldeep/k3", "Kimi K3"),
      model("omlx/qwen", "Qwen 4"), model("gateway/text", "Яндекс Cloud · DeepSeek V4.1 Flash")] }));
  const rows = agents.flatMap(a => a.models);
  assert.deepEqual(rows.filter(m => m.family === "Kimi").map(m => [m.id, m.access, m.service]), [
    ["kimi-code/k3", "Аккаунт", ""], ["cloudru/k3", "API", "Cloud.ru"], ["neuraldeep/k3", "API", "NeuralDeep"],
  ]);
  assert.equal(rows[3].access, "Локально");
  assert.equal(rows[4].family, "DeepSeek");
});
test("failed, unavailable, logged out and empty providers have distinct states", async () => {
  const items = ["claude-code", "codex", "acp-kimi-code", "acp-antigravity", "pi"].map(id => provider(id));
  const result = await collectAgents(items, items.slice(0, 4), async id => {
    if (id === "codex") throw Error("offline");
    if (id === "acp-antigravity") return { models: [], modelLoadError: { code: "auth_required" } };
    return { models: id === "claude-code" ? [model("opus", "Opus")] : [] };
  });
  assert.deepEqual(result.map(a => a.status), ["ready", "failed", "empty", "auth", "unavailable"]);
  const failed = await collectAgents(items, null, async () => assert.fail());
  assert.ok(failed.every(a => a.status === "failed"));
});
