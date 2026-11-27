// Force-directed ECharts graph of the exposure map. Selection lives outside the option on purpose:
// changing the option would restart the force layout and reset the user's zoom / pan.

import { useCallback, useMemo } from "react";
import { Chart, type ChartPalette, type EChartsOption } from "../../components/Chart";
import { clip, tipNote, tipRow, tipTitle, tooltip, type TipParam } from "../overview/chartkit";
import { datumKey, useTexts } from "../overview/shared";
import { nodeSize, type ExposureGraph, type GraphNode, type NodeKind } from "./graph";

export const KIND_SYMBOL: Record<NodeKind, string> = { agent: "roundRect", project: "diamond", session: "triangle", secret: "circle" };

/** Localised node label (agent ids and placeholder projects are translated here). */
export function useNodeLabel(): (n: GraphNode) => string {
  const { t, label } = useTexts();
  return useCallback(
    (n: GraphNode) => {
      if (n.kind === "agent") return label("agent", n.raw);
      if (n.placeholder === "none") return t("exposureMap.node.noProject");
      if (n.placeholder === "other") return t("exposureMap.node.otherProjects");
      return n.label;
    },
    [t, label],
  );
}

export function GraphView({ graph, onSelect, height }: { graph: ExposureGraph; onSelect: (id: string) => void; height: number }) {
  const { t, n, label } = useTexts();
  const nodeLabel = useNodeLabel();
  const option = useMemo(
    () =>
      (p: ChartPalette): EChartsOption => {
        const { nodes, links } = graph;
        const dense = nodes.length > 160;
        const reduced = typeof window !== "undefined" && (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
        const labels = nodes.map((x) => clip(nodeLabel(x), 30));
        return {
          tooltip: tooltip(p, {
            trigger: "item",
            formatter: (x: TipParam) => {
              const node = graph.byId.get(datumKey(x.data) ?? "");
              if (!node) return "";
              const head = tipTitle(`${t(`exposureMap.kind.${node.kind}`)} · ${nodeLabel(node)}`);
              const rows = tipRow("", t("exposureMap.detail.riskLevel"), `${label("severity", node.level)} (${node.score}/100)`) + tipRow("", t("exposureMap.detail.occurrences"), n(node.occurrences));
              const s = node.secret;
              const spread = s ? tipRow("", t("exposureMap.detail.sessions"), n(s.sessions)) + tipRow("", t("exposureMap.detail.projects"), n(s.projects)) + tipRow("", t("exposureMap.detail.agents"), n(s.agents)) : "";
              return head + rows + spread + (s?.reused ? tipNote(t("exposureMap.reuse.flag")) : "");
            },
          }),
          series: [
            {
              type: "graph",
              layout: "force",
              roam: true,
              draggable: !dense,
              zoom: dense ? 0.7 : 0.95,
              scaleLimit: { min: 0.2, max: 8 },
              selectedMode: "single",
              // Above ~160 nodes the layout is computed up-front instead of animated frame by frame.
              force: { repulsion: dense ? 70 : 150, edgeLength: dense ? [24, 80] : [40, 120], gravity: dense ? 0.12 : 0.07, friction: 0.5, layoutAnimation: !dense && !reduced },
              animation: !reduced,
              label: { show: true, position: "right", distance: 4, color: p.muted, fontSize: 10, formatter: (x: TipParam) => labels[x.dataIndex] ?? "" },
              labelLayout: { hideOverlap: true },
              lineStyle: { color: p.subtle, opacity: 0.35, width: 1 },
              emphasis: { focus: "adjacency", label: { show: true, color: p.fg }, lineStyle: { width: 2, opacity: 0.9, color: p.accent } },
              blur: { itemStyle: { opacity: 0.25 }, lineStyle: { opacity: 0.08 }, label: { opacity: 0.25 } },
              select: { itemStyle: { borderColor: p.fg, borderWidth: 3, shadowBlur: 10, shadowColor: p.accent }, label: { show: true, color: p.fg, fontWeight: 600 } },
              data: nodes.map((x) => {
                const color = p[x.level];
                const structural = x.kind !== "secret";
                return {
                  name: x.id,
                  key: x.id,
                  value: x.occurrences,
                  symbol: KIND_SYMBOL[x.kind],
                  symbolSize: nodeSize(x),
                  // Secrets are filled with their risk colour; structure nodes are outlined so the
                  // credentials stay the visual focus. Reused credentials carry a bright ring.
                  itemStyle: structural ? { color: p.surface2, borderColor: color, borderWidth: 2 } : { color, borderColor: x.secret?.reused ? p.fg : p.surface, borderWidth: x.secret?.reused ? 2 : 1 },
                  label: { show: x.kind === "agent" || x.kind === "project" || (!dense && x.kind === "secret") || Boolean(x.secret?.reused), fontSize: x.kind === "agent" ? 12 : 10, color: x.kind === "agent" ? p.fg : p.muted },
                };
              }),
              links: links.map((l) => ({ source: l.source, target: l.target, lineStyle: { width: Math.min(4, 1 + Math.log2(l.weight)) } })),
            },
          ],
        };
      },
    [graph, t, n, label, nodeLabel],
  );
  const click = useCallback(
    (x: { data?: unknown }) => {
      const id = datumKey(x.data);
      if (id !== null && graph.byId.has(id)) onSelect(id);
    },
    [graph, onSelect],
  );
  return (
    <Chart
      option={option}
      height={height}
      onClick={click}
      ariaLabel={t("exposureMap.graph.aria", { secrets: n(graph.shown.secrets), sessions: n(graph.shown.sessions), projects: n(graph.shown.projects) })}
    />
  );
}
