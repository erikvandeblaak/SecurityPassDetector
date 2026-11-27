// ECharts cards of the Overview dashboard. Every option builder is memoized (the Chart wrapper
// re-applies the option whenever its identity changes) and every clickable segment navigates to
// the Findings Explorer with the matching filter.

import { useCallback, useMemo } from "react";
import { Chart, type ChartPalette, type EChartsOption } from "../../components/Chart";
import { Badge, Card, cx, SEV_ICON, SEV_VAR } from "../../components/ui";
import type { TKey } from "../../i18n";
import { countBy } from "../../lib/findings";
import { duration, pct, projectName } from "../../lib/format";
import { SEVERITIES, type Finding, type Severity } from "../../lib/types";
import { useAppStore } from "../../store/app";
import { categoryAxis, clip, tipNote, tipRow, tipTitle, tooltip, valueAxis, type TipParam } from "./chartkit";
import { CONFIDENCE_LEVELS, confidenceDistribution, topEntries, type Bucket, type Granularity, type RunPoint, type SevCounts, type Timeline } from "./data";
import { CardEmpty, datumKey, HBarChart, useTexts, type BarItem } from "./shared";

/** "Current" (latest snapshot) vs "History" (scan runs) marker shown in every card header. */
export function Scope({ kind }: { kind: "current" | "history" }) {
  const { t } = useTexts();
  return (
    <Badge tone={kind === "current" ? "accent" : "sky"}>
      <span title={t(kind === "current" ? "overview.scope.currentHint" : "overview.scope.historyHint")}>{t(kind === "current" ? "overview.scope.current" : "overview.scope.history")}</span>
    </Badge>
  );
}

function isSeverity(s: string | null): s is Severity {
  return s !== null && (SEVERITIES as string[]).includes(s);
}

/* ------------------------------------------------------------------ Severity */

export function SeverityCard({ counts, total }: { counts: SevCounts; total: number }) {
  const { t, n } = useTexts();
  const goFindings = useAppStore((s) => s.goFindings);
  const option = useMemo(
    () =>
      (p: ChartPalette): EChartsOption => ({
        tooltip: tooltip(p, {
          trigger: "item",
          formatter: (x: TipParam) => {
            const sev = datumKey(x.data);
            if (!isSeverity(sev)) return "";
            return tipTitle(x.name) + tipRow(x.marker, t("overview.unit.findings"), n(counts[sev])) + tipNote(t("overview.tip.share", { pct: pct(counts[sev], total) }));
          },
        }),
        series: [
          {
            type: "pie",
            radius: ["62%", "88%"],
            avoidLabelOverlap: false,
            label: { show: false },
            itemStyle: { borderColor: p.surface, borderWidth: 2 },
            emphasis: { scaleSize: 4 },
            data: SEVERITIES.filter((s) => counts[s] > 0).map((s) => ({ name: t(`severity.${s}`), value: counts[s], key: s, itemStyle: { color: p[s] } })),
          },
        ],
      }),
    [counts, total, t, n],
  );
  const click = useCallback(
    (x: { data?: unknown }) => {
      const sev = datumKey(x.data);
      if (isSeverity(sev)) goFindings({ severity: [sev] });
    },
    [goFindings],
  );
  return (
    <Card title={t("overview.severity.title")} subtitle={t("overview.severity.subtitle")} actions={<Scope kind="current" />}>
      {total === 0 ? (
        <CardEmpty>{t("overview.empty.noFindings")}</CardEmpty>
      ) : (
        <div className="flex items-center gap-5">
          <div className="relative w-[168px] shrink-0">
            <Chart option={option} height={168} onClick={click} ariaLabel={t("overview.severity.aria", { total: n(total) })} />
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-semibold tabular-nums leading-none">{n(total)}</span>
              <span className="mt-1 text-[11px] text-fg-muted">{t("overview.unit.findings")}</span>
            </div>
          </div>
          <ul className="min-w-0 flex-1 space-y-0.5">
            {SEVERITIES.map((s) => {
              const Icon = SEV_ICON[s];
              return (
                <li key={s}>
                  <button
                    type="button"
                    disabled={counts[s] === 0}
                    onClick={() => goFindings({ severity: [s] })}
                    className={cx("flex h-8 w-full items-center gap-2 rounded-lg px-2 text-[13px] transition-colors", counts[s] === 0 ? "opacity-45" : "hover:bg-surface-2")}
                  >
                    <Icon className="size-3.5 shrink-0" style={{ color: SEV_VAR[s] }} aria-hidden />
                    <span className="flex-1 truncate text-left">{t(`severity.${s}`)}</span>
                    <span className="font-semibold tabular-nums">{n(counts[s])}</span>
                    <span className="w-9 text-right text-xs tabular-nums text-fg-subtle">{pct(counts[s], total)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ Category / projects / confidence */

export function CategoryCard({ findings }: { findings: Finding[] }) {
  const { t, label } = useTexts();
  const goFindings = useAppStore((s) => s.goFindings);
  const items = useMemo<BarItem[]>(() => topEntries(countBy(findings, (f) => f.category), 10).top.map((e) => ({ key: e.key, label: label("category", e.key), value: e.count })), [findings, label]);
  const pick = useCallback((key: string) => goFindings({ category: [key] }), [goFindings]);
  return (
    <Card title={t("overview.category.title")} subtitle={t("overview.category.subtitle")} actions={<Scope kind="current" />}>
      {items.length === 0 ? <CardEmpty>{t("overview.empty.noFindings")}</CardEmpty> : <HBarChart items={items} unit={t("overview.unit.findings")} ariaLabel={t("overview.category.aria")} onPick={pick} labelWidth={120} />}
    </Card>
  );
}

export function ProjectsCard({ findings }: { findings: Finding[] }) {
  const { t, n } = useTexts();
  const goFindings = useAppStore((s) => s.goFindings);
  const { items, rest, restKeys, unassigned } = useMemo(() => {
    const top = topEntries(countBy(findings, (f) => f.project), 8);
    return {
      items: top.top.map<BarItem>((e) => ({ key: e.key, label: projectName(e.key), value: e.count, note: e.key })),
      rest: top.rest,
      restKeys: top.restKeys,
      unassigned: findings.filter((f) => !f.project).length,
    };
  }, [findings]);
  const pick = useCallback((key: string) => goFindings({ project: key }), [goFindings]);
  return (
    <Card title={t("overview.projects.title")} subtitle={t("overview.projects.subtitle")} actions={<Scope kind="current" />}>
      {items.length === 0 ? (
        <CardEmpty>{t("overview.projects.empty")}</CardEmpty>
      ) : (
        <>
          <HBarChart items={items} unit={t("overview.unit.findings")} ariaLabel={t("overview.projects.aria")} onPick={pick} color="sky" labelWidth={130} />
          {(restKeys > 0 || unassigned > 0) && (
            <p className="mt-2 text-xs text-fg-subtle">
              {restKeys > 0 && t("overview.projects.more", { projects: n(restKeys), findings: n(rest) })}
              {restKeys > 0 && unassigned > 0 && " · "}
              {unassigned > 0 && t("overview.projects.unassigned", { n: n(unassigned) })}
            </p>
          )}
        </>
      )}
    </Card>
  );
}

export function ConfidenceCard({ findings }: { findings: Finding[] }) {
  const { t } = useTexts();
  const items = useMemo<BarItem[]>(() => {
    const d = confidenceDistribution(findings);
    return CONFIDENCE_LEVELS.map((l) => ({ key: l, label: t(`confidence.${l}`), value: d[l] }));
  }, [findings, t]);
  return (
    <Card title={t("overview.confidence.title")} subtitle={t("overview.confidence.subtitle")} actions={<Scope kind="current" />}>
      {findings.length === 0 ? (
        <CardEmpty>{t("overview.empty.noFindings")}</CardEmpty>
      ) : (
        <>
          <HBarChart items={items} unit={t("overview.unit.findings")} ariaLabel={t("overview.confidence.aria")} labelWidth={84} />
          <p className="mt-2 text-xs text-fg-subtle">{t("overview.confidence.note")}</p>
        </>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ Exposure timeline */

function bucketLabel(b: Bucket, g: Granularity, lang: string): string {
  const d = new Date(`${b.from}T00:00:00Z`);
  const locale = lang === "nl" ? "nl-NL" : "en-GB";
  if (g === "month") return new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(d);
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(d);
}

function bucketTitle(b: Bucket, g: Granularity, lang: string): string {
  const locale = lang === "nl" ? "nl-NL" : "en-GB";
  const full = (day: string) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
  if (g === "day") return full(b.from);
  if (g === "week") return `${full(b.from)} – ${full(b.to)}`;
  return bucketLabel(b, g, lang);
}

// Critical sits on the baseline, where the eye compares heights most easily.
const STACK_ORDER: Severity[] = ["critical", "high", "medium", "low", "info"];
const GRANULARITY_KEY: Record<Granularity, TKey> = { day: "overview.timeline.perDay", week: "overview.timeline.perWeek", month: "overview.timeline.perMonth" };

export function TimelineCard({ timeline }: { timeline: Timeline }) {
  const { t, n, lang } = useTexts();
  const goFindings = useAppStore((s) => s.goFindings);
  const { buckets, granularity } = timeline;
  const option = useMemo(
    () =>
      (p: ChartPalette): EChartsOption => ({
        grid: { left: 4, right: 8, top: 34, bottom: buckets.length > 70 ? 28 : 4, containLabel: true },
        legend: { top: 0, left: 0, icon: "roundRect", itemWidth: 10, itemHeight: 10, itemGap: 14, textStyle: { color: p.muted, fontSize: 12 } },
        tooltip: tooltip(p, {
          trigger: "axis",
          axisPointer: { type: "shadow", shadowStyle: { color: p.line, opacity: 0.35 } },
          formatter: (xs: TipParam[]) => {
            const b = buckets[xs[0]?.dataIndex ?? -1];
            if (!b) return "";
            const rows = xs
              .filter((x) => typeof x.value === "number" && x.value > 0)
              .reverse()
              .map((x) => tipRow(x.marker, x.seriesName ?? "", n(Number(x.value))))
              .join("");
            return tipTitle(bucketTitle(b, granularity, lang)) + rows + tipRow("", t("misc.total"), n(b.total));
          },
        }),
        xAxis: categoryAxis(p, { data: buckets.map((b) => bucketLabel(b, granularity, lang)), axisLabel: { color: p.muted, fontSize: 11, hideOverlap: true } }),
        yAxis: valueAxis(p),
        dataZoom: buckets.length > 70 ? [{ type: "inside" }, { type: "slider", height: 14, bottom: 4, borderColor: p.line, textStyle: { color: p.subtle, fontSize: 10 }, brushSelect: false }] : [],
        series: STACK_ORDER.map((s) => ({
          name: t(`severity.${s}`),
          type: "bar",
          stack: "sev",
          barMaxWidth: 22,
          itemStyle: { color: p[s], borderColor: p.surface, borderWidth: buckets.length > 70 ? 0 : 1 },
          emphasis: { focus: "series" },
          data: buckets.map((b) => ({ value: b.counts[s], key: s })),
        })),
      }),
    [buckets, granularity, lang, t, n],
  );
  const click = useCallback(
    (x: { data?: unknown; dataIndex: number }) => {
      const b = buckets[x.dataIndex];
      const sev = datumKey(x.data);
      if (b && isSeverity(sev)) goFindings({ from: b.from, to: b.to, severity: [sev] });
    },
    [buckets, goFindings],
  );
  return (
    <Card title={t("overview.timeline.title")} subtitle={`${t("overview.timeline.subtitle")} · ${t(GRANULARITY_KEY[granularity])}`} actions={<Scope kind="current" />}>
      {buckets.length === 0 ? (
        <CardEmpty height={240}>{t("overview.timeline.empty")}</CardEmpty>
      ) : (
        <Chart option={option} height={260} onClick={click} ariaLabel={t("overview.timeline.aria", { buckets: n(buckets.length) })} />
      )}
      {timeline.undated > 0 && <p className="mt-2 text-xs text-fg-subtle">{t("overview.timeline.undated", { n: n(timeline.undated) })}</p>}
    </Card>
  );
}

/* ------------------------------------------------------------------ Scan history */

export function HistoryCard({ points }: { points: RunPoint[] }) {
  const { t, n, lang, label } = useTexts();
  const option = useMemo(
    () =>
      (p: ChartPalette): EChartsOption => {
        const fmt = new Intl.DateTimeFormat(lang === "nl" ? "nl-NL" : "en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
        const when = (r: RunPoint) => {
          const d = new Date(r.finishedAt || r.startedAt);
          return Number.isNaN(d.getTime()) ? `#${r.id}` : fmt.format(d);
        };
        return {
          grid: { left: 4, right: 8, top: 34, bottom: 4, containLabel: true },
          legend: { top: 0, left: 0, icon: "roundRect", itemWidth: 10, itemHeight: 10, itemGap: 14, textStyle: { color: p.muted, fontSize: 12 } },
          tooltip: tooltip(p, {
            trigger: "axis",
            axisPointer: { type: "shadow", shadowStyle: { color: p.line, opacity: 0.35 } },
            formatter: (xs: TipParam[]) => {
              const r = points[xs[0]?.dataIndex ?? -1];
              if (!r) return "";
              const started = Date.parse(r.startedAt);
              const finished = Date.parse(r.finishedAt);
              const took = Number.isNaN(started) || Number.isNaN(finished) ? "" : ` · ${duration(Math.max(0, finished - started))}`;
              return (
                tipTitle(`${when(r)} · ${label("mode", r.mode)}${took}`) +
                xs.map((x) => tipRow(x.marker, x.seriesName ?? "", n(Number(x.value ?? 0)))).join("") +
                tipNote(t("overview.history.tipFindings", { n: n(r.findings) })) +
                (r.cancelled ? tipNote(t("overview.history.cancelled")) : "")
              );
            },
          }),
          xAxis: categoryAxis(p, { data: points.map((r) => clip(when(r), 18)), axisLabel: { color: p.muted, fontSize: 11, hideOverlap: true } }),
          yAxis: valueAxis(p),
          series: [
            { name: t("overview.history.new"), type: "bar", barMaxWidth: 12, barGap: "20%", itemStyle: { color: p.sky, borderRadius: [3, 3, 0, 0] }, data: points.map((r) => r.newSecrets) },
            { name: t("overview.history.resolved"), type: "bar", barMaxWidth: 12, itemStyle: { color: p.success, borderRadius: [3, 3, 0, 0] }, data: points.map((r) => r.closed) },
          ],
        };
      },
    [points, lang, t, n, label],
  );
  return (
    <Card title={t("overview.history.title")} subtitle={t("overview.history.subtitle")} actions={<Scope kind="history" />}>
      {points.length === 0 ? <CardEmpty height={220}>{t("overview.history.empty")}</CardEmpty> : <Chart option={option} height={220} ariaLabel={t("overview.history.aria", { runs: n(points.length) })} />}
      <p className="mt-2 text-xs text-fg-subtle">{t("overview.history.note")}</p>
    </Card>
  );
}
