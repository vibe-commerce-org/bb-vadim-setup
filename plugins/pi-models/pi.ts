import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { Measurement } from "./contract.ts";
import { ocrSample } from "./ocr-sample.ts";

const profile = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
const path = join(profile, "settings.json");
const pi = ["/opt/homebrew/bin/pi", "/usr/local/bin/pi"].find(existsSync) ?? "pi";
const isolated = ["--offline", "--no-session", "--no-tools", "--no-mcp", "--no-context-files", "--no-skills", "--no-extensions", "--no-approve"];

export type Entry = { provider: string; id: string; name: string; reasoning?: boolean; cost?: { input?: number; output?: number }; contextWindow?: number; maxTokens?: number };

function run(args: string[], input: string, timeout: number, cwd = tmpdir(), firstAssistant = false): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(pi, [...isolated, ...args], { cwd, timeout, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      if (error) reject(new Error(error.killed ? "Тайм-аут" : "Pi не завершил запрос"));
      else resolve(stdout);
    });
    if (firstAssistant) {
      child.stdout?.setEncoding("utf8");
      let buffer = "";
      child.stdout?.on("data", (chunk: string) => {
        const lines = (buffer + chunk).split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!messages(line).some(row => row?.type === "message_end" && row.message?.role === "assistant")) continue;
          resolve(line);
          child.kill();
          break;
        }
      });
    }
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

function messages(stdout: string) {
  return stdout.split("\n").flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
}

export async function fullCatalog(): Promise<Entry[]> {
  const stdout = await run(["--mode", "rpc"], '{"type":"get_available_models","id":"pi-models"}\n', 15_000);
  const result = messages(stdout).find(row => row?.id === "pi-models" && row.success);
  if (!Array.isArray(result?.data?.models)) throw new Error("Pi не вернул каталог моделей");
  return result.data.models.filter((row: Entry) => typeof row?.id === "string" && typeof row.provider === "string");
}

export async function configuredModels(): Promise<Entry[]> {
  const contents = JSON.parse(await readFile(join(profile, "models.json"), "utf8").catch(error => {
    if (error.code === "ENOENT") return "{}";
    throw error;
  }));
  const providers = contents.providers as Record<string, { models?: Omit<Entry, "provider">[] }> | undefined;
  return Object.entries(providers ?? {}).flatMap(([provider, value]) => (value.models ?? []).map(row => ({
    provider, id: row.id, name: row.name ?? row.id, reasoning: row.reasoning, cost: row.cost,
    contextWindow: (row as { contextWindow?: number }).contextWindow, maxTokens: (row as { maxTokens?: number }).maxTokens,
  })));
}

export async function currentScope() {
  let raw: string | null = null;
  try { raw = await readFile(path, "utf8"); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const settings = raw === null ? {} : JSON.parse(raw);
  const revision = JSON.stringify(settings.enabledModels ?? null);
  return { raw, settings, revision };
}

export async function writeScope(ids: string[], expected: string) {
  if (!ids.length) throw new Error("Оставь одну доступную модель или выключи Pi целиком");
  return replaceScope(ids, expected);
}

export async function replaceScope(ids: string[] | null, expected: string) {
  const { raw, settings, revision } = await currentScope();
  if (revision !== expected) throw new Error("Настройки Pi изменились. Обнови каталог и повтори действие");
  if (revision === JSON.stringify(ids)) return;
  const temporary = join(profile, `.pi-models-${randomUUID()}.tmp`);
  try {
    const mode = raw === null ? 0o600 : (await stat(path)).mode & 0o777;
    if (ids === null) delete settings.enabledModels;
    else settings.enabledModels = ids;
    await writeFile(temporary, JSON.stringify(settings, null, 2) + "\n", { mode, flag: "wx" });
    if ((await currentScope()).raw !== raw) throw new Error("Настройки Pi изменились во время сохранения");
    if (raw !== null) await writeFile(join(profile, `settings.json.bak-pi-models-${Date.now()}-${randomUUID()}`), raw, { mode: 0o600, flag: "wx" });
    if ((await currentScope()).raw !== raw) throw new Error("Настройки Pi изменились во время сохранения");
    await rename(temporary, path);
  } finally { await unlink(temporary).catch(() => {}); }
}

const errors: Record<string, string> = {
  "400": "HTTP 400 · параметры запроса", "401": "HTTP 401 · авторизация", "402": "HTTP 402 · баланс",
  "403": "HTTP 403 · доступ", "404": "HTTP 404 · маршрут", "429": "HTTP 429 · лимит", "507": "HTTP 507 · недостаточно памяти",
};

export async function probe(entry: Entry, available: boolean): Promise<Measurement> {
  const at = Date.now();
  const result = (outcome: Measurement["outcome"], detail: string): Measurement => ({ at, ms: Date.now() - at, outcome, detail });
  if (!available) return result("offline", "Маршрут недоступен в Pi");
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), "bb-pi-probe-"));
    await mkdir(join(directory, ".pi"));
    await writeFile(join(directory, ".pi", "settings.json"), '{"retry":{"enabled":false},"compaction":{"enabled":false}}\n');
    const thinking = entry.reasoning ? "low" : "off";
    const ocr = entry.provider === "cloudru" && entry.id === "deepseek-ai/DeepSeek-OCR-2";
    const prompt = ocr ? ["Free OCR.", "@" + join(directory, "ocr.png")] :
      ["--system-prompt", "Reply with the requested text only.", "Reply with exactly PI_OK."];
    if (ocr) await writeFile(join(directory, "ocr.png"), Buffer.from(ocrSample, "base64"));
    const stdout = await run(["--provider", entry.provider, "--model", entry.id, "--thinking", thinking,
      "--mode", "json", "-p", ...prompt], "", 25_000, directory, true);
    const last = messages(stdout).filter(row => row?.type === "message_end" && row.message?.role === "assistant").at(-1)?.message;
    if (last?.provider !== entry.provider || last.model !== entry.id) return result("error", "Pi не подтвердил точный ID модели");
    if (last.stopReason === "error" || last.stopReason === "aborted") {
      const code = String(last.errorMessage ?? "").match(/^(?:HTTP\s+)?([45]\d{2})\b/)?.[1];
      return result("error", code ? errors[code] ?? `HTTP ${code}` : "Ошибка или тайм-аут провайдера");
    }
    const response = last.content?.filter((part: { type?: string }) => part.type === "text")
      .map((part: { text?: string }) => part.text ?? "").join(" ").trim();
    if (ocr) return /\b12345\b/.test(response ?? "") ? result("ok", "Текст на изображении распознан") : result("error", "Пробное изображение не распознано");
    if (response) return result("ok", "Получен текстовый ответ");
    return result("error", "Пустой текстовый ответ");
  } catch (error) {
    return result("error", error instanceof Error && error.message === "Тайм-аут" ? error.message : "Сбой Pi");
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}
