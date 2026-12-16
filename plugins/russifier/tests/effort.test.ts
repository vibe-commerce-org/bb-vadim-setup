import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { DomTranslator } from "../lib/dom.ts";
import { Engine } from "../lib/engine.ts";

// The word effort is «Усилие», its levels stay in English (GLOSSARY.md
// «Не переводим», the user, 2026-12-16); task priorities with the same words stay
// Russian. Permission modes are Russian since 0.4.0. Uses the real dictionaries.
const load = (f: string) => JSON.parse(fs.readFileSync(new URL(`../dict/${f}`, import.meta.url), "utf8"));
const engine = new Engine(load("core.json"), load("builtin.json"), load("vibecom.json"), load("extra.json"));

test("effort levels have no translation, the word effort is «Усилие»", () => {
  for (const s of ["Extra High", "Max", "Ultracode", "Fast"]) {
    assert.equal(engine.translate(s), null, s);
  }
  assert.equal(engine.translate("Reasoning"), "Усилие");
  assert.equal(engine.translate("Cycle reasoning effort forward"), "Следующий уровень усилия");
  assert.equal(engine.translate("Maximum reasoning effort"), "Максимальное усилие");
});

test("permission modes are translated, full names and short labels", () => {
  const modes: Record<string, string> = {
    "Full Access": "Полный доступ",
    Full: "Полный",
    "Accept Edits": "Правки без подтверждения",
    Edits: "Правки",
    "Approve for me": "Автоподтверждение",
    Auto: "Авто",
    "Plan Mode": "Режим планирования",
    Plan: "План",
  };
  for (const [en, ru] of Object.entries(modes)) assert.equal(engine.translate(en), ru, en);
});

// Shaped like bb 0.46.1: the model menu and the composer button.
const PAGE = `<!doctype html><html><body>
<button aria-label="Provider, model and reasoning (⇧ ⌘ M)"><span title="Claude Code: Opus 5.5 · High reasoning" class="contents">
  <span class="min-w-0 truncate">Opus 5.5</span><span data-promptbox-hide-compact="">High</span></span></button>
<div class="menu-label">Reasoning</div>
<div role="radiogroup" aria-label="Reasoning">
  <button role="radio" aria-label="Low"><span title="Low">Low</span></button>
  <button role="radio" aria-label="Extra High"><span title="Extra High">Extra High</span></button>
</div>
<div data-bb-plugin="tasks"><span data-promptbox-hide-compact="">High</span><span>Medium</span></div>
</body></html>`;

test("effort levels in the menu and the composer stay English, task priorities do not", () => {
  const doc = new JSDOM(PAGE).window.document;
  new DomTranslator(doc, engine).start();
  assert.equal(doc.querySelector("[title*=reasoning] > [data-promptbox-hide-compact]")!.textContent, "High");
  assert.equal(doc.querySelector("button")!.getAttribute("aria-label"), "Провайдер, модель и усилие (⇧ ⌘ M)");
  assert.equal(doc.querySelector(".menu-label")!.textContent, "Усилие");
  assert.equal(doc.querySelector("[role=radiogroup]")!.getAttribute("aria-label"), "Reasoning");
  assert.deepEqual([...doc.querySelectorAll("[role=radio] span")].map((s) => s.textContent), ["Low", "Extra High"]);
  assert.equal(doc.querySelector("[role=radio]")!.getAttribute("aria-label"), "Low");
  assert.deepEqual([...doc.querySelectorAll("[data-bb-plugin=tasks] span")].map((s) => s.textContent), ["Высокий", "Средний"]);
});

test("the word «чат» is not used: thread, chat and conversation are all «тред»", () => {
  for (const f of ["core.json", "builtin.json", "vibecom.json", "extra.json"]) {
    for (const [en, ru] of Object.entries(load(f) as Record<string, string>)) {
      assert.doesNotMatch(ru, /(?<![а-яё])чат/i, `${f}: ${en}`);
    }
  }
  assert.equal(engine.translate("Side chat"), "Боковой тред");
  assert.equal(engine.translate("Close focused chat pane"), "Закрыть активное окно треда");
});
