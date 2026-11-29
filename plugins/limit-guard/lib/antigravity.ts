// Antigravity watcher (since 0.4.0): the limits of the user's Google-account subscription
// as the official CLI reports them — `agy -p "/usage" --output-format json` (agy
// 1.5.17 answers it in print mode without a model turn: num_turns 0, no tokens).
// Show and notify only: nothing is switched or stopped (the author's decision 4, 25.11).
// Only the Gemini group is kept: the author uses only Gemini through Antigravity (25.11),
// the «Claude and GPT models» buckets are dropped on parsing.
//
// Pure functions here (tests/antigravity.test.ts); running agy, the timer and the
// provider-usage source are in server/antigravity.ts. Our code never calls a Google
// API with Antigravity tokens itself — that is the path that got OpenClaw users banned.
import { formatMsk, percentText } from "./budget.ts";

/** Provider id of the ACP agent `antigravity` in bb (customAgents of provider-acp). */
export const ANTIGRAVITY_PROVIDER = "acp-antigravity";
/** Used share of one bucket that is worth a Telegram note: 85 % and the exhausted limit. */
export const ALERT_LEVELS = [85, 100] as const;
export type AlertLevel = 0 | (typeof ALERT_LEVELS)[number];

export interface AgyBucket {
  /** agy's bucket id: `gemini-weekly`, `gemini-5h`. */
  id: string;
  /** agy's window: `weekly`, `5h` (others kept as they come). */
  window: string;
  /** Gemini group, short: «Gemini» (a higher plan may have several — then it is in the label too). */
  group: string;
  /** «Неделя», «5 часов»; with several Gemini groups — «Gemini Pro · Неделя». */
  label: string;
  /** Used share, 0…100 with one decimal (agy reports the remaining fraction). */
  usedPercent: number;
  /** ISO time of the reset (UTC), or null when agy gives none. */
  resetsAt: string | null;
}

export interface AgyReading {
  /** When the reading was taken, ms. */
  at: number;
  /** The signed-in Google account, from agy's own log of this run; null when not found. */
  email: string | null;
  buckets: AgyBucket[];
}

/** Why a reading failed — mapped to provider-usage statuses. */
export type AgyFailure = "not_installed" | "unauthenticated" | "error";

export class AgyError extends Error {
  readonly kind: AgyFailure;
  constructor(kind: AgyFailure, message: string) {
    super(message);
    this.kind = kind;
  }
}

/** «Gemini Models» → «Gemini», «Gemini Pro models» → «Gemini Pro». */
function groupShort(name: string): string {
  return name.replace(/\s+models?$/i, "").trim() || name.trim();
}

function windowWord(window: string): string {
  if (window === "weekly") return "Неделя";
  if (window === "5h") return "5 часов";
  return window;
}

/** «… authenticated successfully as name@example.com» in agy's log of the run. */
export function emailFromLog(log: string): string | null {
  const m = /authenticated successfully as ([^\s@]+@[^\s@]+\.[A-Za-z]{2,})/.exec(log);
  return m === null ? null : m[1]!;
}

const NOT_LOGGED_IN = /not logged|log ?in|sign ?in|unauthenticated|credentials/i;

/** Parse the JSON agy prints for `/usage` (Gemini buckets only); throws AgyError on anything else. */
export function parseAgyUsage(stdout: string, at: number, email: string | null = null): AgyReading {
  let doc: unknown;
  try {
    doc = JSON.parse(stdout);
  } catch {
    throw new AgyError("error", `agy ответил не JSON: ${stdout.trim().slice(0, 120) || "(пусто)"}`);
  }
  const root = doc as { status?: unknown; response?: unknown; command?: { name?: unknown; data?: { groups?: unknown } } };
  if (root.status !== "SUCCESS") {
    const text = typeof root.response === "string" ? root.response.trim().slice(0, 160) : String(root.status);
    throw new AgyError(NOT_LOGGED_IN.test(text) ? "unauthenticated" : "error", `agy: ${text}`);
  }
  const groups = root.command?.data?.groups;
  if (root.command?.name !== "usage" || !Array.isArray(groups)) throw new AgyError("error", "agy: в ответе /usage нет групп лимитов (формат сменился?)");
  const buckets: AgyBucket[] = [];
  for (const g of groups as Array<{ name?: unknown; buckets?: unknown }>) {
    if (typeof g.name !== "string" || !/gemini/i.test(g.name) || !Array.isArray(g.buckets)) continue;
    for (const b of g.buckets as Array<{ id?: unknown; window?: unknown; remaining_fraction?: unknown; reset_time?: unknown }>) {
      if (typeof b.id !== "string" || typeof b.remaining_fraction !== "number" || !Number.isFinite(b.remaining_fraction)) continue;
      const window = typeof b.window === "string" ? b.window : "";
      const remaining = Math.min(1, Math.max(0, b.remaining_fraction));
      buckets.push({
        id: b.id,
        window,
        group: groupShort(g.name),
        label: windowWord(window),
        usedPercent: Math.round((1 - remaining) * 1000) / 10,
        resetsAt: typeof b.reset_time === "string" && Number.isFinite(Date.parse(b.reset_time)) ? b.reset_time : null,
      });
    }
  }
  if (buckets.length === 0) throw new AgyError("error", "agy: в ответе /usage нет корзин лимитов Gemini");
  // One Gemini group (25.11) — the window says it all; several — the group goes first.
  if (new Set(buckets.map((b) => b.group)).size > 1) for (const b of buckets) b.label = `${b.group} · ${b.label}`;
  return { at, email, buckets };
}

export function levelOf(usedPercent: number): AlertLevel {
  if (usedPercent >= 100) return 100;
  if (usedPercent >= 85) return 85;
  return 0;
}

/** Highest level already notified per bucket id. */
export type Alerted = Record<string, AlertLevel>;

/**
 * Which buckets crossed a level since the last note. A level is notified once; it is
 * forgotten when the bucket falls under 85 % (the window was reset), not on a dip
 * from 100 to 90 % (a rolling window refilling a little).
 */
export function alertsFor(reading: AgyReading, alerted: Alerted): { next: Alerted; fire: Array<{ bucket: AgyBucket; level: Exclude<AlertLevel, 0> }> } {
  const next: Alerted = {};
  const fire: Array<{ bucket: AgyBucket; level: Exclude<AlertLevel, 0> }> = [];
  for (const bucket of reading.buckets) {
    const level = levelOf(bucket.usedPercent);
    const prev = alerted[bucket.id] ?? 0;
    if (level === 0) {
      next[bucket.id] = 0;
    } else if (level > prev) {
      next[bucket.id] = level;
      fire.push({ bucket, level });
    } else {
      next[bucket.id] = prev;
    }
  }
  return { next, fire };
}

/** «сброс чт 02.12 17:46 МСК», or the empty string without a time. */
export function resetText(resetsAt: string | null): string {
  if (resetsAt === null) return "";
  const ms = Date.parse(resetsAt);
  return Number.isFinite(ms) ? `сброс ${formatMsk(ms)} МСК` : "";
}

/** «Неделя — 2,4 % · сброс чт 02.12 17:46 МСК». */
export function bucketLine(bucket: AgyBucket): string {
  const reset = resetText(bucket.resetsAt);
  return `${bucket.label} — ${percentText(bucket.usedPercent)}${reset === "" ? "" : ` · ${reset}`}`;
}

export interface AntigravitySnapshot {
  /** agy is on this machine (the path exists). */
  installed: boolean;
  reading: AgyReading | null;
  lastError: { at: number; message: string; kind: AgyFailure } | null;
  lastAttemptAt: number | null;
  lastNotify: { at: number; ok: boolean; message: string } | null;
  telegram: boolean;
  pollMinutes: number;
}

/** `bb limit-guard status antigravity` and the block in `status` of all guards. */
export function formatAntigravityStatus(s: AntigravitySnapshot): string {
  const lines = ["Antigravity (подписка Google, лимиты Gemini, agy) — только показ и уведомления: ничего не переключает и не останавливает"];
  if (!s.installed) {
    lines.push("  agy не установлен на этой машине — нечего читать");
    return lines.join("\n");
  }
  if (s.reading === null) lines.push("  лимиты ещё не прочитаны");
  else for (const bucket of s.reading.buckets) lines.push(`  ${bucketLine(bucket)}`);
  if (s.reading !== null) lines.push(`  прочитано: ${formatMsk(s.reading.at)} МСК (agy -p "/usage")${s.reading.email === null ? "" : ` · ${s.reading.email}`}`);
  lines.push(`  опрос: раз в ${s.pollMinutes} мин и после хода треда ${ANTIGRAVITY_PROVIDER} (не чаще раза в 2 мин)`);
  lines.push(`  уведомления в Telegram: ${s.telegram ? `на ${ALERT_LEVELS.join(" % и ")} % по каждой корзине` : "выключены (настройка telegram)"}`);
  if (s.lastNotify !== null) lines.push(`  последнее уведомление: ${formatMsk(s.lastNotify.at)} МСК — ${s.lastNotify.ok ? "доставлено" : "не доставлено"}: ${s.lastNotify.message}`);
  if (s.lastError !== null && (s.reading === null || s.lastError.at > s.reading.at)) {
    lines.push(`  ошибка: ${formatMsk(s.lastError.at)} МСК — ${s.lastError.message}`);
  }
  return lines.join("\n");
}

/** Telegram note for the buckets that just crossed a level. */
export function antigravityNote(fired: Array<{ bucket: AgyBucket; level: Exclude<AlertLevel, 0> }>, reading: AgyReading): { md: string; note: string } {
  const worst = fired.reduce((a, b) => (b.level > a.level || (b.level === a.level && b.bucket.usedPercent > a.bucket.usedPercent) ? b : a));
  const reset = resetText(worst.bucket.resetsAt);
  const what =
    worst.level === 100
      ? `Antigravity: лимит Gemini «${worst.bucket.label}» исчерпан`
      : `Antigravity: лимит Gemini «${worst.bucket.label}» израсходован на ${percentText(worst.bucket.usedPercent)}`;
  const others = fired.length > 1 ? ` Ещё: ${fired.filter((f) => f !== worst).map((f) => `«${f.bucket.label}» ${percentText(f.bucket.usedPercent)}`).join(", ")}.` : "";
  const note = `${what}${reset === "" ? "" : `, ${reset}`}.${others} Сторож ничего не переключает: до сброса выбирайте в треде другого провайдера.`;
  const md = [
    "# Сторож лимитов: Antigravity",
    "",
    what + (reset === "" ? "" : ` (${reset})`) + ".",
    "",
    "| Корзина | Израсходовано | Сброс |",
    "|---|---|---|",
    ...reading.buckets.map((b) => `| ${b.label} | ${percentText(b.usedPercent)} | ${resetText(b.resetsAt).replace(/^сброс /, "") || "—"} |`),
    "",
    `Прочитано ${formatMsk(reading.at)} МСК командой \`agy -p "/usage"\`. Сторож только показывает и уведомляет.`,
  ].join("\n");
  return { md, note };
}

/**
 * Windows of the provider-usage panel («Расход провайдеров»), one per bucket. Without
 * `model` the panel names them as for Codex: «Five-hour limit» → «5h» (the russifier
 * makes it «5 ч»), «Weekly limit» → «7d».
 */
export function usageWindows(reading: AgyReading): Array<{
  kind: "five-hour" | "weekly" | "custom";
  id: string;
  label: string;
  usedPercent: number;
  resetsAt: string | null;
  model: string | null;
  cost: null;
}> {
  // Several Gemini groups: «7d · Gemini Pro» as the panel writes Claude's «7d · Fable»; its
  // «Five-hour limit · X» is not shortened by the panel, so such a window carries our own «5 ч · X».
  const several = new Set(reading.buckets.map((b) => b.group)).size > 1;
  return reading.buckets.map((b) => {
    const base = { id: b.id, usedPercent: b.usedPercent, resetsAt: b.resetsAt, cost: null };
    if (b.window === "weekly") return { ...base, kind: "weekly" as const, label: b.label, model: several ? b.group : null };
    if (b.window === "5h" && !several) return { ...base, kind: "five-hour" as const, label: b.label, model: null };
    if (b.window === "5h") return { ...base, kind: "custom" as const, label: `5 ч · ${b.group}`, model: b.group };
    return { ...base, kind: "custom" as const, label: b.label, model: several ? b.group : null };
  });
}
