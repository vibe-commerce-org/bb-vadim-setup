import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { countEnabledModels, defaultOrder, expandedOrder, groupOf, modelOrder, moved, selectedIds } from "./order.ts";

test("the preferred providers precede custom providers and retain saved moves", () => {
  const entries = ["other", "cloudru", "lmstudio", "yandex", groupOf("neuraldeep-free"), "omlx"];
  const initial = expandedOrder(defaultOrder, entries);
  assert.deepEqual(initial, [...defaultOrder, "other"]);
  const reordered = moved(initial, "yandex", -1);
  assert.deepEqual(expandedOrder(reordered, [...entries, "another"]), ["yandex", "cloudru", "neuraldeep", "lmstudio", "omlx", "other", "another"]);
  assert.deepEqual(initial, [...defaultOrder, "other"]);
});

test("reenabling a group restores the individual choices in their own order", () => {
  const make = (id: string, enabled = true, available = true) => ({ id, enabled, available });
  const first = { id: "cloudru", enabled: true, models: [make("flash"), make("pro", false), make("offline", true, false), make("kimi")] };
  const second = { id: "omlx", enabled: true, models: [make("local")] };
  assert.deepEqual(selectedIds([first, second]), ["flash", "kimi", "local"]);
  first.enabled = false;
  assert.deepEqual(selectedIds([first, second]), ["local"]);
  first.enabled = true;
  first.models = moved(first.models.map(model => model.id), "kimi", -1).map(id => first.models.find(model => model.id === id)!);
  assert.deepEqual(selectedIds([first, second]), ["flash", "kimi", "local"]);
  assert.equal(first.models.find(model => model.id === "pro")?.enabled, false);
});

test("the confirmed Yandex routes from the gateway are grouped under Yandex", () => {
  const agent = "gateway/agent";
  const text = "gateway/text";
  assert.equal(groupOf("gateway", "Яндекс Cloud · DeepSeek V4.1 Flash (агент через шлюз)"), "yandex");
  assert.equal(groupOf("gateway", "LLM-шлюз · text"), "gateway");
  assert.equal(groupOf("cloudru", "Яндекс Cloud · сторонняя модель"), "cloudru");
  assert.deepEqual(modelOrder("yandex", [text, agent], []), [agent, text]);
});

test("flagships precede fast picks and unranked entries keep their order", () => {
  const flash = "cloudru/deepseek-ai/DeepSeek-V4.1-Flash-1017";
  const pro = "cloudru/deepseek-ai/DeepSeek-V4-Pro";
  const glm = "cloudru/zai-org/GLM-5.3";
  const kimi = "cloudru/moonshotai/kimi-k3";
  const ids = ["cloudru/old", flash, pro, "cloudru/ocr", kimi, glm];
  assert.deepEqual(modelOrder("cloudru", ids, []), [pro, glm, kimi, flash, "cloudru/old", "cloudru/ocr"]);
  assert.deepEqual(modelOrder("cloudru", ids, [flash, pro, "removed"]), [flash, pro, glm, kimi, "cloudru/old", "cloudru/ocr"]);
  assert.deepEqual(modelOrder("custom", ["z", "a"], []), ["z", "a"]);
});

test("enabled counts reflect group and Pi switches independently of picker availability", () => {
  const groups = [
    { id: "cloudru", enabled: true, models: [{ id: "offline", enabled: true, available: false }, { id: "hidden", enabled: false, available: true }] },
    { id: "omlx", enabled: false, models: [{ id: "local", enabled: true, available: true }] },
  ];
  assert.equal(countEnabledModels(true, groups), 1);
  assert.deepEqual(selectedIds(groups), []);
  assert.equal(countEnabledModels(false, groups), 0);
  groups[1].enabled = true;
  assert.equal(countEnabledModels(true, groups), 2);
});

test("scope writes are conditional, keep other settings and provide a rollback", async () => {
  const directory = await mkdtemp(join(tmpdir(), "bb-pi-scope-"));
  const previous = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = directory;
  try {
    const { currentScope, replaceScope, writeScope } = await import("./pi.ts");
    const path = join(directory, "settings.json");
    const initial = '{"defaultThinkingLevel":"medium"}\n';
    await writeFile(path, initial);
    await assert.rejects(writeScope([], "null"), /одну доступную модель/);
    await writeScope(["cloudru/flash", "omlx/local"], "null");
    const scope = await currentScope();
    assert.deepEqual(scope.settings, { defaultThinkingLevel: "medium", enabledModels: ["cloudru/flash", "omlx/local"] });
    const backup = (await readdir(directory)).find(name => name.startsWith("settings.json.bak-"))!;
    assert.equal(await readFile(join(directory, backup), "utf8"), initial);
    await assert.rejects(writeScope(["unrelated"], "null"), /Настройки Pi изменились/);
    assert.equal((await currentScope()).revision, scope.revision);
    await replaceScope(null, scope.revision);
    assert.deepEqual((await currentScope()).settings, { defaultThinkingLevel: "medium" });
  } finally {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
    await rm(directory, { recursive: true, force: true });
  }
});
