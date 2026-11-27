// Remediation Center: incident handling over UNIQUE secrets, grouped in status lanes. Statuses are
// bookkeeping set by the user — the app itself never rotates, revokes or deletes anything.

import { ListChecks, ScanSearch } from "lucide-react";
import { memo, useCallback, useMemo, useState } from "react";
import { Button, EmptyState, Masked, Notice, PageHeader, RiskScore, SEV_VAR, SeverityBadge, Skeleton, StatusBadge, cx } from "../components/ui";
import { translate, useLang, useT, type TKey } from "../i18n";
import { api, errMsg } from "../lib/api";
import { groupBySecret, statusMap, type SecretGroup } from "../lib/findings";
import { num, relative } from "../lib/format";
import { SEVERITIES, type RemediationStatus, type Severity } from "../lib/types";
import { useAppStore } from "../store/app";
import { StatusSelect } from "./findings/StatusSelect";
import { useChecklist } from "./remediation/checklist";
import { LANES, buildLanes, progress, type LaneId, type LaneItem } from "./remediation/lanes";

const LANE_PAGE = 40;

const LANE_TEXT: Record<LaneId, { title: TKey; hint: TKey; dot: string }> = {
  new: { title: "remediation.lane.new", hint: "remediation.laneHint.new", dot: "bg-sky" },
  investigating: { title: "remediation.lane.investigating", hint: "remediation.laneHint.investigating", dot: "bg-medium" },
  confirmed: { title: "remediation.lane.confirmed", hint: "remediation.laneHint.confirmed", dot: "bg-high" },
  rotation_required: { title: "remediation.lane.rotation_required", hint: "remediation.laneHint.rotation_required", dot: "bg-critical" },
  done: { title: "remediation.lane.done", hint: "remediation.laneHint.done", dot: "bg-success" },
  dismissed: { title: "remediation.lane.dismissed", hint: "remediation.laneHint.dismissed", dot: "bg-fg-subtle" },
};

interface CardProps {
  group: SecretGroup;
  status: RemediationStatus;
  showStatus: boolean;
  busy: boolean;
  onOpen: (findingId: string) => void;
  onMove: (fingerprint: string, status: RemediationStatus) => void;
}

const SecretCard = memo(function SecretCard({ group, status, showStatus, busy, onOpen, onMove }: CardProps) {
  const t = useT();
  const lang = useLang();
  const checklist = useChecklist(group.fingerprint);
  const f = group.top;
  const done = checklist?.done.length ?? 0;
  const total = checklist?.total ?? 0;
  return (
    <li className={cx("rounded-xl border border-line bg-surface p-3 transition-colors hover:border-line-strong", busy && "opacity-60")} aria-busy={busy}>
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onOpen(f.id)}
          title={t("remediation.card.open", { rule: f.rule_name })}
          className="min-w-0 rounded text-left text-[13px] font-semibold leading-snug tracking-tight text-fg hover:text-accent"
        >
          <span className="line-clamp-2">{f.rule_name}</span>
        </button>
        <SeverityBadge severity={f.severity} compact />
      </div>
      <Masked value={f.masked} className="mt-2 block truncate" />
      <dl className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-fg-muted">
        <div className="flex items-center gap-1">
          <dt>{t("remediation.card.occurrences")}</dt>
          <dd className="font-semibold text-fg tabular-nums">{num(group.occurrences.length, lang)}</dd>
        </div>
        <div className="flex items-center gap-1">
          <dt>{t("remediation.card.risk")}</dt>
          <dd>
            <RiskScore score={f.risk.score} level={f.risk.level} />
          </dd>
        </div>
      </dl>
      <div className="mt-2 flex items-center gap-2 text-[11px] text-fg-muted">
        {total > 0 ? (
          <>
            <span className="h-1 flex-1 overflow-hidden rounded-full bg-surface-3" aria-hidden>
              <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.round((done / total) * 100)}%` }} />
            </span>
            <span className="tabular-nums">{t("remediation.card.checklist", { done, total })}</span>
          </>
        ) : (
          <span className="text-fg-subtle">{t("remediation.card.checklistNotStarted")}</span>
        )}
      </div>
      {(showStatus || group.last) && (
        <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-fg-subtle">
          {showStatus ? <StatusBadge status={status} /> : <span />}
          {group.last && <span>{t("remediation.card.lastSeen", { when: relative(group.last, lang) })}</span>}
        </div>
      )}
      <div className="mt-2.5 flex items-center gap-2 border-t border-line/70 pt-2.5">
        <StatusSelect
          size="sm"
          className="flex-1"
          label={t("remediation.card.moveLabel", { rule: f.rule_name })}
          placeholder={t("remediation.card.move")}
          value={status}
          disabled={busy}
          onChange={(s) => onMove(group.fingerprint, s)}
        />
        <Button size="sm" variant="ghost" onClick={() => onOpen(f.id)}>
          {t("actions.details")}
        </Button>
      </div>
    </li>
  );
});

function LaneColumn({ id, items, pending, onOpen, onMove }: { id: LaneId; items: LaneItem[]; pending: ReadonlySet<string>; onOpen: CardProps["onOpen"]; onMove: CardProps["onMove"] }) {
  const t = useT();
  const lang = useLang();
  const [shown, setShown] = useState(LANE_PAGE);
  const text = LANE_TEXT[id];
  const multi = (LANES.find((l) => l.id === id)?.statuses.length ?? 1) > 1;
  return (
    <section aria-label={t(text.title)} className="flex min-h-0 flex-col rounded-2xl border border-line bg-surface-2/40">
      <header className="px-3 pb-2 pt-3">
        <div className="flex items-center gap-2">
          <span className={cx("size-2 rounded-full", text.dot)} aria-hidden />
          <h2 className="text-[13px] font-semibold tracking-tight">{t(text.title)}</h2>
          <span className="ml-auto rounded-full border border-line bg-surface px-1.5 text-[11px] font-semibold text-fg-muted tabular-nums">{num(items.length, lang)}</span>
        </div>
        <p className="mt-1 text-[11px] leading-snug text-fg-subtle">{t(text.hint)}</p>
      </header>
      {items.length === 0 ? (
        <div className="mx-2 mb-2 rounded-xl border border-dashed border-line px-3 py-6 text-center text-xs text-fg-subtle">{t("remediation.laneEmpty")}</div>
      ) : (
        <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-2">
          {items.slice(0, shown).map((it) => (
            <SecretCard key={it.group.fingerprint} group={it.group} status={it.status} showStatus={multi} busy={pending.has(it.group.fingerprint)} onOpen={onOpen} onMove={onMove} />
          ))}
          {items.length > shown && (
            <li>
              <Button size="sm" variant="ghost" className="w-full" onClick={() => setShown((n) => n + LANE_PAGE)}>
                {t("remediation.showMore", { n: num(items.length - shown, lang) })}
              </Button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

export default function Remediation() {
  const t = useT();
  const lang = useLang();
  const snapshot = useAppStore((s) => s.snapshot);
  const openFinding = useAppStore((s) => s.openFinding);
  const refresh = useAppStore((s) => s.refresh);
  const toast = useAppStore((s) => s.toast);
  const [severity, setSeverity] = useState<Severity | null>(null);
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());

  const statuses = useMemo(() => statusMap(snapshot), [snapshot]);
  const groups = useMemo(() => groupBySecret(snapshot?.findings ?? []), [snapshot]);
  const stats = useMemo(() => progress(groups, statuses), [groups, statuses]);
  const lanes = useMemo(() => buildLanes(severity ? groups.filter((g) => g.top.severity === severity) : groups, statuses), [groups, statuses, severity]);

  const open = useCallback((id: string) => openFinding(id), [openFinding]);
  const move = useCallback(
    (fingerprint: string, status: RemediationStatus) => {
      const mark = (on: boolean) =>
        setPending((prev) => {
          const next = new Set(prev);
          if (on) next.add(fingerprint);
          else next.delete(fingerprint);
          return next;
        });
      // Keep the note the user wrote earlier: status and note are stored together.
      const note = useAppStore.getState().snapshot?.statuses.find((s) => s.fingerprint === fingerprint)?.note ?? "";
      mark(true);
      api
        .setStatus([fingerprint], status, note)
        .then(() => refresh())
        .then(() => toast(translate(lang, "remediation.moved", { status: translate(lang, `status.${status}`) }), "success"))
        .catch((e: unknown) => toast(errMsg(e), "error"))
        .finally(() => mark(false));
    },
    [refresh, toast, lang],
  );

  if (!snapshot) {
    return (
      <>
        <PageHeader title={t("remediation.title")} subtitle={t("remediation.subtitle")} icon={ListChecks} />
        <Skeleton className="h-28" />
        <Skeleton className="mt-4 h-96" />
      </>
    );
  }

  return (
    <>
      <PageHeader title={t("remediation.title")} subtitle={t("remediation.subtitle")} icon={ListChecks} />

      <Notice tone="info">
        <strong className="font-semibold">{t("remediation.manualTitle")}</strong> {t("remediation.manualBody")}
      </Notice>

      {groups.length === 0 ? (
        <section className="spd-card mt-4">
          <EmptyState icon={ScanSearch} title={t("remediation.emptyTitle")} body={t("remediation.emptyBody")} />
        </section>
      ) : (
        <>
          <section className="spd-card mt-4 grid gap-6 p-5 lg:grid-cols-[minmax(260px,1fr)_2fr]" aria-label={t("remediation.progress.label")}>
            <div>
              <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-fg-muted">{t("remediation.progress.handled")}</div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-[32px] font-semibold leading-none tracking-tight tabular-nums">{num(stats.handled, lang)}</span>
                <span className="text-sm text-fg-muted">{t("remediation.progress.ofTotal", { total: num(stats.total, lang) })}</span>
                <span className="ml-auto text-sm font-semibold text-accent tabular-nums">{stats.percent}%</span>
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={stats.percent} aria-label={t("remediation.progress.handled")}>
                <div className="h-full rounded-full bg-gradient-to-r from-accent to-sky transition-[width] duration-300" style={{ width: `${stats.percent}%` }} />
              </div>
              <p className="mt-2.5 text-xs text-fg-muted">{t("remediation.progress.open", { n: num(stats.open, lang) })}</p>
            </div>
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.08em] text-fg-muted">
                <span>{t("remediation.progress.bySeverity")}</span>
                <span className="normal-case tracking-normal text-fg-subtle">{t("remediation.progress.filterHint")}</span>
              </div>
              <ul className="space-y-0.5">
                {SEVERITIES.map((s) => {
                  const b = stats.bySeverity[s];
                  const handled = b.total - b.open;
                  const on = severity === s;
                  return (
                    <li key={s}>
                      <button
                        type="button"
                        aria-pressed={on}
                        disabled={b.total === 0}
                        onClick={() => setSeverity(on ? null : s)}
                        className={cx(
                          "grid w-full grid-cols-[132px_1fr_auto] items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors disabled:opacity-45",
                          on ? "bg-accent-soft" : "hover:bg-surface-2",
                        )}
                      >
                        <span>
                          <SeverityBadge severity={s} />
                        </span>
                        <span className="h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                          <span className="block h-full rounded-full" style={{ width: b.total ? `${(handled / b.total) * 100}%` : "0%", background: SEV_VAR[s] }} />
                        </span>
                        <span className="text-xs text-fg-muted tabular-nums">{t("remediation.progress.severityRow", { open: num(b.open, lang), total: num(b.total, lang) })}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>

          <div className="mt-4 grid grid-flow-col gap-3 overflow-x-auto pb-2" style={{ gridAutoColumns: "minmax(272px, 1fr)", height: "max(420px, calc(100vh - 220px))" }}>
            {LANES.map((l) => (
              <LaneColumn key={l.id} id={l.id} items={lanes[l.id]} pending={pending} onOpen={open} onMove={move} />
            ))}
          </div>
        </>
      )}
    </>
  );
}
