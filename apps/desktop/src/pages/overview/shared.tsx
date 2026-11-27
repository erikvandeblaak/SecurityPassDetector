// Small building blocks shared by the Overview, Exposure Map, Privacy Center and Live Monitor pages.

import { AlertTriangle, ScanSearch, type LucideIcon } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { Chart, type ChartPalette, type EChartsOption } from "../../components/Chart";
import { Button, EmptyState, Notice, Skeleton } from "../../components/ui";
import { translate, useLang, type Lang, type T } from "../../i18n";
import { num } from "../../lib/format";
import type { ScanMode } from "../../lib/types";
import { useAppStore } from "../../store/app";
import { categoryAxis, clean, clip, tipNote, tipRow, tipTitle, tooltip, valueAxis, type TipParam } from "./chartkit";

type LabelNs = "category" | "agent" | "origin" | "mode" | "severity" | "status" | "confidence";

export interface Texts {
  t: T;
  lang: Lang;
  /** Label for a backend enum value; unknown values (custom categories, …) are shown as-is. */
  label: (ns: LabelNs, value: string) => string;
  n: (v: number) => string;
}

/** Translation helpers that keep their identity until the language changes (safe in useMemo deps). */
export function useTexts(): Texts {
  const lang = useLang();
  return useMemo(
    () => ({
      lang,
      t: (key, vars) => translate(lang, key, vars),
      label: (ns, value) => {
        const key = `${ns}.${value}`;
        const out = translate(lang, key);
        return out === key ? clean(value) : out;
      },
      n: (v) => num(v, lang),
    }),
    [lang],
  );
}

/** Empty state for "there is no scan yet", with a button that starts a scan. */
export function NoScan({ icon = ScanSearch, title, body, mode = "full", actionLabel }: { icon?: LucideIcon; title: string; body: string; mode?: ScanMode; actionLabel: string }) {
  const startScan = useAppStore((s) => s.startScan);
  const running = useAppStore((s) => s.scan.running);
  return (
    <div className="spd-card">
      <EmptyState
        icon={icon}
        title={title}
        body={body}
        action={
          <Button variant="primary" icon={ScanSearch} loading={running} disabled={running} onClick={() => void startScan({ mode })}>
            {actionLabel}
          </Button>
        }
      />
    </div>
  );
}

/** Skeleton shown while the first snapshot is loading. */
export function PageSkeleton({ label }: { label: string }) {
  return (
    <div className="space-y-4" role="status" aria-label={label}>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-72 lg:col-span-2" />
        <Skeleton className="h-72" />
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}

export function LoadError({ message }: { message: string }) {
  return (
    <Notice tone="danger" icon={AlertTriangle}>
      {message}
    </Notice>
  );
}

/** Quiet placeholder inside a card when a chart has nothing to show. */
export function CardEmpty({ children, height = 160 }: { children: ReactNode; height?: number }) {
  return (
    <div className="flex items-center justify-center px-4 text-center text-[13px] text-fg-muted" style={{ minHeight: height }}>
      {children}
    </div>
  );
}

/** Snapshot loading state shared by the pages: "loading" | "error" | "ready". */
export function useSnapshotState() {
  const snapshot = useAppStore((s) => s.snapshot);
  const loadError = useAppStore((s) => s.loadError);
  return { snapshot, loadError, state: snapshot ? ("ready" as const) : loadError ? ("error" as const) : ("loading" as const) };
}

/* ------------------------------------------------------------------ Horizontal bar chart */

export interface BarItem {
  key: string;
  label: string;
  value: number;
  /** Extra tooltip line (plain text; escaped). */
  note?: string;
}

function hasKey(d: unknown): d is { key: string } {
  return typeof d === "object" && d !== null && typeof (d as { key?: unknown }).key === "string";
}

/** The `key` we attach to every chart datum, or null (e.g. a click on an edge or an axis). */
export function datumKey(d: unknown): string | null {
  return hasKey(d) ? d.key : null;
}

/**
 * Ranked horizontal bars (one measure, one colour). Bars are clickable when `onPick` is given;
 * values are printed at the bar end so the chart is readable without hovering.
 */
export function HBarChart({
  items,
  unit,
  ariaLabel,
  onPick,
  color = "accent",
  labelWidth = 150,
}: {
  items: BarItem[];
  /** Unit shown in the tooltip, e.g. "findings". */
  unit: string;
  ariaLabel: string;
  onPick?: (key: string) => void;
  color?: "accent" | "sky";
  labelWidth?: number;
}) {
  const { n } = useTexts();
  const option = useMemo(
    () =>
      (p: ChartPalette): EChartsOption => ({
        grid: { left: 4, right: 44, top: 4, bottom: 4, containLabel: true },
        tooltip: tooltip(p, {
          trigger: "item",
          formatter: (x: TipParam) => {
            const it = items[x.dataIndex];
            if (!it) return "";
            return tipTitle(it.label) + tipRow(x.marker, unit, n(it.value)) + (it.note ? tipNote(it.note) : "");
          },
        }),
        xAxis: valueAxis(p, { axisLabel: { show: false }, splitLine: { show: false } }),
        yAxis: categoryAxis(p, {
          inverse: true,
          data: items.map((i) => clip(i.label, Math.floor(labelWidth / 6.2))),
          axisLine: { show: false },
          axisLabel: { color: p.muted, fontSize: 12, width: labelWidth, overflow: "truncate" },
        }),
        series: [
          {
            type: "bar",
            barMaxWidth: 14,
            barMinHeight: 2,
            itemStyle: { color: p[color], borderRadius: [0, 4, 4, 0] },
            emphasis: { itemStyle: { color: p[color], opacity: 0.8 } },
            label: { show: true, position: "right", color: p.fg, fontSize: 12, formatter: (x: TipParam) => n(items[x.dataIndex]?.value ?? 0) },
            data: items.map((i) => ({ value: i.value, key: i.key })),
          },
        ],
      }),
    [items, unit, n, color, labelWidth],
  );
  const click = useMemo(() => (onPick ? (x: { data?: unknown }) => {
    const k = datumKey(x.data);
    if (k !== null) onPick(k);
  } : undefined), [onPick]);
  return <Chart option={option} height={Math.max(96, items.length * 30 + 12)} ariaLabel={ariaLabel} onClick={click} />;
}
