// The Antigravity watcher (0.4.0): the Gemini subscription buckets from `agy -p "/usage"`
// (the Claude and GPT group is dropped — the author uses only Gemini there, 25.11)
// — parsing the real answer of agy 1.5.17, the 85 / 100 % notes once per bucket,
// the timer gap, `bb limit-guard status antigravity`, the card words and the
// «Provider usage» source (listResources / getResource validated by our contract).
import assert from "node:assert/strict";
import { test } from "node:test";
import { AgyError, alertsFor, emailFromLog, formatAntigravityStatus, parseAgyUsage, usageWindows, type AgyReading } from "../lib/antigravity.ts";
import { antigravityHeadline, antigravityRows } from "../lib/card.ts";
import { GET_RESOURCE, LIST_RESOURCES } from "../server/antigravity.ts";
import { settle, T0, thread } from "./fake-bb.ts";
import { setup, standardWorld } from "./harness.ts";

/** The answer of agy 1.5.17 under the author's account, 25.11.2026 (texts shortened). */
function usageJson(gemini: { weekly: number; fiveH: number } = { weekly: 0.9763943552970886, fiveH: 0.9655773043632507 }, status = "SUCCESS"): string {
  return JSON.stringify({
    conversation_id: "",
    status,
    response: "Gemini Models\tWeekly Limit Remaining\t98%\t2026-12-02T14:46:51Z\n",
    duration_seconds: 0,
    num_turns: 0,
    usage: { input_tokens: 0, output_tokens: 0, thinking_tokens: 0, cache_read_tokens: 0, total_tokens: 0 },
    command: {
      name: "usage",
      data: {
        description: "Within each group, models share a weekly limit and a 5-hour limit.",
        groups: [
          {
            name: "Gemini Models",
            description: "Models within this group: Gemini 4 Hydrogen, Gemini 3.8 Flash",
            buckets: [
              { id: "gemini-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: gemini.weekly, reset_time: "2026-12-02T14:46:51Z" },
              { id: "gemini-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: gemini.fiveH, reset_time: "2026-11-25T19:46:51Z" },
            ],
          },
          {
            name: "Claude and GPT models",
            buckets: [
              { id: "3p-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 1, reset_time: "2026-12-02T15:05:00Z" },
              { id: "3p-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 1, reset_time: "2026-11-25T20:05:00Z" },
            ],
          },
        ],
      },
    },
  });
}

test("parseAgyUsage: the two Gemini buckets of the real answer, Claude and GPT dropped, used share from the remaining fraction", () => {
  const r = parseAgyUsage(usageJson(), T0, "user@example.com");
  assert.equal(r.at, T0);
  assert.equal(r.email, "user@example.com");
  assert.deepEqual(
    r.buckets.map((b) => [b.id, b.label, b.usedPercent, b.resetsAt]),
    [
      ["gemini-weekly", "Неделя", 2.4, "2026-12-02T14:46:51Z"],
      ["gemini-5h", "5 часов", 3.4, "2026-11-25T19:46:51Z"],
    ],
  );
});

test("several Gemini groups (a higher plan): the group goes into labels, the panel gets «7d · group» and «5 ч · group»", () => {
  const doc = JSON.parse(usageJson());
  doc.command.data.groups.push({
    name: "Gemini Pro Models",
    buckets: [
      { id: "pro-weekly", window: "weekly", remaining_fraction: 0.9, reset_time: "2026-12-02T14:46:51Z" },
      { id: "pro-5h", window: "5h", remaining_fraction: 0.5, reset_time: "2026-11-25T19:46:51Z" },
    ],
  });
  const r = parseAgyUsage(JSON.stringify(doc), T0);
  assert.deepEqual(r.buckets.map((b) => b.label), ["Gemini · Неделя", "Gemini · 5 часов", "Gemini Pro · Неделя", "Gemini Pro · 5 часов"]);
  assert.deepEqual(usageWindows(r).map((w) => [w.kind, w.label, w.model]), [
    ["weekly", "Gemini · Неделя", "Gemini"],
    ["custom", "5 ч · Gemini", "Gemini"],
    ["weekly", "Gemini Pro · Неделя", "Gemini Pro"],
    ["custom", "5 ч · Gemini Pro", "Gemini Pro"],
  ]);
});

test("emailFromLog: the account agy signed in with, from its log of the run", () => {
  const log = "I1125 18:43:01.1 1 browser.go:167] consumerOAuth: authenticated successfully as user.name@example.com\nI1125 next line";
  assert.equal(emailFromLog(log), "user.name@example.com");
  assert.equal(emailFromLog("You are not logged into Antigravity."), null);
});

test("parseAgyUsage: not JSON, not SUCCESS, no buckets — an AgyError with the reason", () => {
  assert.throws(() => parseAgyUsage("Fetching…", T0), (e: unknown) => e instanceof AgyError && e.kind === "error");
  const notLogged = JSON.stringify({ status: "ERROR", response: "You are not logged into Antigravity." });
  assert.throws(() => parseAgyUsage(notLogged, T0), (e: unknown) => e instanceof AgyError && e.kind === "unauthenticated");
  const empty = JSON.stringify({ status: "SUCCESS", command: { name: "usage", data: { groups: [] } } });
  assert.throws(() => parseAgyUsage(empty, T0), (e: unknown) => e instanceof AgyError && /нет корзин лимитов Gemini/.test(e.message));
});

test("alertsFor: 85 and 100 once per bucket, a dip from 100 to 90 is quiet, under 85 forgets", () => {
  const at = (weekly: number, fiveH: number): AgyReading => parseAgyUsage(usageJson({ weekly, fiveH }), T0);
  let step = alertsFor(at(0.5, 0.12), {});
  assert.deepEqual(step.fire.map((f) => [f.bucket.id, f.level]), [["gemini-5h", 85]]);
  step = alertsFor(at(0.5, 0.1), step.next);
  assert.deepEqual(step.fire, [], "still 85–99 % — no second note");
  step = alertsFor(at(0.5, 0), step.next);
  assert.deepEqual(step.fire.map((f) => [f.bucket.id, f.level]), [["gemini-5h", 100]]);
  step = alertsFor(at(0.5, 0.1), step.next);
  assert.deepEqual(step.fire, [], "100 → 90 % is a rolling window refilling, not a new window");
  step = alertsFor(at(0.5, 0.9), step.next);
  assert.equal(step.next["gemini-5h"], 0, "under 85 % — the window was reset");
  step = alertsFor(at(0.5, 0.1), step.next);
  assert.deepEqual(step.fire.map((f) => [f.bucket.id, f.level]), [["gemini-5h", 85]]);
});

test("usageWindows: one Gemini group — kinds without model, so the panel writes «7d» and «5h» (→ «5 ч») as for Codex", () => {
  const w = usageWindows(parseAgyUsage(usageJson(), T0));
  assert.deepEqual(w.map((x) => [x.kind, x.label, x.model]), [
    ["weekly", "Неделя", null],
    ["five-hour", "5 часов", null],
  ]);
});

function agyStub(answers: string[]) {
  const calls: number[] = [];
  const stub = {
    calls,
    /** Set to make the next runs fail with this error. */
    fail: null as AgyError | null,
    agy: {
      installed: async () => true,
      runner: async () => {
        calls.push(Date.now());
        if (stub.fail !== null) throw stub.fail;
        return { stdout: answers.length > 1 ? answers.shift()! : answers[0]!, email: "user@example.com" };
      },
    },
  };
  return stub;
}

test("watcher: reads on the timer, after a turn of acp-antigravity at most once in 2 min, notes 85 % once", async () => {
  const stub = agyStub([usageJson({ weekly: 0.5, fiveH: 0.12 })]);
  const world = standardWorld();
  world.threads.set("thr_agy00000", thread("thr_agy00000", { providerId: "acp-antigravity", model: "gemini-4-hydrogen" }));
  const t = setup(world, { agy: stub.agy });
  await t.antigravity.refresh(true);
  assert.equal(stub.calls.length, 1);
  assert.deepEqual(t.antigravity.snapshot().reading?.buckets.map((b) => b.usedPercent), [50, 88]);
  assert.deepEqual(t.notes.map((n) => n.kind), ["antigravity"]);
  assert.match(t.notes[0]!.note.note, /лимит Gemini «5 часов» израсходован на 88 %/);
  assert.match(t.notes[0]!.note.note, /ничего не переключает/);

  // A turn of an Antigravity thread right after the reading — within 2 minutes, no second agy run.
  await t.host.emit("thread.idle", { thread: { id: "thr_agy00000", providerId: "acp-antigravity" } });
  await settle();
  assert.equal(stub.calls.length, 1);
  // Other providers never trigger a reading.
  t.advance(3 * 60_000);
  await t.host.emit("thread.idle", { thread: { id: "thr_aaaaaaaa", providerId: "claude-code" } });
  await settle();
  assert.equal(stub.calls.length, 1);
  await t.host.emit("thread.idle", { thread: { id: "thr_agy00000", providerId: "acp-antigravity" } });
  await settle();
  assert.equal(stub.calls.length, 2);
  assert.equal(t.notes.length, 1, "85 % again — no second note");
});

test("watcher: telegram off — the crossing is logged, no note; an error keeps the last reading", async () => {
  const stub = agyStub([usageJson({ weekly: 0.5, fiveH: 0 })]);
  const t = setup(standardWorld(), { agy: stub.agy, settings: { telegram: false } });
  await t.antigravity.refresh(true);
  assert.equal(t.notes.length, 0);
  assert.equal(t.antigravity.snapshot().telegram, false);
  stub.fail = new AgyError("error", "agy: таймаут");
  t.advance(10 * 60_000);
  await t.antigravity.refresh(true);
  const s = t.antigravity.snapshot();
  assert.equal(s.reading?.buckets[1]?.usedPercent, 100);
  assert.equal(s.lastError?.message, "agy: таймаут");
  assert.match(formatAntigravityStatus(s), /ошибка: .* — agy: таймаут/);
});

test("CLI: status antigravity, the block in status of all guards, other verbs refused", async () => {
  const stub = agyStub([usageJson()]);
  const t = setup(standardWorld(), { agy: stub.agy });
  await t.antigravity.refresh(true);
  const one = await t.host.cli(["status", "antigravity"]);
  assert.equal(one.exitCode, 0);
  assert.match(one.stdout!, /Antigravity \(подписка Google, лимиты Gemini, agy\)/);
  assert.match(one.stdout!, /Неделя — 2,4 % · сброс ср 02\.12 17:46 МСК/);
  assert.match(one.stdout!, /· user@example\.com/);
  assert.doesNotMatch(one.stdout!, /Claude и GPT/);
  const json = JSON.parse((await t.host.cli(["status", "antigravity", "--json"])).stdout!);
  assert.equal(json.reading.buckets.length, 2);
  const all = await t.host.cli(["status"]);
  assert.match(all.stdout!, /Claude Code[\s\S]*Antigravity \(подписка Google/);
  const off = await t.host.cli(["off", "antigravity"]);
  assert.equal(off.exitCode, 1);
  assert.match(off.stderr!, /только status/);
});

test("RPC: the card block and the «Provider usage» source (host scope, windows, discoverable)", async () => {
  const stub = agyStub([usageJson()]);
  const t = setup(standardWorld(), { agy: stub.agy });
  const card = (await t.host.rpc("antigravity", null)) as { installed: boolean; buckets: unknown[]; readAt: number | null };
  assert.equal(card.installed, true);
  assert.equal(card.buckets.length, 0, "nothing read yet");
  const list = (await t.host.rpc(LIST_RESOURCES, {})) as { resources: Array<{ id: string; providerId: string; scope: { kind: string; hostId?: string } }> };
  assert.deepEqual(list.resources.map((r) => [r.id, r.providerId, r.scope.kind, r.scope.hostId]), [["antigravity", "acp-antigravity", "host", "host_mac"]]);
  assert.equal(stub.calls.length, 0, "the inventory never runs agy");
  const got = (await t.host.rpc(GET_RESOURCE, { resourceId: "antigravity", refresh: false })) as {
    observedAt: number;
    usage: { status: string; accountEmail: string; planLabel: string | null; windows: Array<{ label: string; usedPercent: number; kind: string; model: string | null }> };
  };
  assert.equal(stub.calls.length, 1, "no reading yet — the first fetch reads");
  assert.equal(got.usage.status, "ok");
  assert.equal(got.usage.accountEmail, "user@example.com", "the heading is the account, as for Codex and Claude");
  assert.equal(got.usage.planLabel, null, "agy does not tell the plan — no badge");
  assert.deepEqual(got.usage.windows.map((w) => [w.label, w.usedPercent, w.kind, w.model]), [
    ["Неделя", 2.4, "weekly", null],
    ["5 часов", 3.4, "five-hour", null],
  ]);
  assert.equal(got.observedAt, t.now);
  assert.ok(t.host.rpcOptions.some((o) => o?.experimental_discoverable === true), "the source is discoverable");
});

test("RPC: no agy on the machine — no resource, not_installed, the card block hidden", async () => {
  const t = setup(standardWorld());
  const list = (await t.host.rpc(LIST_RESOURCES, {})) as { resources: unknown[] };
  assert.deepEqual(list.resources, []);
  const got = (await t.host.rpc(GET_RESOURCE, { resourceId: "antigravity", refresh: true })) as { usage: { status: string } };
  assert.equal(got.usage.status, "not_installed");
  assert.equal(((await t.host.rpc("antigravity", null)) as { installed: boolean }).installed, false);
});

test("card words: tone from the fullest bucket, one row per bucket", () => {
  const base = { installed: true, readAt: T0, error: null, telegram: true };
  const b = (usedPercent: number) => ({ id: "gemini-5h", label: "5 часов", usedPercent, resetsAt: "2026-11-25T19:46:51Z" });
  assert.equal(antigravityHeadline({ ...base, buckets: [b(3.4)] }).tone, "ok");
  assert.deepEqual(antigravityHeadline({ ...base, buckets: [b(88)] }), {
    tone: "warn",
    title: "«5 часов» — 88 %",
    hint: "Сторож только показывает и уведомляет: модель или провайдера в треде выбирайте сами.",
  });
  assert.equal(antigravityHeadline({ ...base, buckets: [b(100)] }).title, "Лимит «5 часов» исчерпан");
  assert.equal(antigravityHeadline({ ...base, installed: false, buckets: [] }).tone, "off");
  const rows = antigravityRows({ ...base, buckets: [b(3.4)] });
  assert.equal(rows.length, 1);
  assert.match(rows[0]!.value, /^3,4 % · сброс 25\.11 \d\d:46$/);
  assert.equal(rows[0]!.fill, 3.4);
});
