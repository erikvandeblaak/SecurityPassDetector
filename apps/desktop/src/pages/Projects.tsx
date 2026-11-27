// Projects & Sessions: where findings cluster. Shows safe metadata only (paths, ids, counts,
// timestamps); a row opens the Findings Explorer filtered on that project or session.

import { FolderGit2, MessagesSquare, ScanSearch, Search, SearchX } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState, Notice, PageHeader, RiskScore, Segmented, SeverityBadge, Skeleton } from "../components/ui";
import { useLang, useT } from "../i18n";
import { SEV_RANK } from "../lib/findings";
import { dateTime, num, projectName, relative } from "../lib/format";
import { useAppStore } from "../store/app";
import { aggregateProjects, aggregateSessions, compareText, shortId, type ProjectRow, type SessionRow } from "./projects/aggregate";
import { DataTable, type DataColumn } from "./projects/DataTable";

type Tab = "projects" | "sessions";

export default function Projects() {
  const t = useT();
  const lang = useLang();
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);
  const goFindings = useAppStore((s) => s.goFindings);
  const snapshot = useAppStore((s) => s.snapshot);
  const [query, setQuery] = useState("");
  const tab: Tab = route === "sessions" ? "sessions" : "projects";

  const findings = snapshot?.findings;
  const projects = useMemo(() => aggregateProjects(findings ?? []), [findings]);
  const sessions = useMemo(() => aggregateSessions(findings ?? []), [findings]);

  const needle = query.trim().toLowerCase();
  const shownProjects = useMemo(() => (needle ? projects.filter((p) => p.project.toLowerCase().includes(needle)) : projects), [projects, needle]);
  const shownSessions = useMemo(
    () => (needle ? sessions.filter((s) => s.sessionId.toLowerCase().includes(needle) || (s.project ?? "").toLowerCase().includes(needle)) : sessions),
    [sessions, needle],
  );

  const projectColumns: Array<DataColumn<ProjectRow>> = [
    {
      id: "project",
      label: t("projects.col.project"),
      compare: (a, b) => compareText(projectName(a.project), projectName(b.project)) || compareText(a.project, b.project),
      cell: (p) =>
        p.project ? (
          <span className="block truncate" title={p.project}>
            <span className="font-medium text-fg">{projectName(p.project)}</span>
            <span className="spd-mono ml-2.5 text-[12px] text-fg-subtle">{p.project}</span>
          </span>
        ) : (
          <span className="italic text-fg-muted">{t("projects.noProject")}</span>
        ),
    },
    {
      id: "agents",
      label: t("projects.col.agents"),
      width: "w-[190px]",
      compare: (a, b) => compareText(a.agents.join(","), b.agents.join(",")),
      cell: (p) => <span className="block truncate text-fg-muted">{p.agents.map((a) => t(`agent.${a}`)).join(", ")}</span>,
    },
    { id: "findings", label: t("projects.col.findings"), width: "w-[110px]", align: "right", compare: (a, b) => a.findings - b.findings, cell: (p) => num(p.findings, lang) },
    { id: "unique", label: t("projects.col.unique"), width: "w-[140px]", align: "right", compare: (a, b) => a.unique - b.unique, cell: (p) => num(p.unique, lang) },
    {
      id: "highest",
      label: t("projects.col.highest"),
      width: "w-[160px]",
      compare: (a, b) => SEV_RANK[a.highest] - SEV_RANK[b.highest],
      cell: (p) => <SeverityBadge severity={p.highest} />,
    },
    {
      id: "lastSeen",
      label: t("projects.col.lastSeen"),
      width: "w-[150px]",
      compare: (a, b) => compareText(a.lastSeen, b.lastSeen),
      cell: (p) => (
        <span className="block truncate text-fg-muted" title={dateTime(p.lastSeen, lang)}>
          {relative(p.lastSeen, lang)}
        </span>
      ),
    },
  ];

  const sessionColumns: Array<DataColumn<SessionRow>> = [
    {
      id: "session",
      label: t("projects.col.session"),
      width: "w-[170px]",
      compare: (a, b) => compareText(a.sessionId, b.sessionId),
      cell: (s) => (
        <code className="spd-mono block truncate text-[12px] text-fg" title={s.sessionId}>
          {shortId(s.sessionId)}
        </code>
      ),
    },
    { id: "agent", label: t("projects.col.agent"), width: "w-[140px]", compare: (a, b) => compareText(a.agent, b.agent), cell: (s) => <span className="block truncate text-fg-muted">{t(`agent.${s.agent}`)}</span> },
    {
      id: "project",
      label: t("projects.col.project"),
      compare: (a, b) => compareText(projectName(a.project), projectName(b.project)),
      cell: (s) => (
        <span className="block truncate" title={s.project ?? undefined}>
          {s.project ? projectName(s.project) : <span className="italic text-fg-muted">{t("projects.noProject")}</span>}
        </span>
      ),
    },
    { id: "findings", label: t("projects.col.findings"), width: "w-[110px]", align: "right", compare: (a, b) => a.findings - b.findings, cell: (s) => num(s.findings, lang) },
    {
      id: "risk",
      label: t("projects.col.highestRisk"),
      width: "w-[150px]",
      compare: (a, b) => a.highestRisk - b.highestRisk,
      cell: (s) => <RiskScore score={s.highestRisk} level={s.level} />,
    },
    {
      id: "first",
      label: t("projects.col.first"),
      width: "w-[160px]",
      compare: (a, b) => compareText(a.first, b.first),
      cell: (s) => <span className="block truncate text-fg-muted">{dateTime(s.first, lang)}</span>,
    },
    {
      id: "last",
      label: t("projects.col.last"),
      width: "w-[160px]",
      compare: (a, b) => compareText(a.last, b.last),
      cell: (s) => <span className="block truncate text-fg-muted">{dateTime(s.last, lang)}</span>,
    },
  ];

  const header = (
    <PageHeader
      title={t(tab === "projects" ? "projects.title" : "projects.sessionsTitle")}
      subtitle={t(tab === "projects" ? "projects.subtitle" : "projects.sessionsSubtitle")}
      icon={tab === "projects" ? FolderGit2 : MessagesSquare}
      actions={
        <Segmented<Tab>
          label={t("projects.tabs.label")}
          value={tab}
          onChange={(v) => navigate(v)}
          options={[
            { value: "projects", label: `${t("projects.tabs.projects")} · ${num(projects.length, lang)}`, icon: FolderGit2 },
            { value: "sessions", label: `${t("projects.tabs.sessions")} · ${num(sessions.length, lang)}`, icon: MessagesSquare },
          ]}
        />
      }
    />
  );

  if (!snapshot) {
    return (
      <>
        {header}
        <Skeleton className="h-12" />
        <Skeleton className="mt-4 h-96" />
      </>
    );
  }

  const total = tab === "projects" ? projects.length : sessions.length;
  const shown = tab === "projects" ? shownProjects.length : shownSessions.length;

  return (
    <>
      {header}
      <Notice tone="warn">{t("projects.confidentialNote")}</Notice>

      <section className="spd-card mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
          <div className="relative flex w-80 max-w-full items-center">
            <Search className="pointer-events-none absolute left-3 size-4 text-fg-subtle" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t(tab === "projects" ? "projects.searchProjects" : "projects.searchSessions")}
              aria-label={t(tab === "projects" ? "projects.searchProjects" : "projects.searchSessions")}
              autoComplete="off"
              spellCheck={false}
              className="h-9 w-full rounded-lg border border-line bg-surface-2 pl-9 pr-3 text-sm text-fg outline-none transition-colors placeholder:text-fg-subtle focus:border-accent"
            />
          </div>
          <span className="text-xs text-fg-muted" aria-live="polite">
            {t("projects.count", { shown: num(shown, lang), total: num(total, lang) })}
          </span>
          <span className="ml-auto text-xs text-fg-subtle">{t("projects.rowHint")}</span>
        </div>

        {total === 0 ? (
          <EmptyState icon={ScanSearch} title={t("projects.emptyTitle")} body={t(tab === "projects" ? "projects.emptyProjects" : "projects.emptySessions")} />
        ) : shown === 0 ? (
          <EmptyState icon={SearchX} title={t("projects.noMatchTitle")} body={t("projects.noMatchBody")} />
        ) : tab === "projects" ? (
          <DataTable<ProjectRow>
            caption={t("projects.title")}
            columns={projectColumns}
            rows={shownProjects}
            rowKey={(p) => p.project}
            rowLabel={(p) => t("projects.openProject", { name: p.project ? projectName(p.project) : t("projects.noProject") })}
            onRow={(p) => {
              // Findings without a project cannot be isolated by the project filter.
              if (p.project) goFindings({ project: p.project });
            }}
            initialSort={{ id: "findings", desc: true }}
          />
        ) : (
          <DataTable<SessionRow>
            caption={t("projects.sessionsTitle")}
            columns={sessionColumns}
            rows={shownSessions}
            rowKey={(s) => s.key}
            rowLabel={(s) => t("projects.openSession", { id: shortId(s.sessionId) })}
            onRow={(s) => goFindings({ session: s.sessionId, agent: [s.agent] })}
            initialSort={{ id: "risk", desc: true }}
          />
        )}
      </section>
    </>
  );
}
