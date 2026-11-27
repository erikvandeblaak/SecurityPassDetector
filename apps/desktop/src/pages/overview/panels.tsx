// HTML (non-canvas) panels of the Overview dashboard: posture gauge, top risks, repeated
// exposures, remediation progress and agent coverage. All rows are real buttons (keyboard usable).

import { Bot, ChevronRight, Shield, ShieldAlert, ShieldCheck, ShieldX, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Badge, Card, cx, Masked, RiskScore, SeverityBadge, Skeleton, StatusBadge } from "../../components/ui";
import type { TKey } from "../../i18n";
import { api } from "../../lib/api";
import type { SecretGroup } from "../../lib/findings";
import { pct } from "../../lib/format";
import { CLOSED_STATUSES, STATUSES, type AgentId, type Finding, type SourceSummary } from "../../lib/types";
import { useAppStore } from "../../store/app";
import { Scope } from "./charts";
import { clean } from "./chartkit";
import { postureRating, type PostureRating, type Progress } from "./data";
import { CardEmpty, useTexts } from "./shared";

/* ------------------------------------------------------------------ Posture gauge */

const RATING: Record<PostureRating, { icon: LucideIcon; color: string; key: TKey }> = {
  strong: { icon: ShieldCheck, color: "var(--spd-success)", key: "overview.posture.strong" },
  moderate: { icon: Shield, color: "var(--spd-medium)", key: "overview.posture.moderate" },
  weak: { icon: ShieldAlert, color: "var(--spd-high)", key: "overview.posture.weak" },
  critical: { icon: ShieldX, color: "var(--spd-critical)", key: "overview.posture.critical" },
};

const R = 54;
const CIRC = 2 * Math.PI * R;
const SWEEP = 0.75; // 270° gauge

export function PostureCard({ score, openHigh, onOpenHigh }: { score: number; openHigh: number; onOpenHigh: () => void }) {
  const { t, n } = useTexts();
  const value = Math.max(0, Math.min(100, Math.round(score)));
  const rating = RATING[postureRating(value)];
  const Icon = rating.icon;
  return (
    <Card title={t("overview.posture.title")} actions={<Scope kind="current" />} className="h-full">
      <div className="flex flex-col items-center">
        <div className="relative" role="img" aria-label={t("overview.posture.aria", { score: value, rating: t(rating.key) })}>
          <svg viewBox="0 0 128 128" className="size-[150px]" aria-hidden>
            <g transform="rotate(135 64 64)" fill="none" strokeWidth="9" strokeLinecap="round">
              <circle cx="64" cy="64" r={R} stroke="var(--spd-surface-3)" strokeDasharray={`${CIRC * SWEEP} ${CIRC}`} />
              {value > 0 && (
                <circle cx="64" cy="64" r={R} stroke={rating.color} strokeDasharray={`${CIRC * SWEEP * (value / 100)} ${CIRC}`} style={{ transition: "stroke-dasharray 500ms ease" }} />
              )}
            </g>
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[38px] font-semibold leading-none tracking-tight tabular-nums">{value}</span>
            <span className="mt-1 text-[11px] text-fg-subtle">{t("overview.posture.outOf")}</span>
          </div>
        </div>
        <div className="-mt-2 inline-flex items-center gap-1.5 text-[13px] font-semibold">
          <Icon className="size-4" style={{ color: rating.color }} aria-hidden />
          {t(rating.key)}
        </div>
        <p className="mt-2 text-center text-xs text-fg-muted">{t("overview.posture.explain")}</p>
        <button
          type="button"
          onClick={onOpenHigh}
          disabled={openHigh === 0}
          className={cx("mt-3 inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-2.5 text-xs transition-colors", openHigh === 0 ? "text-fg-muted" : "hover:border-line-strong hover:bg-surface-2")}
        >
          {openHigh === 0 ? t("overview.posture.noOpenHigh") : t("overview.posture.openHigh", { n: n(openHigh) })}
          {openHigh > 0 && <ChevronRight className="size-3.5 text-fg-subtle" aria-hidden />}
        </button>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ Top risks */

function SecretRow({ group, onOpen, max }: { group: SecretGroup; onOpen: (id: string) => void; max?: number }) {
  const { t, n, label } = useTexts();
  const f = group.top;
  const occ = group.occurrences.length;
  return (
    <li>
      <button type="button" onClick={() => onOpen(f.id)} className="group flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-surface-2 focus-visible:bg-surface-2">
        <SeverityBadge severity={f.risk.level} compact />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-[13px] font-medium">{clean(f.rule_name)}</span>
            <Masked value={clean(f.masked)} className="max-w-[40%] shrink-0 truncate" />
          </span>
          <span className="mt-0.5 flex items-center gap-2 text-xs text-fg-muted">
            <span className="truncate">
              {label("origin", f.origin)} · {t("overview.risks.occurrences", { n: n(occ) })}
              {group.sessions.size > 1 && ` · ${t("overview.risks.sessions", { n: n(group.sessions.size) })}`}
              {group.projects.size > 1 && ` · ${t("overview.risks.projects", { n: n(group.projects.size) })}`}
            </span>
          </span>
          {max !== undefined && (
            <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-surface-3" aria-hidden>
              <span className="block h-full rounded-full bg-sky" style={{ width: `${Math.max(4, (occ / Math.max(1, max)) * 100)}%` }} />
            </span>
          )}
        </span>
        {max === undefined ? <RiskScore score={f.risk.score} level={f.risk.level} /> : <span className="text-sm font-semibold tabular-nums">×{n(occ)}</span>}
        <ChevronRight className="size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
      </button>
    </li>
  );
}

export function TopRisksCard({ groups, onAll }: { groups: SecretGroup[]; onAll: () => void }) {
  const { t } = useTexts();
  const openFinding = useAppStore((s) => s.openFinding);
  return (
    <Card
      title={t("overview.risks.title")}
      subtitle={t("overview.risks.subtitle")}
      padded={false}
      className="h-full"
      actions={
        <>
          <Scope kind="current" />
          <button type="button" onClick={onAll} className="text-xs font-medium text-accent hover:underline">
            {t("overview.risks.all")}
          </button>
        </>
      }
    >
      {groups.length === 0 ? (
        <CardEmpty>{t("overview.risks.empty")}</CardEmpty>
      ) : (
        <ul className="mt-2 divide-y divide-line pb-2">
          {groups.map((g) => (
            <SecretRow key={g.fingerprint} group={g} onOpen={openFinding} />
          ))}
        </ul>
      )}
    </Card>
  );
}

export function RepeatedCard({ groups }: { groups: SecretGroup[] }) {
  const { t } = useTexts();
  const openFinding = useAppStore((s) => s.openFinding);
  const max = groups[0]?.occurrences.length ?? 0;
  return (
    <Card title={t("overview.repeated.title")} subtitle={t("overview.repeated.subtitle")} padded={false} actions={<Scope kind="current" />}>
      {groups.length === 0 ? (
        <CardEmpty>{t("overview.repeated.empty")}</CardEmpty>
      ) : (
        <ul className="mt-2 divide-y divide-line pb-2">
          {groups.map((g) => (
            <SecretRow key={g.fingerprint} group={g} onOpen={openFinding} max={max} />
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ Remediation progress */

export function RemediationCard({ progress }: { progress: Progress }) {
  const { t, n } = useTexts();
  const goFindings = useAppStore((s) => s.goFindings);
  const { total, closed, byStatus } = progress;
  const shown = STATUSES.filter((s) => byStatus[s] > 0);
  return (
    <Card title={t("overview.remediation.title")} subtitle={t("overview.remediation.subtitle")} actions={<Scope kind="current" />} className="h-full">
      {total === 0 ? (
        <CardEmpty>{t("overview.empty.noFindings")}</CardEmpty>
      ) : (
        <>
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-semibold tabular-nums">{pct(closed, total)}</span>
            <span className="text-xs text-fg-muted">{t("overview.remediation.closedOf", { closed: n(closed), total: n(total) })}</span>
          </div>
          <div className="mt-2 flex h-2 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={t("overview.remediation.aria", { closed: n(closed), total: n(total) })}>
            {closed > 0 && <span className="rounded-full bg-success" style={{ flexGrow: closed }} />}
            {total - closed > 0 && <span className="rounded-full bg-surface-3" style={{ flexGrow: total - closed }} />}
          </div>
          <ul className="mt-3 space-y-0.5">
            {shown.map((s) => (
              <li key={s}>
                <button type="button" onClick={() => goFindings({ status: [s] })} className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-[13px] transition-colors hover:bg-surface-2">
                  <StatusBadge status={s} />
                  <span className="flex-1 text-left text-xs text-fg-subtle">{CLOSED_STATUSES.includes(s) ? t("overview.remediation.closed") : t("overview.remediation.open")}</span>
                  <span className="font-semibold tabular-nums">{n(byStatus[s])}</span>
                  <span className="w-9 text-right text-xs tabular-nums text-fg-subtle">{pct(byStatus[s], total)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ Agents: findings + source coverage */

function isAgent(s: string): s is AgentId {
  return s === "claude_code" || s === "codex" || s === "custom";
}

interface AgentRow {
  id: string;
  findings: number;
  source: SourceSummary | null;
}

/** Sources found on disk by the backend (`discover`); null while loading, [] when unavailable. */
function useSources(refreshKey: number): SourceSummary[] | null {
  const [sources, setSources] = useState<SourceSummary[] | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .discover()
      .then((s) => alive && setSources(s))
      .catch(() => alive && setSources([]));
    return () => {
      alive = false;
    };
  }, [refreshKey]);
  return sources;
}

export function AgentsCard({ findings, runId }: { findings: Finding[]; runId: number }) {
  const { t, n, label } = useTexts();
  const goFindings = useAppStore((s) => s.goFindings);
  const sources = useSources(runId);
  const rows = useMemo<AgentRow[]>(() => {
    const counts = new Map<string, number>();
    for (const f of findings) counts.set(f.agent, (counts.get(f.agent) ?? 0) + 1);
    const ids = new Set<string>([...counts.keys(), ...(sources ?? []).map((s) => s.agent)]);
    return [...ids]
      .map((id) => ({ id, findings: counts.get(id) ?? 0, source: sources?.find((s) => s.agent === id) ?? null }))
      .sort((a, b) => b.findings - a.findings || a.id.localeCompare(b.id));
  }, [findings, sources]);
  const max = Math.max(1, ...rows.map((r) => r.findings));
  return (
    <Card title={t("overview.agents.title")} subtitle={t("overview.agents.subtitle")} actions={<Scope kind="current" />}>
      {sources === null && rows.length === 0 ? (
        <div className="space-y-2">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : rows.length === 0 ? (
        <CardEmpty>{t("overview.agents.empty")}</CardEmpty>
      ) : (
        <ul className="space-y-1">
          {rows.map((r) => {
            const src = r.source;
            return (
              <li key={r.id}>
                <button
                  type="button"
                  disabled={r.findings === 0}
                  onClick={() => isAgent(r.id) && goFindings({ agent: [r.id] })}
                  className={cx("block w-full rounded-lg px-2 py-2 text-left transition-colors", r.findings > 0 && "hover:bg-surface-2")}
                >
                  <span className="flex items-center gap-2 text-[13px]">
                    <Bot className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                    <span className="flex-1 truncate font-medium">{label("agent", r.id)}</span>
                    {src && <Badge tone={src.status === "supported" ? "success" : src.status === "unreadable" ? "warn" : "neutral"}>{t(`overview.agents.${src.status}`)}</Badge>}
                    <span className="font-semibold tabular-nums">{n(r.findings)}</span>
                  </span>
                  <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                    <span className="block h-full rounded-full bg-accent" style={{ width: `${(r.findings / max) * 100}%` }} />
                  </span>
                  <span className="mt-1 block text-xs text-fg-muted">
                    {src && src.exists ? t("overview.agents.coverage", { files: n(src.files), sessions: n(src.sessions) }) : src ? t("overview.agents.noData") : t("overview.agents.findingsOnly")}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
