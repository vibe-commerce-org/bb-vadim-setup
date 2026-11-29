// Kimi Code watcher: the official CLI owns OAuth and token refresh. A short-lived
// loopback `kimi web` supplies real quotas; no credential file is read by the plugin.
import { spawn, type ChildProcess } from "node:child_process";
import { access, mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import {
  KIMI_PROVIDER,
  KimiError,
  formatKimiStatus,
  kimiAlertsFor,
  kimiNote,
  kimiAccountFromUserInfo,
  kimiUsageWindows,
  parseKimiUsage,
  type KimiAccount,
  type KimiAlerted,
  type KimiReading,
  type KimiSnapshot,
} from "../lib/kimi.ts";
import type { Notifier } from "./notify.ts";

export const KIMI_PACKAGE = "@moonshot-ai/kimi-code@2.8.1";
export const KIMI_RESOURCE_ID = "kimi";
export const KIMI_CONFIG_PATH = join(process.env.KIMI_CODE_HOME ?? join(homedir(), ".kimi-code"), "config.toml");

export type KimiRunner = () => Promise<{ stdout: string; account: KimiAccount }>;
export type KimiProbe = () => Promise<boolean>;

export function kimiInstalled(path = KIMI_CONFIG_PATH): KimiProbe {
  return async () => {
    try {
      await access(path);
      return true;
    } catch {
      return false;
    }
  };
}

interface WebStart {
  origin: string;
  token: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Accept only a loopback server started by our own CLI; the token never leaves this runner. */
export function parseKimiWebStart(value: unknown): WebStart {
  if (!isRecord(value) || typeof value.origin !== "string" || typeof value.token !== "string" || value.token.length < 8) {
    throw new KimiError("error", "Kimi Code web: некорректный ответ при запуске");
  }
  let url: URL;
  try {
    url = new URL(value.origin);
  } catch {
    throw new KimiError("error", "Kimi Code web: некорректный origin");
  }
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "[::1]";
  if (url.protocol !== "http:" || !loopback || url.username !== "" || url.password !== "" || url.pathname !== "/" || url.search !== "" || url.hash !== "") {
    throw new KimiError("error", "Kimi Code web: origin не loopback — запрос отклонён");
  }
  return { origin: url.origin, token: value.token };
}

function firstStdoutLine(child: ChildProcess, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    if (child.stdout === null) return reject(new KimiError("error", "Kimi Code web: нет stdout"));
    const lines = createInterface({ input: child.stdout });
    const timer = setTimeout(() => finish(new KimiError("error", "Kimi Code web: таймаут запуска")), timeoutMs);
    const onError = (error: Error) => finish(error);
    const onExit = (code: number | null) => finish(new KimiError("error", `Kimi Code web завершился до старта (код ${code ?? "?"})`));
    function finish(error: Error | null, line = ""): void {
      clearTimeout(timer);
      lines.close();
      child.off("error", onError);
      child.off("exit", onExit);
      if (error === null) resolve(line);
      else reject(error);
    }
    lines.once("line", (line) => finish(null, line));
    child.once("error", onError);
    child.once("exit", onExit);
  });
}

async function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      child.off("exit", done);
      resolve(false);
    }, timeoutMs);
    function done(): void {
      clearTimeout(timer);
      resolve(true);
    }
    child.once("exit", done);
  });
}

function terminate(child: ChildProcess, signal: NodeJS.Signals): void {
  try {
    if (process.platform !== "win32" && child.pid !== undefined) process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    // The process has already exited.
  }
}

async function localRequest(start: WebStart, path: string, method: "GET" | "POST", timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${start.origin}${path}`, {
      method,
      headers: { Authorization: `Bearer ${start.token}`, Accept: "application/json" },
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) {
      const kind = response.status === 401 || response.status === 403 ? "unauthenticated" : "error";
      throw new KimiError(kind, `Kimi Code web: HTTP ${response.status} на ${path}`);
    }
    return await response.text();
  } catch (error) {
    if (error instanceof KimiError) throw error;
    if (error instanceof Error && error.name === "AbortError") throw new KimiError("error", `Kimi Code web: таймаут ${path}`);
    throw new KimiError("error", `Kimi Code web: запрос ${path} не удался`);
  } finally {
    clearTimeout(timer);
  }
}

async function stopWeb(child: ChildProcess, start: WebStart | null): Promise<void> {
  if (start !== null) await localRequest(start, "/api/v1/shutdown", "POST", 5_000).catch(() => "");
  if (await waitForExit(child, 5_000)) return;
  terminate(child, "SIGTERM");
  if (await waitForExit(child, 3_000)) return;
  terminate(child, "SIGKILL");
  await waitForExit(child, 1_000);
}

/** Run official Kimi Code, read only usage JSON plus plan and email, and always stop its temporary server. */
export function defaultKimiRunner(timeoutMs = 30_000): KimiRunner {
  return async () => {
    const dir = await mkdtemp(join(tmpdir(), "limit-guard-kimi-"));
    const child = spawn("npx", ["-y", KIMI_PACKAGE, "web", "--port", "0", "--json"], {
      cwd: dir,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    // Drain diagnostics without retaining them: stderr can contain sensitive details.
    child.stderr?.on("data", () => undefined);
    child.on("error", () => undefined);
    let start: WebStart | null = null;
    try {
      const line = await firstStdoutLine(child, timeoutMs);
      let raw: unknown;
      try {
        raw = JSON.parse(line);
      } catch {
        throw new KimiError("error", "Kimi Code web: первая строка stdout не JSON");
      }
      start = parseKimiWebStart(raw);
      const [stdout, userInfo] = await Promise.all([
        localRequest(start, "/api/v1/oauth/usage", "GET", 20_000),
        localRequest(start, "/api/v1/oauth/userinfo", "GET", 20_000).catch(() => null),
      ]);
      return { stdout, account: userInfo === null ? { planLabel: null, email: null } : kimiAccountFromUserInfo(userInfo) };
    } catch (error) {
      if (error instanceof KimiError) throw error;
      if (isRecord(error) && error.code === "ENOENT") throw new KimiError("not_installed", "npx не найден: Kimi Code CLI не запускается");
      throw new KimiError("error", "Kimi Code web: сбор квоты не удался");
    } finally {
      await stopWeb(child, start);
      child.stdout?.destroy();
      child.stderr?.destroy();
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  };
}

export interface KimiOptions {
  runner: KimiRunner;
  installed: KimiProbe;
  notifier: Notifier;
  settings: { get(): Promise<Record<string, unknown>> };
  now?: () => number;
  pollMs?: number;
  minGapMs?: number;
}

export interface KimiWatcher {
  ready: Promise<void>;
  snapshot(): KimiSnapshot;
  refresh(force: boolean): Promise<void>;
  setEnabled(enabled: boolean, caller: string): Promise<{ ok: boolean; text: string }>;
  onSettings(values: Record<string, unknown>): void;
}

const KV = { reading: "kimi:reading", alerted: "kimi:alerted", status: "kimi:status", enabled: "kimi:enabled" } as const;
type Status = Pick<KimiSnapshot, "lastError" | "lastAttemptAt" | "lastNotify">;
type Enabled = { enabled: boolean; by: string | null; at: number | null };

export function createKimiWatcher(bb: BbPluginApi, opts: KimiOptions): KimiWatcher {
  const clock = opts.now ?? Date.now;
  const pollMs = opts.pollMs ?? 10 * 60_000;
  const minGapMs = opts.minGapMs ?? 2 * 60_000;
  let reading: KimiReading | null = null;
  let alerted: KimiAlerted = {};
  let status: Status = { lastError: null, lastAttemptAt: null, lastNotify: null };
  let enabled: Enabled = { enabled: true, by: null, at: null };
  let telegram = true;
  let installed = true;
  let inflight: Promise<void> | null = null;
  let disposed = false;

  const ready = (async () => {
    const [r, a, s, e] = await Promise.all([
      bb.storage.kv.get<KimiReading>(KV.reading),
      bb.storage.kv.get<KimiAlerted>(KV.alerted),
      bb.storage.kv.get<Status>(KV.status),
      bb.storage.kv.get<Enabled>(KV.enabled),
    ]);
    if (r !== undefined && r !== null && Array.isArray(r.buckets)) reading = r;
    if (a !== undefined && a !== null && typeof a === "object") alerted = a;
    if (s !== undefined && s !== null && typeof s === "object") status = { ...status, ...s };
    if (e !== undefined && e !== null && typeof e.enabled === "boolean") enabled = e;
    telegram = (await opts.settings.get().catch(() => ({}) as Record<string, unknown>)).telegram !== false;
    installed = await opts.installed();
  })().catch((error: unknown) => {
    bb.log.warn(`Kimi Code: состояние не прочитано — ${error instanceof Error ? error.message : String(error)}`);
  });

  async function readOnce(): Promise<void> {
    if (!enabled.enabled || disposed) return;
    const at = clock();
    status = { ...status, lastAttemptAt: at };
    installed = await opts.installed();
    try {
      if (!installed) throw new KimiError("not_installed", "Kimi Code не настроен (нет ~/.kimi-code/config.toml)");
      const run = await opts.runner();
      if (!enabled.enabled || disposed) return;
      reading = parseKimiUsage(run.stdout, at, run.account);
      await bb.storage.kv.set(KV.reading, reading);
      const { next, fire } = kimiAlertsFor(reading, alerted);
      alerted = next;
      await bb.storage.kv.set(KV.alerted, alerted);
      if (fire.length > 0) {
        bb.log.info(`Kimi Code: порог пройден — ${fire.map((f) => `${f.bucket.label} ${f.bucket.usedPercent} %`).join(", ")}`);
        if (telegram && enabled.enabled && !disposed) {
          const record = await opts.notifier("kimi", kimiNote(fire, reading));
          status = { ...status, lastNotify: { at: record.at, ok: record.ok, message: record.message } };
        }
      }
    } catch (error) {
      const kind = error instanceof KimiError ? error.kind : "error";
      const message = error instanceof KimiError ? error.message : "Kimi Code: неизвестная ошибка чтения";
      status = { ...status, lastError: { at, message, kind } };
      if (kind !== "not_installed") bb.log.warn(`Kimi Code: лимиты не прочитаны — ${message}`);
    }
    await bb.storage.kv.set(KV.status, status).catch(() => undefined);
  }

  async function refresh(force: boolean): Promise<void> {
    await ready;
    if (disposed || !enabled.enabled) return;
    if (inflight !== null) return await inflight;
    if (!force && status.lastAttemptAt !== null && clock() - status.lastAttemptAt < minGapMs) return;
    inflight = readOnce().finally(() => {
      inflight = null;
    });
    return await inflight;
  }

  bb.events.on("thread.idle", ({ thread }) => {
    if (thread.providerId === KIMI_PROVIDER) void refresh(false);
  });

  bb.background.service("poll-kimi", {
    async start(signal) {
      const aborted = new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
      await Promise.race([ready, aborted]);
      while (!signal.aborted) {
        if (enabled.enabled && (installed || (await opts.installed()))) await Promise.race([refresh(true), aborted]);
        if (signal.aborted) break;
        await Promise.race([
          new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, pollMs);
            timer.unref?.();
          }),
          aborted,
        ]);
      }
    },
  });

  bb.onDispose(() => {
    disposed = true;
  });

  return {
    ready,
    snapshot: () => ({
      installed,
      enabled: enabled.enabled,
      enabledBy: enabled.by,
      enabledAt: enabled.at,
      reading,
      ...status,
      telegram,
      pollMinutes: Math.round(pollMs / 60_000),
    }),
    refresh,
    async setEnabled(next, caller) {
      await ready;
      if (enabled.enabled === next) return { ok: true, text: `Сторож Kimi уже ${next ? "включён" : "выключен"}.` };
      enabled = { enabled: next, by: caller, at: clock() };
      await bb.storage.kv.set(KV.enabled, enabled);
      if (next) await refresh(true);
      return {
        ok: true,
        text: next
          ? "Сторож Kimi включён: читает квоту и уведомляет на 85/100 %, ничего не переключает."
          : "Сторож Kimi выключен: опрос и Telegram остановлены, последнее чтение сохранено. Включить: bb limit-guard on kimi",
      };
    },
    onSettings(values) {
      telegram = values.telegram !== false;
    },
  };
}

export type KimiProviderUsage =
  | { status: "ok"; plan: null; accountEmail: string | null; planLabel: string | null; windows: ReturnType<typeof kimiUsageWindows> }
  | { status: "not_installed" | "unauthenticated"; plan: null; accountEmail: string | null; planLabel: string | null }
  | { status: "error"; plan: null; accountEmail: string | null; planLabel: string | null; message: string };

/** bb prints `accountEmail` under the card title, as for Codex and Claude Code. */
export function kimiUsageFor(s: KimiSnapshot): KimiProviderUsage {
  const plan = { plan: null, accountEmail: s.reading?.email ?? null, planLabel: s.reading?.planLabel ?? null } as const;
  if (!s.installed) return { status: "not_installed", ...plan };
  if (!s.enabled) return { status: "error", ...plan, message: "Сторож Kimi выключен (bb limit-guard on kimi)" };
  const failed = s.lastError !== null && (s.reading === null || s.lastError.at > s.reading.at) ? s.lastError : null;
  if (failed?.kind === "unauthenticated") return { status: "unauthenticated", ...plan };
  if (s.reading !== null) return { status: "ok", ...plan, windows: kimiUsageWindows(s.reading) };
  return { status: "error", ...plan, message: failed?.message ?? "лимиты ещё не прочитаны" };
}

export { formatKimiStatus };
