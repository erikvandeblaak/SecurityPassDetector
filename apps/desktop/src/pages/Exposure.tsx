// Exposure Map: how credentials travel between AI agents, projects and sessions. Built only from
// masked findings; a secret node shows the rule name and the masked value, never the secret.

import { Network, Repeat2, RotateCcw } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { Button, Card, cx, EmptyState, Masked, Notice, PageHeader, Segmented, Select, SEV_ICON, SEV_VAR, SeverityBadge, Stat, Toggle } from "../components/ui";
import { projectName } from "../lib/format";
import { SEVERITIES, type Severity } from "../lib/types";
import { DetailPanel, KIND_ICON } from "./exposure/DetailPanel";
import { GraphView } from "./exposure/GraphView";
import { buildGraph, DEFAULT_LIMITS, filterOptions, type GraphFilter, type NodeKind } from "./exposure/graph";
import { clip } from "./overview/chartkit";
import { LoadError, NoScan, PageSkeleton, useSnapshotState, useTexts } from "./overview/shared";

type Range = "all" | "7" | "30" | "90" | "365";
const DAY_MS = 86_400_000;
const KINDS: NodeKind[] = ["agent", "project", "session", "secret"];
const ALL = "";

export default function Exposure() {
  const { t, n, label } = useTexts();
  const { snapshot, state, loadError } = useSnapshotState();
  const [levels, setLevels] = useState<Severity[]>([]);
  const [agent, setAgent] = useState<string>(ALL);
  const [project, setProject] = useState<string>(ALL);
  const [range, setRange] = useState<Range>("all");
  const [reusedOnly, setReusedOnly] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [layoutKey, setLayoutKey] = useState(0);

  const findings = snapshot?.findings;
  const options = useMemo(() => filterOptions(findings ?? []), [findings]);
  const graph = useMemo(() => {
    const filter: GraphFilter = {
      levels,
      agent: agent || undefined,
      project: project || undefined,
      // Anchored to the moment the filter is applied; "all" also keeps findings without a timestamp.
      sinceMs: range === "all" ? undefined : Date.now() - Number(range) * DAY_MS,
      reusedOnly,
    };
    return buildGraph(findings ?? [], filter, DEFAULT_LIMITS);
  }, [findings, levels, agent, project, range, reusedOnly]);

  const node = selected ? (graph.byId.get(selected) ?? null) : null;
  const select = useCallback((id: string) => setSelected(id), []);
  const clear = useCallback(() => setSelected(null), []);
  const filtered = levels.length > 0 || agent !== ALL || project !== ALL || range !== "all" || reusedOnly;
  const reset = () => {
    setLevels([]);
    setAgent(ALL);
    setProject(ALL);
    setRange("all");
    setReusedOnly(false);
  };
  const toggleLevel = (s: Severity) => setLevels((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]));

  const header = <PageHeader icon={Network} title={t("exposureMap.title")} subtitle={t("exposureMap.subtitle")} />;
  if (state === "loading") {
    return (
      <>
        {header}
        <PageSkeleton label={t("misc.loading")} />
      </>
    );
  }
  if (state === "error" || !snapshot) {
    return (
      <>
        {header}
        <LoadError message={loadError ?? t("misc.backendUnavailable")} />
      </>
    );
  }
  if (!snapshot.last_run && snapshot.findings.length === 0) {
    return (
      <>
        {header}
        <NoScan icon={Network} title={t("exposureMap.noScan.title")} body={t("exposureMap.noScan.body")} actionLabel={t("exposureMap.noScan.action")} />
      </>
    );
  }
  if (snapshot.findings.length === 0) {
    return (
      <>
        {header}
        <div className="spd-card">
          <EmptyState title={t("exposureMap.clean.title")} body={t("exposureMap.clean.body")} />
        </div>
      </>
    );
  }

  const capped = graph.totals.secrets > graph.shown.secrets;
  const sessionsCapped = graph.shown.sessions >= DEFAULT_LIMITS.maxSessions;
  return (
    <>
      {header}
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label={t("exposureMap.stat.secrets")} value={n(graph.totals.secrets)} hint={t("exposureMap.stat.secretsHint", { n: n(graph.totals.findings) })} />
          <Stat label={t("exposureMap.stat.multiSession")} value={n(graph.reuse.sessions)} hint={t("exposureMap.stat.multiSessionHint")} icon={Repeat2} tone={graph.reuse.sessions > 0 ? "var(--spd-high)" : undefined} />
          <Stat label={t("exposureMap.stat.multiProject")} value={n(graph.reuse.projects)} hint={t("exposureMap.stat.multiProjectHint")} icon={Repeat2} tone={graph.reuse.projects > 0 ? "var(--spd-high)" : undefined} />
          <Stat label={t("exposureMap.stat.multiAgent")} value={n(graph.reuse.agents)} hint={t("exposureMap.stat.multiAgentHint")} icon={Repeat2} tone={graph.reuse.agents > 0 ? "var(--spd-high)" : undefined} />
        </div>

        <Card padded={false}>
          <div className="flex flex-wrap items-end gap-x-5 gap-y-3 px-5 py-4">
            <div className="flex flex-col gap-1 text-xs text-fg-muted">
              <span id="exp-levels">{t("exposureMap.filter.risk")}</span>
              <div role="group" aria-labelledby="exp-levels" className="flex gap-1">
                {SEVERITIES.map((s) => {
                  const Icon = SEV_ICON[s];
                  const on = levels.includes(s);
                  return (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleLevel(s)}
                      className={cx("inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors", on ? "border-line-strong bg-surface-3 text-fg" : "border-line bg-surface-2 text-fg-muted hover:text-fg")}
                    >
                      <Icon className="size-3.5" style={{ color: SEV_VAR[s] }} aria-hidden />
                      {t(`severity.${s}`)}
                    </button>
                  );
                })}
              </div>
            </div>
            <Select label={t("exposureMap.filter.agent")} value={agent} onChange={setAgent} className="w-44" options={[{ value: ALL, label: t("exposureMap.filter.allAgents") }, ...options.agents.map((a) => ({ value: a, label: label("agent", a) }))]} />
            <Select
              label={t("exposureMap.filter.project")}
              value={project}
              onChange={setProject}
              className="w-56"
              options={[{ value: ALL, label: t("exposureMap.filter.allProjects") }, ...options.projects.map((p) => ({ value: p, label: clip(projectName(p), 40) }))]}
            />
            <div className="flex flex-col gap-1 text-xs text-fg-muted">
              <span>{t("exposureMap.filter.period")}</span>
              <Segmented<Range>
                label={t("exposureMap.filter.period")}
                value={range}
                onChange={setRange}
                options={[
                  { value: "all", label: t("exposureMap.filter.allTime") },
                  { value: "7", label: t("exposureMap.filter.days", { n: 7 }) },
                  { value: "30", label: t("exposureMap.filter.days", { n: 30 }) },
                  { value: "90", label: t("exposureMap.filter.days", { n: 90 }) },
                  { value: "365", label: t("exposureMap.filter.year") },
                ]}
              />
            </div>
            <div className="w-60">
              <Toggle checked={reusedOnly} onChange={setReusedOnly} label={t("exposureMap.filter.reusedOnly")} />
            </div>
            <div className="ml-auto flex gap-2">
              {filtered && (
                <Button variant="ghost" size="sm" onClick={reset}>
                  {t("actions.clearFilters")}
                </Button>
              )}
              <Button size="sm" icon={RotateCcw} onClick={() => setLayoutKey((k) => k + 1)}>
                {t("exposureMap.graph.reset")}
              </Button>
            </div>
          </div>

          {(capped || sessionsCapped) && (
            <div className="px-5 pb-3">
              <Notice tone="info">
                {capped ? t("exposureMap.cap.secrets", { shown: n(graph.shown.secrets), total: n(graph.totals.secrets) }) : t("exposureMap.cap.sessions", { shown: n(graph.shown.sessions), total: n(graph.totals.sessions) })}
              </Notice>
            </div>
          )}

          <div className="grid border-t border-line xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0">
              {graph.nodes.length === 0 ? (
                <EmptyState
                  icon={Network}
                  title={t("exposureMap.empty.title")}
                  body={t("exposureMap.empty.body")}
                  action={
                    <Button size="sm" onClick={reset}>
                      {t("actions.clearFilters")}
                    </Button>
                  }
                />
              ) : (
                <GraphView key={layoutKey} graph={graph} onSelect={select} height={600} />
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line px-5 py-2.5 text-xs text-fg-muted">
                {KINDS.map((k) => {
                  const Icon = KIND_ICON[k];
                  return (
                    <span key={k} className="inline-flex items-center gap-1.5">
                      <Icon className="size-3" aria-hidden />
                      {t(`exposureMap.kind.${k}`)}
                    </span>
                  );
                })}
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-3 rounded-full border-2 border-fg bg-high" aria-hidden />
                  {t("exposureMap.legend.reused")}
                </span>
                <span className="text-fg-subtle">{t("exposureMap.legend.encoding")}</span>
                <span className="ml-auto text-fg-subtle">{t("exposureMap.graph.hint")}</span>
              </div>
            </div>
            <aside aria-label={t("exposureMap.detail.aria")} aria-live="polite" className="max-h-[650px] overflow-y-auto border-t border-line xl:border-l xl:border-t-0">
              <DetailPanel graph={graph} node={node} onSelect={select} onClear={clear} />
            </aside>
          </div>
        </Card>

        <Card title={t("exposureMap.reuse.title")} subtitle={t("exposureMap.reuse.subtitle")} padded={false}>
          {graph.reused.length === 0 ? (
            <p className="px-5 pb-5 pt-3 text-[13px] text-fg-muted">{t("exposureMap.reuse.none")}</p>
          ) : (
            <ul className="mt-2 divide-y divide-line pb-2">
              {graph.reused.slice(0, 12).map((x) => (
                <li key={x.id}>
                  <button
                    type="button"
                    aria-pressed={selected === x.id}
                    onClick={() => setSelected(x.id)}
                    className={cx("flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-surface-2", selected === x.id && "bg-accent-soft")}
                  >
                    <SeverityBadge severity={x.level} compact />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-medium">{x.secret?.ruleName}</span>
                        <Masked value={x.secret?.masked ?? ""} className="max-w-[40%] shrink-0 truncate" />
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-fg-muted">
                        {t("exposureMap.reuse.detail", { sessions: n(x.secret?.sessions ?? 0), projects: n(x.secret?.projects ?? 0), agents: n(x.secret?.agents ?? 0) })}
                      </span>
                    </span>
                    <span className="text-sm font-semibold tabular-nums">×{n(x.occurrences)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
