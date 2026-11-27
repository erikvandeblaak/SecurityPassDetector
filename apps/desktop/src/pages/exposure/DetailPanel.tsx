// Side panel of the Exposure Map: details of the selected node and its direct neighbours.

import { Bot, Circle, Diamond, ExternalLink, Filter, KeyRound, MousePointerClick, Repeat2, Square, Triangle, X, type LucideIcon } from "lucide-react";
import { useMemo } from "react";
import { Button, IconButton, Masked, Notice, RiskScore, SeverityBadge } from "../../components/ui";
import type { TKey } from "../../i18n";
import { dateOnly } from "../../lib/format";
import type { AgentId } from "../../lib/types";
import { useAppStore, type FindingFilter } from "../../store/app";
import { clean } from "../overview/chartkit";
import { useTexts } from "../overview/shared";
import { useNodeLabel } from "./GraphView";
import type { ExposureGraph, GraphNode, NodeKind } from "./graph";

export const KIND_ICON: Record<NodeKind, LucideIcon> = { agent: Square, project: Diamond, session: Triangle, secret: Circle };
const KIND_ORDER: NodeKind[] = ["agent", "project", "session", "secret"];
const KIND_PLURAL: Record<NodeKind, TKey> = { agent: "exposureMap.detail.agents", project: "exposureMap.detail.projects", session: "exposureMap.detail.sessions", secret: "exposureMap.detail.secrets" };
const MAX_LINKED = 10;

function isAgent(s: string): s is AgentId {
  return s === "claude_code" || s === "codex" || s === "custom";
}

/** Findings Explorer filter matching a node, or null when there is none (placeholder nodes). */
export function nodeFilter(n: GraphNode): FindingFilter | null {
  if (n.kind === "secret") return { fingerprint: n.raw };
  if (n.kind === "session") return { session: n.raw };
  if (n.kind === "agent") return isAgent(n.raw) ? { agent: [n.raw] } : null;
  return n.placeholder ? null : { project: n.raw };
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 text-[13px]">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="min-w-0 truncate text-right font-medium tabular-nums">{children}</dd>
    </div>
  );
}

function Linked({ graph, node, onSelect }: { graph: ExposureGraph; node: GraphNode; onSelect: (id: string) => void }) {
  const { t, n } = useTexts();
  const nodeLabel = useNodeLabel();
  const byKind = useMemo(() => {
    const out = new Map<NodeKind, GraphNode[]>();
    for (const id of graph.neighbors.get(node.id) ?? []) {
      const x = graph.byId.get(id);
      if (!x) continue;
      const list = out.get(x.kind) ?? [];
      list.push(x);
      out.set(x.kind, list);
    }
    for (const list of out.values()) list.sort((a, b) => b.score - a.score || b.occurrences - a.occurrences);
    return out;
  }, [graph, node]);
  if (byKind.size === 0) return null;
  return (
    <div className="space-y-3">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-fg-muted">{t("exposureMap.detail.linked")}</h3>
      {KIND_ORDER.filter((k) => byKind.has(k)).map((k) => {
        const list = byKind.get(k) ?? [];
        const Icon = KIND_ICON[k];
        return (
          <div key={k}>
            <div className="mb-1 flex items-center gap-1.5 text-xs text-fg-muted">
              <Icon className="size-3" aria-hidden />
              {t(KIND_PLURAL[k])} · {n(list.length)}
            </div>
            <ul className="space-y-0.5">
              {list.slice(0, MAX_LINKED).map((x) => (
                <li key={x.id}>
                  <button type="button" onClick={() => onSelect(x.id)} className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[13px] transition-colors hover:bg-surface-2">
                    <SeverityBadge severity={x.level} compact />
                    <span className="min-w-0 flex-1 truncate">{nodeLabel(x)}</span>
                    <span className="text-xs tabular-nums text-fg-subtle">×{n(x.occurrences)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {list.length > MAX_LINKED && <p className="mt-1 px-2 text-xs text-fg-subtle">{t("exposureMap.detail.more", { n: n(list.length - MAX_LINKED) })}</p>}
          </div>
        );
      })}
    </div>
  );
}

export function DetailPanel({ graph, node, onSelect, onClear }: { graph: ExposureGraph; node: GraphNode | null; onSelect: (id: string) => void; onClear: () => void }) {
  const { t, n, lang, label } = useTexts();
  const nodeLabel = useNodeLabel();
  const goFindings = useAppStore((s) => s.goFindings);
  const openFinding = useAppStore((s) => s.openFinding);

  if (!node) {
    return (
      <div className="space-y-4 p-5">
        <div className="flex items-center gap-2 text-[13px] font-semibold">
          <MousePointerClick className="size-4 text-accent" aria-hidden />
          {t("exposureMap.detail.emptyTitle")}
        </div>
        <p className="text-[13px] text-fg-muted">{t("exposureMap.detail.emptyBody")}</p>
        <dl className="divide-y divide-line border-y border-line">
          <Row label={t("exposureMap.reuse.sessions")}>{n(graph.reuse.sessions)}</Row>
          <Row label={t("exposureMap.reuse.projects")}>{n(graph.reuse.projects)}</Row>
          <Row label={t("exposureMap.reuse.agents")}>{n(graph.reuse.agents)}</Row>
        </dl>
        <p className="text-xs text-fg-subtle">{t("exposureMap.reuse.explain")}</p>
      </div>
    );
  }

  const filter = nodeFilter(node);
  const s = node.secret;
  const KindIcon = node.kind === "agent" ? Bot : node.kind === "secret" ? KeyRound : KIND_ICON[node.kind];
  return (
    <div className="space-y-4 p-5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-fg-muted">
            <KindIcon className="size-3.5" aria-hidden />
            {t(`exposureMap.kind.${node.kind}`)}
          </div>
          <h2 className="mt-1 break-words text-[15px] font-semibold leading-snug">{s ? s.ruleName : nodeLabel(node)}</h2>
          {s && <Masked value={s.masked} className="mt-1.5 inline-block max-w-full truncate align-bottom" />}
          {node.kind === "project" && !node.placeholder && <p className="mt-1 break-all text-xs text-fg-subtle">{clean(node.raw)}</p>}
          {node.kind === "session" && <p className="spd-mono mt-1 break-all text-xs text-fg-subtle">{clean(node.raw)}</p>}
        </div>
        <IconButton icon={X} label={t("exposureMap.detail.clear")} onClick={onClear} />
      </div>

      {s?.reused && (
        <Notice tone="warn" icon={Repeat2}>
          {t("exposureMap.reuse.detail", { sessions: n(s.sessions), projects: n(s.projects), agents: n(s.agents) })}
        </Notice>
      )}

      <dl className="divide-y divide-line border-y border-line">
        <Row label={t("exposureMap.detail.riskLevel")}>
          <span className="inline-flex items-center gap-2">
            <SeverityBadge severity={node.level} />
            <RiskScore score={node.score} level={node.level} />
          </span>
        </Row>
        <Row label={t("exposureMap.detail.occurrences")}>{n(node.occurrences)}</Row>
        {s && (
          <>
            <Row label={t("exposureMap.detail.sessions")}>{n(s.sessions)}</Row>
            <Row label={t("exposureMap.detail.projects")}>{n(s.projects)}</Row>
            <Row label={t("exposureMap.detail.agents")}>{n(s.agents)}</Row>
            <Row label={t("exposureMap.detail.firstSeen")}>{dateOnly(s.first, lang)}</Row>
            <Row label={t("exposureMap.detail.lastSeen")}>{dateOnly(s.last, lang)}</Row>
          </>
        )}
        {node.kind === "agent" && <Row label={t("exposureMap.kind.agent")}>{label("agent", node.raw)}</Row>}
      </dl>

      <div className="flex flex-wrap gap-2">
        {s && (
          <Button variant="primary" size="sm" icon={ExternalLink} onClick={() => openFinding(s.findingId)}>
            {t("exposureMap.detail.openFinding")}
          </Button>
        )}
        {filter && (
          <Button size="sm" icon={Filter} onClick={() => goFindings(filter)}>
            {t("exposureMap.detail.filterFindings")}
          </Button>
        )}
      </div>
      {node.placeholder && <p className="text-xs text-fg-subtle">{t(node.placeholder === "none" ? "exposureMap.node.noProjectHint" : "exposureMap.node.otherProjectsHint")}</p>}

      <Linked graph={graph} node={node} onSelect={onSelect} />
    </div>
  );
}
