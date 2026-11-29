// Antigravity watcher (since 0.4.0): reads the Google-account subscription limits with
// the official CLI — `agy -p "/usage" --output-format json` — every 10 minutes and after
// a turn of an `acp-antigravity` thread (at most once in 2 minutes), shows them in the
// card, in `bb limit-guard status` and in bb's «Provider usage» panel, and sends a
// Telegram note when a bucket reaches 85 % and 100 %. Nothing is switched or stopped.
//
// The agy path is fixed (~/.gemini/bin/agy) on purpose, like the notification script in notify.ts: a path in the
// plugin settings could be changed by any local agent (`bb plugin config`) and make the
// BB server run an arbitrary program. Our code only starts agy; it never calls a Google
// API with Antigravity tokens itself.
//
// «Provider usage» (builtin plugin bb--provider-usage) finds its sources with
// `bb.sdk.plugins.experimental_discoverRpc({ method: "provider-usage.v1.listResources" })`,
// so a plugin that registers that contract as discoverable becomes a source — no own
// provider plugin and no change to bb (the way provider-acp and account-pool do it).
import { execFile } from "node:child_process";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  ANTIGRAVITY_PROVIDER,
  AgyError,
  alertsFor,
  antigravityNote,
  emailFromLog,
  parseAgyUsage,
  usageWindows,
  type AgyReading,
  type Alerted,
  type AntigravitySnapshot,
} from "../lib/antigravity.ts";
import { KIMI_PROVIDER } from "../lib/kimi.ts";
import { KIMI_RESOURCE_ID, kimiUsageFor, type KimiProbe, type KimiWatcher } from "./kimi.ts";
import type { Notifier } from "./notify.ts";

/** Where the Antigravity extension of VS Code puts the CLI (and keeps it updated). */
export const AGY_PATH = join(homedir(), ".gemini", "bin", "agy");

/** Runs `agy -p "/usage" --output-format json`: its stdout and the account from agy's log of the run; throws AgyError. */
export type AgyRunner = () => Promise<{ stdout: string; email: string | null }>;
/** Whether agy is on this machine (cheap: the path exists). */
export type AgyProbe = () => Promise<boolean>;

export function agyInstalled(path = AGY_PATH): AgyProbe {
  return async () => {
    try {
      await access(path);
      return true;
    } catch {
      return false;
    }
  };
}

export function defaultAgyRunner(path = AGY_PATH, timeoutMs = 60_000): AgyRunner {
  return async () => {
    if (!(await agyInstalled(path)())) throw new AgyError("not_installed", `agy не установлен (нет ${path})`);
    // A temp folder: agy's cwd (it must not take a repository for its workspace) and its log of this run,
    // where it writes which account it signed in with — the heading of the usage panel, like Codex and Claude.
    const dir = await mkdtemp(join(tmpdir(), "limit-guard-agy-"));
    const log = join(dir, "usage.log");
    try {
      const stdout = await new Promise<string>((resolve, reject) => {
        execFile(path, ["-p", "/usage", "--output-format", "json", "--log-file", log], { timeout: timeoutMs, maxBuffer: 1024 * 1024, cwd: dir }, (error, out, stderr) => {
          if (error === null) return resolve(out);
          // A non-zero exit can still carry the JSON answer (status ≠ SUCCESS) — let the parser say why.
          if (out.trim().startsWith("{")) return resolve(out);
          const tail = `${stderr}`.trim().split("\n").filter(Boolean).slice(-1)[0] ?? error.message;
          reject(new AgyError(/not logged|log ?in|sign ?in/i.test(tail) ? "unauthenticated" : "error", `agy: ${tail.slice(0, 200)}`));
        });
      });
      const email = emailFromLog(await readFile(log, "utf8").catch(() => ""));
      return { stdout, email };
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  };
}

export interface AntigravityOptions {
  runner: AgyRunner;
  installed: AgyProbe;
  notifier: Notifier;
  settings: { get(): Promise<Record<string, unknown>> };
  now?: () => number;
  /** Timer period, default 10 minutes. */
  pollMs?: number;
  /** Least gap between readings asked by events and the usage panel, default 2 minutes. */
  minGapMs?: number;
}

export interface AntigravityWatcher {
  ready: Promise<void>;
  snapshot(): AntigravitySnapshot;
  /** Read now; `force` skips the 2-minute gap (the timer). Never throws. */
  refresh(force: boolean): Promise<void>;
  onSettings(values: Record<string, unknown>): void;
}

const KV = { reading: "antigravity:reading", alerted: "antigravity:alerted", status: "antigravity:status" } as const;

type Status = Pick<AntigravitySnapshot, "lastError" | "lastAttemptAt" | "lastNotify">;

export function createAntigravityWatcher(bb: BbPluginApi, opts: AntigravityOptions): AntigravityWatcher {
  const clock = opts.now ?? Date.now;
  const pollMs = opts.pollMs ?? 10 * 60_000;
  const minGapMs = opts.minGapMs ?? 2 * 60_000;
  let reading: AgyReading | null = null;
  let alerted: Alerted = {};
  let status: Status = { lastError: null, lastAttemptAt: null, lastNotify: null };
  let telegram = true;
  let installed = true;
  let inflight: Promise<void> | null = null;
  let disposed = false;

  const ready = (async () => {
    const [r, a, s] = await Promise.all([bb.storage.kv.get<AgyReading>(KV.reading), bb.storage.kv.get<Alerted>(KV.alerted), bb.storage.kv.get<Status>(KV.status)]);
    if (r !== undefined && r !== null && Array.isArray(r.buckets)) reading = r;
    if (a !== undefined && a !== null && typeof a === "object") alerted = a;
    if (s !== undefined && s !== null && typeof s === "object") status = { ...status, ...s };
    telegram = (await opts.settings.get().catch(() => ({}) as Record<string, unknown>)).telegram !== false;
    installed = await opts.installed();
  })().catch((error: unknown) => {
    bb.log.warn(`Antigravity: состояние не прочитано — ${error instanceof Error ? error.message : String(error)}`);
  });

  async function readOnce(): Promise<void> {
    const at = clock();
    status = { ...status, lastAttemptAt: at };
    installed = await opts.installed();
    try {
      if (!installed) throw new AgyError("not_installed", `agy не установлен (нет ${AGY_PATH})`);
      const run = await opts.runner();
      reading = parseAgyUsage(run.stdout, at, run.email);
      await bb.storage.kv.set(KV.reading, reading);
      const { next, fire } = alertsFor(reading, alerted);
      alerted = next;
      await bb.storage.kv.set(KV.alerted, alerted);
      if (fire.length > 0) {
        const line = fire.map((f) => `${f.bucket.label} ${f.bucket.usedPercent} %`).join(", ");
        bb.log.info(`Antigravity: порог пройден — ${line}`);
        if (telegram) {
          const record = await opts.notifier("antigravity", antigravityNote(fire, reading));
          status = { ...status, lastNotify: { at: record.at, ok: record.ok, message: record.message } };
        }
      }
    } catch (error) {
      const kind = error instanceof AgyError ? error.kind : "error";
      const message = error instanceof Error ? error.message : String(error);
      status = { ...status, lastError: { at, message, kind } };
      if (kind !== "not_installed") bb.log.warn(`Antigravity: лимиты не прочитаны — ${message}`);
    }
    await bb.storage.kv.set(KV.status, status).catch(() => undefined);
  }

  async function refresh(force: boolean): Promise<void> {
    await ready;
    if (disposed) return;
    if (inflight !== null) return await inflight;
    if (!force && status.lastAttemptAt !== null && clock() - status.lastAttemptAt < minGapMs) return;
    inflight = readOnce().finally(() => {
      inflight = null;
    });
    return await inflight;
  }

  bb.events.on("thread.idle", ({ thread }) => {
    if (thread.providerId === ANTIGRAVITY_PROVIDER) void refresh(false);
  });

  bb.background.service("poll-antigravity", {
    async start(signal) {
      const aborted = new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
      await Promise.race([ready, aborted]);
      while (!signal.aborted) {
        if (installed || (await opts.installed())) await Promise.race([refresh(true), aborted]);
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
    snapshot: () => ({ installed, reading, ...status, telegram, pollMinutes: Math.round(pollMs / 60_000) }),
    refresh,
    onSettings(values) {
      telegram = values.telegram !== false;
    },
  };
}

// ── «Provider usage» source ───────────────────────────────────────────────
// Mirrors the contract of bb--provider-usage (its zod schemas, bb 0.50.1): the panel
// validates our answers with its own copy, so the shapes must match field for field.

const accountKey = z.string().min(1).nullable().default(null);
const planFields = {
  plan: z.object({ id: z.string().min(1), multiplier: z.number().int().positive().nullable() }).nullable().default(null),
  accountEmail: z.string().nullable(),
  planLabel: z.string().nullable(),
};
const usageWindow = z.object({
  kind: z.enum(["five-hour", "daily", "weekly", "custom"]).default("custom"),
  id: z.string().min(1),
  label: z.string().min(1),
  usedPercent: z.number().nonnegative(),
  resetsAt: z.string().nullable(),
  model: z.string().nullable(),
  cost: z.object({ usedUsdCents: z.number().nonnegative(), limitUsdCents: z.number().positive() }).nullable(),
});
const usage = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), ...planFields, windows: z.array(usageWindow) }),
  z.object({ status: z.literal("not_installed"), ...planFields }),
  z.object({ status: z.literal("unauthenticated"), ...planFields }),
  z.object({ status: z.literal("expired"), ...planFields }),
  z.object({ status: z.literal("error"), ...planFields, message: z.string() }),
]);
const resource = z.object({
  accountKey,
  id: z.string().min(1),
  providerId: z.string().min(1),
  label: z.string().min(1),
  scope: z.discriminatedUnion("kind", [z.object({ kind: z.literal("shared") }), z.object({ kind: z.literal("host"), hostId: z.string().min(1), hostName: z.string().min(1) })]),
});

export const LIST_RESOURCES = "provider-usage.v1.listResources";
export const GET_RESOURCE = "provider-usage.v1.getResource";

export const usageSourceContract = defineRpcContract({
  [LIST_RESOURCES]: { input: z.object({}), output: z.object({ label: z.string().min(1).optional(), resources: z.array(resource) }) },
  [GET_RESOURCE]: {
    input: z.object({ resourceId: z.string().min(1), refresh: z.boolean() }),
    output: z.object({ accountKey, observedAt: z.number().int().nonnegative().nullable(), usage }),
  },
});

export const RESOURCE_ID = "antigravity";

/**
 * Usage of the panel from the watcher's last reading (and its last error). The heading is the
 * account, as for Codex and Claude; no plan badge — agy does not tell the plan.
 */
export function usageFor(s: AntigravitySnapshot): z.input<typeof usage> {
  const plan = { plan: null, accountEmail: s.reading?.email ?? "Antigravity", planLabel: null };
  if (!s.installed) return { status: "not_installed", ...plan };
  const failed = s.lastError !== null && (s.reading === null || s.lastError.at > s.reading.at) ? s.lastError : null;
  if (failed?.kind === "unauthenticated") return { status: "unauthenticated", ...plan };
  // A fresh reading wins; an older one is still shown when only the latest attempt failed.
  if (s.reading !== null) return { status: "ok", ...plan, windows: usageWindows(s.reading) };
  return { status: "error", ...plan, message: failed?.message ?? "лимиты ещё не прочитаны" };
}

export function registerUsageSource(bb: BbPluginApi, watcher: AntigravityWatcher, installed: AgyProbe, kimi?: { watcher: KimiWatcher; installed: KimiProbe }): void {
  bb.rpc.register(
    usageSourceContract,
    {
      // Inventory reads local metadata only; no CLI is started here.
      [LIST_RESOURCES]: async () => {
        const [agyHere, kimiHere] = await Promise.all([installed(), kimi?.installed() ?? false]);
        if (kimi !== undefined) await kimi.watcher.ready;
        const resources: Array<{ accountKey: null; id: string; providerId: string; label: string; scope: { kind: "shared" } | { kind: "host"; hostId: string; hostName: string } }> = [];
        if (!agyHere && (kimi === undefined || !kimiHere || !kimi.watcher.snapshot().enabled)) return { resources };
        const [hosts, config] = await Promise.all([bb.sdk.hosts.list().catch(() => []), bb.sdk.system.config().catch(() => null)]);
        const local = hosts.find((h) => h.id === config?.primaryHostId) ?? hosts.find((h) => h.type !== "ephemeral");
        const scope = local === undefined ? ({ kind: "shared" } as const) : ({ kind: "host", hostId: local.id, hostName: local.name } as const);
        if (agyHere) resources.push({ accountKey: null, id: RESOURCE_ID, providerId: ANTIGRAVITY_PROVIDER, label: "Google Antigravity", scope });
        if (kimi !== undefined && kimiHere && kimi.watcher.snapshot().enabled) {
          resources.push({ accountKey: null, id: KIMI_RESOURCE_ID, providerId: KIMI_PROVIDER, label: "Kimi Code", scope });
        }
        return { ...(scope.kind === "shared" ? { label: "Подписки" } : {}), resources };
      },
      [GET_RESOURCE]: async ({ resourceId, refresh }) => {
        if (resourceId === RESOURCE_ID) {
          await watcher.ready;
          if (refresh || watcher.snapshot().reading === null) await watcher.refresh(false);
          const s = watcher.snapshot();
          return { accountKey: null, observedAt: s.reading?.at ?? null, usage: usageFor(s) };
        }
        if (resourceId === KIMI_RESOURCE_ID && kimi !== undefined) {
          await kimi.watcher.ready;
          if (refresh || kimi.watcher.snapshot().reading === null) await kimi.watcher.refresh(false);
          const s = kimi.watcher.snapshot();
          return { accountKey: null, observedAt: s.reading?.at ?? null, usage: kimiUsageFor(s) };
        }
        throw new Error(`Нет ресурса ${resourceId}`);
      },
    },
    { experimental_discoverable: true, experimental_description: "Google Antigravity and Kimi Code subscription limits read with their official CLIs. Inventory reads local metadata only." },
  );
}
