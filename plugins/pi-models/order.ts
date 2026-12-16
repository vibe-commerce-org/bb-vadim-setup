export const defaultOrder = ["cloudru", "yandex", "neuraldeep", "lmstudio", "omlx"];
const names: Record<string, string> = {
  cloudru: "Cloud.ru", yandex: "Яндекс Cloud", neuraldeep: "NeuralDeep", "neuraldeep-free": "NeuralDeep Free", mws: "MWS GPT", polza: "Polza AI",
  lmstudio: "LM Studio", omlx: "oMLX", gateway: "LLM-шлюз", nvidia: "NVIDIA", gptunnel: "GPTunnel",
};
// Flagships first, then fast picks, with older and specialized models below.
const recommendations = new Map<string, string[]>([
  ["cloudru", [
    "cloudru/deepseek-ai/DeepSeek-V4-Pro",
    "cloudru/zai-org/GLM-5.3",
    "cloudru/moonshotai/kimi-k3",
    "cloudru/deepseek-ai/DeepSeek-V4.1-Flash-1017",
    "cloudru/z-ai/glm-5.3-flash",
    "cloudru/z-ai/glm-5.3-flashx",
    "cloudru/zai-org/GLM-5.2",
    "cloudru/moonshotai/Kimi-K2.6",
    "cloudru/moonshotai/kimi-k2.7-code",
    "cloudru/zai-org/GLM-5.1",
    "cloudru/z-ai/glm-5",
    "cloudru/deepseek/deepseek-v3.2",
    "cloudru/Qwen/Qwen3-Coder-Next",
    "cloudru/z-ai/glm-5v-turbo",
    "cloudru/z-ai/glm-4.6v",
    "cloudru/z-ai/glm-4.6",
    "cloudru/deepseek/deepseek-r1-distill-llama-70b",
    "cloudru/z-ai/glm-4.7-flash",
    "cloudru/z-ai/glm-4.5-air",
    "cloudru/deepseek-ai/DeepSeek-OCR-2",
    "cloudru/deepseek-ai/DeepSeek-V4-Flash",
  ]],
  ["yandex", ["gateway/agent", "gateway/text"]],
  ["neuraldeep", [
    "neuraldeep/deepseek-v4-pro",
    "neuraldeep/glm-5.4",
    "neuraldeep/kimi-k3.1-pro",
    "neuraldeep/qwen4-35b-a3b",
    "neuraldeep/deepseek-v4.1-flash",
    "neuraldeep/glm-5.3-flash",
    "neuraldeep/qwen3.7-flash",
    "neuraldeep/kimi-k2.6",
    "neuraldeep/glm-5.2",
    "neuraldeep/qwen3.8-27b",
    "neuraldeep/qwen3.6-35b-a3b",
    "neuraldeep-free/qwen3.6-35b-a3b",
    "neuraldeep-free/qwen3.6-35b-a3b-noreason",
  ]],
  ["lmstudio", [
    "lmstudio/qwen/qwen3.8-27b",
    "lmstudio/google/gemma-4-31b",
    "lmstudio/qwen/qwen3.6-35b-a3b",
    "lmstudio/google/gemma-4-26b-a4b-qat",
    "lmstudio/mistralai/devstral-small-2-2512",
    "lmstudio/google/gemma-4-12b-qat",
  ]],
  ["omlx", [
    "omlx/Qwen3.6-35B-A3B-4bit",
    "omlx/Qwen3.5-2B-4bit",
  ]],
  ["gptunnel", [
    "gptunnel/glm-5.3",
    "gptunnel/kimi-k2.6",
    "gptunnel/deepseek-v4.1-flash",
  ]],
  ["nvidia", [
    "nvidia/moonshotai/kimi-k3.1-pro",
    "nvidia/mistralai/mistral-large-4-1t-a52b",
    "nvidia/nvidia/nemotron-3-ultra-550b-a55b",
    "nvidia/nvidia/nemotron-3.5-super-vl-120b-a12b",
    "nvidia/minimaxai/minimax-m3.1-flash",
    "nvidia/z-ai/glm-5.3-flash",
    "nvidia/nvidia/nemotron-3.5-lightning-30b-a3b",
  ]],
  ["gateway", ["gateway/agent", "gateway/text"]],
  // Polza AI — агрегатор: порядок по силе моделей, быстрые и старые ниже.
  ["polza", [
    "polza/anthropic/claude-opus-5.5",
    "polza/openai/gpt-6.2-sol-pro",
    "polza/deepseek/deepseek-v4-pro",
    "polza/z-ai/glm-5.4",
    "polza/moonshotai/kimi-k3.1-pro",
    "polza/google/gemini-4-argon",
    "polza/x-ai/grok-4.20",
    "polza/deepseek/deepseek-v4-flash",
    "polza/deepseek/deepseek-v4.1-flash",
    "polza/z-ai/glm-5.3",
    "polza/z-ai/glm-5.3-flash",
    "polza/qwen/qwen3.8-max",
    "polza/qwen/qwen3.6-35b-a3b",
    "polza/moonshotai/kimi-k3",
    "polza/openai/gpt-6.1-sol",
    "polza/google/gemini-3.8-flash",
    "polza/anthropic/claude-sonnet-5.5",
  ]],
]);

export function groupOf(provider: string, modelName = "") {
  if (provider === "neuraldeep-free") return "neuraldeep";
  if (provider === "polza") return "polza";
  if (provider === "gateway" && modelName.startsWith("Яндекс Cloud · ")) return "yandex";
  return provider;
}

export function groupName(id: string) { return Object.hasOwn(names, id) ? names[id] : id; }

export function expandedOrder(requested: string[], current: Iterable<string>): string[] {
  const known = new Set(current);
  const result = requested.filter(id => known.delete(id));
  return [...result, ...known];
}

export function modelOrder(groupId: string, ids: string[], saved: string[]) {
  return expandedOrder([...saved, ...(recommendations.get(groupId) ?? [])], ids);
}

export function countEnabledModels(piEnabled: boolean, groups: {
  enabled: boolean;
  models: { enabled: boolean }[];
}[]) {
  return piEnabled
    ? groups.reduce((count, group) => count + (group.enabled ? group.models.filter(model => model.enabled).length : 0), 0)
    : 0;
}

export function moved(order: string[], id: string, delta: -1 | 1) {
  const first = order.indexOf(id);
  const second = first + delta;
  if (first < 0 || second < 0 || second >= order.length) return order;
  const copy = [...order];
  [copy[first], copy[second]] = [copy[second], copy[first]];
  return copy;
}

export function selectedIds(groups: { id: string; enabled: boolean; models: { id: string; enabled: boolean; available: boolean }[] }[]) {
  return groups.flatMap(group => group.enabled ? group.models.filter(model => model.available && model.enabled).map(model => model.id) : []);
}

// ── Группировка и сравнение ────────────────────────────────────────────────────

/** Профиль модели — семейство, размер и особенности, независимые от провайдера. */
export type Profile = { family: string; size: string; vision: boolean; ocr: boolean; code: boolean };

// Порядок проверок важен: сначала более частные и длинные имена.
const profiles: [RegExp, Partial<Profile>][] = [
  [/^deepseek[- ]?ocr/i, { family: "DeepSeek", ocr: true }],
  [/^qwen3[- ]?coder/i, { family: "Qwen", code: true }],
  [/^qwen/i, { family: "Qwen" }],
  [/^deepseek/i, { family: "DeepSeek", code: true }],
  [/^glm/i, { family: "GLM", code: true }],
  [/^kimi/i, { family: "Kimi" }],
  [/^(?:claude|opus|sonnet|haiku|fable)\b/i, { family: "Claude" }],
  [/^gemini/i, { family: "Gemini" }],
  [/^gpt[- ]?\d/i, { family: "GPT" }],
  [/^(?:alice|алиса)/i, { family: "Алиса" }],
  [/^gemma/i, { family: "Gemma" }],
  [/^devstral/i, { family: "Devstral", code: true }],
  [/^nemotron/i, { family: "Nemotron" }],
  [/^minimax/i, { family: "MiniMax" }],
  [/^mistral/i, { family: "Mistral" }],
  [/^gpt-oss/i, { family: "GPT-OSS" }],
  [/^step/i, { family: "Step" }],
  [/^laguna/i, { family: "Laguna", code: true }],
];

// Класс модели внутри семейства: флагманы первыми, быстрые и specialised — ниже. Пустой — базовая версия.
const classes: Record<string, string> = {
  pro: "pro", ultra: "ultra", v: "v", ocr: "ocr", air: "air", turbo: "turbo", nano: "nano",
  bolt: "bolt", lightning: "lightning", flash: "flash", flashx: "flashx",
};

/** Полный вариант модели: «DeepSeek V4.1 Flash», «GLM-5V-Turbo», «Qwen 4 35B-A3B». */
export function bareName(name: string) {
  return name.split(/\s*·\s*/)[0].trim() || name;
}

export function profileOf(name: string): Profile {
  const head = bareName(name).toLocaleLowerCase();
  const base = profiles.find(([pattern]) => pattern.test(head))?.[1] ?? {};
  // Размер — номер версии с классом, если класс стоит сразу после версии: «4.1-flash», «5v», «4.6v».
  const version = head.match(/\bv?\d+(?:[.,]\d+)?(?:-\d+)?(?:-\d+[a-z])?/)?.[0] ?? "";
  const variant = classes[head.slice(version.length).match(/-([a-z]+)/)?.[1] as keyof typeof classes] ?? "";
  const size = `${version}${variant ? "-" + variant : ""}` || "—";
  const vision = /\dv\b|-vl\b|vision/.test(head) || Boolean(base.vision);
  return { family: base.family ?? bareName(name), size, vision, ocr: Boolean(base.ocr), code: Boolean(base.code) };
}

export type Family = { id: string; name: string; sizes: { id: string; name: string }[] };

const sizeOrder = ["pro", "ultra", "v", "ocr", "air", "turbo", "nano", "bolt", "lightning", "flash", "flashx", ""];
const sizeRank = (size: string) => {
  const tail = size.toLocaleLowerCase().split("-").slice(1).join("-");
  const index = sizeOrder.indexOf(tail);
  return index < 0 ? sizeOrder.length : index;
};
const families = ["deepseek", "glm", "kimi", "qwen", "gemma", "devstral", "nemotron", "minimax", "mistral", "gpt-oss", "step", "laguna"];
const familyRank = (family: string) => {
  const index = families.indexOf(family.toLocaleLowerCase());
  return index < 0 ? families.length : index;
};

/** Срез «по моделям»: семейства, внутри них размеры. Флагманы семейств и внутри семейства первыми. */
export function groupByFamily<T extends { name: string; rank: number }>(models: T[]): Family[] {
  const found = new Map<string, Map<string, number>>();
  for (const model of models) {
    const { family, size } = profileOf(model.name);
    const inFamily = found.get(family) ?? new Map<string, number>();
    inFamily.set(size, Math.min(inFamily.get(size) ?? Number.MAX_SAFE_INTEGER, model.rank));
    found.set(family, inFamily);
  }
  return [...found.entries()]
    .map(([family, inFamily]) => ({
      id: family, name: family,
      sizes: [...inFamily.entries()]
        .map(([size, rank]) => ({ size, rank }))
        .sort((a, b) => sizeRank(a.size) - sizeRank(b.size) || a.rank - b.rank)
        .map(({ size }) => ({ id: size, name: size })),
      rank: Math.min(...inFamily.values()),
    }))
    .map(({ id, name, sizes: list, rank }) => ({ id, name, sizes: list, rank: rank + familyRank(id) * 1e6 }))
    .sort((a, b) => a.rank - b.rank || a.id.localeCompare(b.id))
    .map(({ id, name, sizes: list }) => ({ id, name, sizes: list }));
}

/** Цена запроса в рублях при типичном профиле: короткое prompt-heavy и длинное генеративное задание. */
export const requestShapes = [
  { id: "short", name: "Короткий запрос", input: 3_000, output: 400 },
  { id: "long", name: "Длинный ответ", input: 3_000, output: 4_000 },
] as const;

/** Курс USD для моделей, у которых Pi отдаёт цену в долларах. Обновляй при смене курса. */
export const usdRate = 83.38;

/** Провайдеры, у которых Pi считает в долларах: цены пересчитываются в рубли по `usdRate`. */
const dollarProviders = new Set(["polza", "gptunnel", "nvidia"]);

export function priceOf(entry: { provider: string; cost?: { input?: number; output?: number } }) {
  if (!entry.cost || entry.cost.input === undefined || entry.cost.output === undefined) return null;
  const rate = dollarProviders.has(entry.provider) ? usdRate : 1;
  return { input: entry.cost.input * rate, output: entry.cost.output * rate };
}

export type RequestShape = typeof requestShapes[number];
export type ShapeId = RequestShape["id"];

export function shapeOf(id: ShapeId | undefined): RequestShape {
  return requestShapes.find(shape => shape.id === id) ?? requestShapes[0];
}

export function requestCost(input: number | null, output: number | null, shape: RequestShape | ShapeId) {
  if (input === null || output === null) return null;
  const tokens = shapeOf(typeof shape === "string" ? shape : shape.id);
  return (tokens.input * input + tokens.output * output) / 1_000_000;
}

export function formatRub(value: number | null, digits = 2) {
  return value === null ? "—" : `${value.toLocaleString("ru-RU", { maximumFractionDigits: digits })} ₽`;
}

export type ComparisonRow = {
  id: string; name: string; group: string; groupEnabled: boolean; available: boolean; enabled: boolean;
  input: number | null; output: number | null; context: number | null;
  lastMs: number | null; lastOutcome: string | null; lastAt: number | null;
};

export type Comparison = {
  shape: RequestShape;
  rows: (ComparisonRow & { cost: number | null })[];
  cheapest: string | null;
  fastest: string | null;
};

export function compare(rows: ComparisonRow[], shape: RequestShape | ShapeId): Comparison {
  const chosen = shapeOf(typeof shape === "string" ? shape : shape.id);
  const priced = rows.map(row => ({ ...row, cost: requestCost(row.input, row.output, chosen) }));
  const best = <T>(items: T[], score: (item: T) => number | null) => items
    .map(item => ({ item, value: score(item) }))
    .filter((entry): entry is { item: T; value: number } => entry.value !== null)
    .reduce<{ item: T; value: number } | null>((best, entry) => !best || entry.value < best.value ? entry : best, null)?.item ?? null;
  return {
    shape: chosen, rows: priced,
    cheapest: best(priced.filter(row => row.cost !== null), row => row.cost)?.id ?? null,
    fastest: best(priced.filter(row => row.lastMs !== null), row => row.lastMs)?.id ?? null,
  };
}