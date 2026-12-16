// Run locally with Node.js. Do not copy secrets into arguments, output or backups.
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { parseArgs } from "node:util";

const templates = JSON.parse(readFileSync(new URL("./models.json", import.meta.url))).providers;
const profile = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
const path = join(profile, "models.json");
const read = file => existsSync(file) ? readFileSync(file, "utf8") : null;
const object = value => value && typeof value === "object" && !Array.isArray(value);
const validName = name => /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(name || "") && !name.startsWith("YOUR_");

function configure() {
  const { positionals, values } = parseArgs({
    options: { folder: { type: "string" }, project: { type: "string" }, glm: { type: "string" }, kimi: { type: "string" } },
    allowPositionals: true,
  });
  const selected = new Set(positionals);
  if (!selected.size || positionals.some(p => !Object.hasOwn(templates, p))) {
    console.error("Укажите один или несколько вариантов — " + Object.keys(templates).join(", "));
    process.exitCode = 1;
    return;
  }
  if (existsSync(path) && !lstatSync(path).isFile()) throw Error();
  const raw = read(path);
  const config = JSON.parse(raw ?? "{}");
  if (!object(config)) throw Error();
  if (!Object.hasOwn(config, "providers")) config.providers = {};
  if (!object(config.providers)) throw Error();
  const updates = [];
  for (const id of selected) {
    const skip = reason => console.log(id + " — пропущено. " + reason);
    const block = templates[id];
    const previous = config.providers[id];
    if (id === "yandex") {
      if (!validName(values.folder)) { skip("Укажите ID каталога через --folder."); continue; }
      for (const m of block.models) m.id = m.id.replace("YOUR_FOLDER_ID", values.folder);
    }
    if (id === "mws") {
      if (!validName(values.project)) { skip("Укажите имя проекта через --project."); continue; }
      block.baseUrl = block.baseUrl.replace("YOUR_MWS_PROJECT", values.project);
      const names = [values.glm, values.kimi];
      if (!names.some(Boolean) || names.some(n => n !== undefined && !validName(n)) || names[0] === names[1]) {
        skip("Укажите разные активные развёртывания через --glm или --kimi."); continue;
      }
      block.models = block.models.flatMap((m, i) => names[i] ? [{ ...m, id: names[i] }] : []);
    }
    if (previous !== undefined && (!object(previous) || previous.baseUrl !== block.baseUrl ||
        previous.api !== block.api || !Array.isArray(previous.models))) {
      skip("Конфигурация отличается. Сверьте адрес, проект и протокол вручную."); continue;
    }
    if (!block.apiKey && !previous?.apiKey) {
      // Only check the presence of the selected key, never modify or echo auth.json.
      let key;
      try { key = JSON.parse(read(join(profile, "auth.json")) ?? "{}")[id]; } catch { /* skip below */ }
      if (key?.type !== "api_key" || typeof key.key !== "string" || !key.key.trim() || key.key.trim().startsWith("YOUR_")) {
        skip("Внесите свой ключ в auth.json и повторите команду."); continue;
      }
    }
    const existing = new Set(previous?.models.map(m => m.id));
    const missing = block.models.filter(m => !existing.has(m.id));
    if (!missing.length) { console.log(id + " — уже настроено."); continue; }
    if (previous) previous.models.push(...missing);
    else config.providers[id] = block;
    updates.push(id + " +" + missing.length);
  }
  if (!updates.length) return;
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  const temp = path + "." + randomUUID() + ".tmp";
  const backup = path + ".bak-" + randomUUID();
  const options = { flag: "wx", mode: 0o600 };
  writeFileSync(temp, JSON.stringify(config, null, 2) + "\n", options);
  try {
    if (raw !== null) writeFileSync(backup, raw, options);
    if (read(path) !== raw) throw Error();
    renameSync(temp, path);
  } finally {
    if (existsSync(temp)) unlinkSync(temp);
  }
  if (raw !== null) console.log("Резервная копия — " + backup);
  console.log("Добавлены модели — " + updates.join(", ") + ". Проверьте видимость в меню Pi.");
}

try { configure(); } catch {
  console.error("Изменения не внесены. Проверьте параметры, формат, права и параллельные правки models.json.");
  process.exitCode = 1;
}
