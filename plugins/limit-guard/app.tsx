// bb-plugin-limit-guard — frontend entry.
//
// An icon in the sidebar footer opens a provider overview: fullest window, current
// rule, long meter and switch. Each row discloses its own details independently;
// restore-models stays behind a confirmation and consent (resume) has no button.
// 0.5.1: the Kimi «K» mark is registered for `acp-kimi-code` across bb.
// 0.6.0: a cleanup-safe content script also compacts narrow Provider usage panels.
// All guard logic is the backend's (server/guard.ts via RPC); summary words are in lib/card.ts.
//
// React and @get-bb/plugin-sdk/app are provided by the BB app at load time;
// `bb plugin build` compiles this file into dist/app.js + dist/app.css.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { definePluginApp, useRpc, type ExperimentalSidebarFooterDisclosureProps } from "@get-bb/plugin-sdk/app";
// Type-only: the frontend must not bundle zod or the server SDK.
import type { LimitGuardContract } from "@/rpc";
import {
  antigravityHeadline,
  antigravityRows,
  antigravitySummary,
  budgetFactRows,
  budgetHeadline,
  budgetRows,
  budgetSummary,
  budgetWeekLine,
  canRestore,
  countsLine,
  guardOverview,
  guardSummary,
  headline,
  kimiHeadline,
  kimiRows,
  kimiSummary,
  threadsWord,
  weekLine,
  type AntigravityCardStatus,
  type BudgetCardStatus,
  type CardStatus,
  type KimiCardStatus,
  type ProviderSummary,
} from "@/lib/card";
import { KIMI_PROVIDER } from "@/lib/kimi";
import { KIMI_BLUE, KIMI_MARK_PATHS } from "@/lib/kimi-logo";
import { mountProviderUsageMobile } from "@/lib/provider-usage-mobile";
import "./app.css";

const REFRESH_MS = 4_000;
/** A confirmation text from a button press fades out; the live headline is the truth. */
const MESSAGE_MS = 6_000;

function errorText(cause: unknown): string {
  if (cause instanceof Error && cause.message !== "") return cause.message;
  return String(cause);
}

type Provider = CardStatus["provider"];
const PROVIDERS: readonly Provider[] = ["claude", "codex"];

interface SwitchControl {
  checked: boolean;
  busy: boolean;
  label: string;
  title: string;
  onToggle: () => void;
}

function DisclosureSection(props: {
  id: string;
  summary: ProviderSummary;
  label: string;
  switchControl?: SwitchControl;
  icon?: ReactNode;
  testId?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const detailId = `vblg-detail-${props.id}`;
  const { summary } = props;
  return (
    <section
      className={`vblg-section vblg-summary-section vblg-tone-${summary.tone}`}
      aria-label={props.label}
      {...(props.testId === undefined ? {} : { "data-testid": props.testId })}
    >
      <div className="vblg-summary-head">
        <button
          type="button"
          className="vblg-disclosure"
          aria-expanded={open}
          aria-controls={detailId}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="vblg-summary-title">
            <span className={`vblg-chevron${open ? " vblg-chevron-open" : ""}`} aria-hidden="true">›</span>
            {props.icon}
            <span className="vblg-name">{summary.name}</span>
            <span className="vblg-summary-percent">{summary.percentLabel}</span>
          </span>
          <span className="vblg-summary-state">{summary.state}</span>
          <span
            className="vblg-bar vblg-summary-bar"
            role="meter"
            aria-label={`${summary.name}: ${summary.percentLabel}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={summary.percent ?? undefined}
          >
            <span className="vblg-fill" style={{ width: `${summary.fill}%` }} />
            {summary.ticks.map((tick, index) => <span className="vblg-tick" key={`${tick}-${index}`} style={{ left: `${tick}%` }} />)}
          </span>
        </button>
        {props.switchControl !== undefined ? (
          <button
            type="button"
            role="switch"
            aria-checked={props.switchControl.checked}
            aria-label={props.switchControl.label}
            aria-disabled={props.switchControl.busy}
            title={props.switchControl.title}
            className="vblg-switch"
            onClick={props.switchControl.onToggle}
          />
        ) : null}
      </div>
      {open ? <div className="vblg-details" id={detailId}>{props.children}</div> : null}
    </section>
  );
}

/** One guard's block: its week, what it does now, its switch and «return the models». */
function GuardSection(props: {
  status: CardStatus;
  busy: boolean;
  onToggle: () => void;
  onRestore: () => void;
  message: string | null;
}) {
  const { status, busy } = props;
  const [confirmRestore, setConfirmRestore] = useState(false);
  // The confirmation belongs to a button that is no longer there once the models are not offered.
  const restorable = canRestore(status);
  useEffect(() => {
    if (!restorable) setConfirmRestore(false);
  }, [restorable]);

  const head = headline(status);
  const summary = guardSummary(status);
  const counts = countsLine(status);

  return (
    <DisclosureSection
      id={`guard-${status.provider}`}
      summary={summary}
      label={`Сторож лимитов ${status.name}`}
      switchControl={{
        checked: status.enabled,
        busy,
        label: `Сторож лимитов ${status.name}`,
        title: status.enabled ? `Выключить сторожа ${status.name}` : `Включить сторожа ${status.name}`,
        onToggle: () => {
          setConfirmRestore(false);
          props.onToggle();
        },
      }}
    >
      <div className="vblg-week">{weekLine(status)}</div>
      <div>
        <div className="vblg-headline">{head.title}</div>
        <div className="vblg-hint">{head.hint}</div>
        {counts !== "" ? <div className="vblg-counts">{counts}</div> : null}
      </div>
      <div aria-live="polite">
        {status.restoring ? <div className="vblg-message">Возвращаю прежние модели… осталось {threadsWord(status.saved)}</div> : null}
        {props.message !== null ? <div className="vblg-message">{props.message}</div> : null}
        {status.error !== null ? <div className="vblg-error">Последняя ошибка: {status.error}</div> : null}
      </div>
      {restorable ? (
        <div className="vblg-actions">
          {confirmRestore ? (
            <>
              <button type="button" className="vblg-button" disabled={busy} onClick={() => { setConfirmRestore(false); props.onRestore(); }}>
                Да, вернуть {threadsWord(status.saved)}
              </button>
              <button type="button" className="vblg-button" onClick={() => setConfirmRestore(false)}>Отмена</button>
            </>
          ) : (
            <button type="button" className="vblg-button" disabled={busy} onClick={() => setConfirmRestore(true)}>
              Вернуть прежние модели ({status.saved})
            </button>
          )}
        </div>
      ) : null}
    </DisclosureSection>
  );
}

/** One budget block: current rule in the summary, money details on request. */
function BudgetSection(props: { status: BudgetCardStatus; busy: boolean; onToggle: () => void; message: string | null }) {
  const { status, busy } = props;
  const head = budgetHeadline(status);
  const summary = budgetSummary(status);
  const rows = budgetRows(status);
  const facts = budgetFactRows(status);
  return (
    <DisclosureSection
      id={`budget-${status.key}`}
      summary={summary}
      label={`Сторож лимитов ${status.word}`}
      testId={`limit-guard-budget-${status.key}`}
      switchControl={{
        checked: status.enabled,
        busy,
        label: `Сторож лимитов ${status.word}`,
        title: status.enabled ? `Выключить сторожа ${status.word}` : `Включить сторожа ${status.word}`,
        onToggle: props.onToggle,
      }}
    >
      <div className="vblg-week">{budgetWeekLine(status)}</div>
      <div>
        <div className="vblg-headline">{head.title}</div>
        <div className="vblg-hint">{head.hint}</div>
        {status.stopped > 0 ? <div className="vblg-counts">остановлено {threadsWord(status.stopped)}</div> : null}
      </div>
      {rows.length > 0 ? <div className="vblg-rows">{rows.map((row) => <div className="vblg-row" key={row.label}><span>{row.label}</span><span>{row.value}</span></div>)}</div> : null}
      {facts.length > 0 ? <div className="vblg-rows">{facts.map((fact) => <div className={fact.error ? "vblg-row vblg-row-error" : "vblg-row"} key={fact.label}><span>{fact.label}</span><span>{fact.value}</span></div>)}</div> : null}
      <div aria-live="polite">
        {props.message !== null ? <div className="vblg-message">{props.message}</div> : null}
        {status.error !== null ? <div className="vblg-error">Последняя ошибка: {status.error}</div> : null}
      </div>
    </DisclosureSection>
  );
}

/** Google Antigravity: subscription summary; every bucket stays in the details. */
function AntigravitySection(props: { status: AntigravityCardStatus }) {
  const { status } = props;
  const head = antigravityHeadline(status);
  const summary = antigravitySummary(status);
  const rows = antigravityRows(status);
  return (
    <DisclosureSection id="antigravity" summary={summary} label="Лимиты Google Antigravity" testId="limit-guard-antigravity">
      <div>
        <div className="vblg-headline">{head.title}</div>
        <div className="vblg-hint">{head.hint}</div>
      </div>
      {rows.map((row) => (
        <div key={row.label}>
          <div className="vblg-bar" aria-hidden="true"><div className="vblg-fill" style={{ width: `${row.fill}%` }} /><div className="vblg-tick" style={{ left: "85%" }} /></div>
          <div className="vblg-row"><span>{row.label}</span><span>{row.value}</span></div>
        </div>
      ))}
      {status.error !== null && rows.length > 0 ? <div className="vblg-error">Последняя ошибка: {status.error}</div> : null}
    </DisclosureSection>
  );
}

/** A narrow card wraps an address after «@», not in the middle of a word. */
function emailParts(email: string) {
  const at = email.indexOf("@");
  if (at < 0) return email;
  return (
    <>
      {email.slice(0, at + 1)}
      <wbr />
      {email.slice(at + 1)}
    </>
  );
}

/**
 * The Kimi «K» mark, one flat Kimi blue; the host passes its sizing class.
 * width/height give the SVG a natural size: bb's icon wrapper is `min-w-max`, and WebKit
 * (iPhone, Safari) sizes an SVG with only a viewBox as 300×150 — the mark slid onto the title.
 * 12 px is below every slot (14–16 px), so the slot's class sets the real size.
 */
function KimiLogo(props: { className?: string }) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill={KIMI_BLUE} fillRule="evenodd" aria-hidden="true" focusable="false" className={props.className}>
      {KIMI_MARK_PATHS.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

function KimiSection(props: { status: KimiCardStatus; busy: boolean; message: string | null; onToggle: () => void }) {
  const { status } = props;
  const head = kimiHeadline(status);
  const summary = kimiSummary(status);
  const rows = kimiRows(status);
  return (
    <DisclosureSection
      id="kimi"
      summary={summary}
      label="Лимиты Kimi Code"
      testId="limit-guard-kimi"
      icon={<KimiLogo className="vblg-logo vblg-summary-logo" />}
      switchControl={{
        checked: status.enabled,
        busy: props.busy,
        label: "Сторож лимитов Kimi Code",
        title: status.enabled ? "Выключить опрос и уведомления Kimi" : "Включить сторожа Kimi",
        onToggle: props.onToggle,
      }}
    >
      {status.accountEmail !== null ? <div className="vblg-account">{emailParts(status.accountEmail)}</div> : null}
      <div>
        <div className="vblg-headline">{head.title}</div>
        <div className="vblg-hint">{head.hint}</div>
      </div>
      {rows.map((row) => (
        <div key={row.id}>
          <div className="vblg-bar" aria-hidden="true"><div className="vblg-fill" style={{ width: `${row.fill}%` }} /><div className="vblg-tick" style={{ left: "85%" }} /></div>
          <div className="vblg-row"><span>{row.label}</span><span>{row.value}</span></div>
        </div>
      ))}
      {props.message !== null ? <div className="vblg-message">{props.message}</div> : null}
      {status.error !== null && rows.length > 0 ? <div className="vblg-error">Последняя ошибка: {status.error}</div> : null}
    </DisclosureSection>
  );
}

function GuardCard(_props: ExperimentalSidebarFooterDisclosureProps) {
  const rpc = useRpc<LimitGuardContract>();
  const [statuses, setStatuses] = useState<CardStatus[] | null>(null);
  const [budgets, setBudgets] = useState<BudgetCardStatus[]>([]);
  const [antigravity, setAntigravity] = useState<AntigravityCardStatus | null>(null);
  const [kimi, setKimi] = useState<KimiCardStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  type BusyKey = Provider | BudgetCardStatus["key"] | "kimi";
  const [busy, setBusy] = useState<BusyKey | null>(null);
  const [message, setMessage] = useState<{ provider: BusyKey; text: string } | null>(null);
  // Only the newest answer counts: a slow poll must not overwrite the status read after a button press.
  const requestSeq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++requestSeq.current;
    try {
      const [next, budgetList, agy, kimiStatus] = await Promise.all([
        Promise.all(PROVIDERS.map((provider) => rpc.call("status", { provider }))),
        // An older backend without the budget guards must not take the whole card down.
        rpc.call("budgets", null).catch(() => [] as BudgetCardStatus[]),
        rpc.call("antigravity", null).catch(() => null),
        rpc.call("kimi", null).catch(() => null),
      ]);
      if (mine !== requestSeq.current) return;
      setStatuses(next);
      setBudgets(budgetList);
      setAntigravity(agy);
      setKimi(kimiStatus);
      setProblem(null);
    } catch (cause) {
      if (mine === requestSeq.current) setProblem(errorText(cause));
    }
  }, [rpc]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (message === null) return;
    const timer = setTimeout(() => setMessage(null), MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [message]);

  const press = async (provider: BusyKey, action: () => Promise<{ text: string }>) => {
    if (busy !== null) return;
    setBusy(provider);
    setMessage(null);
    try {
      const result = await action();
      setMessage({ provider, text: result.text });
    } catch (cause) {
      setProblem(errorText(cause));
    } finally {
      setBusy(null);
      await load();
    }
  };

  if (statuses === null) {
    return (
      <div className="vblg-card">
        <div className="vblg-title">Сторож лимитов</div>
        <div className="vblg-hint">{problem === null ? "Загружаю…" : `Нет связи со сторожем: ${problem}`}</div>
      </div>
    );
  }

  const overview = guardOverview(statuses, budgets, antigravity, kimi);

  return (
    <div className="vblg-card">
      <div className="vblg-card-titlebar">
        <span className="vblg-title">Сторож лимитов</span>
        <span className="vblg-card-meta">{overview.total} провайдеров</span>
      </div>
      <div className="vblg-overview">
        <span>{overview.enabled} вкл · {overview.disabled} выкл</span>
        {overview.stopped > 0 ? <span className="vblg-overview-stop">{overview.stopped} стоп</span> : null}
      </div>
      {statuses.map((status) => (
        <GuardSection
          key={status.provider}
          status={status}
          busy={busy !== null}
          message={message !== null && message.provider === status.provider ? message.text : null}
          onToggle={() => void press(status.provider, () => rpc.call("setEnabled", { enabled: !status.enabled, provider: status.provider }))}
          onRestore={() => void press(status.provider, () => rpc.call("restoreModels", { provider: status.provider }))}
        />
      ))}
      {kimi !== null && kimi.installed ? (
        <KimiSection
          status={kimi}
          busy={busy !== null}
          message={message !== null && message.provider === "kimi" ? message.text : null}
          onToggle={() => void press("kimi", () => rpc.call("kimiSetEnabled", { enabled: !kimi.enabled }))}
        />
      ) : null}
      {antigravity !== null && antigravity.installed ? <AntigravitySection status={antigravity} /> : null}
      {budgets.map((budget) => (
        <BudgetSection
          key={budget.key}
          status={budget}
          busy={busy !== null}
          message={message !== null && message.provider === budget.key ? message.text : null}
          onToggle={() => void press(budget.key, () => rpc.call("budgetSetEnabled", { key: budget.key, enabled: !budget.enabled }))}
        />
      ))}
      {problem !== null ? <div className="vblg-error">Нет связи со сторожем: {problem}</div> : null}
    </div>
  );
}

export default definePluginApp((app) => {
  app.slots.experimental_providerIcon({ providerKind: "agent", providerId: KIMI_PROVIDER, icon: KimiLogo });
  app.contentScripts.register({ id: "provider-usage-mobile", mount: mountProviderUsageMobile });
  app.experimental_sidebarFooter.register({
    kind: "disclosure",
    id: "limit-guard",
    label: "Сторож лимитов",
    icon: "Limitation",
    component: GuardCard,
  });
});
