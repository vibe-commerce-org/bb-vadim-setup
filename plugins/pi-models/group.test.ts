import assert from "node:assert/strict";
import { test } from "node:test";
import { bareName, compare, formatRub, groupByFamily, priceOf, profileOf, requestCost, requestShapes } from "./order.ts";

test("the profile keeps the family, the version with its class and the special flags", () => {
  assert.deepEqual(profileOf("DeepSeek V4.1 Flash · Cloud.ru"), { family: "DeepSeek", size: "v4.1", vision: false, ocr: false, code: true });
  assert.deepEqual(profileOf("DeepSeek V4 Pro · Cloud.ru"), { family: "DeepSeek", size: "v4", vision: false, ocr: false, code: true });
  assert.deepEqual(profileOf("GLM-5V-Turbo · Cloud.ru"), { family: "GLM", size: "5-turbo", vision: true, ocr: false, code: true });
  assert.deepEqual(profileOf("GLM-4.6V · Cloud.ru"), { family: "GLM", size: "4.6", vision: true, ocr: false, code: true });
  assert.equal(profileOf("DeepSeek OCR-2 · Cloud.ru (сканы)").ocr, true);
  assert.equal(profileOf("Qwen 4 35B-A3B · NeuralDeep").size, "4");
  assert.equal(bareName("Qwen3.6 35B noreason · NeuralDeep Free (демо-ключ)"), "Qwen3.6 35B noreason");
});

test("grouping by model puts flagships of a family first and families in a fixed order", () => {
  const models = [
    { name: "DeepSeek V4.1 Flash · Cloud.ru", rank: 3 },
    { name: "DeepSeek V4 Pro · Cloud.ru", rank: 0 },
    { name: "GLM-5.3-Flash · Cloud.ru", rank: 4 },
    { name: "GLM-5.4 · NeuralDeep", rank: 1 },
    { name: "Qwen 4 35B-A3B · NeuralDeep", rank: 2 },
  ];
  assert.deepEqual(groupByFamily(models), [
    { id: "DeepSeek", name: "DeepSeek", sizes: [{ id: "v4", name: "v4" }, { id: "v4.1", name: "v4.1" }] },
    { id: "GLM", name: "GLM", sizes: [{ id: "5.3-flash", name: "5.3-flash" }, { id: "5.4", name: "5.4" }] },
    { id: "Qwen", name: "Qwen", sizes: [{ id: "4", name: "4" }] },
  ]);
});

test("the request cost compares prices of different providers in rubles", () => {
  const [short, long] = requestShapes;
  assert.equal(requestCost(null, null, short), null);
  const cheap = requestCost(26.71, 89, short);
  const dear = requestCost(183, 732, short);
  assert.ok(cheap! < dear!);
  assert.ok(requestCost(64.94, 194.81, long)! > requestCost(64.94, 194.81, short)!);
  assert.equal(formatRub(null), "—");
  assert.equal(formatRub(0.2686), "0,27 ₽");
});

test("the comparison picks the cheapest and the fastest of the available rows", () => {
  const row = (id: string, input: number | null, lastMs: number | null): Parameters<typeof compare>[0][number] => ({
    id, name: id, group: "cloudru", groupEnabled: true, available: true, enabled: true,
    input, output: input === null ? null : input * 3, context: null, lastMs, lastOutcome: "ok", lastAt: 0,
  });
  const result = compare([row("cheap-slow", 26.71, 9_000), row("dear-fast", 183, 1_200), row("unknown", null, null)], requestShapes[0]);
  assert.equal(result.cheapest, "cheap-slow");
  assert.equal(result.fastest, "dear-fast");
  assert.equal(result.rows[2].cost, null);
});

test("dollar providers are converted to rubles and providers without prices stay without them", () => {
  assert.deepEqual(priceOf({ provider: "cloudru", cost: { input: 64.94, output: 194.81 } }), { input: 64.94, output: 194.81 });
  const polza = priceOf({ provider: "polza", cost: { input: 0.36, output: 0.72 } });
  assert.ok(polza!.input > 25 && polza!.input < 35);
  assert.equal(priceOf({ provider: "polza", cost: { input: 0, output: 0 } })?.input, 0);
  assert.equal(priceOf({ provider: "polza" }), null);
});
