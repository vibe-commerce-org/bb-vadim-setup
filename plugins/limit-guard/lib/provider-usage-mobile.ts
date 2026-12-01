// Compact Provider usage on narrow panels without modifying the installed bb app.
// The content script owns every attribute, class, text change and style it adds.
import type { PluginContentScriptContext } from "@get-bb/plugin-sdk/app";

export function compactUsageLabel(label: string): string {
  const value = label.trim();
  if (value === "5h" || value === "5 hours" || value === "Five-hour limit") return "5 ч";
  if (value === "7d" || value === "Weekly limit" || value === "Неделя") return "Нед.";
  if (value.startsWith("7d · ")) return value.slice(5);
  if (value === "1d" || value === "Daily limit") return "1 д";
  if (value === "Месяц · весь Kimi") return "Всего";
  if (value === "Месяц · Kimi Code") return "Код";
  return label;
}

export function compactUsageReset(reset: string): string {
  const value = reset.trim();
  if (value === "now") return "сейчас";
  let match = /^(\d+)m$/.exec(value);
  if (match !== null) return `${match[1]} мин`;
  match = /^(\d+)h(?: (\d+)m)?$/.exec(value);
  if (match !== null) return `${match[1]} ч${match[2] === undefined ? "" : ` ${match[2]} мин`}`;
  match = /^(\d+)d(?: (\d+)h)?$/.exec(value);
  if (match !== null) return `${match[1]} д${match[2] === undefined ? "" : ` ${match[2]} ч`}`;
  return reset;
}

interface CellState {
  source: string;
  rendered: string | null;
}

interface RootState {
  cells: Map<HTMLSpanElement, CellState>;
  compact: boolean;
}

const ROOT_ATTR = "data-vblg-provider-usage";
const WINDOW_ATTR = "data-vblg-usage-window";
const ORDER_ATTR = "data-vblg-provider-order";
const COMPACT_CLASS = "vblg-provider-usage-compact";

/** Claude, Codex, Kimi and Google first; other providers keep their relative order. */
export function providerUsageOrder(ariaLabel: string): number {
  const label = ariaLabel.trim();
  if (label.startsWith("Claude Code")) return 10;
  if (label.startsWith("Codex")) return 20;
  if (label.startsWith("acp-kimi-code")) return 30;
  if (label.startsWith("acp-antigravity")) return 40;
  return 100;
}

function usageProviderItem(section: HTMLElement, root: HTMLElement): HTMLElement {
  let candidate = section;
  let item: HTMLElement | null = section;
  while (item !== root && item.parentElement !== null) {
    item = item.parentElement;
    if (item.classList.contains("col-span-full")) candidate = item;
  }
  return candidate;
}

function usageGrid(button: HTMLButtonElement, root: HTMLElement): HTMLElement | null {
  let element = button.parentElement;
  while (element !== null && element !== root) {
    if (element.classList.contains("grid") && !element.classList.contains("grid-cols-subgrid")) return element;
    element = element.parentElement;
  }
  return null;
}

function applyCell(cell: HTMLSpanElement, state: CellState, compact: boolean, shorten: (value: string) => string): void {
  const current = cell.textContent ?? "";
  if (state.rendered === null || current !== state.rendered) state.source = current;
  const next = compact ? shorten(state.source) : state.source;
  if (current !== next) cell.textContent = next;
  state.rendered = next;
}

const STYLE = `
[${ORDER_ATTR}="10"] { order: 10; }
[${ORDER_ATTR}="20"] { order: 20; }
[${ORDER_ATTR}="30"] { order: 30; }
[${ORDER_ATTR}="40"] { order: 40; }
[${ORDER_ATTR}="100"] { order: 100; }
.${COMPACT_CLASS} [data-vblg-usage-grid] {
  grid-template-columns: minmax(34px, max-content) minmax(36px, 1fr) minmax(32px, max-content) minmax(58px, max-content) !important;
  column-gap: 8px !important;
}
.${COMPACT_CLASS} [${WINDOW_ATTR}] > span:first-child { height: 24px !important; }
.${COMPACT_CLASS} [${WINDOW_ATTR}] > span:first-child > span:first-child {
  max-width: none !important;
  overflow: visible !important;
  text-overflow: clip !important;
  white-space: nowrap !important;
}
.${COMPACT_CLASS} [${WINDOW_ATTR}] > span:first-child > span:nth-child(2) { height: 6px !important; }
.${COMPACT_CLASS} [${WINDOW_ATTR}] > span:first-child > span:nth-child(3) { min-width: 32px; white-space: nowrap; }
.${COMPACT_CLASS} [${WINDOW_ATTR}] > span:first-child > span:nth-child(4) {
  min-width: 58px !important;
  white-space: nowrap;
}
`;

/** Enhance every mounted Provider usage panel; safe no-op when bb changes its markup. */
export function mountProviderUsageMobile(_context: PluginContentScriptContext): () => void {
  const roots = new Map<HTMLElement, RootState>();
  const style = document.createElement("style");
  style.setAttribute("data-vblg-provider-usage-style", "");
  style.textContent = STYLE;
  document.head.appendChild(style);
  let disposed = false;
  let scheduled = false;

  function scanRoot(root: HTMLElement): void {
    const state = roots.get(root) ?? { cells: new Map<HTMLSpanElement, CellState>(), compact: false };
    roots.set(root, state);
    root.setAttribute(ROOT_ATTR, "");
    state.compact = root.clientWidth <= 480;
    root.classList.toggle(COMPACT_CLASS, state.compact);
    for (const section of root.querySelectorAll<HTMLElement>("section[aria-label]")) {
      const label = section.getAttribute("aria-label");
      if (label !== null) usageProviderItem(section, root).setAttribute(ORDER_ATTR, String(providerUsageOrder(label)));
    }
    for (const button of root.querySelectorAll<HTMLButtonElement>("button[aria-expanded][title]")) {
      const row = button.firstElementChild;
      if (row === null || row.children.length !== 4) continue;
      const label = row.children[0];
      const reset = row.children[3];
      if (!(label instanceof HTMLSpanElement) || !(reset instanceof HTMLSpanElement)) continue;
      button.setAttribute(WINDOW_ATTR, "");
      usageGrid(button, root)?.setAttribute("data-vblg-usage-grid", "");
      if (!state.cells.has(label)) state.cells.set(label, { source: label.textContent ?? "", rendered: null });
      if (!state.cells.has(reset)) state.cells.set(reset, { source: reset.textContent ?? "", rendered: null });
      applyCell(label, state.cells.get(label)!, state.compact, compactUsageLabel);
      applyCell(reset, state.cells.get(reset)!, state.compact, compactUsageReset);
    }
    for (const cell of state.cells.keys()) if (!root.contains(cell)) state.cells.delete(cell);
  }

  function scan(): void {
    if (disposed) return;
    const present = new Set<HTMLElement>();
    for (const header of document.querySelectorAll<HTMLElement>("[data-provider-usage-header]")) {
      const root = header.parentElement;
      if (root === null) continue;
      present.add(root);
      scanRoot(root);
      resize.observe(root);
    }
    for (const root of roots.keys()) if (!present.has(root) || !document.contains(root)) roots.delete(root);
  }

  function schedule(): void {
    if (scheduled || disposed) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      scan();
    });
  }

  const mutations = new MutationObserver(schedule);
  const resize = new ResizeObserver(() => schedule());
  mutations.observe(document.body, { subtree: true, childList: true, characterData: true });
  scan();

  return () => {
    if (disposed) return;
    disposed = true;
    mutations.disconnect();
    resize.disconnect();
    for (const [root, state] of roots) {
      for (const [cell, cellState] of state.cells) cell.textContent = cellState.source;
      root.classList.remove(COMPACT_CLASS);
      root.removeAttribute(ROOT_ATTR);
      for (const element of root.querySelectorAll(`[${WINDOW_ATTR}], [data-vblg-usage-grid], [${ORDER_ATTR}]`)) {
        element.removeAttribute(WINDOW_ATTR);
        element.removeAttribute("data-vblg-usage-grid");
        element.removeAttribute(ORDER_ATTR);
      }
    }
    roots.clear();
    style.remove();
  };
}
