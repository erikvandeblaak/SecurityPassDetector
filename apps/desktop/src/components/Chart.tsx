// Apache ECharts wrapper: tree-shaken, theme-aware (reads CSS variables), resizes with its
// container, honours reduced motion and forwards clicks (charts activate filters).

import { BarChart, GraphChart, HeatmapChart, LineChart, PieChart, ScatterChart } from "echarts/charts";
import {
  AriaComponent,
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  TooltipComponent,
  VisualMapComponent,
} from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import { useEffect, useRef } from "react";
import { useAppStore } from "../store/app";

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  GraphChart,
  HeatmapChart,
  ScatterChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  VisualMapComponent,
  AriaComponent,
  CanvasRenderer,
]);

export type EChartsOption = echarts.EChartsCoreOption;

export interface ChartPalette {
  fg: string;
  muted: string;
  subtle: string;
  line: string;
  surface: string;
  surface2: string;
  accent: string;
  sky: string;
  critical: string;
  high: string;
  medium: string;
  low: string;
  info: string;
  success: string;
  /** Categorical series colors (validated for contrast on both themes). */
  series: string[];
}

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";
}

export function readPalette(): ChartPalette {
  return {
    fg: cssVar("--spd-fg"),
    muted: cssVar("--spd-fg-muted"),
    subtle: cssVar("--spd-fg-subtle"),
    line: cssVar("--spd-line"),
    surface: cssVar("--spd-surface"),
    surface2: cssVar("--spd-surface-2"),
    accent: cssVar("--spd-accent"),
    sky: cssVar("--spd-sky"),
    critical: cssVar("--spd-critical"),
    high: cssVar("--spd-high"),
    medium: cssVar("--spd-medium"),
    low: cssVar("--spd-low"),
    info: cssVar("--spd-info"),
    success: cssVar("--spd-success"),
    series: [cssVar("--spd-accent"), cssVar("--spd-sky"), "#a78bfa", "#f472b6", "#fb923c", "#facc15", "#4ade80", "#94a3b8"],
  };
}

/** Shared base option (fonts, tooltip, axis styling). */
export function baseOption(p: ChartPalette): EChartsOption {
  return {
    backgroundColor: "transparent",
    textStyle: { fontFamily: "Inter Variable, Segoe UI, sans-serif", color: p.muted },
    aria: { enabled: true, decal: { show: false } },
    tooltip: {
      backgroundColor: p.surface,
      borderColor: p.line,
      textStyle: { color: p.fg, fontSize: 12 },
      extraCssText: "border-radius:10px;box-shadow:0 10px 30px -12px rgba(0,0,0,.5);",
    },
  };
}

export function Chart({
  option,
  height = 260,
  onClick,
  ariaLabel,
  className,
}: {
  /** Build the option from the current palette (re-run on theme change). */
  option: (p: ChartPalette) => EChartsOption;
  height?: number | string;
  onClick?: (params: { name: string; seriesName?: string; data?: unknown; dataIndex: number; value?: unknown }) => void;
  ariaLabel: string;
  className?: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const inst = useRef<echarts.ECharts | null>(null);
  const theme = useAppStore((s) => s.theme);
  const clickRef = useRef(onClick);
  clickRef.current = onClick;

  useEffect(() => {
    if (!el.current) return;
    const chart = echarts.init(el.current, undefined, { renderer: "canvas" });
    inst.current = chart;
    chart.on("click", (params) => clickRef.current?.(params as never));
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      chart.dispose();
      inst.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = inst.current;
    if (!chart) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const p = readPalette();
    chart.setOption({ ...baseOption(p), animation: !reduced, animationDuration: 500, ...option(p) }, { notMerge: true });
    chart.getZr().setCursorStyle(onClick ? "pointer" : "default");
  }, [option, theme, onClick]);

  return <div ref={el} role="img" aria-label={ariaLabel} className={className} style={{ height, width: "100%" }} />;
}
