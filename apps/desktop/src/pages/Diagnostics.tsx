// Diagnostics: engine state, scan history with throughput, and the issues of the last scan.
// Issue paths and messages originate from scanned files and are rendered as text nodes only.

import { Activity, BookOpen, CheckCircle2, ChevronRight, Database, History, RefreshCw, Stethoscope } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Chart, type ChartPalette, type EChartsOption } from "../components/Chart";
import { Badge, Button, Card, cx, EmptyState, Notice, PageHeader, Skeleton, Stat } from "../components/ui";
import { useLang, useT, type T, type TKey } from "../i18n";
import { api, errMsg } from "../lib/api";
import { bytes, dateTime, duration, num } from "../lib/format";
import type { Diagnostics as DiagnosticsDto, RunInfo } from "../lib/types";
import { useAppStore } from "../store/app";
import { groupIssues, isKnownKind, perfSeries, throughput, type IssueGroup } from "./diagnostics/helpers";

const RUNS_COLLAPSED = 12;
const ISSUES_SHOWN = 50;

function modeLabel(t: T, mode: string): string {
  const key = `mode.${mode}`;
  const v = t(key as TKey);
  return v === key ? mode : v;
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-line/60 py-3 last:border-0 md:grid-cols-[220px_minmax(0,1fr)] md:gap-4">
      <dt className="text-[13px] text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-[13px] text-fg">
        {children}
        {hint && <p className="mt-1 text-xs leading-relaxed text-fg-muted">{hint}</p>}
      </dd>
    </div>
  );
}

function RunsTable({ runs }: { runs: RunInfo[] }) {
  const t = useT();
  const lang = useLang();
  const [all, setAll] = useState(false);
  const sorted = useMemo(() => [...runs].sort((x, y) => y.id - x.id), [runs]);
  const shown = all ? sorted : sorted.slice(0, RUNS_COLLAPSED);
  const th = "px-4 py-2.5 text-[11px] font-medium uppercase tracking-[0.06em] text-fg-subtle";
  const num_ = "px-4 py-2.5 text-right tabular-nums";
  return (
    <>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[860px] border-collapse text-[13px]">
          <caption className="sr-only">{t("diagnostics.runs.caption")}</caption>
          <thead>
            <tr className="border-y border-line">
              <th scope="col" className={cx(th, "text-left")}>
                {t("diagnostics.runs.when")}
              </th>
              <th scope="col" className={cx(th, "text-left")}>
                {t("diagnostics.runs.mode")}
              </th>
              <th scope="col" className={cx(th, "text-right")}>
                {t("diagnostics.runs.files")}
              </th>
              <th scope="col" className={cx(th, "text-right")}>
                {t("diagnostics.runs.unchanged")}
              </th>
              <th scope="col" className={cx(th, "text-right")}>
                {t("diagnostics.runs.bytes")}
              </th>
              <th scope="col" className={cx(th, "text-right")}>
                {t("diagnostics.runs.duration")}
              </th>
              <th scope="col" className={cx(th, "text-right")}>
                {t("diagnostics.runs.speed")}
              </th>
              <th scope="col" className={cx(th, "text-right")}>
                {t("diagnostics.runs.findings")}
              </th>
              <th scope="col" className={cx(th, "text-left")}>
                {t("diagnostics.runs.state")}
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const speed = throughput(r);
              return (
                <tr key={r.id} className="border-b border-line/60 last:border-0">
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <span className="mr-2 text-fg-subtle tabular-nums">#{r.id}</span>
                    {dateTime(r.finished_at, lang)}
                  </td>
                  <td className="px-4 py-2.5">{modeLabel(t, r.mode)}</td>
                  <td className={num_}>{num(r.files_scanned, lang)}</td>
                  <td className={cx(num_, "text-fg-muted")}>{num(r.files_unchanged, lang)}</td>
                  <td className={num_}>{bytes(r.bytes)}</td>
                  <td className={num_}>{duration(r.duration_ms)}</td>
                  <td className={num_}>{speed > 0 ? `${speed.toFixed(1)} MB/s` : "—"}</td>
                  <td className={num_}>{num(r.findings, lang)}</td>
                  <td className="px-4 py-2.5">{r.cancelled ? <Badge tone="warn">{t("diagnostics.runs.cancelled")}</Badge> : <Badge tone="success">{t("diagnostics.runs.completed")}</Badge>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {runs.length > RUNS_COLLAPSED && (
        <div className="border-t border-line px-4 py-2">
          <Button variant="ghost" size="sm" onClick={() => setAll((v) => !v)} aria-expanded={all}>
            {all ? t("diagnostics.runs.showFewer") : t("diagnostics.runs.showAll", { n: runs.length })}
          </Button>
        </div>
      )}
    </>
  );
}

function PerfChart({ runs }: { runs: RunInfo[] }) {
  const t = useT();
  const lang = useLang();
  const points = useMemo(() => perfSeries(runs), [runs]);
  const option = useMemo(
    () =>
      (p: ChartPalette): EChartsOption => ({
        grid: { left: 8, right: 12, top: 28, bottom: 4, containLabel: true },
        tooltip: {
          trigger: "axis",
          renderMode: "richText",
          axisPointer: { type: "shadow", shadowStyle: { color: p.surface2, opacity: 0.5 } },
          backgroundColor: p.surface,
          borderColor: p.line,
          textStyle: { color: p.fg, fontSize: 12 },
          valueFormatter: (v: unknown) => (typeof v === "number" ? `${v.toFixed(1)} MB/s` : "—"),
        },
        xAxis: {
          type: "category",
          // Labels are built here from numeric ids and known mode names only.
          data: points.map((x) => `#${x.id} · ${modeLabel(t, x.mode)}`),
          axisLine: { lineStyle: { color: p.line } },
          axisTick: { show: false },
          axisLabel: { color: p.muted, fontSize: 11, hideOverlap: true, formatter: (v: string) => v.split(" · ")[0] ?? v },
        },
        yAxis: {
          type: "value",
          name: t("diagnostics.perf.axis"),
          nameTextStyle: { color: p.muted, fontSize: 11, align: "left" },
          splitLine: { lineStyle: { color: p.line, opacity: 0.6 } },
          axisLabel: { color: p.muted, fontSize: 11 },
        },
        series: [
          {
            type: "bar",
            name: t("diagnostics.perf.axis"),
            data: points.map((x) => x.mbps),
            barMaxWidth: 18,
            barCategoryGap: "35%",
            itemStyle: { color: p.accent, borderRadius: [4, 4, 0, 0] },
            emphasis: { itemStyle: { color: p.sky } },
          },
        ],
      }),
    // `lang` re-labels the modes; `t` itself is a fresh function on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [points, lang],
  );
  if (points.filter((x) => x.mbps > 0).length === 0) return <p className="py-8 text-center text-[13px] text-fg-muted">{t("diagnostics.perf.empty")}</p>;
  return <Chart option={option} height={240} ariaLabel={t("diagnostics.perf.aria")} />;
}

function IssueSection({ group }: { group: IssueGroup }) {
  const t = useT();
  const lang = useLang();
  const kind = isKnownKind(group.kind) ? group.kind : "other";
  const shown = group.issues.slice(0, ISSUES_SHOWN);
  return (
    <details className="group border-b border-line/60 last:border-0">
      <summary className="flex cursor-pointer list-none items-start gap-3 px-5 py-3.5 hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="mt-0.5 size-4 shrink-0 text-fg-subtle transition-transform group-open:rotate-90" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2 text-[13px] font-semibold">
            {t(`diagnostics.issues.kind.${kind}`)}
            <Badge tone={kind === "unreadable" || kind === "decompression" ? "warn" : "neutral"}>{t("diagnostics.issues.count", { n: num(group.issues.length, lang) })}</Badge>
          </span>
          <span className="mt-1 block text-xs leading-relaxed text-fg-muted">{t(`diagnostics.issues.explain.${kind}`)}</span>
        </span>
      </summary>
      <ul className="space-y-2 px-5 pb-4 pl-12">
        {shown.map((i, n) => (
          <li key={n} className="text-[12px]">
            <code className="spd-mono break-all text-fg">{i.path}</code>
            {i.line != null && i.line > 0 && <span className="ml-2 text-fg-subtle">{t("diagnostics.issues.line", { n: i.line })}</span>}
            {i.message && <span className="mt-0.5 block whitespace-pre-wrap break-words text-fg-muted">{i.message}</span>}
          </li>
        ))}
        {group.issues.length > shown.length && <li className="text-xs text-fg-subtle">{t("diagnostics.issues.more", { n: num(group.issues.length - shown.length, lang) })}</li>}
      </ul>
    </details>
  );
}

export default function Diagnostics() {
  const t = useT();
  const lang = useLang();
  const lastScan = useAppStore((s) => s.scan.last);
  const [data, setData] = useState<DiagnosticsDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.diagnostics());
      setError(null);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, []);

  // Reload when a scan finishes so history and issues stay current.
  useEffect(() => {
    void load();
  }, [load, lastScan]);

  const groups = useMemo(() => groupIssues(data?.issues ?? []), [data]);

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Stethoscope}
        title={t("diagnostics.title")}
        subtitle={t("diagnostics.subtitle")}
        actions={
          <Button icon={RefreshCw} loading={loading} onClick={() => void load()}>
            {t("actions.refresh")}
          </Button>
        }
      />
      {error && <Notice tone="danger">{t("diagnostics.loadFailed", { error })}</Notice>}

      {!data ? (
        error ? null : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-28" />
              ))}
            </div>
            <Skeleton className="h-64" />
          </div>
        )
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Stat label={t("diagnostics.stat.database")} value={bytes(data.databaseBytes)} hint={t("diagnostics.stat.databaseHint")} icon={Database} />
            <Stat
              label={t("diagnostics.stat.rules")}
              value={num(data.rules, lang)}
              hint={data.ruleError ? t("diagnostics.stat.rulesError") : t("diagnostics.stat.rulesOk")}
              icon={BookOpen}
              tone={data.ruleError ? "var(--spd-high)" : undefined}
            />
            <Stat label={t("diagnostics.stat.scans")} value={num(data.runs.length, lang)} hint={t("diagnostics.stat.scansHint")} icon={History} />
            <Stat
              label={t("diagnostics.stat.monitor")}
              value={data.monitorRunning ? t("diagnostics.stat.monitorOn") : t("diagnostics.stat.monitorOff")}
              hint={t("diagnostics.stat.monitorHint")}
              icon={Activity}
              tone={data.monitorRunning ? "var(--spd-success)" : undefined}
            />
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <Card title={t("diagnostics.system.title")}>
              <dl>
                <Row label={t("diagnostics.system.dataDir")}>
                  <code className="spd-mono break-all text-[12px]">{data.dataDir}</code>
                </Row>
                <Row label={t("diagnostics.system.key")} hint={t("diagnostics.system.keyHint")}>
                  {data.keyPresent ? <Badge tone="success">{t("diagnostics.system.keyPresent")}</Badge> : <Badge>{t("diagnostics.system.keyMissing")}</Badge>}
                </Row>
                <Row label={t("diagnostics.system.os")}>
                  <span className="spd-mono text-[12px]">{data.os}</span>
                </Row>
                <Row label={t("diagnostics.system.arch")}>
                  <span className="spd-mono text-[12px]">{data.arch}</span>
                </Row>
                <Row label={t("diagnostics.system.threads")}>
                  <span className="tabular-nums">{data.threads}</span>
                </Row>
                {data.ruleError && (
                  <Row label={t("diagnostics.system.ruleError")}>
                    <span className="whitespace-pre-wrap break-words text-high">{data.ruleError}</span>
                  </Row>
                )}
              </dl>
            </Card>
            <Card title={t("diagnostics.perf.title")} subtitle={t("diagnostics.perf.subtitle")}>
              <PerfChart runs={data.runs} />
            </Card>
          </div>

          <Card title={t("diagnostics.runs.title")} subtitle={t("diagnostics.runs.subtitle")} padded={false}>
            {data.runs.length === 0 ? <EmptyState icon={History} title={t("diagnostics.runs.empty")} body={t("diagnostics.runs.emptyBody")} /> : <RunsTable runs={data.runs} />}
          </Card>

          <Card title={t("diagnostics.issues.title")} subtitle={t("diagnostics.issues.subtitle")} padded={false}>
            {groups.length === 0 ? (
              <EmptyState icon={CheckCircle2} title={t("diagnostics.issues.empty")} body={t("diagnostics.issues.emptyBody")} />
            ) : (
              <div className="mt-3 border-t border-line">
                {groups.map((g) => (
                  <IssueSection key={g.kind} group={g} />
                ))}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
