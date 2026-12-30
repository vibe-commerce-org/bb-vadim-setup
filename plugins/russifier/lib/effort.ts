// Reasoning effort: the word is «Усилие размышлений» and the levels are
// described in Russian, but their names stay as the provider writes them
// (the user, 2026-12-30: «Extra High — это название самого ризонинга, не меняем»).
//
// Low / Medium / High / None are also task priorities and plain words that the
// dictionaries translate («Высокий», «Нет»), so the names are kept by place:
// inside EFFORT_SELECTOR they are left alone, elsewhere the dictionaries work.
// Descriptions of the levels are ordinary dictionary strings (dict/*.json).
import type { Dictionary } from "./engine.ts";

const LEVELS = [
  "None",
  "Low",
  "Medium",
  "High",
  "Extra High",
  "Max",
  "Ultra",
  "Ultracode",
  "Persistent",
  // Kimi Code names its levels this way
  "Thinking Low",
  "Thinking High",
  "Thinking Max",
];

const NAMES = new Set(LEVELS.map((name) => name.toLowerCase()));

/**
 * Where bb 0.52.1 shows a level. A label the translator has already changed
 * is matched by its Russian text too: the rows are rendered one by one.
 * - the list of levels (its own aria-label is «Reasoning»);
 * - the «Reasoning … High ›» row of the model menu;
 * - the round button beside the effort slider (Ultracode, Persistent);
 * - the level next to the model in the composer button, whose wrapper's title
 *   reads «Claude Code: Opus 5.6 · High reasoning».
 */
const EFFORT_SELECTOR = [
  '[role="radiogroup"][aria-label="Reasoning"]',
  '[role="radiogroup"][aria-label="Усилие размышлений"]',
  'button[aria-label^="Reasoning "]',
  'button[aria-label^="Усилие размышлений: "]',
  "button[aria-pressed][aria-description]",
  '[title*=" reasoning"] > [data-promptbox-hide-compact]',
  '[title*="усилие размышлений: "] > [data-promptbox-hide-compact]',
].join(",");

/** The project settings row «Reasoning — high» has no attribute to select it by, only its label. */
function isInEffortRow(el: Element): boolean {
  const label = el.parentElement?.previousElementSibling?.textContent;
  return label === "Reasoning" || label === "Усилие размышлений";
}

/** True when `text` is the name of an effort level shown as such: keep it. */
export function isEffortLevel(text: string, el: Element): boolean {
  return NAMES.has(text.trim().toLowerCase()) && (el.closest(EFFORT_SELECTOR) !== null || isInEffortRow(el));
}

/** Labels bb builds around a level: the menu row and the composer tooltip. */
export const EFFORT_PHRASES: Dictionary = Object.fromEntries(
  LEVELS.flatMap((name) => [
    [`Reasoning ${name}`, `Усилие размышлений: ${name}`],
    [`{0} · ${name} reasoning`, `{0} · усилие размышлений: ${name}`],
    [`{0} · ${name} reasoning ({1} mode)`, `{0} · усилие размышлений: ${name} (режим {1})`],
  ]),
);
