// Kimi watcher (0.5.0): real CLI answer, variable plan windows, switch, alerts,
// card/CLI/RPC and the shared Provider usage source. No real process or credential.
// 0.5.1: the account email labels card, status and Provider usage; never Telegram or logs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { kimiHeadline, kimiRows } from "../lib/card.ts";
import {
  KimiError,
  formatKimiStatus,
  kimiAlertsFor,
  kimiAccountFromUserInfo,
  kimiUsageWindows,
  parseKimiUsage,
  type KimiReading,
} from "../lib/kimi.ts";
import { GET_RESOURCE, LIST_RESOURCES } from "../server/antigravity.ts";
import { KIMI_RESOURCE_ID, parseKimiWebStart } from "../server/kimi.ts";
import { settle, T0, thread } from "./fake-bb.ts";
import { setup, standardWorld } from "./harness.ts";

function usageJson(options: { fiveH?: number | null; weekly?: number | null; monthTotal?: number | null; monthCode?: number | null } = {}): string {
  const { fiveH = 0.2374, weekly = null, monthTotal = 0.0129, monthCode = 0.0129 } = options;
  const entry = (usedRatio: number, resetAt: string) => ({ usedRatio, resetAt });
  const usages: Record<string, unknown> = {};
  if (fiveH !== null) usages.limit5h = entry(fiveH, "2026-11-29T18:05:26Z");
  if (weekly !== null) usages.limit7d = entry(weekly, "2026-12-06T00:00:00Z");
  if (monthTotal !== null) usages.monthTotal = entry(monthTotal, "2026-12-30T00:00:00Z");
  if (monthCode !== null) usages.monthCode = entry(monthCode, "2026-12-30T00:00:00Z");
  return JSON.stringify({ code: 0, msg: "success", data: { kind: "ok", quota: { usages, extraUsage: null } }, request_id: "req_test" });
}

test("parseKimiUsage: the real new-plan answer has 5h and monthly buckets, no invented week, plan Pro", () => {
  const reading = parseKimiUsage(usageJson(), T0, { planLabel: "Pro", email: null });
  assert.equal(reading.planLabel, "Pro");
  assert.equal(reading.email, null);
  assert.deepEqual(
    reading.buckets.map((b) => [b.id, b.label, b.usedPercent, b.resetsAt]),
    [
      ["kimi-5h", "5 часов", 23.7, "2026-11-29T18:05:26Z"],
      ["kimi-month-total", "Месяц · весь Kimi", 1.3, "2026-12-30T00:00:00Z"],
      ["kimi-month-code", "Месяц · Kimi Code", 1.3, "2026-12-30T00:00:00Z"],
    ],
  );
  assert.deepEqual(kimiUsageWindows(reading).map((w) => [w.kind, w.label]), [
    ["five-hour", "5 часов"],
    ["custom", "Месяц · весь Kimi"],
    ["custom", "Месяц · Kimi Code"],
  ]);
});

test("parseKimiUsage: a legacy week is included when the API returns it; malformed/auth/empty answers are errors", () => {
  const legacy = parseKimiUsage(usageJson({ weekly: 0.5 }), T0);
  assert.equal(legacy.buckets[1]?.id, "kimi-weekly");
  assert.equal(legacy.buckets[1]?.usedPercent, 50);
  assert.equal(kimiUsageWindows(legacy)[1]?.kind, "weekly");
  assert.throws(() => parseKimiUsage("not json", T0), (e: unknown) => e instanceof KimiError && e.kind === "error");
  const auth = JSON.stringify({ data: { kind: "error", message: "Authorization failed. Please /login" } });
  assert.throws(() => parseKimiUsage(auth, T0), (e: unknown) => e instanceof KimiError && e.kind === "unauthenticated");
  assert.throws(() => parseKimiUsage(usageJson({ fiveH: null, monthTotal: null, monthCode: null }), T0), /нет корзин/);
  const leak = JSON.stringify({ data: { kind: "error", message: "Bearer abc123 private@example.com" } });
  assert.throws(
    () => parseKimiUsage(leak, T0),
    (e: unknown) => e instanceof KimiError && !/abc123|private@example\.com/.test(e.message) && /<redacted>/.test(e.message),
  );
});

test("userinfo yields the plan and the account email only; ids, phone and tokens never enter the reading", () => {
  const userInfo = { userLevelName: "Pro", email: " me@example.com ", userId: "u-123", phone: { countryCode: "7", number: "9990000000" }, access_token: "secret" };
  const account = kimiAccountFromUserInfo(JSON.stringify({ data: { kind: "ok", userInfo } }));
  assert.deepEqual(account, { planLabel: "Pro", email: "me@example.com" });
  const reading = parseKimiUsage(usageJson(), T0, account);
  const serialized = JSON.stringify(reading);
  assert.match(serialized, /me@example\.com/);
  assert.doesNotMatch(serialized, /u-123|9990000000|access_token|secret|refresh_token/);
  const status = formatKimiStatus({ installed: true, enabled: true, enabledBy: null, enabledAt: null, reading, lastError: null, lastAttemptAt: T0, lastNotify: null, telegram: true, pollMinutes: 10 });
  assert.match(status, /аккаунт Kimi: me@example\.com/);
  assert.doesNotMatch(status, /u-123|access_token|secret/);
});

test("userinfo without a usable email: null email, the plan still read; broken JSON gives nothing", () => {
  const info = (userInfo: Record<string, unknown>) => kimiAccountFromUserInfo(JSON.stringify({ data: { kind: "ok", userInfo } }));
  assert.deepEqual(info({ userLevelName: "Pro" }), { planLabel: "Pro", email: null });
  assert.deepEqual(info({ userLevelName: "Pro", email: "" }), { planLabel: "Pro", email: null });
  assert.deepEqual(info({ userLevelName: "Pro", email: "not an email" }), { planLabel: "Pro", email: null });
  assert.deepEqual(info({ userLevelName: "Pro", email: 42 }), { planLabel: "Pro", email: null });
  assert.deepEqual(kimiAccountFromUserInfo("not json"), { planLabel: null, email: null });
  assert.deepEqual(kimiAccountFromUserInfo(JSON.stringify({ data: { kind: "error", message: "Authorization failed" } })), { planLabel: null, email: null });
  const reading = parseKimiUsage(usageJson(), T0, info({ userLevelName: "Pro" }));
  const status = formatKimiStatus({ installed: true, enabled: true, enabledBy: null, enabledAt: null, reading, lastError: null, lastAttemptAt: T0, lastNotify: null, telegram: true, pollMinutes: 10 });
  assert.doesNotMatch(status, /аккаунт Kimi/);
});

test("parseKimiWebStart: loopback only, never a remote or credentialed origin", () => {
  assert.equal(parseKimiWebStart({ origin: "http://127.0.0.1:45678", token: "dummy-test-token" }).origin, "http://127.0.0.1:45678");
  assert.throws(() => parseKimiWebStart({ origin: "https://api.kimi.ai/coding/v1", token: "dummy-test-token" }), /не loopback/);
  assert.throws(() => parseKimiWebStart({ origin: "http://user:pass@127.0.0.1:45678", token: "dummy-test-token" }), /не loopback/);
  assert.throws(() => parseKimiWebStart({ origin: "http://127.0.0.1:45678", token: "short" }), /некорректный/);
});

test("kimiAlertsFor: 85 and 100 once per bucket, 100 → 90 quiet, under 85 rearms", () => {
  const at = (fiveH: number): KimiReading => parseKimiUsage(usageJson({ fiveH, monthTotal: null, monthCode: null }), T0);
  let step = kimiAlertsFor(at(0.88), {});
  assert.deepEqual(step.fire.map((f) => [f.bucket.id, f.level]), [["kimi-5h", 85]]);
  step = kimiAlertsFor(at(0.91), step.next);
  assert.deepEqual(step.fire, []);
  step = kimiAlertsFor(at(1), step.next);
  assert.deepEqual(step.fire.map((f) => [f.bucket.id, f.level]), [["kimi-5h", 100]]);
  step = kimiAlertsFor(at(0.9), step.next);
  assert.deepEqual(step.fire, []);
  step = kimiAlertsFor(at(0.5), step.next);
  assert.equal(step.next["kimi-5h"], 0);
  step = kimiAlertsFor(at(0.87), step.next);
  assert.deepEqual(step.fire.map((f) => [f.bucket.id, f.level]), [["kimi-5h", 85]]);
});

function kimiStub(answers: string[]) {
  const calls: number[] = [];
  const stub = {
    calls,
    fail: null as KimiError | null,
    kimi: {
      installed: async () => true,
      runner: async () => {
        calls.push(Date.now());
        if (stub.fail !== null) throw stub.fail;
        return { stdout: answers.length > 1 ? answers.shift()! : answers[0]!, account: { planLabel: "Pro", email: "me@example.com" } };
      },
    },
  };
  return stub;
}

test("watcher: reads after acp-kimi-code at most once in 2 min and sends one 85% note", async () => {
  const stub = kimiStub([usageJson({ fiveH: 0.88, monthTotal: null, monthCode: null })]);
  const world = standardWorld();
  world.threads.set("thr_kimi0000", thread("thr_kimi0000", { providerId: "acp-kimi-code", model: "kimi-code/kimi-for-coding" }));
  const t = setup(world, { kimi: stub.kimi });
  await t.kimi.refresh(true);
  assert.equal(stub.calls.length, 1);
  assert.equal(t.kimi.snapshot().reading?.buckets[0]?.usedPercent, 88);
  assert.deepEqual(t.notes.map((n) => n.kind), ["kimi"]);
  assert.match(t.notes[0]!.note.note, /Kimi Code: лимит «5 часов» израсходован на 88 %/);
  assert.match(t.notes[0]!.note.note, /ничего не переключает/);
  assert.doesNotMatch(JSON.stringify(t.notes), /me@example\.com/, "the email never goes to Telegram");
  assert.doesNotMatch(JSON.stringify(t.host.logs), /me@example\.com/, "nor to the plugin log");
  assert.equal(t.kimi.snapshot().reading?.email, "me@example.com");

  await t.host.emit("thread.idle", { thread: { id: "thr_kimi0000", providerId: "acp-kimi-code" } });
  await settle();
  assert.equal(stub.calls.length, 1);
  t.advance(3 * 60_000);
  await t.host.emit("thread.idle", { thread: { id: "thr_aaaaaaaa", providerId: "claude-code" } });
  await settle();
  assert.equal(stub.calls.length, 1);
  await t.host.emit("thread.idle", { thread: { id: "thr_kimi0000", providerId: "acp-kimi-code" } });
  await settle();
  assert.equal(stub.calls.length, 2);
  assert.equal(t.notes.length, 1);
});

test("watcher off/on: off blocks refresh, inventory and alerts; on reads immediately without a duplicate note", async () => {
  const stub = kimiStub([usageJson({ fiveH: 0.9, monthTotal: null, monthCode: null })]);
  const t = setup(standardWorld(), { kimi: stub.kimi });
  await t.kimi.refresh(true);
  assert.equal(stub.calls.length, 1);
  assert.equal(t.notes.length, 1);
  assert.equal((await t.kimi.setEnabled(false, "test")).ok, true);
  t.advance(10 * 60_000);
  await t.kimi.refresh(true);
  assert.equal(stub.calls.length, 1);
  assert.equal(t.kimi.snapshot().enabled, false);
  assert.equal(t.kimi.snapshot().reading?.planLabel, "Pro");
  const list = (await t.host.rpc(LIST_RESOURCES, {})) as { resources: unknown[] };
  assert.deepEqual(list.resources, []);
  await t.host.emit("thread.idle", { thread: { id: "thr_kimi0000", providerId: "acp-kimi-code" } });
  await settle();
  assert.equal(stub.calls.length, 1);
  await t.kimi.setEnabled(true, "test");
  assert.equal(stub.calls.length, 2);
  assert.equal(t.kimi.snapshot().enabled, true);
  assert.equal(t.notes.length, 1);
});

test("watcher: telegram off and a later error keep the last good reading with a dated error", async () => {
  const stub = kimiStub([usageJson({ fiveH: 1, monthTotal: null, monthCode: null })]);
  const t = setup(standardWorld(), { kimi: stub.kimi, settings: { telegram: false } });
  await t.kimi.refresh(true);
  assert.equal(t.notes.length, 0);
  stub.fail = new KimiError("error", "Kimi Code web: таймаут");
  t.advance(10 * 60_000);
  await t.kimi.refresh(true);
  const s = t.kimi.snapshot();
  assert.equal(s.reading?.buckets[0]?.usedPercent, 100);
  assert.equal(s.lastError?.message, "Kimi Code web: таймаут");
  assert.match(formatKimiStatus(s), /ошибка: .* — Kimi Code web: таймаут/);
});

test("CLI: status kimi, all status, JSON, on/off; intervention verbs refused", async () => {
  const stub = kimiStub([usageJson()]);
  const t = setup(standardWorld(), { kimi: stub.kimi });
  await t.kimi.refresh(true);
  const one = await t.host.cli(["status", "kimi"]);
  assert.equal(one.exitCode, 0);
  assert.match(one.stdout!, /Kimi Code \(подписка Kimi, официальный CLI\)/);
  assert.match(one.stdout!, /5 часов — 23,7 %/);
  assert.match(one.stdout!, /тариф Pro/);
  assert.doesNotMatch(one.stdout!, /Неделя —/);
  const json = JSON.parse((await t.host.cli(["status", "kimi", "--json"])).stdout!);
  assert.equal(json.reading.buckets.length, 3);
  assert.equal(json.enabled, true);
  const all = await t.host.cli(["status"]);
  assert.match(all.stdout!, /Antigravity[\s\S]*Kimi Code \(подписка Kimi/);
  assert.equal((await t.host.cli(["off", "kimi"])).exitCode, 0);
  assert.equal(stub.calls.length, 1);
  assert.equal((await t.host.cli(["on", "kimi"])).exitCode, 0);
  assert.equal(stub.calls.length, 2);
  const resume = await t.host.cli(["resume", "kimi"]);
  assert.equal(resume.exitCode, 1);
  assert.match(resume.stderr!, /status, on и off/);
});

test("RPC card and shared Provider usage: Kimi resource, plan, windows, account email; switch removes inventory", async () => {
  const stub = kimiStub([usageJson()]);
  const t = setup(standardWorld(), { kimi: stub.kimi });
  const card = (await t.host.rpc("kimi", null)) as { installed: boolean; enabled: boolean; buckets: unknown[] };
  assert.equal(card.installed, true);
  assert.equal(card.enabled, true);
  assert.equal(card.buckets.length, 0);
  const list = (await t.host.rpc(LIST_RESOURCES, {})) as { resources: Array<{ id: string; providerId: string; scope: { kind: string; hostId?: string } }> };
  assert.deepEqual(list.resources.map((r) => [r.id, r.providerId, r.scope.kind, r.scope.hostId]), [["kimi", "acp-kimi-code", "host", "host_mac"]]);
  assert.equal(stub.calls.length, 0, "inventory never starts the CLI");
  const got = (await t.host.rpc(GET_RESOURCE, { resourceId: KIMI_RESOURCE_ID, refresh: false })) as {
    observedAt: number;
    usage: { status: string; accountEmail: string | null; planLabel: string | null; windows: Array<{ label: string; usedPercent: number; kind: string }> };
  };
  assert.equal(stub.calls.length, 1);
  assert.equal(got.usage.status, "ok");
  assert.equal(got.usage.accountEmail, "me@example.com", "bb prints it under the Provider usage title");
  assert.equal(got.usage.planLabel, "Pro");
  assert.deepEqual(got.usage.windows.map((w) => [w.label, w.usedPercent, w.kind]), [
    ["5 часов", 23.7, "five-hour"],
    ["Месяц · весь Kimi", 1.3, "custom"],
    ["Месяц · Kimi Code", 1.3, "custom"],
  ]);
  assert.equal(got.observedAt, t.now);
  assert.doesNotMatch(JSON.stringify(got), /access_token|refresh_token/);
  const filled = (await t.host.rpc("kimi", null)) as { accountEmail: string | null; planLabel: string | null };
  assert.equal(filled.accountEmail, "me@example.com");
  assert.equal(filled.planLabel, "Pro");
  const off = (await t.host.rpc("kimiSetEnabled", { enabled: false })) as { ok: boolean };
  assert.equal(off.ok, true);
  assert.deepEqual(((await t.host.rpc(LIST_RESOURCES, {})) as { resources: unknown[] }).resources, []);
  const disabled = (await t.host.rpc(GET_RESOURCE, { resourceId: KIMI_RESOURCE_ID, refresh: true })) as { usage: { status: string; message: string } };
  assert.equal(disabled.usage.status, "error");
  assert.match(disabled.usage.message, /выключен/);
  assert.equal(stub.calls.length, 1);
});

test("RPC: Kimi not configured — no resource, not_installed; Antigravity and Kimi coexist in one source", async () => {
  const missing = setup(standardWorld());
  assert.deepEqual(((await missing.host.rpc(LIST_RESOURCES, {})) as { resources: unknown[] }).resources, []);
  const got = (await missing.host.rpc(GET_RESOURCE, { resourceId: KIMI_RESOURCE_ID, refresh: true })) as { usage: { status: string } };
  assert.equal(got.usage.status, "not_installed");

  const kimi = kimiStub([usageJson()]);
  const agy = {
    installed: async () => true,
    runner: async () => ({
      email: null,
      stdout: JSON.stringify({ status: "SUCCESS", command: { name: "usage", data: { groups: [{ name: "Gemini Models", buckets: [{ id: "gemini-5h", window: "5h", remaining_fraction: 1, reset_time: "2026-11-29T18:05:26Z" }] }] } } }),
    }),
  };
  const both = setup(standardWorld(), { kimi: kimi.kimi, agy });
  const list = (await both.host.rpc(LIST_RESOURCES, {})) as { resources: Array<{ id: string }> };
  assert.deepEqual(list.resources.map((r) => r.id), ["antigravity", "kimi"]);
});

test("card words: plan thresholds, switch-off wording and stable row ids", () => {
  const base = { installed: true, enabled: true, readAt: T0, error: null, telegram: true, planLabel: "Pro", accountEmail: "me@example.com" };
  const b = (usedPercent: number) => ({ id: "kimi-5h", label: "5 часов", usedPercent, resetsAt: "2026-11-29T18:05:26Z" });
  assert.equal(kimiHeadline({ ...base, buckets: [b(23.7)] }).tone, "ok");
  assert.deepEqual(kimiHeadline({ ...base, buckets: [b(88)] }), {
    tone: "warn",
    title: "«5 часов» — 88 %",
    hint: "Сторож только показывает и уведомляет: модель или провайдера в треде выбирайте сами.",
  });
  assert.equal(kimiHeadline({ ...base, buckets: [b(100)] }).title, "Лимит «5 часов» исчерпан");
  assert.equal(kimiHeadline({ ...base, enabled: false, buckets: [b(88)] }).title, "Выключен");
  const rows = kimiRows({ ...base, buckets: [b(23.7)] });
  assert.equal(rows[0]?.id, "kimi-5h");
  assert.equal(rows[0]?.fill, 23.7);
  assert.match(rows[0]!.value, /^23,7 % · сброс 29\.11 \d\d:05$/);
});
