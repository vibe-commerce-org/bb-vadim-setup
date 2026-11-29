// Kimi Code watcher (0.5.0): real subscription quotas from the official CLI's
// loopback REST API. Show and notify only; no thread is switched or stopped.
// 0.5.1: the account email from `/oauth/userinfo` labels the reading in bb's own UI.
import { formatMsk, percentText } from "./budget.ts";

export const KIMI_PROVIDER = "acp-kimi-code";
export const KIMI_ALERT_LEVELS = [85, 100] as const;
export type KimiAlertLevel = 0 | (typeof KIMI_ALERT_LEVELS)[number];

export interface KimiBucket {
  id: string;
  window: string;
  label: string;
  usedPercent: number;
  resetsAt: string | null;
}

export interface KimiReading {
  at: number;
  planLabel: string | null;
  /** Kimi account email; shown in the card, `status kimi` and Provider usage, never sent to Telegram. */
  email: string | null;
  buckets: KimiBucket[];
}

export interface KimiAccount {
  planLabel: string | null;
  email: string | null;
}

export type KimiFailure = "not_installed" | "unauthenticated" | "error";

export class KimiError extends Error {
  readonly kind: KimiFailure;
  constructor(kind: KimiFailure, message: string) {
    super(message);
    this.kind = kind;
  }
}

const WINDOWS = [
  { key: "limit5h", id: "kimi-5h", window: "5h", label: "5 часов" },
  { key: "limit7d", id: "kimi-weekly", window: "weekly", label: "Неделя" },
  { key: "monthTotal", id: "kimi-month-total", window: "monthly", label: "Месяц · весь Kimi" },
  { key: "monthCode", id: "kimi-month-code", window: "monthly-code", label: "Месяц · Kimi Code" },
] as const;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function ratio(value: unknown): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : null;
}

const NOT_LOGGED_IN = /not logged|log ?in|sign ?in|unauthenticated|authorization failed|auth_required|invalid.*token/i;

function safeErrorText(raw: string): string {
  return raw
    .replace(/Bearer\s+\S+/gi, "Bearer <redacted>")
    .replace(/((?:access|refresh)_token["'\s:=]+)[^\s,"'}]+/gi, "$1<redacted>")
    .replace(/[^\s@]+@[^\s@]+\.[A-Za-z]{2,}/g, "<redacted>")
    .slice(0, 160);
}

/** Parse the loopback `/api/v1/oauth/usage` answer of the official Kimi Code 2.8.1. */
export function parseKimiUsage(stdout: string, at: number, account: KimiAccount = { planLabel: null, email: null }): KimiReading {
  let doc: unknown;
  try {
    doc = JSON.parse(stdout);
  } catch {
    throw new KimiError("error", "Kimi Code ответил не JSON");
  }
  const root = record(doc) ? doc : {};
  const data = record(root.data) ? root.data : root;
  if (data.kind !== "ok") {
    const raw = typeof data.message === "string" ? data.message : typeof root.msg === "string" ? root.msg : "квота не прочитана";
    throw new KimiError(NOT_LOGGED_IN.test(raw) ? "unauthenticated" : "error", `Kimi Code: ${safeErrorText(raw)}`);
  }
  const quota = record(data.quota) ? data.quota : {};
  const usages = record(quota.usages) ? quota.usages : {};
  const buckets: KimiBucket[] = [];
  for (const definition of WINDOWS) {
    const entry = usages[definition.key];
    if (!record(entry)) continue;
    const usedRatio = ratio(entry.usedRatio);
    if (usedRatio === null) continue;
    const reset = typeof entry.resetAt === "string" && Number.isFinite(Date.parse(entry.resetAt)) ? entry.resetAt : null;
    buckets.push({
      id: definition.id,
      window: definition.window,
      label: definition.label,
      usedPercent: Math.round(usedRatio * 1000) / 10,
      resetsAt: reset,
    });
  }
  if (buckets.length === 0) throw new KimiError("error", "Kimi Code: в ответе /oauth/usage нет корзин лимитов (формат сменился?)");
  return { at, planLabel: account.planLabel, email: account.email, buckets };
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

/** Only the plan name and the account email are taken from `/oauth/userinfo`; ids, phone and tokens are ignored. */
export function kimiAccountFromUserInfo(stdout: string): KimiAccount {
  try {
    const doc: unknown = JSON.parse(stdout);
    const root = record(doc) ? doc : {};
    const data = record(root.data) ? root.data : root;
    if (data.kind !== "ok" || !record(data.userInfo)) return { planLabel: null, email: null };
    const plan = data.userInfo.userLevelName;
    const email = typeof data.userInfo.email === "string" ? data.userInfo.email.trim() : "";
    return {
      planLabel: typeof plan === "string" && plan.trim() !== "" ? plan.trim().slice(0, 80) : null,
      email: EMAIL.test(email) ? email : null,
    };
  } catch {
    return { planLabel: null, email: null };
  }
}

export function kimiLevelOf(usedPercent: number): KimiAlertLevel {
  if (usedPercent >= 100) return 100;
  if (usedPercent >= 85) return 85;
  return 0;
}

export type KimiAlerted = Record<string, KimiAlertLevel>;

export function kimiAlertsFor(reading: KimiReading, alerted: KimiAlerted): { next: KimiAlerted; fire: Array<{ bucket: KimiBucket; level: Exclude<KimiAlertLevel, 0> }> } {
  const next: KimiAlerted = {};
  const fire: Array<{ bucket: KimiBucket; level: Exclude<KimiAlertLevel, 0> }> = [];
  for (const bucket of reading.buckets) {
    const level = kimiLevelOf(bucket.usedPercent);
    const prev = alerted[bucket.id] ?? 0;
    if (level === 0) next[bucket.id] = 0;
    else if (level > prev) {
      next[bucket.id] = level;
      fire.push({ bucket, level });
    } else next[bucket.id] = prev;
  }
  return { next, fire };
}

export function kimiResetText(resetsAt: string | null): string {
  if (resetsAt === null) return "";
  const ms = Date.parse(resetsAt);
  return Number.isFinite(ms) ? `сброс ${formatMsk(ms)} МСК` : "";
}

export function kimiBucketLine(bucket: KimiBucket): string {
  const reset = kimiResetText(bucket.resetsAt);
  return `${bucket.label} — ${percentText(bucket.usedPercent)}${reset === "" ? "" : ` · ${reset}`}`;
}

export interface KimiSnapshot {
  installed: boolean;
  enabled: boolean;
  enabledBy: string | null;
  enabledAt: number | null;
  reading: KimiReading | null;
  lastError: { at: number; message: string; kind: KimiFailure } | null;
  lastAttemptAt: number | null;
  lastNotify: { at: number; ok: boolean; message: string } | null;
  telegram: boolean;
  pollMinutes: number;
}

export function formatKimiStatus(s: KimiSnapshot): string {
  const lines = [`Kimi Code (подписка Kimi, официальный CLI) — только показ и уведомления · ${s.enabled ? "ВКЛЮЧЁН" : "ВЫКЛЮЧЕН"}`];
  if (!s.installed) lines.push("  Kimi Code не настроен на этой машине (нет ~/.kimi-code/config.toml)");
  if (!s.enabled) lines.push("  опрос и Telegram остановлены; последнее чтение сохранено. Включить: bb limit-guard on kimi");
  if (s.reading === null) lines.push("  лимиты ещё не прочитаны");
  else {
    for (const bucket of s.reading.buckets) lines.push(`  ${kimiBucketLine(bucket)}`);
    lines.push(`  прочитано: ${formatMsk(s.reading.at)} МСК (/api/v1/oauth/usage)${s.reading.planLabel === null ? "" : ` · тариф ${s.reading.planLabel}`}`);
    if (s.reading.email) lines.push(`  аккаунт Kimi: ${s.reading.email}`);
  }
  if (s.enabledBy !== null && s.enabledAt !== null) lines.push(`  ${s.enabled ? "включил" : "выключил"}: ${s.enabledBy}, ${formatMsk(s.enabledAt)} МСК`);
  lines.push(`  опрос: раз в ${s.pollMinutes} мин и после хода треда ${KIMI_PROVIDER} (не чаще раза в 2 мин)`);
  lines.push(`  уведомления в Telegram: ${s.telegram ? `на ${KIMI_ALERT_LEVELS.join(" % и ")} % по каждой корзине` : "выключены (настройка telegram)"}`);
  if (s.lastNotify !== null) lines.push(`  последнее уведомление: ${formatMsk(s.lastNotify.at)} МСК — ${s.lastNotify.ok ? "доставлено" : "не доставлено"}: ${s.lastNotify.message}`);
  if (s.lastError !== null && (s.reading === null || s.lastError.at > s.reading.at)) lines.push(`  ошибка: ${formatMsk(s.lastError.at)} МСК — ${s.lastError.message}`);
  return lines.join("\n");
}

export function kimiNote(fired: Array<{ bucket: KimiBucket; level: Exclude<KimiAlertLevel, 0> }>, reading: KimiReading): { md: string; note: string } {
  const worst = fired.reduce((a, b) => (b.level > a.level || (b.level === a.level && b.bucket.usedPercent > a.bucket.usedPercent) ? b : a));
  const reset = kimiResetText(worst.bucket.resetsAt);
  const what = worst.level === 100 ? `Kimi Code: лимит «${worst.bucket.label}» исчерпан` : `Kimi Code: лимит «${worst.bucket.label}» израсходован на ${percentText(worst.bucket.usedPercent)}`;
  const others = fired.length > 1 ? ` Ещё: ${fired.filter((f) => f !== worst).map((f) => `«${f.bucket.label}» ${percentText(f.bucket.usedPercent)}`).join(", ")}.` : "";
  const note = `${what}${reset === "" ? "" : `, ${reset}`}.${others} Сторож ничего не переключает: до сброса выбирайте в треде другого провайдера.`;
  const md = [
    "# Сторож лимитов: Kimi Code",
    "",
    what + (reset === "" ? "" : ` (${reset})`) + ".",
    "",
    "| Корзина | Израсходовано | Сброс |",
    "|---|---|---|",
    ...reading.buckets.map((b) => `| ${b.label} | ${percentText(b.usedPercent)} | ${kimiResetText(b.resetsAt).replace(/^сброс /, "") || "—"} |`),
    "",
    `Прочитано ${formatMsk(reading.at)} МСК официальным Kimi Code CLI.${reading.planLabel === null ? "" : ` Тариф: ${reading.planLabel}.`} Сторож только показывает и уведомляет.`,
  ].join("\n");
  return { md, note };
}

export function kimiUsageWindows(reading: KimiReading): Array<{
  kind: "five-hour" | "weekly" | "custom";
  id: string;
  label: string;
  usedPercent: number;
  resetsAt: string | null;
  model: null;
  cost: null;
}> {
  return reading.buckets.map((b) => ({
    kind: b.window === "5h" ? "five-hour" : b.window === "weekly" ? "weekly" : "custom",
    id: b.id,
    label: b.label,
    usedPercent: b.usedPercent,
    resetsAt: b.resetsAt,
    model: null,
    cost: null,
  }));
}
