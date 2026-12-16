import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { collectAgents } from "./directory.ts";
import { createHash } from "node:crypto";
import { rpcContract, type Catalog, type Measurement } from "./contract.ts";
import { defaultOrder, expandedOrder, groupName, groupOf, modelOrder, moved, selectedIds } from "./order.ts";
import { configuredModels, currentScope, fullCatalog, probe, replaceScope, writeScope, type Entry } from "./pi.ts";
import { compare, groupByFamily, priceOf, requestShapes, shapeOf, type Comparison, type ComparisonRow, type ShapeId } from "./order.ts";

type State = {
  groups: string[]; models: string[]; offGroups: string[]; offModels: string[];
  applied?: string[]; recent: Record<string, Measurement[]>;
};
const stateKey = "catalog-v1";
const canonical = (entry: Entry) => `${entry.provider}/${entry.id}`;

function choice(ids: string[], id: string, enabled: boolean) {
  return enabled ? ids.filter(item => item !== id) : [...new Set([...ids, id])];
}

export default function plugin(bb: BbPluginApi) {
  let queue: Promise<unknown> = Promise.resolve();
  let cached: { at: number; read: Promise<Entry[]> } | undefined;
  // The bridge keys catalog processes by environment. A new ordered scope needs
  // a fresh catalog process. Thread sessions retain their own environment.
  bb.providers.experimental_contributeEnv("pi", async ({ threadId }) => {
    if (threadId !== null) return [];
    try {
      const { revision } = await currentScope();
      return [{ name: "BB_PI_MODELS_REVISION", value: createHash("sha256").update(revision).digest("hex"), reason: "Pi model catalog order" }];
    } catch { return []; }
  });
  function serial<T>(callback: () => Promise<T>): Promise<T> {
    const task = queue.then(callback);
    queue = task.catch(() => {});
    return task;
  }
  function inventory() {
    if (!cached || Date.now() >= cached.at + 15_000) {
      cached = { at: Date.now(), read: fullCatalog().catch(error => {
        cached = undefined;
        throw error;
      }) };
    }
    return cached.read;
  }
  async function livePicker() {
    const execution = await bb.sdk.providers.models({ providerId: "pi", signal: AbortSignal.timeout(6_000) }).catch(() => null);
    return execution && !execution.modelLoadError ? execution.models.map(model => model.id) : null;
  }
  async function snapshot() {
    const [available, configured, state, scope, live, providers] = await Promise.all([
      inventory(), configuredModels(), bb.storage.kv.get<State>(stateKey), currentScope(),
      livePicker(), bb.sdk.providers.catalog(),
    ]);
    const piEnabled = providers.find(provider => provider.id === "pi")?.enabled ?? true;
    const entries = new Map(available.map(entry => [canonical(entry), entry]));
    const all = new Map(configured.map(entry => [canonical(entry), entry]));
    for (const [id, entry] of entries) if (!all.has(id)) all.set(id, entry);
    const controls: State = state ?? {
      groups: defaultOrder, models: [], offGroups: [],
      offModels: !live || scope.revision === "null" || scope.revision === "[]" ? [] : [...entries.keys()].filter(id => !live.includes(id)),
      recent: {},
    };
    return { available: entries, all, controls, scope, live, piEnabled };
  }
  type Snapshot = Awaited<ReturnType<typeof snapshot>>;
  function makeCatalog(data: Snapshot): Catalog {
    const { available, all, controls, scope, live, piEnabled } = data;
    const modelsByGroup = new Map<string, Catalog["groups"][number]["models"]>();
    const rows = new Map<string, ComparisonRow>();
    for (const [id, entry] of all) {
      const price = priceOf(entry);
      const group = groupOf(entry.provider, entry.name);
      const models = modelsByGroup.get(group) ?? [];
      models.push({
        id, name: entry.name, group, available: available.has(id),
        enabled: !controls.offModels.includes(id),
        input: price?.input ?? null, output: price?.output ?? null,
        recent: controls.recent[id] ?? [],
      });
      modelsByGroup.set(group, models);
      const last = controls.recent[id]?.[0];
      rows.set(id, {
        id, name: entry.name, group, groupEnabled: !controls.offGroups.includes(group),
        available: available.has(id), enabled: !controls.offModels.includes(id),
        input: price?.input ?? null, output: price?.output ?? null,
        context: entry.contextWindow ?? null, lastMs: last?.ms ?? null, lastOutcome: last?.outcome ?? null,
        lastAt: last?.at ?? null,
      });
    }
    const groups = expandedOrder(controls.groups, [...defaultOrder, ...modelsByGroup.keys()]).map(id => {
      const models = new Map((modelsByGroup.get(id) ?? []).map(model => [model.id, model]));
      return {
        id, name: groupName(id), enabled: !controls.offGroups.includes(id),
        models: modelOrder(id, [...models.keys()], controls.models).map(modelId => models.get(modelId)!),
      };
    });
    // Ранг модели в срезе «по моделям» — её место в порядке провайдеров, чтобы флагманы оставались выше быстрых.
    const rank = new Map(groups.flatMap((group, groupIndex) => group.models.map((model, index) => [model.id, groupIndex * 1_000 + index])));
    const families = groupByFamily([...rows.values()].map(row => ({ ...row, rank: rank.get(row.id) ?? 0 })));
    const expected = controls.applied ?? [];
    return {
      groups, models: families,
      shapes: requestShapes.map(shape => ({ id: shape.id, name: shape.name })),
      configured: Boolean(controls.applied), piEnabled, pickerCount: piEnabled ? live?.length ?? null : 0,
      pending: piEnabled && expected.length > 0 && JSON.stringify(expected) !== JSON.stringify(live),
      conflict: Boolean(controls.applied) && scope.revision !== JSON.stringify(expected),
    };
  }
  function comparison(data: Snapshot, shape: ShapeId | undefined): Comparison {
    // Pi fills missing costs with zeros in the runtime catalog. Prefer the configured record.
    return compare([...data.all.entries()].flatMap(([id, entry]) => {
      const price = priceOf(entry);
      const last = data.controls.recent[id]?.[0];
      return [{
        id, name: entry.name, group: groupOf(entry.provider, entry.name),
        groupEnabled: !data.controls.offGroups.includes(groupOf(entry.provider, entry.name)),
        available: data.available.has(id), enabled: !data.controls.offModels.includes(id),
        input: price?.input ?? null, output: price?.output ?? null,
        context: entry.contextWindow ?? null, lastMs: last?.ms ?? null, lastOutcome: last?.outcome ?? null, lastAt: last?.at ?? null,
      }];
    }), shapeOf(shape));
  }
  async function apply(data: Snapshot) {
    const catalog = makeCatalog(data);
    if (catalog.conflict) throw new Error("Список Pi изменён вне плагина. Проверь enabledModels перед применением");
    const ids = selectedIds(catalog.groups);
    const previous = data.scope.revision;
    await writeScope(ids, previous);
    data.controls.applied = ids;
    data.scope.revision = JSON.stringify(ids);
    try { await bb.storage.kv.set(stateKey, data.controls); }
    catch {
      try { await replaceScope(JSON.parse(previous), data.scope.revision); }
      catch { throw new Error("Не удалось сохранить состояние плагина или восстановить список Pi. Проверь резервную копию."); }
      throw new Error("Не удалось сохранить состояние плагина. Прежний список Pi восстановлен.");
    }
    if (data.piEnabled && previous !== data.scope.revision) {
      data.live = await livePicker();
    }
    return makeCatalog(data);
  }

  bb.rpc.register(rpcContract, {
    directory: async ({ hostId, projectId, threadId }) => {
      const signal = () => AbortSignal.timeout(8_000);
      const environmentId = !hostId && threadId
        ? (await bb.sdk.threads.get({ threadId, signal: signal() })).environmentId : null;
      const location = environmentId ? { environmentId } : hostId ? { hostId } : {};
      const scope = environmentId ? { environmentId } : { hostId, projectId };
      const [catalog, available, hosts, installed] = await Promise.all([
        bb.sdk.providers.catalog(),
        bb.sdk.providers.list({ ...location, signal: signal() }).catch(() => null),
        bb.sdk.hosts.list({ signal: signal() }).catch(() => []),
        bb.sdk.plugins.list({ signal: signal() }).catch(() => null),
      ]);
      const agents = await collectAgents(catalog, available, providerId =>
        bb.sdk.providers.models({ ...scope, providerId, signal: signal() }));
      return {
        at: Date.now(), agents,
        tools: (installed?.plugins ?? []).map(p => p.id).filter(id => id === "bb--provider-usage" || id === "limit-guard"),
        machines: hosts.filter(h => h.status === "connected").map(({ id, name }) => ({ id, name })),
      };
    },
    catalog: async () => makeCatalog(await snapshot()),
    applyOrder: () => serial(async () => apply(await snapshot())),
    toggle: ({ scope, id, enabled }) => serial(async () => {
      const data = await snapshot();
      const catalog = makeCatalog(data);
      if (scope === "group") {
        if (!catalog.groups.some(group => group.id === id)) throw new Error("Группа не найдена");
        data.controls.offGroups = choice(data.controls.offGroups, id, enabled);
      } else {
        if (!data.all.has(id)) throw new Error("Модель не найдена");
        data.controls.offModels = choice(data.controls.offModels, id, enabled);
      }
      return apply(data);
    }),
    move: ({ scope, id, step }) => serial(async () => {
      const data = await snapshot();
      const catalog = makeCatalog(data);
      if (scope === "group") {
        data.controls.groups = moved(catalog.groups.map(group => group.id), id, step);
      } else {
        const group = catalog.groups.find(item => item.models.some(model => model.id === id));
        if (!group) throw new Error("Модель не найдена");
        const within = group.models.map(model => model.id);
        const ids = new Set(within);
        const next = moved(within, id, step);
        const recommended = modelOrder(group.id, [...data.all.keys()].filter(modelId => ids.has(modelId)), []);
        data.controls.models = data.controls.models.filter(modelId => !ids.has(modelId));
        if (next.some((modelId, index) => modelId !== recommended[index])) data.controls.models.push(...next);
      }
      return apply(data);
    }),
    setPi: ({ enabled }) => serial(async () => {
      const data = await snapshot();
      if (enabled) await apply(data);
      await bb.sdk.providers.setEnabled({ providerId: "pi", enabled });
      data.piEnabled = enabled;
      if (enabled) data.live = await livePicker();
      return makeCatalog(data);
    }),
    probe: ({ ids }) => serial(async () => {
      const data = await snapshot();
      const unique = [...new Set(ids)];
      if (unique.some(id => !data.all.has(id))) throw new Error("Модель не найдена");
      for (let offset = 0; offset < unique.length; offset += 3) {
        await Promise.all(unique.slice(offset, offset + 3).map(async id => {
          const entry = data.available.get(id) ?? data.all.get(id)!;
          const measurement = await probe(entry, data.available.has(id));
          data.controls.recent[id] = [measurement, ...(data.controls.recent[id] ?? [])].slice(0, 20);
        }));
        await bb.storage.kv.set(stateKey, data.controls);
      }
      return makeCatalog(data);
    }),
    compare: async ({ shape }) => comparison(await snapshot(), shape),
  });
}
