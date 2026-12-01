import assert from "node:assert/strict";
import { test } from "node:test";
import {
  antigravitySummary,
  budgetSummary,
  guardOverview,
  guardSummary,
  kimiSummary,
  type AntigravityCardStatus,
  type BudgetCardStatus,
  type CardStatus,
  type KimiCardStatus,
} from "../lib/card.ts";

function guard(over: Partial<CardStatus> = {}): CardStatus {
  return {
    provider: "claude", name: "Claude Code", title: "Claude", target: "Sonnet xhigh", targetShort: "Sonnet",
    enabled: true, stage: 0, realStage: 0, percent: 40, resetsAt: null, checkedAt: 1, consent: false,
    onSonnet: 0, saved: 0, stopped: 0, restoring: false, testActive: false, error: null,
    thresholds: { sonnet: 85, stop: 93 }, ...over,
  };
}

function budget(over: Partial<BudgetCardStatus> = {}): BudgetCardStatus {
  return {
    key: "gemini", title: "Gemini · Vertex", word: "Gemini", turns: "ходы Gemini", currency: "USD",
    enabled: true, stage: 0, realStage: 0, consent: false, limit: 50, warnPercent: 80, spent: 9.07,
    today: 0, percent: 18.14, byModel: [], resetsAt: "2026-11-30T00:00:00Z", lastScanAt: 1,
    stopped: 0, testActive: false, error: null, facts: [], ...over,
  };
}

function antigravity(over: Partial<AntigravityCardStatus> = {}): AntigravityCardStatus {
  return { installed: true, buckets: [{ id: "week", label: "Неделя", usedPercent: 2, resetsAt: null }], readAt: 1, error: null, telegram: true, ...over };
}

function kimi(over: Partial<KimiCardStatus> = {}): KimiCardStatus {
  return {
    installed: true, enabled: true,
    buckets: [
      { id: "5h", label: "5 часов", usedPercent: 100, resetsAt: null },
      { id: "month", label: "Месяц", usedPercent: 5.5, resetsAt: null },
    ],
    readAt: 1, error: null, telegram: true, planLabel: "Pro", accountEmail: "me@example.com", ...over,
  };
}

test("guardSummary: off, normal, economy and stop say the current rule without opening details", () => {
  assert.equal(guardSummary(guard()).state, "Сигнал 85 % · стоп 93 %");
  assert.equal(guardSummary(guard({ stage: 1, realStage: 1, percent: 91 })).state, "Sonnet xhigh · стоп 93 %");
  assert.equal(guardSummary(guard({ stage: 2, realStage: 2, percent: 94 })).state, "СТОП · ждёт вашего «да»");
  assert.equal(guardSummary(guard({ stage: 2, realStage: 2, consent: true })).state, "Согласие дано · до сброса");
  assert.equal(guardSummary(guard({ enabled: false, stage: 0 })).state, "Выключен · расход только читается");
  assert.match(guardSummary(guard({ testActive: true })).state, /^Тест · /);
});

test("budgetSummary: current rule, remaining money at warning, unread spend and stop", () => {
  const normal = budgetSummary(budget());
  assert.equal(normal.state, "Сигнал 80 % · стоп 100 %");
  assert.equal(normal.percentLabel, "18,14 %");
  assert.equal(budgetSummary(budget({ stage: 1, realStage: 1, spent: 45, percent: 90 })).state, "Осталось $5,00 · стоп 100 %");
  assert.equal(budgetSummary(budget({ stage: 2, realStage: 2, spent: 50, percent: 100 })).state, "СТОП · ждёт вашего «да»");
  assert.equal(budgetSummary(budget({ spent: null, percent: null })).state, "Расход не прочитан");
  assert.equal(budgetSummary(budget({ enabled: false })).state, "Выключен · расход только читается");
});

test("subscription summaries: fullest bucket wins; Kimi 100% is red but remains show-only", () => {
  const agy = antigravitySummary(antigravity({ buckets: [
    { id: "week", label: "Неделя", usedPercent: 2, resetsAt: null },
    { id: "5h", label: "5 часов", usedPercent: 88, resetsAt: null },
  ] }));
  assert.equal(agy.percent, 88);
  assert.equal(agy.tone, "warn");
  assert.equal(agy.state, "Только показ · Telegram 85/100 %");
  const km = kimiSummary(kimi());
  assert.equal(km.percent, 100);
  assert.equal(km.tone, "stop");
  assert.equal(km.state, "Только показ · Telegram 85/100 %");
  assert.equal(km.name, "Kimi Code · Pro");
  assert.equal(kimiSummary(kimi({ enabled: false })).state, "Выключен · расход только читается");
});

test("guardOverview: total includes subscriptions, stops count only actual intervention", () => {
  const overview = guardOverview(
    [guard({ enabled: false }), guard({ provider: "codex", name: "Codex", stage: 2, realStage: 2, percent: 96 })],
    [budget({ stage: 0 }), budget({ key: "cloudru", enabled: false })],
    antigravity(),
    kimi(),
  );
  assert.deepEqual(overview, { total: 6, enabled: 3, disabled: 2, stopped: 1 });
});

test("summary meters clamp fill and preserve threshold ticks", () => {
  const g = guardSummary(guard({ percent: 140, thresholds: { sonnet: 85, stop: 120 } }));
  assert.equal(g.fill, 100);
  assert.deepEqual(g.ticks, [85, 100]);
  assert.equal(antigravitySummary(antigravity({ buckets: [] })).percentLabel, "—");
  assert.deepEqual(kimiSummary(kimi()).ticks, [85]);
});
