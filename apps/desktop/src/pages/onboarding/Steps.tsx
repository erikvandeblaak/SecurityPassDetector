// The seven onboarding steps. Presentational: all state lives in the wizard shell.

import { ArrowRight, CheckCircle2, CircleSlash, Clock, CloudOff, Eye, FlaskConical, Gauge, Lock, Play, RefreshCw, Scale, Search, ShieldCheck, Square, WifiOff, Wrench, type LucideIcon } from "lucide-react";
import { forwardRef, useId, type CSSProperties, type ReactNode } from "react";
import { Logo } from "../../components/Logo";
import { Badge, Button, Checkbox, cx, EmptyState, Notice, SEV_VAR, SeverityBadge, Skeleton } from "../../components/ui";
import { useLang, useT } from "../../i18n";
import { bytes, duration, num, relative } from "../../lib/format";
import { SEVERITIES, type Progress, type ScanFinished, type ScanMode, type Snapshot, type SourceSummary } from "../../lib/types";
import { hardwareThreads, threadChoices } from "../settings/parse";
import { AreaTable, categoryLabel, ModePicker } from "../sources/parts";
import { agentEnabled, withAgent, withArea, type ScanSelection, type SelectionTotals } from "../sources/selection";
import { postureRating, progressFraction, progressRate, RATING_COLOR, severityCount, toggleIn } from "./wizard";

export const CATEGORIES = ["passwords", "api-keys", "cloud", "databases", "private-keys", "authentication", "infrastructure", "financial", "personal-data", "confidential"] as const;
export type Category = (typeof CATEGORIES)[number];

/* ------------------------------------------------------------------ shared */

export const StepHeader = forwardRef<HTMLHeadingElement, { eyebrow: string; title: string; lead?: ReactNode }>(function StepHeader({ eyebrow, title, lead }, ref) {
  return (
    <header className="mb-7">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">{eyebrow}</p>
      <h1 ref={ref} tabIndex={-1} className="mt-2 text-[30px] font-semibold leading-[1.15] tracking-[-0.02em] outline-none">
        {title}
      </h1>
      {lead && <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-fg-muted">{lead}</p>}
    </header>
  );
});

const RING_R = 92;
const RING_LEN = 2 * Math.PI * RING_R;

/** Circular progress. `value` 0..1, or null for an indeterminate spinner arc. */
export function ProgressRing({ value, color, size = 228, label, children }: { value: number | null; color?: string; size?: number; label: string; children: ReactNode }) {
  const id = useId();
  const vars = { "--ob-len": RING_LEN, "--ob-value": value ?? 0 } as CSSProperties;
  return (
    <div
      className="relative grid shrink-0 place-items-center"
      style={{ width: size, height: size }}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value === null ? undefined : Math.round(value * 100)}
    >
      <svg viewBox="0 0 208 208" className="absolute inset-0 size-full" aria-hidden style={vars}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--spd-accent-strong)" />
            <stop offset="1" stopColor="var(--spd-sky)" />
          </linearGradient>
        </defs>
        <circle cx="104" cy="104" r={RING_R} fill="none" strokeWidth="10" className="ob-ring-track" />
        <circle cx="104" cy="104" r={RING_R} fill="none" strokeWidth="10" strokeLinecap="round" stroke={color ?? `url(#${id})`} className={value === null ? "ob-ring-indeterminate" : "ob-ring-arc"} />
      </svg>
      <div className="relative flex flex-col items-center text-center">{children}</div>
    </div>
  );
}

function Pillar({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <div className="ob-panel p-4">
      <div className="flex items-center gap-2.5">
        <span className="flex size-8 items-center justify-center rounded-lg bg-accent-soft">
          <Icon className="size-4 text-accent" aria-hidden />
        </span>
        <h3 className="text-sm font-semibold">{title}</h3>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-fg-muted">{body}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ 1 welcome */

export const WelcomeStep = forwardRef<HTMLHeadingElement, { onStart: () => void; onDemo: () => void; demoBusy: boolean }>(function WelcomeStep({ onStart, onDemo, demoBusy }, ref) {
  const t = useT();
  return (
    <div>
      <div className="flex flex-col items-center gap-9 text-center lg:flex-row lg:items-center lg:text-left">
        <div className="ob-emblem" data-active="true" aria-hidden>
          <span className="ob-emblem-ring" />
          <span className="ob-emblem-ring" />
          <span className="ob-emblem-ring" />
          <span className="ob-sweep" />
          <Logo className="relative h-28 w-auto text-fg" />
        </div>
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">{t("onboarding.welcome.eyebrow")}</p>
          <h1 ref={ref} tabIndex={-1} className="mt-2 text-[44px] font-semibold leading-[1.05] tracking-[-0.03em] outline-none">
            {t("app.name")}
          </h1>
          <p className="mt-2 text-[17px] font-medium text-fg-muted">{t("app.category")}</p>
          <p className="mt-4 bg-gradient-to-r from-accent-strong to-sky bg-clip-text text-[20px] font-semibold tracking-[-0.01em] text-transparent">{t("app.tagline")}</p>
        </div>
      </div>

      <div className="mt-10">
        <h2 className="text-[19px] font-semibold tracking-[-0.01em]">{t("onboarding.welcome.visionTitle")}</h2>
        <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-fg-muted">{t("onboarding.welcome.vision")}</p>
      </div>

      <div className="ob-stagger mt-6 grid gap-3 md:grid-cols-3">
        <Pillar icon={Search} title={t("onboarding.welcome.p1Title")} body={t("onboarding.welcome.p1")} />
        <Pillar icon={Eye} title={t("onboarding.welcome.p2Title")} body={t("onboarding.welcome.p2")} />
        <Pillar icon={Wrench} title={t("onboarding.welcome.p3Title")} body={t("onboarding.welcome.p3")} />
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Button variant="primary" size="lg" onClick={onStart} disabled={demoBusy}>
          {t("onboarding.welcome.start")}
          <ArrowRight className="size-4" aria-hidden />
        </Button>
        <Button size="lg" icon={FlaskConical} onClick={onDemo} loading={demoBusy} disabled={demoBusy}>
          {demoBusy ? t("onboarding.welcome.demoStarting") : t("onboarding.welcome.demo")}
          <Badge tone="warn">{t("demo.badge")}</Badge>
        </Button>
      </div>
      <p className="mt-3 max-w-2xl text-xs leading-relaxed text-fg-muted">{t("onboarding.welcome.demoHint")}</p>
    </div>
  );
});

/* ------------------------------------------------------------------ 2 privacy */

export const PrivacyStep = forwardRef<HTMLHeadingElement>(function PrivacyStep(_props, ref) {
  const t = useT();
  const items: Array<{ icon: LucideIcon; title: string; body: string; honest?: boolean }> = [
    { icon: WifiOff, title: t("onboarding.privacy.p1Title"), body: t("onboarding.privacy.p1") },
    { icon: CloudOff, title: t("onboarding.privacy.p2Title"), body: t("onboarding.privacy.p2") },
    { icon: Lock, title: t("onboarding.privacy.p3Title"), body: t("onboarding.privacy.p3") },
    { icon: Scale, title: t("onboarding.privacy.p4Title"), body: t("onboarding.privacy.p4"), honest: true },
  ];
  return (
    <div>
      <StepHeader ref={ref} eyebrow={t("onboarding.privacy.eyebrow")} title={t("onboarding.privacy.title")} lead={t("onboarding.privacy.lead")} />
      <ul className="ob-stagger grid gap-4 md:grid-cols-2">
        {items.map((it) => (
          <li key={it.title} className={cx("ob-panel p-5", it.honest && "border-medium/40")}>
            <span className={cx("flex size-10 items-center justify-center rounded-xl", it.honest ? "bg-medium/12" : "bg-accent-soft")}>
              <it.icon className={cx("size-5", it.honest ? "text-medium" : "text-accent")} aria-hidden />
            </span>
            <h2 className="mt-3.5 text-[16px] font-semibold tracking-[-0.01em]">{it.title}</h2>
            <p className="mt-1.5 text-[14px] leading-relaxed text-fg-muted">{it.body}</p>
          </li>
        ))}
      </ul>
    </div>
  );
});

/* ------------------------------------------------------------------ 3 discovery */

interface DiscoveryProps {
  sources: SourceSummary[] | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

export const DiscoveryStep = forwardRef<HTMLHeadingElement, DiscoveryProps>(function DiscoveryStep({ sources, loading, error, onRetry }, ref) {
  const t = useT();
  const lang = useLang();
  const found = (sources ?? []).filter((s) => s.status === "supported");
  const files = found.reduce((n, s) => n + s.files, 0);
  const size = found.reduce((n, s) => n + s.bytes, 0);
  return (
    <div>
      <StepHeader ref={ref} eyebrow={t("onboarding.discovery.eyebrow")} title={t("onboarding.discovery.title")} lead={t("onboarding.discovery.lead")} />
      {error && (
        <div className="mb-4">
          <Notice tone="danger">{t("onboarding.discovery.failed", { error })}</Notice>
        </div>
      )}
      {!sources ? (
        loading ? (
          <div className="space-y-3" role="status">
            <span className="sr-only">{t("onboarding.discovery.searching")}</span>
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
        ) : null
      ) : (
        <>
          <div aria-live="polite">
            {found.length > 0 ? (
              <Notice tone="success">{t("onboarding.discovery.foundSome", { n: found.length, files: num(files, lang), size: bytes(size) })}</Notice>
            ) : (
              <Notice tone="warn">
                {t("onboarding.discovery.foundNone")} {t("onboarding.discovery.noneHint")}
              </Notice>
            )}
          </div>
          <ul className="ob-stagger mt-4 space-y-3">
            {sources.map((s) => {
              const ok = s.status === "supported";
              return (
                <li key={s.agent} className="ob-panel p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className={cx("flex size-10 items-center justify-center rounded-xl", ok ? "bg-accent-soft" : "bg-surface-2")}>
                        {ok ? <CheckCircle2 className="size-5 text-accent" aria-hidden /> : <CircleSlash className="size-5 text-fg-subtle" aria-hidden />}
                      </span>
                      <div>
                        <h2 className="flex items-center gap-2 text-[16px] font-semibold">
                          {t(`agent.${s.agent}`)}
                          <Badge tone={ok ? "success" : s.status === "unreadable" ? "danger" : "neutral"}>{t(`sources.status.${s.status}`)}</Badge>
                          {s.root_origin === "demo" && <Badge tone="warn">{t("demo.badge")}</Badge>}
                        </h2>
                        <code className="spd-mono mt-0.5 block break-all text-[12px] text-fg-muted">{s.root}</code>
                      </div>
                    </div>
                    {ok && (
                      <span className="inline-flex items-center gap-1.5 text-xs text-fg-muted">
                        <Clock className="size-3.5" aria-hidden />
                        {t("onboarding.discovery.lastChange", { when: relative(s.last_modified, lang) })}
                      </span>
                    )}
                  </div>
                  {ok ? (
                    <dl className="mt-4 grid grid-cols-3 gap-4 border-t border-line pt-4">
                      {(
                        [
                          [num(s.files, lang), t("onboarding.discovery.files")],
                          [num(s.sessions, lang), t("onboarding.discovery.sessions")],
                          [bytes(s.bytes), t("onboarding.discovery.size")],
                        ] as const
                      ).map(([value, label]) => (
                        <div key={label} className="flex flex-col-reverse">
                          <dt className="text-xs text-fg-muted">{label}</dt>
                          <dd className="text-[24px] font-semibold leading-tight tracking-tight tabular-nums">{value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <p className="mt-3 text-[13px] text-fg-muted">{s.status === "unreadable" ? t("onboarding.discovery.unreadable") : t("onboarding.discovery.notFound")}</p>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-xs text-fg-muted">
          <ShieldCheck className="size-4 text-accent" aria-hidden />
          {t("onboarding.discovery.credentialNote")}
        </p>
        <Button size="sm" icon={RefreshCw} loading={loading} onClick={onRetry}>
          {t("onboarding.discovery.retry")}
        </Button>
      </div>
    </div>
  );
});

/* ------------------------------------------------------------------ 4 selection */

interface SelectionProps {
  sources: SourceSummary[] | null;
  selection: ScanSelection;
  totals: SelectionTotals;
  onChange: (s: ScanSelection) => void;
}

export const SelectionStep = forwardRef<HTMLHeadingElement, SelectionProps>(function SelectionStep({ sources, selection, totals, onChange }, ref) {
  const t = useT();
  const lang = useLang();
  return (
    <div>
      <StepHeader ref={ref} eyebrow={t("onboarding.selection.eyebrow")} title={t("onboarding.selection.title")} lead={t("onboarding.selection.lead")} />
      <div className="space-y-4">
        {(sources ?? []).map((s) => {
          const ok = s.status === "supported";
          const on = ok && agentEnabled(selection, s.agent);
          const name = t(`agent.${s.agent}`);
          return (
            <section key={s.agent} className="ob-panel overflow-hidden" aria-label={name}>
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                {ok ? (
                  <Checkbox checked={on} onChange={(v) => onChange(withAgent(selection, s.agent, v))} label={<span className="text-[15px] font-semibold">{t("onboarding.selection.agentToggle", { agent: name })}</span>} />
                ) : (
                  <span className="text-[15px] font-semibold text-fg-muted">{name}</span>
                )}
                {!ok && <Badge>{t("onboarding.selection.unavailable")}</Badge>}
              </div>
              {ok && (
                <div className={cx("border-t border-line px-2 pb-1", !on && "opacity-50")}>
                  <AreaTable compact source={s} selection={selection} disabled={!on} onToggle={(id, v) => onChange(withArea(selection, id, v))} />
                </div>
              )}
            </section>
          );
        })}
      </div>
      <p className="mt-4 text-[13px] text-fg-muted" aria-live="polite">
        {totals.areas > 0 ? t("onboarding.selection.summary", { areas: totals.areas, files: num(totals.files, lang), size: bytes(totals.bytes) }) : t("onboarding.selection.nothing")}
      </p>
    </div>
  );
});

/* ------------------------------------------------------------------ 5 preferences */

interface PreferencesProps {
  mode: ScanMode;
  onMode: (m: ScanMode) => void;
  categories: readonly Category[];
  onCategories: (c: Category[]) => void;
  threads: number;
  onThreads: (n: number) => void;
}

export const PreferencesStep = forwardRef<HTMLHeadingElement, PreferencesProps>(function PreferencesStep({ mode, onMode, categories, onCategories, threads, onThreads }, ref) {
  const t = useT();
  const threadsId = useId();
  const all = categories.length === CATEGORIES.length;
  return (
    <div>
      <StepHeader ref={ref} eyebrow={t("onboarding.preferences.eyebrow")} title={t("onboarding.preferences.title")} lead={t("onboarding.preferences.lead")} />
      <div className="space-y-5">
        <section className="ob-panel p-5" aria-labelledby={`${threadsId}-mode`}>
          <h2 id={`${threadsId}-mode`} className="mb-3 text-sm font-semibold">
            {t("onboarding.preferences.mode")}
          </h2>
          <ModePicker value={mode} onChange={onMode} columns={2} />
        </section>

        <fieldset className="ob-panel p-5">
          <legend className="float-left mb-1 text-sm font-semibold">{t("onboarding.preferences.categories")}</legend>
          <div className="float-right">
            <Button size="sm" variant="ghost" disabled={all} onClick={() => onCategories([...CATEGORIES])}>
              {t("onboarding.preferences.allCategories")}
            </Button>
          </div>
          <p className="clear-both text-xs text-fg-muted">{t("onboarding.preferences.categoriesHint")}</p>
          <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2.5 md:grid-cols-3">
            {CATEGORIES.map((c) => (
              <Checkbox key={c} checked={categories.includes(c)} onChange={() => onCategories(toggleIn(CATEGORIES, categories, c))} label={categoryLabel(t, c)} />
            ))}
          </div>
          {categories.length === 0 && <p className="mt-3 text-xs text-medium">{t("onboarding.preferences.noCategories")}</p>}
        </fieldset>

        <section className="ob-panel flex flex-wrap items-start justify-between gap-x-8 gap-y-3 p-5">
          <div className="min-w-0 max-w-lg flex-1">
            <label htmlFor={threadsId} className="flex items-center gap-2 text-sm font-semibold">
              <Gauge className="size-4 text-accent" aria-hidden />
              {t("onboarding.preferences.threads")}
            </label>
            <p className="mt-1 text-xs leading-relaxed text-fg-muted">{t("onboarding.preferences.threadsHint")}</p>
          </div>
          <select
            id={threadsId}
            value={String(threads)}
            onChange={(e) => onThreads(Number(e.target.value))}
            className="h-9 w-56 rounded-lg border border-line bg-surface-2 px-3 text-sm text-fg outline-none focus:border-accent"
          >
            {threadChoices(hardwareThreads(), threads).map((n) => (
              <option key={n} value={n}>
                {n === 0 ? t("onboarding.preferences.threadsAuto") : t("onboarding.preferences.threadsN", { n })}
              </option>
            ))}
          </select>
        </section>
      </div>
    </div>
  );
});

/* ------------------------------------------------------------------ 6 first scan */

export type ScanPhase = "idle" | "running" | "done" | "cancelled" | "error";

interface ScanProps {
  phase: ScanPhase;
  progress: Progress | null;
  last: ScanFinished | null;
  error: string | null;
  mode: ScanMode;
  totals: SelectionTotals;
  demo: boolean;
  canStart: boolean;
  cancelling: boolean;
  onStart: () => void;
  onCancel: () => void;
  onNext: () => void;
}

function LiveStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse gap-0.5 px-4 py-3.5">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="text-[22px] font-semibold leading-tight tracking-tight tabular-nums">{value}</dd>
    </div>
  );
}

export const ScanStep = forwardRef<HTMLHeadingElement, ScanProps>(function ScanStep({ phase, progress, last, error, mode, totals, demo, canStart, cancelling, onStart, onCancel, onNext }, ref) {
  const t = useT();
  const lang = useLang();
  const running = phase === "running";
  const finished = phase === "done" || phase === "cancelled";
  const fraction = running ? progressFraction(progress) : finished ? 1 : 0;
  const rate = progressRate(progress);
  const status =
    phase === "running" ? (cancelling ? t("onboarding.scan.cancelling") : progress ? t("onboarding.scan.running") : t("onboarding.scan.preparing")) : phase === "done" ? t("onboarding.scan.done") : phase === "cancelled" ? t("onboarding.scan.cancelled") : "";

  const filesValue = running && progress ? t("onboarding.scan.filesValue", { done: num(progress.files_done, lang), total: num(progress.files_total, lang) }) : finished && last ? num(last.filesScanned + last.filesUnchanged, lang) : num(totals.files, lang);
  const dataValue = running && progress ? bytes(progress.bytes_done) : finished && last ? bytes(last.bytesScanned) : bytes(totals.bytes);
  const findingsValue = running && progress ? num(progress.findings, lang) : finished && last ? num(last.findings, lang) : "—";
  const elapsedValue = running && progress ? duration(progress.elapsed_ms) : finished && last ? duration(last.durationMs) : "—";
  const speedValue =
    running && rate > 0
      ? t("onboarding.scan.speedValue", { n: rate.toFixed(1) })
      : finished && last && last.durationMs > 0 && last.bytesScanned > 0
        ? t("onboarding.scan.speedValue", { n: (last.bytesScanned / 1048576 / (last.durationMs / 1000)).toFixed(1) })
        : "—";

  return (
    <div>
      <StepHeader ref={ref} eyebrow={t("onboarding.scan.eyebrow")} title={t("onboarding.scan.title")} lead={t("onboarding.scan.lead")} />
      {demo && (
        <div className="mb-4">
          <Notice tone="warn" icon={FlaskConical}>
            {t("demo.banner")}
          </Notice>
        </div>
      )}
      <div className="ob-panel relative overflow-hidden">
        {running && <span className="ob-scanline" aria-hidden />}
        <div className="relative flex flex-col items-center gap-8 p-8 lg:flex-row lg:gap-10">
          <ProgressRing value={fraction} color={phase === "cancelled" ? "var(--spd-medium)" : undefined} label={t("onboarding.scan.progressLabel")}>
            {phase === "idle" || phase === "error" ? (
              <span aria-hidden>
                <Logo className="h-20 w-auto text-fg" />
              </span>
            ) : (
              <>
                <span className="text-[44px] font-semibold leading-none tracking-[-0.03em] tabular-nums">{fraction === null ? "…" : t("onboarding.scan.percent", { n: Math.floor(fraction * 100) })}</span>
                <span className="mt-2 text-[13px] font-medium text-fg-muted">{status}</span>
              </>
            )}
          </ProgressRing>

          <div className="min-w-0 flex-1 self-stretch">
            <dl className="grid grid-cols-2 divide-x divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface-2/60 [&>*:nth-child(-n+2)]:border-t-0 [&>*:nth-child(odd)]:border-l-0">
              <LiveStat label={t("onboarding.scan.files")} value={filesValue} />
              <LiveStat label={t("onboarding.scan.data")} value={dataValue} />
              <LiveStat label={t("onboarding.scan.findings")} value={findingsValue} />
              <LiveStat label={t("onboarding.scan.elapsed")} value={elapsedValue} />
            </dl>
            <p className="mt-3 flex items-center justify-between text-xs text-fg-muted">
              <span>{t("onboarding.scan.speed")}</span>
              <span className="tabular-nums text-fg">{speedValue}</span>
            </p>

            <div className="mt-5" aria-live="polite">
              {phase === "idle" && <p className="text-[13px] text-fg-muted">{!canStart ? t("onboarding.scan.nothing") : demo ? t("onboarding.scan.readyDemo") : t("onboarding.scan.ready", { files: num(totals.files, lang), size: bytes(totals.bytes), mode: t(`mode.${mode}`) })}</p>}
              {phase === "done" && last && <p className="text-[13px] text-fg">{t("onboarding.scan.doneSummary", { files: num(last.filesScanned + last.filesUnchanged, lang), duration: duration(last.durationMs), findings: num(last.findings, lang) })}</p>}
              {phase === "cancelled" && <p className="text-[13px] text-medium">{t("onboarding.scan.cancelledHint")}</p>}
              {phase === "error" && error && <Notice tone="danger">{t("onboarding.scan.failed", { error })}</Notice>}
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {running ? (
                <Button icon={Square} onClick={onCancel} disabled={cancelling}>
                  {t("onboarding.scan.cancel")}
                </Button>
              ) : finished ? (
                <>
                  <Button variant="primary" size="lg" onClick={onNext}>
                    {t("onboarding.scan.viewResults")}
                    <ArrowRight className="size-4" aria-hidden />
                  </Button>
                  <Button size="lg" icon={RefreshCw} onClick={onStart} disabled={!canStart}>
                    {t("onboarding.scan.again")}
                  </Button>
                </>
              ) : (
                <Button variant="primary" size="lg" icon={Play} onClick={onStart} disabled={!canStart}>
                  {phase === "error" ? t("onboarding.scan.again") : t("onboarding.scan.start")}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

/* ------------------------------------------------------------------ 7 overview */

interface OverviewProps {
  snapshot: Snapshot | null;
  onFinish: () => void;
  onReview: () => void;
}

export const OverviewStep = forwardRef<HTMLHeadingElement, OverviewProps>(function OverviewStep({ snapshot, onFinish, onReview }, ref) {
  const t = useT();
  const lang = useLang();
  const summary = snapshot?.summary;
  const hasRun = Boolean(snapshot?.last_run);
  const cta = (
    <Button variant="primary" size="lg" onClick={onFinish}>
      {t("onboarding.overview.cta")}
      <ArrowRight className="size-4" aria-hidden />
    </Button>
  );

  if (!summary || !hasRun) {
    return (
      <div>
        <StepHeader ref={ref} eyebrow={t("onboarding.overview.eyebrow")} title={t("onboarding.overview.title")} />
        <div className="ob-panel">
          <EmptyState icon={ShieldCheck} title={t("onboarding.overview.noScanTitle")} body={t("onboarding.overview.noScanBody")} action={cta} />
        </div>
      </div>
    );
  }

  const rating = postureRating(summary.posture_score);
  const ratingText = t(`onboarding.overview.rating.${rating}`);
  const counts = SEVERITIES.map((s) => ({ severity: s, n: severityCount(summary.by_severity, s) }));
  const max = Math.max(1, ...counts.map((c) => c.n));
  const urgent = severityCount(summary.by_severity, "critical") + severityCount(summary.by_severity, "high");
  const tiles: Array<[string, number]> = [
    [t("onboarding.overview.findings"), summary.total],
    [t("onboarding.overview.unique"), summary.unique_fingerprints],
    [t("onboarding.overview.privacy"), summary.privacy_findings],
    [t("onboarding.overview.sessions"), summary.sessions_with_findings],
  ];

  return (
    <div>
      <StepHeader ref={ref} eyebrow={t("onboarding.overview.eyebrow")} title={t("onboarding.overview.title")} lead={snapshot?.demo ? t("onboarding.overview.demoLead") : t("onboarding.overview.lead")} />

      <div className="grid gap-4 lg:grid-cols-[auto_minmax(0,1fr)]">
        <section className="ob-panel flex flex-col items-center justify-center px-8 py-6" aria-label={t("onboarding.overview.postureAria", { score: summary.posture_score, rating: ratingText })}>
          <ProgressRing value={summary.posture_score / 100} color={RATING_COLOR[rating]} size={204} label={t("onboarding.overview.posture")}>
            <span className="text-[52px] font-semibold leading-none tracking-[-0.03em] tabular-nums">{summary.posture_score}</span>
            <span className="mt-1 text-xs text-fg-muted">{t("onboarding.overview.outOf")}</span>
          </ProgressRing>
          <p className="mt-3 text-[15px] font-semibold">{t("onboarding.overview.posture")}</p>
          <p className="text-[13px] font-medium" style={{ color: RATING_COLOR[rating] }}>
            {ratingText}
          </p>
          <p className="mt-1 max-w-[220px] text-center text-xs text-fg-muted">{t("onboarding.overview.postureHint")}</p>
        </section>

        <div className="space-y-4">
          <dl className="ob-stagger grid grid-cols-2 gap-3 xl:grid-cols-4">
            {tiles.map(([label, value]) => (
              <div key={label} className="ob-panel flex flex-col-reverse gap-1 p-4">
                <dt className="text-xs text-fg-muted">{label}</dt>
                <dd className="text-[28px] font-semibold leading-none tracking-tight tabular-nums">{num(value, lang)}</dd>
              </div>
            ))}
          </dl>

          <section className="ob-panel p-5" aria-labelledby="ob-sev-title">
            <h2 id="ob-sev-title" className="text-[13px] font-semibold">
              {t("onboarding.overview.bySeverity")}
            </h2>
            {summary.total === 0 ? (
              <div className="mt-3">
                <Notice tone="success">
                  <span className="font-medium">{t("onboarding.overview.cleanTitle")}.</span> {t("onboarding.overview.cleanBody")}
                </Notice>
              </div>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {counts.map((c) => (
                  <li key={c.severity} className="grid grid-cols-[132px_minmax(0,1fr)_48px] items-center gap-3">
                    <span>
                      <SeverityBadge severity={c.severity} />
                    </span>
                    <span className="h-2 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                      <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: c.n === 0 ? 0 : `${Math.max(3, (c.n / max) * 100)}%`, background: SEV_VAR[c.severity] }} />
                    </span>
                    <span className="text-right text-[13px] font-semibold tabular-nums">{num(c.n, lang)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {urgent > 0 && (
        <div className="mt-4">
          <Notice tone="warn">{t("onboarding.overview.highRisk", { n: num(urgent, lang) })}</Notice>
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        {cta}
        {summary.total > 0 && (
          <Button size="lg" icon={Search} onClick={onReview}>
            {t("onboarding.overview.review")}
          </Button>
        )}
      </div>
    </div>
  );
});
