// Security dashboard. Everything shown is derived from the current snapshot (latest stored
// findings) or, where labelled "History", from the stored scan runs. No sample data.

import { AlertOctagon, Clock, Files, Fingerprint, Gauge, KeyRound, MessagesSquare, ScanSearch, Timer } from "lucide-react";
import { useCallback, useMemo } from "react";
import { Notice, PageHeader, Stat } from "../components/ui";
import { groupBySecret, isOpen, statusMap } from "../lib/findings";
import { bytes, dateTime, duration, relative } from "../lib/format";
import { CLOSED_STATUSES, STATUSES, type RemediationStatus } from "../lib/types";
import { useAppStore } from "../store/app";
import { CategoryCard, ConfidenceCard, HistoryCard, ProjectsCard, SeverityCard, TimelineCard } from "./overview/charts";
import { buildTimeline, openHighRisk, remediationProgress, repeatedExposures, runHistory, severityCounts } from "./overview/data";
import { AgentsCard, PostureCard, RemediationCard, RepeatedCard, TopRisksCard } from "./overview/panels";
import { LoadError, NoScan, PageSkeleton, useSnapshotState, useTexts } from "./overview/shared";

const OPEN_STATUSES: RemediationStatus[] = STATUSES.filter((s) => !CLOSED_STATUSES.includes(s));

export default function Overview() {
  const { t, n, lang, label } = useTexts();
  const { snapshot, state, loadError } = useSnapshotState();
  const goFindings = useAppStore((s) => s.goFindings);

  const d = useMemo(() => {
    if (!snapshot) return null;
    const findings = snapshot.findings;
    const statuses = statusMap(snapshot);
    const groups = groupBySecret(findings);
    const openHigh = openHighRisk(groups, statuses);
    return {
      findings,
      counts: severityCounts(findings),
      openHigh: openHigh.length,
      topRisks: groups.filter((g) => isOpen(statuses, g.fingerprint)).slice(0, 7),
      repeated: repeatedExposures(groups, 6),
      progress: remediationProgress(groups, statuses),
      timeline: buildTimeline(findings),
      history: runHistory(snapshot.runs, snapshot.seen, snapshot.statuses, 20),
    };
  }, [snapshot]);

  const showOpenHigh = useCallback(() => goFindings({ severity: ["critical", "high"], status: OPEN_STATUSES }), [goFindings]);
  const showOpen = useCallback(() => goFindings({ status: OPEN_STATUSES }), [goFindings]);

  const header = <PageHeader icon={Gauge} title={t("overview.title")} subtitle={t("overview.subtitle")} />;

  if (state === "loading") {
    return (
      <>
        {header}
        <PageSkeleton label={t("misc.loading")} />
      </>
    );
  }
  if (state === "error" || !snapshot || !d) {
    return (
      <>
        {header}
        <LoadError message={loadError ?? t("misc.backendUnavailable")} />
      </>
    );
  }

  const run = snapshot.last_run;
  const summary = snapshot.summary;
  if (!run && d.findings.length === 0) {
    return (
      <>
        {header}
        <NoScan title={t("overview.noScan.title")} body={t("overview.noScan.body")} actionLabel={t("overview.noScan.action")} />
      </>
    );
  }

  return (
    <>
      {header}
      <div className="space-y-4">
        {run?.cancelled && <Notice tone="warn">{t("overview.cancelledNotice")}</Notice>}
        {run && d.findings.length === 0 && <Notice tone="success">{t("overview.cleanNotice")}</Notice>}

        <div className="grid gap-4 xl:grid-cols-[290px_minmax(0,1fr)]">
          <PostureCard score={summary.posture_score} openHigh={d.openHigh} onOpenHigh={showOpenHigh} />
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat
              label={t("overview.kpi.total")}
              value={n(summary.total)}
              hint={snapshot.suppressed > 0 ? t("overview.kpi.suppressed", { n: n(snapshot.suppressed) }) : t("overview.kpi.totalHint")}
              icon={ScanSearch}
              onClick={() => goFindings({})}
            />
            <Stat
              label={t("overview.kpi.critical")}
              value={n(d.counts.critical)}
              hint={t("overview.kpi.criticalHint", { high: n(d.counts.high) })}
              icon={AlertOctagon}
              tone={d.counts.critical > 0 ? "var(--spd-critical)" : undefined}
              onClick={() => goFindings({ severity: ["critical"] })}
            />
            <Stat label={t("overview.kpi.openHigh")} value={n(d.openHigh)} hint={t("overview.kpi.openHighHint")} icon={KeyRound} tone={d.openHigh > 0 ? "var(--spd-high)" : undefined} onClick={showOpenHigh} />
            <Stat
              label={t("overview.kpi.unique")}
              value={n(summary.unique_fingerprints)}
              hint={t("overview.kpi.uniqueHint", { n: n(summary.privacy_findings) })}
              icon={Fingerprint}
              onClick={() => goFindings({})}
            />
            <Stat
              label={t("overview.kpi.files")}
              value={run ? n(run.files_scanned) : "—"}
              hint={run ? t("overview.kpi.filesHint", { unchanged: n(run.files_unchanged), bytes: bytes(run.bytes) }) : t("scan.noData")}
              icon={Files}
            />
            <Stat
              label={t("overview.kpi.sessions")}
              value={n(summary.sessions_with_findings)}
              hint={t("overview.kpi.sessionsHint", { files: n(summary.files_with_findings) })}
              icon={MessagesSquare}
            />
            <Stat
              label={t("overview.kpi.lastScan")}
              value={<span className="text-[20px] leading-7">{run ? relative(run.finished_at, lang) : "—"}</span>}
              hint={run ? `${dateTime(run.finished_at, lang)} · ${label("mode", run.mode)}` : t("scan.noData")}
              icon={Clock}
            />
            <Stat
              label={t("overview.kpi.duration")}
              value={<span className="text-[20px] leading-7">{run ? duration(run.duration_ms) : "—"}</span>}
              hint={run ? t("overview.kpi.durationHint", { version: run.rules_version }) : t("scan.noData")}
              icon={Timer}
            />
          </div>
        </div>

        <div className="grid gap-4 xl:grid-cols-12">
          <div className="xl:col-span-7">
            <TopRisksCard groups={d.topRisks} onAll={showOpen} />
          </div>
          <div className="space-y-4 xl:col-span-5">
            <SeverityCard counts={d.counts} total={d.findings.length} />
            <RemediationCard progress={d.progress} />
          </div>
        </div>

        <div className="grid gap-4 xl:grid-cols-12">
          <div className="xl:col-span-8">
            <TimelineCard timeline={d.timeline} />
          </div>
          <div className="xl:col-span-4">
            <AgentsCard findings={d.findings} runId={run?.id ?? 0} />
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
          <CategoryCard findings={d.findings} />
          <ProjectsCard findings={d.findings} />
          <ConfidenceCard findings={d.findings} />
        </div>

        <div className="grid gap-4 xl:grid-cols-12">
          <div className="xl:col-span-6">
            <RepeatedCard groups={d.repeated} />
          </div>
          <div className="xl:col-span-6">
            <HistoryCard points={d.history} />
          </div>
        </div>

        <p className="text-xs text-fg-subtle">{t("misc.notGuaranteed")}</p>
      </div>
    </>
  );
}
