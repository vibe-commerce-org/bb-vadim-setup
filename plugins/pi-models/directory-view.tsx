import { useBbContext, useBbNavigate, useRpc } from "@get-bb/plugin-sdk/app";
import { useEffect, useState } from "react";
import type { Directory, rpcContract } from "./contract.ts";

type Agent = Directory["agents"][number];
const status: Record<Agent["status"], string> = {
  ready: "В меню", disabled: "Выключен", missing: "Не установлен", unavailable: "Недоступен на машине",
  auth: "Нужен вход", failed: "Не удалось проверить", empty: "Нет моделей", enabled: "Доступен",
};
const access = (agent: Agent) => agent.id === "pi" ? "API и локальные модели"
  : agent.id === "acp-antigravity" ? "Аккаунт Google · Gemini" : "Аккаунт";
type Row = { agent: Agent; model: Agent["models"][number] };

function group(rows: Row[], field: "family" | "service") {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = row.model[field];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return [...groups];
}

function Routes({ rows }: { rows: Row[] }) {
  return <>{rows.map(({ agent, model }) => <div className="pim-route" key={JSON.stringify([agent.id, model.id])}>
    <div><b>{model.name}</b><small>{model.id}</small></div>
    <div>{agent.name}{model.service && " · " + model.service}<small>{model.efforts.join(" · ")}</small></div>
    <span>{model.access}</span>
  </div>)}</>;
}

export function DirectoryView({ families }: { families: boolean }) {
  const rpc = useRpc<typeof rpcContract>();
  const { projectId, threadId } = useBbContext();
  const navigate = useBbNavigate();
  const [host, setHost] = useState("");
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [data, setData] = useState<Directory>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    setFailed(false);
    setData(undefined);
    void rpc.call("directory", {
      hostId: host || undefined, projectId: projectId ?? undefined, threadId: threadId ?? undefined,
    }).then(result => { if (current) setData(result); }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [rpc, host, projectId, threadId, revision]);

  function manage(id: string) {
    // Older bb versions can only open the installed plugins list.
    const nav = navigate as typeof navigate & { experimental_toPluginManagement?(id: string): void };
    if (nav.experimental_toPluginManagement && data?.tools.includes(id)) nav.experimental_toPluginManagement(id);
    else nav.experimental_toSettings({ section: "plugins" });
  }
  const agents = data?.agents.filter(a => a.primary) ?? [];
  const others = data?.agents.filter(a => !a.primary) ?? [];
  const search = query.trim().toLocaleLowerCase();
  const matches = (value: string) => value.toLocaleLowerCase().includes(search);
  const rows = agents.flatMap(agent => agent.models.map(model => ({ agent, model })))
    .filter(({ agent, model }) => matches([agent.name, model.name, model.id, model.family, model.service, model.access].join(" ")));
  const visible = agents.filter(a => matches(a.name + " " + access(a)) || rows.some(r => r.agent === a));
  return <main className="pim-directory">
    <div className="pim-dir-tools">
      <input type="search" aria-label="Поиск по каталогу" placeholder="Модель, агент или сервис" value={query} onChange={e => setQuery(e.target.value)} />
      <select aria-label="Машина bb" value={host} onChange={e => setHost(e.target.value)}>
        <option value="">{threadId ? "Окружение треда" : "Машина по умолчанию"}</option>
        {host && !data?.machines.some(m => m.id === host) && <option value={host}>Выбранная машина</option>}
        {data?.machines.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <button className="pim-button" onClick={() => setRevision(n => n + 1)}>Обновить</button>
    </div>
    <div className="pim-dir-actions">
      <button className="pim-button" onClick={() => navigate.experimental_toSettings({ section: "providers" })}>Настройки агентов</button>
      <button className="pim-button" onClick={() => manage("bb--provider-usage")}>Расход провайдеров</button>
      <button className="pim-button" onClick={() => manage("limit-guard")}>Сторож лимитов</button>
    </div>
    {failed ? <p role="alert">Каталог недоступен. Проверьте подключение и нажмите «Обновить».</p>
      : !data ? <p role="status">Читаю каталог bb…</p> : <>
      <p className="pim-dir-note">{new Date(data.at).toLocaleString("ru-RU")} · {search ? "Найдено в меню bb" : "Позиций в меню bb"} — {rows.length}. Выберите модель в треде. Каталог не проверяет баланс и ответы модели.</p>
      <section className="pim-groups" key={String(families) + search}>
        {families ? group(rows, "family").sort(([a], [b]) => a.localeCompare(b, "ru")).map(([name, list]) =>
          <details className="pim-group" key={name} open={Boolean(search) || list.length < 8}>
            <summary>{name} <span>{list.length}</span></summary><Routes rows={list} />
          </details>) : visible.map(agent => {
            const list = rows.filter(row => row.agent === agent);
            return <details className="pim-group" key={agent.id} open={Boolean(search) || agent.id === "pi"}>
              <summary>{agent.name} <span>{status[agent.status]}{agent.status === "ready" && " · " + list.length}</span>
                <small>{access(agent)}</small></summary>
              {list.length ? group(list, "service").map(([name, routes]) => <section key={name}>
                {name && <h3>{name}</h3>}<Routes rows={routes} />
              </section>) : <p>{agent.status === "ready" ? "Нет совпадений" : status[agent.status]} · {agent.id}</p>}
            </details>;
          })}
        {!(families ? rows : visible).length && <p>Подходящих моделей нет.</p>}
      </section>
      {families && agents.some(a => a.status !== "ready") && <p className="pim-dir-note">
        {agents.filter(a => a.status !== "ready").map(a => a.name + " — " + status[a.status].toLowerCase()).join(" · ")}
      </p>}
      {others.length > 0 && <details className="pim-other">
        <summary>Другие интеграции · {others.length}</summary>
        {others.map(a => <p key={a.id}>{a.name} — {status[a.status]}</p>)}
      </details>}
    </>}
  </main>;
}
