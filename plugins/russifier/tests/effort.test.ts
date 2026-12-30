import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { DomTranslator } from "../lib/dom.ts";
import { EFFORT_PHRASES } from "../lib/effort.ts";
import { Engine } from "../lib/engine.ts";

// Effort is «Усилие размышлений» with Russian descriptions, the names of its
// levels stay in English (GLOSSARY.md, the user, 2026-12-30); task priorities with
// the same words stay Russian. Permission modes are Russian since 0.4.0. Uses
// the real dictionaries.
const load = (f: string) => JSON.parse(fs.readFileSync(new URL(`../dict/${f}`, import.meta.url), "utf8"));
const engine = new Engine(load("core.json"), load("builtin.json"), load("vibecom.json"), EFFORT_PHRASES, load("extra.json"));

test("the word effort is «Усилие размышлений», level names have no translation", () => {
  for (const s of ["Extra High", "Max", "Ultra", "Ultracode", "Fast"]) {
    assert.equal(engine.translate(s), null, s);
  }
  assert.equal(engine.translate("Reasoning"), "Усилие размышлений");
  assert.equal(engine.translate("Reasoning effort"), "Усилие размышлений");
  assert.equal(engine.translate("Cycle reasoning effort forward"), "Следующий уровень усилия размышлений");
  assert.equal(engine.translate("Maximum reasoning effort"), "Максимальное усилие размышлений");
});

test("the composer tooltip is Russian around the level name, with and without Fast mode", () => {
  assert.equal(engine.translate("Claude Code: Opus 5.6 · Extra High reasoning"), "Claude Code: Opus 5.6 · усилие размышлений: Extra High");
  assert.equal(engine.translate("Codex: GPT-6.3-Astra · Max reasoning (Fast mode)"), "Codex: GPT-6.3-Astra · усилие размышлений: Max (режим Fast)");
  assert.equal(engine.translate("Claude Code: Opus 5.6 · Ultracode reasoning"), "Claude Code: Opus 5.6 · усилие размышлений: Ultracode");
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

// Shaped like bb 0.52.1: the composer button, the model menu row, the slider's
// button and the list of levels with descriptions.
const LEVELS: [string, string, string][] = [
  ["Low", "Fast responses with lighter reasoning", "Быстрые ответы, меньше размышлений"],
  ["Medium", "Balances speed and reasoning depth for everyday tasks", "Баланс скорости и глубины размышлений для повседневных задач"],
  ["High", "Greater reasoning depth for complex problems", "Более глубокие размышления для сложных задач"],
  ["Extra High", "Extra high reasoning depth for complex problems", "Очень глубокие размышления для сложных задач"],
  ["Max", "Maximum reasoning depth for the hardest problems", "Максимальная глубина размышлений для самых трудных задач"],
  ["Ultra", "Maximum reasoning with automatic task delegation", "Максимум размышлений и автоматическая передача задач субагентам"],
];
const PAGE = `<!doctype html><html><body>
<button id="chip" aria-label="Provider, model and reasoning (⇧ ⌘ M)"><span title="Claude Code: Opus 5.6 · High reasoning" class="contents">
  <span class="min-w-0 truncate">Opus 5.6</span><span data-promptbox-hide-compact="">High</span></span></button>
<button id="row" aria-label="Reasoning Extra High">Reasoning<span class="ml-auto truncate">Extra High</span></button>
<button id="mode" title="Persistent" aria-pressed="false" aria-description="Keep working on long-running tasks"><span class="sr-only">Persistent</span></button>
<button id="back" aria-label="Back to models">Reasoning</button>
<div role="radiogroup" aria-label="Reasoning">
  ${LEVELS.map(([name, about]) => `<button role="radio" aria-label="${name}"><span>${name}<span>${about}</span></span></button>`).join("")}
</div>
<div data-bb-plugin="tasks"><span data-promptbox-hide-compact="">High</span><span>Medium</span></div>
<div id="defaults"><span>Reasoning</span><div><span>high</span></div></div>
<div id="plan"><span>Max</span><span>Ultra</span></div>
</body></html>`;

test("effort levels keep their names in the menu and the composer, the text around them is Russian", () => {
  const doc = new JSDOM(PAGE).window.document;
  const translator = new DomTranslator(doc, engine);
  translator.start();
  const texts = (selector: string) => [...doc.querySelectorAll(selector)].map((s) => s.textContent);
  assert.equal(doc.querySelector("#chip [data-promptbox-hide-compact]")!.textContent, "High");
  assert.equal(doc.querySelector("#chip > span")!.getAttribute("title"), "Claude Code: Opus 5.6 · усилие размышлений: High");
  assert.equal(doc.querySelector("#chip")!.getAttribute("aria-label"), "Провайдер, модель и усилие размышлений (⇧ ⌘ M)");
  assert.equal(doc.querySelector("#row")!.textContent, "Усилие размышленийExtra High");
  assert.equal(doc.querySelector("#row")!.getAttribute("aria-label"), "Усилие размышлений: Extra High");
  assert.equal(doc.querySelector("#mode")!.getAttribute("title"), "Persistent");
  assert.equal(doc.querySelector("#mode")!.textContent, "Persistent");
  assert.equal(doc.querySelector("#back")!.textContent, "Усилие размышлений");
  assert.equal(doc.querySelector("[role=radiogroup]")!.getAttribute("aria-label"), "Усилие размышлений");
  assert.deepEqual(texts("[role=radio] > span"), LEVELS.map(([name, , about]) => name + about));
  assert.equal(doc.querySelector("[role=radio]")!.getAttribute("aria-label"), "Low");
  assert.deepEqual(texts("[data-bb-plugin=tasks] span"), ["Высокий", "Средний"]);
  assert.deepEqual(texts("#defaults span"), ["Усилие размышлений", "high"]);
  assert.deepEqual(texts("#plan span"), ["Max", "Ultra"]);
  translator.stop();
  assert.equal(doc.body.innerHTML.trim(), new JSDOM(PAGE).window.document.body.innerHTML.trim());
});

test("a level picked later keeps its name, the label around it is translated again", async () => {
  const doc = new JSDOM(PAGE).window.document;
  const translator = new DomTranslator(doc, engine);
  translator.start();
  // React rewrites the changed labels in English, the wrapper stays Russian
  doc.querySelector("#row")!.setAttribute("aria-label", "Reasoning Max");
  doc.querySelector("#row > span")!.firstChild!.nodeValue = "Max";
  doc.querySelector("#chip [data-promptbox-hide-compact]")!.firstChild!.nodeValue = "Max";
  doc.querySelector("#chip > span")!.setAttribute("title", "Claude Code: Opus 5.6 · Max reasoning");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(doc.querySelector("#row")!.getAttribute("aria-label"), "Усилие размышлений: Max");
  assert.equal(doc.querySelector("#row > span")!.textContent, "Max");
  assert.equal(doc.querySelector("#chip [data-promptbox-hide-compact]")!.textContent, "Max");
  assert.equal(doc.querySelector("#chip > span")!.getAttribute("title"), "Claude Code: Opus 5.6 · усилие размышлений: Max");
  translator.stop();
});

test("the agent's activity feed and provider errors are Russian, names of features and half-known phrases are not", () => {
  const labels: Record<string, string> = {
    "Reading file": "Читает файл",
    "Searched the web": "Поиск в интернете",
    "Bash was denied automatically": "Bash: запрещено автоматически",
    "Provider rate limit reached (error)": "Лимит провайдера исчерпан",
    "Update 3 CLIs and plugins": "Обновить CLI и плагины: 3",
    "2 PRs · 1 failing": "2 PR · с ошибками: 1",
    "3 ready": "3 готовы",
  };
  for (const [en, ru] of Object.entries(labels)) assert.equal(engine.translate(en), ru, en);
  for (const s of ["Warm worktrees", "bb harness", "Worktree removed", "Add dark mode", "Get ready"]) assert.equal(engine.translate(s), null, s);
});

test("worktree stays in English everywhere, checkout is «чекаут»", () => {
  for (const f of ["core.json", "builtin.json", "vibecom.json", "extra.json"]) {
    for (const [en, ru] of Object.entries(load(f) as Record<string, string>)) assert.doesNotMatch(ru, /отдельн\S* копи/i, `${f}: ${en}`);
  }
  assert.equal(engine.translate("New worktree"), "Новый worktree");
  assert.equal(engine.translate("Worktree"), null);
  assert.equal(engine.translate("3 worktrees"), "3 worktree");
  assert.equal(engine.translate("2 checkouts"), "2 чекаута");
});

test("Git terms stay as bb writes them: fork, diff, merge, rebase, pull request, PR, git remote", () => {
  for (const s of ["Fork", "Diff", "Merge", "Merged", "Squash merge", "Rebase and merge", "Merge base", "Pull request", "Pull request #12", "Git remote"]) {
    assert.equal(engine.translate(s), null, s);
  }
  assert.equal(engine.translate("Show diff"), "Показать diff");
  assert.equal(engine.translate("Fork into new thread"), "Fork в новый тред");
  assert.equal(engine.translate("Open PRs"), "Открытые PR");
  assert.equal(engine.translate("3 pull requests, 2 failing"), "3 pull request, с ошибками: 2");
  assert.equal(engine.translate("3 pull requests"), "3 pull request");
  assert.equal(engine.translate("No pull request found"), "Pull request не найден");
  assert.equal(engine.translate("Changes"), "Изменения");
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
