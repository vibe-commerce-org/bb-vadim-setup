import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = process.argv[2] || fileURLToPath(new URL("../", import.meta.url));
const catalog = JSON.parse(readFileSync(join(root, "catalog.json")));
const apis = ["neuraldeep", "yandex", "mws", "cloudru"];
const tools = ["pi-models", "limit-guard", "provider-usage"];
const counts = { neuraldeep: 7, "neuraldeep-free": 1, yandex: 3, mws: 2, cloudru: 7, lmstudio: 2, omlx: 2 };
const options = ["--folder", "folder-demo", "--project", "sample", "--glm", "glm-demo", "--kimi", "kimi-demo"];
const token = "offline-test-only";
const auth = Object.fromEntries([...apis, "neuraldeep-free"].map(id => [id, { type: "api_key", key: token }]));
const item = id => catalog.items.find(row => row.id === id);

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "Профиль Pi "));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = () => readdirSync(dir);
  const write = (file, value) => writeFileSync(join(dir, file), JSON.stringify(value), { mode: 0o600 });
  const read = file => JSON.parse(readFileSync(join(dir, file)));
  const run = (...args) => {
    const output = execFileSync(process.execPath, [join(root, "models/pi/connect.mjs"), ...args], {
      env: { ...process.env, PI_CODING_AGENT_DIR: dir }, encoding: "utf8",
    });
    assert.ok(!output.includes(token));
    return output;
  };
  return { write, read, run, files };
}

test("four API registrations and independent accounts", () => {
  const origins = ["hub.neuraldeep.ru", "yandex.cloud", "mws.ru", "cloud.ru"];
  for (const [index, api] of apis.entries()) {
    const data = item("models-" + api);
    const url = new URL(data.href);
    assert.equal(url.hostname, origins[index]);
    assert.equal(url.protocol, "https:");
    assert.equal(data.ref, [0, 3].includes(index));
    assert.equal(data.ref, Boolean(url.searchParams.get("ref") || url.searchParams.get("referralCode")));
    assert.deepEqual(data.requires, tools);
  }
  for (const id of ["codex", "claude-code", "kimi-code", "antigravity"]) {
    assert.equal(item(id).requires?.length || 0, 0);
    assert.deepEqual(item(id).recommends, tools);
  }
});

test("15 combinations, fresh profile and repeat installation", t => {
  for (let mask = 1; mask < 16; mask++) {
    const selected = apis.filter((_, n) => mask & (1 << n));
    const { write, run, files, read } = fixture(t);
    write("auth.json", auth);
    run(...selected, ...options);
    const { providers } = read("models.json");
    assert.deepEqual(Object.keys(providers), selected);
    for (const id of selected) assert.equal(providers[id].models.length, counts[id]);
    assert.ok(!/YOUR_|offline-test-only/.test(JSON.stringify(providers)));
    run(...selected, ...options);
    assert.deepEqual(files().sort(), ["auth.json", "models.json"]);
    assert.deepEqual(read("models.json").providers, providers);
    assert.deepEqual(read("auth.json"), auth);
  }
});

test("merge with existing profile retains user models and visibility, local and free options are explicit", t => {
  const { write, read, run, files } = fixture(t);
  const settings = { enabledModels: ["personal/test"] };
  const existing = { providers: { personal: { models: [{ id: "test" }] } } };
  write("models.json", existing);
  write("settings.json", settings);
  write("auth.json", auth);
  run(...Object.keys(counts), ...options);
  const { providers } = read("models.json");
  assert.deepEqual(read(files().find(f => f.startsWith("models.json.bak-"))), existing);
  assert.deepEqual(read("settings.json"), settings);
  assert.deepEqual(providers.personal, existing.providers.personal);
  assert.ok(providers.yandex.models.some(m => m.id === "gpt://folder-demo/aliceai-llm" && m.contextWindow === 65536));
  assert.ok(providers.neuraldeep.models.some(m => m.id === "deepseek-v4.1-flash"));
  assert.equal(Object.keys(counts).reduce((sum, id) => sum + providers[id].models.length, 0), 24);
  providers.cloudru.models.pop();
  providers.cloudru.models[0].name = "custom";
  write("models.json", { providers });
  run("cloudru");
  assert.equal(read("models.json").providers.cloudru.models[0].name, "custom");
  assert.equal(read("models.json").providers.cloudru.models.length, 7);
});

test("missing credentials, missing MWS deployment, invalid IDs and endpoint conflicts", t => {
  const { write, run, files, read } = fixture(t);
  run(...apis, ...options);
  assert.deepEqual(files(), []);
  write("auth.json", auth);
  run("mws", "--project", "demo", "yandex", "--folder", "bad/id");
  assert.deepEqual(files(), ["auth.json"]);
  run("mws", "--project", "demo", "--kimi", "kimi-only");
  const { providers } = read("models.json");
  assert.deepEqual(providers.mws.models.map(m => m.id), ["kimi-only"]);
  run("mws", "--project", "other", "--glm", "other-model");
  assert.deepEqual(read("models.json").providers, providers);
});
