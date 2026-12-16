import { definePluginApp, useRpc } from "@get-bb/plugin-sdk/app";
import { useCallback, useEffect, useState } from "react";
import type { Catalog, ComparisonResult, rpcContract } from "./contract.ts";
import { countEnabledModels, formatRub, profileOf } from "./order.ts";
import { DirectoryView } from "./directory-view.tsx";
import "./app.css";

type Model = Catalog["groups"][number]["models"][number];
const rub = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
const dates = new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" });
const state: Record<string, string> = { ok: "Отвечает", error: "Ошибка", offline: "Недоступна" };
const health = (model: { available: boolean; recent: { outcome: string }[] }) => model.available ? model.recent.at(0)?.outcome ?? "new" : "offline";
const formatPrice = (model: Model) => model.input === null || model.output === null ? "—" : `${rub.format(model.input)} / ${rub.format(model.output)} ₽`;

function Toggle({ name, checked, onClick, disabled }: { name: string; checked: boolean; onClick: () => void; disabled?: boolean }) {
  return <button className="pim-switch" type="button" role="switch" aria-label={name} aria-checked={checked} disabled={disabled} onClick={onClick}><span /></button>;
}

function ModelsPage() {
  const rpc = useRpc<typeof rpcContract>();
  const [data, setData] = useState<Catalog | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [query, setQuery] = useState("");
  const [view, setView] = useState("providers");
  const [shape, setShape] = useState("short");
  const [table, setTable] = useState<ComparisonResult | null>(null);
  const [provider, setProvider] = useState("all");
  const [status, setStatus] = useState("all");
  const [visibility, setVisibility] = useState("all");
  const [order, setOrder] = useState("manual");
  const [editingOrder, setEditingOrder] = useState(false);
  const [open, setOpen] = useState<string[]>(["cloudru"]);
  const [detail, setDetail] = useState("");
  const [confirmation, setConfirmation] = useState<string[]>([]);
  const report = (cause: unknown) => setError(cause instanceof Error ? cause.message : "Не удалось получить данные Pi");

  const refresh = useCallback(async () => {
    setData(await rpc.call("catalog", {}));
  }, [rpc]);
  useEffect(() => { void refresh().catch(report); }, [refresh]);
  useEffect(() => {
    if (view !== "models" || !data) return;
    void rpc.call("compare", { shape: shape as "short" | "long" }).then(setTable).catch(report);
  }, [view, shape, data, rpc]);
  useEffect(() => {
    if (!data?.pending || busy) return;
    const timer = window.setTimeout(() => { void refresh().catch(report); }, 12_000);
    return () => window.clearTimeout(timer);
  }, [data, busy, refresh]);
  async function change(label: string, operation: () => Promise<Catalog>) {
    setError("");
    setBusy(label);
    try { setData(await operation()); } catch (cause) { report(cause); }
    finally { setBusy(""); }
  }
  function showGroup(id: string) {
    setOpen(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  }
  function pickProvider(id: string) {
    setProvider(id);
    if (id !== "all") setOpen(current => [...new Set([...current, id])]);
  }
  function runProbe(ids: string[]) {
    setConfirmation([]);
    void change("Проверка моделей…", () => rpc.call("probe", { ids }));
  }
  if (!data) return <div className="pim"><p role="status">{error || "Читаю каталог Pi…"}</p>{error && <button className="pim-button" onClick={() => void refresh().catch(report)}>Повторить</button>}</div>;

  const models = data.groups.flatMap(group => group.models);
  const enabledCount = countEnabledModels(data.piEnabled, data.groups);
  const stats = [["all", "Модели", models.length], ["ok", "Отвечают", models.filter(model => health(model) === "ok").length],
    ["error", "Ошибки", models.filter(model => health(model) === "error").length], ["offline", "Недоступны", models.filter(model => health(model) === "offline").length],
    ["on", "Включено", enabledCount], ["off", "Выключено", models.length - enabledCount]] as const;
  type Filter = (typeof stats)[number][0];
  function filterActive(id: Filter) {
    if (id === "all") return status === "all" && visibility === "all";
    return id === "on" || id === "off" ? visibility === id : status === id;
  }
  function filterBy(id: Filter) {
    if (id === "all") {
      setStatus("all");
      setVisibility("all");
    } else if (id === "on" || id === "off") {
      setVisibility(current => current === id ? "all" : id);
    } else {
      setStatus(current => current === id ? "all" : id);
    }
  }
  const search = query.trim().toLocaleLowerCase();
  const groups = data.groups.filter(group => provider === "all" || group.id === provider).map(group => {
    const list = group.models.filter(model => `${group.name} ${model.name} ${model.id}`.toLocaleLowerCase().includes(search)
      && (status === "all" || status === health(model))
      && (visibility === "all" || (data.piEnabled && group.enabled && model.enabled) === (visibility === "on")));
    if (order === "name") list.sort((a, b) => a.name.localeCompare(b.name, "ru"));
    if (order === "price") list.sort((a, b) => (a.input ?? Infinity) - (b.input ?? Infinity));
    if (order === "health") list.sort((a, b) => ["error", "offline", "new", "ok"].indexOf(health(a)) - ["error", "offline", "new", "ok"].indexOf(health(b)));
    return { ...group, shown: list };
  }).filter(group => group.shown.length || !search && status === "all" && visibility === "all" && !group.models.length);
  const visible = groups.flatMap(group => group.shown.filter(model => model.available).map(model => model.id));
  const selected = models.find(model => model.id === detail);
  const selectedGroup = data.groups.find(group => group.id === selected?.group);
  const disabled = Boolean(busy || data.conflict);
  function arrows(id: string, scope: "group" | "model", name: string, ids: string[]) {
    const position = ids.indexOf(id);
    return <span className="pim-arrows">{([-1, 1] as const).map(step => <button key={step} type="button" className="pim-button" disabled={disabled || order !== "manual" || position + step < 0 || position + step >= ids.length} aria-label={`${name} ${step < 0 ? "выше" : "ниже"}`}
      onClick={() => void change("Применяю порядок…", () => rpc.call("move", { scope, id, step }))}>{step < 0 ? "↑" : "↓"}</button>)}</span>;
  }
  const rowClass = editingOrder ? "pim-row pim-reordering" : "pim-row";

  return <main className="pim">
    <header className="pim-heading"><div><p>Pi · Локальный профиль сервера bb{data.pickerCount === null ? "" : ` · ${data.pickerCount} в меню Pi`}</p><h2>Настройка Pi</h2></div><button className="pim-button pim-primary" disabled={Boolean(busy) || !visible.length} onClick={() => setConfirmation(visible)}>Проверить видимые</button></header>
    <section className="pim-stats" aria-label="Состояние каталога">{stats.map(([id, label, count]) => <button key={id} type="button" className="pim-stat" aria-pressed={filterActive(id)} onClick={() => filterBy(id)}><b>{count}</b><span>{label}</span></button>)}</section>
    <div className="pim-toolbar">
      <input type="search" value={query} onChange={event => setQuery(event.target.value)} aria-label="Поиск по названию или ID" placeholder="Поиск по названию или ID" />
      <select aria-label="Провайдер" value={provider} onChange={event => pickProvider(event.target.value)}><option value="all">Провайдеры</option>{data.groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select>
      <select aria-label="Видимость в Pi" value={visibility} onChange={event => setVisibility(event.target.value)}><option value="all">Все модели</option><option value="on">Включённые</option><option value="off">Выключенные</option></select>
      <select aria-label="Сортировка" value={order} onChange={event => {
        setOrder(event.target.value);
        setEditingOrder(false);
      }}><option value="manual">Свой порядок</option><option value="name">По названию</option><option value="price">По цене входа</option><option value="health">С проблемами сверху</option></select>
      <button type="button" className="pim-button pim-order-button" aria-pressed={editingOrder} disabled={disabled || view !== "providers"} onClick={() => {
        setOrder("manual");
        setEditingOrder(!editingOrder);
      }}>{editingOrder ? "Готово" : "Изменить порядок"}</button>
    </div>
    <div className="pim-views" role="group" aria-label="Разрез каталога">
      <button type="button" className="pim-button" data-view="providers" aria-pressed={view === "providers"} onClick={() => setView("providers")}>По провайдерам</button>
      <button type="button" className="pim-button" data-view="models" aria-pressed={view === "models"} onClick={() => setView("models")}>Сравнить цены Pi</button>
      {view === "models" && <select aria-label="Профиль запроса" value={shape} onChange={event => setShape(event.target.value)}>
        {data.shapes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>}
    </div>
    {error && <p className="pim-notice pim-error" role="alert">{error}</p>}
    {data.conflict && <p className="pim-notice" role="alert">Список менялся вне плагина. Проверь настройки Pi.</p>}
    {(busy || data.pending || !data.configured) && <div className="pim-notice" role="status">
      {busy || (data.pending ? "Обновляется список моделей BB…" : "Порядок готов к применению в BB.")}
      {data.pending && !busy && <button className="pim-button" onClick={() => void refresh().catch(report)}>Сверить список BB</button>}
      {!data.configured && !busy && <button className="pim-button" onClick={() => void change("Применяю порядок…", () => rpc.call("applyOrder", {}))}>Применить порядок</button>}
    </div>}
    {confirmation.length > 0 && <div className="pim-notice" role="group" aria-label="Подтвердить проверку">{confirmation.length} пробных запросов. Облачные провайдеры тарифицируют их по своему каталогу.<button className="pim-button" onClick={() => runProbe(confirmation)}>Запустить</button><button className="pim-button" onClick={() => setConfirmation([])}>Отмена</button></div>}
    {view === "models" ? <ModelsView families={data.models} table={table} search={search} onDetail={setDetail} onProbe={runProbe} /> : <section aria-label="Модели по провайдерам" className="pim-groups">
      {groups.map(group => {
        const expanded = open.includes(group.id) || Boolean(search);
        const available = group.models.filter(model => data.piEnabled && model.available && group.enabled && model.enabled).length;
        const ids = group.models.map(model => model.id);
        return <article className="pim-group" key={group.id}>
          <div className="pim-group-head"><button className="pim-expand" onClick={() => showGroup(group.id)} aria-expanded={expanded}><span aria-hidden="true">{expanded ? "⌄" : "›"}</span><b>{group.name}</b><small>{available} из {group.models.length} в Pi</small></button>
            <div className="pim-group-actions">{arrows(group.id, "group", group.name, data.groups.map(item => item.id))}<button className="pim-button" disabled={Boolean(busy) || !group.shown.some(model => model.available)} onClick={() => setConfirmation(group.shown.filter(model => model.available).map(model => model.id))}>Проверить</button></div>
            <Toggle name={`Провайдер ${group.name} в Pi`} checked={group.enabled} disabled={disabled || !group.models.length} onClick={() => void change("Применяю переключатель…", () => rpc.call("toggle", { scope: "group", id: group.id, enabled: !group.enabled }))} />
          </div>
          {expanded && (!group.shown.length ? <p className="pim-empty">Доступные модели не обнаружены.</p> : <div>
            <div className={`${rowClass} pim-col-labels`}><span>Модель</span><span>Состояние</span><span>Последняя проверка</span><span>Вход / выход, 1 млн</span>{editingOrder && <span>Порядок</span>}<span>В Pi</span></div>
            {group.shown.map(model => {
              const status = health(model);
              const last = model.recent[0];
              return <div className={rowClass} key={model.id}>
                <button className="pim-model" onClick={() => setDetail(model.id)}><b>{model.name}</b><small>{model.id}</small></button>
                <span className={`pim-status pim-${status}`}>{status === "new" ? "Не проверена" : state[status as keyof typeof state] ?? "Не проверена"}</span>
                <span className="pim-last">{last ? dates.format(last.at) : "—"}{last && <small>{last.outcome === "ok" ? `${rub.format(last.ms / 1000)} с` : last.detail}</small>}</span>
                <span className="pim-price">{formatPrice(model)}</span>
                {editingOrder && arrows(model.id, "model", model.name, ids)}
                <Toggle name={`${model.name} в Pi`} checked={group.enabled && model.enabled} disabled={disabled || !group.enabled} onClick={() => void change("Применяю переключатель…", () => rpc.call("toggle", { scope: "model", id: model.id, enabled: !model.enabled }))} />
              </div>;
            })}</div>)}
        </article>;
      })}
      {!groups.length && <p className="pim-empty">Модели по этому фильтру не найдены.</p>}
    </section>}
    <footer className="pim-footer"><button className="pim-button" disabled={disabled} onClick={() => void change("Применяю порядок…", () => rpc.call("applyOrder", {}))}>Применить порядок</button><button className="pim-button" disabled={disabled} onClick={() => {
      if (data.piEnabled && !window.confirm("Выключить Pi целиком? Новые ходы Pi будут недоступны.")) return;
      void change("Обновляю состояние Pi…", () => rpc.call("setPi", { enabled: !data.piEnabled }));
    }}>{data.piEnabled ? "Выключить Pi целиком" : "Включить Pi"}</button><span>Переключатели управляют меню Pi.</span></footer>
    {selected && selectedGroup && <div className="pim-overlay" onClick={() => setDetail("")}><section className="pim-detail" aria-label={selected.name} role="dialog" aria-modal="true" onClick={event => event.stopPropagation()} onKeyDown={event => { if (event.key === "Escape") setDetail(""); }}>
      <div className="pim-heading"><h2>{selected.name}</h2><button className="pim-button" autoFocus onClick={() => setDetail("")}>Закрыть</button></div>
      <p>{selected.id}</p><p>{formatPrice(selected)} за 1 млн</p><div className="pim-detail-controls">{arrows(selected.id, "model", selected.name, selectedGroup.models.map(model => model.id))}<button className="pim-button" disabled={Boolean(busy) || !selected.available} onClick={() => runProbe([selected.id])}>Проверить модель</button></div>
      {busy && <p role="status">{busy}</p>}{error && <p role="alert">{error}</p>}
      <h3>Последние проверки</h3>{selected.recent.length ? <ol>{selected.recent.map(item => <li key={item.at}>{dates.format(item.at)} · {item.detail}{item.outcome === "ok" ? ` · ${rub.format(item.ms / 1000)} с` : ""}</li>)}</ol> : <p>Проверок пока нет.</p>}
    </section></div>}
  </main>;
}

/** Срез «по моделям»: одно семейство и несколько провайдеров рядом, цены за один и тот же запрос. */
function ModelsView({ families, table, search, onDetail, onProbe }: {
  families: Catalog["models"];
  table: ComparisonResult | null;
  search: string;
  onDetail: (id: string) => void;
  onProbe: (ids: string[]) => void;
}) {
  if (!table) return <div className="pim"><p role="status">Считаю цены по моделям…</p></div>;
  const state = { ok: "Отвечает", error: "Ошибка", offline: "Недоступна" } as const;
  const groups = families.map(family => ({
    family,
    rows: table.rows.filter(row => profileOf(row.name).family === family.id
      && (!search || `${family.name} ${row.name} ${row.id}`.toLocaleLowerCase().includes(search)))
      .sort((a, b) => (a.cost ?? Infinity) - (b.cost ?? Infinity)),
  })).filter(group => group.rows.length);
  if (!groups.length) return <div className="pim"><p className="pim-empty">Модели по этому фильтру не найдены.</p></div>;
  return <section aria-label="Модели по семействам" className="pim-groups">{groups.map(({ family, rows }) => <article className="pim-group" key={family.id}>
    <div className="pim-group-head"><b>{family.name}</b><small>{rows.length} предложений</small></div>
    <div className="pim-col-labels pim-row"><span>Модель и провайдер</span><span>Цена запроса</span><span>Вход / выход, 1 млн</span><span>Проверка</span><span></span></div>
    {rows.map(row => {
      const status = row.available ? row.lastOutcome ?? "new" : "offline";
      return <div className="pim-row" key={row.id}>
        <button className="pim-model" onClick={() => onDetail(row.id)}><b>{row.name}</b><small>{row.context ? `${Math.round(row.context / 1000)}K контекст · ${row.id}` : row.id}</small></button>
        <span className="pim-price">{formatRub(row.cost)}</span>
        <span className="pim-price">{formatRub(row.input)} / {formatRub(row.output)}</span>
        <span className={`pim-status pim-${status}`}>{row.lastMs !== null && row.lastOutcome === "ok"
          ? `${rub.format(row.lastMs / 1000)} с` : state[status as keyof typeof state] ?? "Не проверена"}
          {row.lastAt !== null && <small>{dates.format(row.lastAt)}</small>}</span>
        <span className="pim-group-actions"><button className="pim-button" disabled={!row.available} onClick={() => onProbe([row.id])}>Проверить</button></span>
      </div>;
    })}
  </article>)}</section>;
}

const tabs = ["По агентам", "По моделям", "Настроить Pi"];
function Management() {
  const [tab, setTab] = useState(0);
  return <div className="pim pim-root">
    <h1>Управление LLM-моделями</h1>
    <nav className="pim-views" aria-label="Управление моделями">
      {tabs.map((name, i) => <button key={name} className="pim-button" aria-pressed={tab === i} onClick={() => setTab(i)}>{name}</button>)}
    </nav>
    {tab === 2 ? <ModelsPage /> : <DirectoryView families={tab === 1} />}
  </div>;
}

export default definePluginApp(app => {
  app.slots.navPanel({ id: "models", title: "Управление LLM-моделями", icon: "Layers", path: "models", component: Management });
});
