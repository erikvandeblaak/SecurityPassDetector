// Live Monitor: start/stop the backend file watcher and show what it did. The watcher reacts to
// files that were already written — the page says so plainly; it is detection, not prevention.

import { Activity, AlertTriangle, BellRing, CircleStop, Eye, FolderSearch, Play, Radio, ScanSearch, ShieldOff, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge, Button, Card, cx, EmptyState, Notice, PageHeader, Skeleton, Stat } from "../components/ui";
import type { TKey } from "../i18n";
import { api, errMsg, onMonitorScan } from "../lib/api";
import { relative } from "../lib/format";
import type { MonitorStatus } from "../lib/types";
import { useAppStore } from "../store/app";
import { feedTotals, pushEvent, type LiveEvent, type LiveEventKind } from "./live/feed";
import { clean } from "./overview/chartkit";
import { useTexts } from "./overview/shared";

const POLL_MS = 3000;

const EVENT_ICON: Record<LiveEventKind, LucideIcon> = { started: Play, stopped: CircleStop, scan: ScanSearch, error: AlertTriangle };
const FACTS: Array<{ icon: LucideIcon; key: TKey }> = [
  { icon: Eye, key: "live.facts.afterWrite" },
  { icon: ShieldOff, key: "live.facts.notPreventive" },
  { icon: ScanSearch, key: "live.facts.debounce" },
  { icon: BellRing, key: "live.facts.notifications" },
  { icon: Radio, key: "live.facts.appOpen" },
];

/** Monitor status (polled while mounted) plus the activity feed for this page visit. */
function useMonitor() {
  const [status, setStatus] = useState<MonitorStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const lastError = useRef<string | null>(null);
  const toast = useAppStore((s) => s.toast);

  const add = useCallback((e: Omit<LiveEvent, "id" | "at">) => setEvents((cur) => pushEvent(cur, { ...e, at: new Date().toISOString() })), []);

  const apply = useCallback(
    (s: MonitorStatus) => {
      setStatus(s);
      setStatusError(null);
      // Report each distinct backend error once in the feed.
      if (s.lastError && s.lastError !== lastError.current) add({ kind: "error", message: s.lastError });
      lastError.current = s.lastError;
    },
    [add],
  );

  useEffect(() => {
    let alive = true;
    const poll = () => {
      api
        .monitorStatus()
        .then((s) => alive && apply(s))
        .catch((e: unknown) => alive && setStatusError(errMsg(e)));
    };
    poll();
    const timer = window.setInterval(poll, POLL_MS);
    let unlisten: (() => void) | null = null;
    void onMonitorScan((p) => {
      if (!alive) return;
      add({ kind: "scan", scans: p.scans, filesScanned: p.filesScanned, newHighRisk: p.newHighRisk });
      poll();
    }).then((u) => {
      if (alive) unlisten = u;
      else u();
    });
    return () => {
      alive = false;
      window.clearInterval(timer);
      unlisten?.();
    };
  }, [apply, add]);

  const toggle = useCallback(
    async (start: boolean) => {
      setBusy(true);
      try {
        const s = start ? await api.monitorStart(await debounceSetting()) : await api.monitorStop();
        apply(s);
        add({ kind: start ? "started" : "stopped" });
      } catch (e) {
        const message = errMsg(e);
        add({ kind: "error", message });
        toast(message, "error");
      } finally {
        setBusy(false);
      }
    },
    [apply, add, toast],
  );

  return { status, statusError, events, busy, toggle, clear: useCallback(() => setEvents([]), []) };
}

function EventRow({ event }: { event: LiveEvent }) {
  const { t, n, lang } = useTexts();
  const goFindings = useAppStore((s) => s.goFindings);
  const Icon = EVENT_ICON[event.kind];
  const time = new Intl.DateTimeFormat(lang === "nl" ? "nl-NL" : "en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date(event.at));
  const high = event.newHighRisk ?? 0;
  return (
    <li className="flex items-start gap-3 px-5 py-2.5">
      <time dateTime={event.at} className="spd-mono mt-0.5 w-[62px] shrink-0 text-xs tabular-nums text-fg-subtle">
        {time}
      </time>
      <Icon className={cx("mt-0.5 size-4 shrink-0", event.kind === "error" ? "text-critical" : event.kind === "scan" ? "text-accent" : "text-fg-subtle")} aria-hidden />
      <div className="min-w-0 flex-1 text-[13px]">
        {event.kind === "scan" ? (
          <div className="flex flex-wrap items-center gap-2">
            <span>{t("live.feed.scan", { files: n(event.filesScanned ?? 0) })}</span>
            {high > 0 ? (
              <>
                <Badge tone="danger">
                  <AlertTriangle className="size-3" aria-hidden />
                  {t("live.feed.newHighRisk", { n: n(high) })}
                </Badge>
                <button type="button" onClick={() => goFindings({ severity: ["critical", "high"], status: ["new"] })} className="text-xs font-medium text-accent hover:underline">
                  {t("live.feed.view")}
                </button>
              </>
            ) : (
              <span className="text-xs text-fg-muted">{t("live.feed.noNew")}</span>
            )}
          </div>
        ) : event.kind === "error" ? (
          <span className="break-words">
            {t("live.feed.error")} <span className="text-fg-muted">{clean(event.message ?? "")}</span>
          </span>
        ) : (
          t(event.kind === "started" ? "live.feed.started" : "live.feed.stopped")
        )}
      </div>
    </li>
  );
}

export default function Live() {
  const { t, n, lang } = useTexts();
  const { status, statusError, events, busy, toggle, clear } = useMonitor();
  const running = status?.running ?? false;
  const totals = feedTotals(events);

  return (
    <>
      <PageHeader
        icon={Activity}
        title={t("live.title")}
        subtitle={t("live.subtitle")}
        actions={
          running ? (
            <Button variant="danger" icon={CircleStop} loading={busy} disabled={busy} onClick={() => void toggle(false)}>
              {t("live.stop")}
            </Button>
          ) : (
            <Button variant="primary" icon={Play} loading={busy} disabled={busy || !status} onClick={() => void toggle(true)}>
              {t("live.start")}
            </Button>
          )
        }
      />
      <div className="space-y-4">
        {statusError && <Notice tone="danger">{t("live.statusError", { error: clean(statusError) })}</Notice>}
        {status?.lastError && (
          <Notice tone="danger">
            <strong className="font-semibold">{t("live.lastError")}</strong> <span className="break-words">{clean(status.lastError)}</span>
          </Notice>
        )}

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="spd-card flex flex-col gap-1.5 p-4" role="status">
            <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-fg-muted">{t("live.state.label")}</div>
            {status ? (
              <>
                <div className="flex items-center gap-2.5 text-[22px] font-semibold leading-7 tracking-tight">
                  <span className={cx("size-2.5 rounded-full", running ? "spd-pulse bg-success" : "bg-fg-subtle")} aria-hidden />
                  {running ? t("live.state.running") : t("live.state.stopped")}
                </div>
                <div className="text-xs text-fg-muted">{running ? t("live.state.runningHint") : t("live.state.stoppedHint")}</div>
              </>
            ) : (
              <Skeleton className="h-12" />
            )}
          </div>
          <Stat label={t("live.stat.events")} value={status ? n(status.events) : "—"} hint={t("live.stat.eventsHint")} icon={Radio} />
          <Stat label={t("live.stat.scans")} value={status ? n(status.scans) : "—"} hint={t("live.stat.scansHint")} icon={ScanSearch} />
          <Stat
            label={t("live.stat.lastScan")}
            value={<span className="text-[20px] leading-7">{status?.lastScan ? relative(status.lastScan, lang) : "—"}</span>}
            hint={status?.lastScan ? t("live.stat.lastScanHint") : t("live.stat.noScanYet")}
            icon={Activity}
          />
        </div>

        <div className="grid items-start gap-4 xl:grid-cols-12">
          <div className="xl:col-span-7">
            <Card
              title={t("live.feed.title")}
              subtitle={events.length > 0 ? t("live.feed.summary", { scans: n(totals.scans), files: n(totals.files), high: n(totals.newHighRisk) }) : t("live.feed.subtitle")}
              padded={false}
              actions={
                events.length > 0 ? (
                  <Button size="sm" variant="ghost" onClick={clear}>
                    {t("live.feed.clear")}
                  </Button>
                ) : undefined
              }
            >
              {events.length === 0 ? (
                <EmptyState icon={Activity} title={running ? t("live.feed.waitingTitle") : t("live.feed.idleTitle")} body={running ? t("live.feed.waitingBody") : t("live.feed.idleBody")} />
              ) : (
                <ol aria-live="polite" aria-label={t("live.feed.title")} className="mt-2 max-h-[520px] divide-y divide-line overflow-y-auto pb-2">
                  {events.map((e) => (
                    <EventRow key={e.id} event={e} />
                  ))}
                </ol>
              )}
              <p className="border-t border-line px-5 py-2.5 text-xs text-fg-subtle">{t("live.feed.bounded")}</p>
            </Card>
          </div>

          <div className="space-y-4 xl:col-span-5">
            <Card title={t("live.facts.title")}>
              <ul className="space-y-3">
                {FACTS.map((f) => (
                  <li key={f.key} className="flex gap-2.5 text-[13px] leading-relaxed text-fg-muted">
                    <f.icon className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
                    {t(f.key)}
                  </li>
                ))}
              </ul>
            </Card>
            <Card title={t("live.watched.title")} subtitle={status ? t("live.watched.count", { n: n(status.watched.length) }) : undefined}>
              {!status ? (
                <Skeleton className="h-10" />
              ) : status.watched.length === 0 ? (
                <p className="text-[13px] text-fg-muted">{running ? t("live.watched.none") : t("live.watched.stopped")}</p>
              ) : (
                <ul className="space-y-1.5">
                  {status.watched.map((w) => (
                    <li key={w} className="flex items-start gap-2 text-[13px]">
                      <FolderSearch className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
                      <code className="spd-mono break-all text-xs text-fg-muted">{clean(w)}</code>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}

/** Debounce from Settings (backend-persisted), or the backend default. */
async function debounceSetting(): Promise<number | undefined> {
  try {
    const v = Number(await api.getSetting("monitorDebounceMs"));
    return Number.isFinite(v) && v >= 500 ? v : undefined;
  } catch {
    return undefined;
  }
}
