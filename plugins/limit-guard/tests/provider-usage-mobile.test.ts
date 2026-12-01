import assert from "node:assert/strict";
import { test } from "node:test";
import { compactUsageLabel, compactUsageReset, providerUsageOrder } from "../lib/provider-usage-mobile.ts";

test("Provider usage compact labels: standard windows become short Russian labels", () => {
  assert.equal(compactUsageLabel("5h"), "5 ч");
  assert.equal(compactUsageLabel("Five-hour limit"), "5 ч");
  assert.equal(compactUsageLabel("7d"), "Нед.");
  assert.equal(compactUsageLabel("Weekly limit"), "Нед.");
  assert.equal(compactUsageLabel("7d · Fable"), "Fable");
  assert.equal(compactUsageLabel("1d"), "1 д");
});

test("Provider usage compact labels: Kimi month buckets stay distinct and unknown labels survive", () => {
  assert.equal(compactUsageLabel("Месяц · весь Kimi"), "Всего");
  assert.equal(compactUsageLabel("Месяц · Kimi Code"), "Код");
  assert.equal(compactUsageLabel("Custom quota"), "Custom quota");
  assert.equal(compactUsageLabel("Нед."), "Нед.");
});

test("Provider usage order: Claude, Codex, Kimi and Google Antigravity lead the list", () => {
  assert.equal(providerUsageOrder("Claude Code user@example.com"), 10);
  assert.equal(providerUsageOrder("Codex Plus"), 20);
  assert.equal(providerUsageOrder("acp-kimi-code Pro"), 30);
  assert.equal(providerUsageOrder("acp-antigravity"), 40);
  assert.equal(providerUsageOrder("google-vertex"), 100);
});

test("Provider usage compact reset: English countdown becomes Russian without losing units", () => {
  assert.equal(compactUsageReset("now"), "сейчас");
  assert.equal(compactUsageReset("45m"), "45 мин");
  assert.equal(compactUsageReset("5h"), "5 ч");
  assert.equal(compactUsageReset("2h 16m"), "2 ч 16 мин");
  assert.equal(compactUsageReset("3d"), "3 д");
  assert.equal(compactUsageReset("30d 3h"), "30 д 3 ч");
});

test("Provider usage compact reset: missing and already Russian values are untouched", () => {
  assert.equal(compactUsageReset("—"), "—");
  assert.equal(compactUsageReset("сейчас"), "сейчас");
  assert.equal(compactUsageReset("3 д 11 ч"), "3 д 11 ч");
  assert.equal(compactUsageReset("custom"), "custom");
});
