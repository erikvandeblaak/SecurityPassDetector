// Finding detail drawer (mounted once, opened via store.selectedFinding). Shows masked data only:
// by design there is no way to reveal or copy the secret value from here.

import {
  Activity,
  Check,
  ClipboardCheck,
  Copy,
  Crosshair,
  ExternalLink,
  FileSearch,
  FolderOpen,
  Gauge,
  HelpCircle,
  ListFilter,
  MapPin,
  ShieldOff,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLang, useT } from "../i18n";
import { api, errMsg } from "../lib/api";
import { dateTime, locationRef, num, relative, shortPath } from "../lib/format";
import type { AgentId, Finding, FindingDetail, RemediationStatus } from "../lib/types";
import { categoryLabel } from "../pages/findings/labels";
import { StatusSelect } from "../pages/findings/StatusSelect";
import { persistReconciled, reconcile, stepId, toggleStep, useChecklist, writeChecklist } from "../pages/remediation/checklist";
import { useAppStore } from "../store/app";
import { Badge, Button, Drawer, Input, Masked, Notice, RiskScore, SEV_VAR, SeverityBadge, Skeleton, StatusBadge, cx } from "./ui";

const OCCURRENCE_PAGE = 20;

function Section({ icon: Icon, title, aside, children }: { icon: LucideIcon; title: string; aside?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="border-b border-line px-5 py-4 last:border-b-0">
      <div className="mb-2.5 flex items-center gap-2">
        <Icon className="size-4 text-accent" aria-hidden />
        <h3 id={id} className="text-[11px] font-semibold uppercase tracking-[0.1em] text-fg-muted">
          {title}
        </h3>
        {aside && <div className="ml-auto text-xs text-fg-muted">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-fg-subtle">{label}</dt>
      <dd className="mt-0.5 min-w-0 text-[13px] text-fg">{children}</dd>
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const h = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(h);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      /* clipboard unavailable: nothing is copied */
    }
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={copied ? t("actions.copied") : label}
      title={copied ? t("actions.copied") : label}
      className="flex size-6 shrink-0 items-center justify-center rounded-md text-fg-subtle transition-colors hover:bg-surface-3 hover:text-fg"
    >
      {copied ? <Check className="size-3.5 text-success" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
    </button>
  );
}

function Occurrence({ f, current }: { f: Finding; current: boolean }) {
  const t = useT();
  const lang = useLang();
  const toast = useAppStore((s) => s.toast);
  const l = f.location;
  const ref = locationRef(l);
  const editable = !l.compressed && l.line > 0;
  const run = (fn: (id: string) => Promise<void>) => {
    fn(f.id).catch((e: unknown) => toast(errMsg(e), "error"));
  };
  return (
    <li className={cx("rounded-xl border bg-surface-2/50 p-3", current ? "border-accent/40" : "border-line")}>
      <div className="flex items-start gap-1.5">
        <code className="spd-mono min-w-0 flex-1 break-all text-[12px] leading-relaxed text-fg" title={ref}>
          {l.line > 0 ? `${shortPath(l.path, 3)}:${l.line}:${l.column}` : `${shortPath(l.path, 3)} @ byte ${l.byte_offset}`}
        </code>
        <CopyButton text={ref} label={t("findings.drawer.copyLocation")} />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {current && <Badge tone="accent">{t("findings.drawer.thisOccurrence")}</Badge>}
        <Badge>{t(`origin.${f.origin}`)}</Badge>
        <Badge>{t(`agent.${f.agent}`)}</Badge>
        <Badge>{f.area}</Badge>
        {l.compressed && <Badge tone="warn">{t("findings.drawer.compressed")}</Badge>}
        <span className="ml-auto text-[11px] text-fg-subtle" title={f.timestamp ? relative(f.timestamp, lang) : undefined}>
          {f.timestamp ? dateTime(f.timestamp, lang) : t("findings.drawer.noTimestamp")}
        </span>
      </div>
      {l.json_path && (
        <div className="mt-2 flex items-baseline gap-2 text-[11px] text-fg-subtle">
          <span className="shrink-0">{t("findings.drawer.jsonPath")}</span>
          <code className="spd-mono min-w-0 break-all text-fg-muted">{l.json_path}</code>
        </div>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <Button size="sm" icon={ExternalLink} disabled={!editable} onClick={() => run(api.openInEditor)}>
          {t("actions.openInEditor")}
        </Button>
        <Button size="sm" variant="ghost" icon={FolderOpen} onClick={() => run(api.revealInFolder)}>
          {t("actions.reveal")}
        </Button>
        {!editable && <span className="text-[11px] text-fg-muted">{t(l.compressed ? "findings.drawer.cantOpenCompressed" : "findings.drawer.cantOpenBinary")}</span>}
      </div>
    </li>
  );
}

function Checklist({ fingerprint, adviceKey, steps, always }: { fingerprint: string; adviceKey: string; steps: string[]; always: string[] }) {
  const t = useT();
  const stored = useChecklist(fingerprint);
  const state = useMemo(() => reconcile(stored, adviceKey, steps.length, always.length), [stored, adviceKey, steps.length, always.length]);
  useEffect(() => {
    // Persist the reconciled state so the Remediation Center can show progress (step ids only).
    // Reconciles against the value stored *now*: a tick made before this effect ran must not be
    // overwritten by the state of the earlier render.
    persistReconciled(fingerprint, adviceKey, steps.length, always.length);
  }, [stored, fingerprint, adviceKey, steps.length, always.length]);

  const item = (text: string, id: string) => {
    const on = state.done.includes(id);
    return (
      <li key={id}>
        <label className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-surface-2">
          <input type="checkbox" checked={on} onChange={() => writeChecklist(fingerprint, toggleStep(state, id))} className="mt-0.5 size-4 shrink-0 accent-[var(--spd-accent)]" />
          <span className={cx("text-[13px] leading-snug", on ? "text-fg-muted line-through decoration-fg-subtle" : "text-fg")}>{text}</span>
        </label>
      </li>
    );
  };
  const pct = state.total > 0 ? Math.round((state.done.length / state.total) * 100) : 0;
  return (
    <div>
      <div className="mb-2 flex items-center gap-2.5">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuemin={0} aria-valuemax={state.total} aria-valuenow={state.done.length} aria-label={t("findings.drawer.checklistProgress")}>
          <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${pct}%` }} />
        </div>
        <span className="text-xs text-fg-muted tabular-nums">{t("findings.drawer.stepsDone", { done: state.done.length, total: state.total })}</span>
      </div>
      <ol className="-mx-2">{steps.map((s, i) => item(s, stepId("advice", i)))}</ol>
      {always.length > 0 && (
        <>
          <div className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">{t("findings.drawer.alwaysTitle")}</div>
          <ol className="-mx-2">{always.map((s, i) => item(s, stepId("always", i)))}</ol>
        </>
      )}
      <p className="mt-2 text-[11px] text-fg-subtle">{t("findings.drawer.checklistLocal")}</p>
    </div>
  );
}

function StatusPanel({ fingerprint, detail, onChanged, onClose }: { fingerprint: string; detail: FindingDetail; onChanged: () => void; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const refresh = useAppStore((s) => s.refresh);
  const toast = useAppStore((s) => s.toast);
  const current = detail.status?.status ?? "new";
  const [status, setStatus] = useState<RemediationStatus>(current);
  const [note, setNote] = useState(detail.status?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [exceptionOpen, setExceptionOpen] = useState(false);
  const [reason, setReason] = useState("");

  const save = async (next: RemediationStatus) => {
    setBusy(true);
    try {
      await api.setStatus([fingerprint], next, note.trim());
      await refresh();
      toast(t("findings.drawer.statusSaved", { status: t(`status.${next}`) }), "success");
      onChanged();
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };

  const addException = async () => {
    setBusy(true);
    try {
      await api.addException("fingerprint", fingerprint, reason.trim());
      await refresh();
      toast(t("findings.drawer.exceptionAdded"), "success");
      onClose();
    } catch (e) {
      toast(errMsg(e), "error");
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
        {t("findings.drawer.currentStatus")}
        <StatusBadge status={current} />
        {detail.status?.updated_at && <span className="text-fg-subtle">· {t("findings.drawer.updated", { when: relative(detail.status.updated_at, lang) })}</span>}
      </div>
      <div className="grid grid-cols-[180px_1fr] items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-fg-muted">
          {t("findings.drawer.newStatus")}
          <StatusSelect label={t("findings.drawer.newStatus")} value={status} onChange={setStatus} disabled={busy} />
        </label>
        <Input label={t("findings.drawer.note")} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={t("findings.drawer.notePlaceholder")} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="sm" disabled={busy} loading={busy} onClick={() => void save(status)}>
          {t("findings.drawer.saveStatus")}
        </Button>
        <Button size="sm" disabled={busy || current === "false_positive"} onClick={() => void save("false_positive")}>
          {t("findings.drawer.markFalsePositive")}
        </Button>
        <Button size="sm" variant="ghost" icon={ShieldOff} aria-expanded={exceptionOpen} disabled={busy} onClick={() => setExceptionOpen((o) => !o)}>
          {t("findings.drawer.addException")}
        </Button>
      </div>
      {exceptionOpen && (
        <form
          className="space-y-2.5 rounded-xl border border-line bg-surface-2/50 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void addException();
          }}
        >
          <p className="text-xs leading-relaxed text-fg-muted">{t("findings.drawer.exceptionHelp")}</p>
          <Input label={t("findings.drawer.exceptionReason")} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus />
          <div className="flex gap-2">
            <Button size="sm" variant="danger" type="submit" disabled={busy || reason.trim().length === 0}>
              {t("findings.drawer.exceptionConfirm")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setExceptionOpen(false)}>
              {t("actions.cancel")}
            </Button>
          </div>
        </form>
      )}
      <p className="text-[11px] leading-relaxed text-fg-subtle">{t("findings.drawer.statusNote")}</p>
    </div>
  );
}

function DetailBody({ id, detail, onChanged, onClose }: { id: string; detail: FindingDetail; onChanged: () => void; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const goFindings = useAppStore((s) => s.goFindings);
  const [shown, setShown] = useState(OCCURRENCE_PAGE);
  const occ = detail.occurrences;
  const f = occ.find((o) => o.id === id) ?? occ[0];
  const stats = useMemo(() => {
    const sessions = new Set<string>();
    const projects = new Set<string>();
    const agents = new Set<AgentId>();
    for (const o of occ) {
      if (o.session_id) sessions.add(o.session_id);
      if (o.project) projects.add(o.project);
      agents.add(o.agent);
    }
    return { sessions: sessions.size, projects: projects.size, agents: [...agents] };
  }, [occ]);

  if (!f) return <div className="p-5 text-sm text-fg-muted">{t("findings.drawer.notFound")}</div>;

  const rule = detail.rule;
  const steps = lang === "nl" ? detail.advice.steps_nl : detail.advice.steps_en;
  const always = lang === "nl" ? detail.alwaysNl : detail.alwaysEn;
  const adviceTitle = lang === "nl" ? detail.advice.title_nl : detail.advice.title_en;

  return (
    <div>
      <Section icon={Crosshair} title={t("findings.drawer.what")}>
        <div className="rounded-xl border border-line bg-surface-2/50 p-3.5">
          <div className="text-[11px] text-fg-subtle">{t("findings.drawer.maskedValue")}</div>
          <Masked value={f.masked} className="mt-1 inline-block max-w-full break-all bg-transparent px-0 text-[14px]" />
          <div className="mt-1.5 text-[11px] leading-relaxed text-fg-subtle">{t("findings.drawer.maskedNote")}</div>
        </div>
        <dl className="mt-3 grid grid-cols-3 gap-x-4 gap-y-3">
          <Field label={t("findings.drawer.secretType")}>{f.rule_name}</Field>
          <Field label={t("findings.filters.category")}>{categoryLabel(lang, f.category)}</Field>
          <Field label={t("findings.drawer.length")}>{t("findings.drawer.lengthChars", { n: f.secret_len })}</Field>
          <Field label={t("findings.col.exposure")}>{t(`exposure.${f.exposure}`)}</Field>
          <Field label={t("findings.drawer.kind")}>{t(f.privacy ? "findings.drawer.kindPrivacy" : "findings.drawer.kindSecret")}</Field>
          <Field label={t("findings.drawer.fingerprint")}>
            <code className="spd-mono text-[12px] text-fg-muted" title={t("findings.drawer.fingerprintHint")}>
              {f.fingerprint.slice(0, 16)}…
            </code>
          </Field>
        </dl>
      </Section>

      <Section icon={HelpCircle} title={t("findings.drawer.why")}>
        <p className="text-[13px] leading-relaxed text-fg">{rule?.description || t("findings.drawer.noRuleInfo")}</p>
        <dl className="mt-3 grid grid-cols-3 gap-x-4 gap-y-3">
          <Field label={t("findings.drawer.ruleId")}>
            <code className="spd-mono break-all text-[12px]">{f.rule_id}</code>
          </Field>
          <Field label={t("findings.drawer.ruleOrigin")}>{rule?.origin || t("misc.unknown")}</Field>
          <Field label={t("findings.drawer.validator")}>{rule?.validator || t("misc.none")}</Field>
        </dl>
        <div className="mt-3">
          <div className="text-[11px] text-fg-subtle">{t("findings.drawer.keywords")}</div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {rule && rule.keywords.length > 0 ? (
              rule.keywords.map((k) => (
                <Badge key={k} className="spd-mono">
                  {k}
                </Badge>
              ))
            ) : (
              <span className="text-xs text-fg-muted">{t("findings.drawer.noKeywords")}</span>
            )}
          </div>
        </div>
      </Section>

      <Section icon={Gauge} title={t("findings.drawer.howSure")}>
        <div className="flex items-center gap-3">
          <span className="text-[22px] font-semibold leading-none tabular-nums">{f.confidence}%</span>
          <Badge tone={f.confidence_level === "low" ? "warn" : "accent"}>{t("findings.drawer.confidenceLevel", { level: t(`confidence.${f.confidence_level}`) })}</Badge>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3" aria-hidden>
            <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(0, Math.min(100, f.confidence))}%` }} />
          </div>
        </div>
        {f.notes && f.notes.length > 0 && (
          <ul className="mt-3 space-y-1">
            {f.notes.map((n, i) => (
              <li key={i} className="flex items-start gap-2 text-[13px] text-fg-muted">
                <span className="mt-[7px] size-1 shrink-0 rounded-full bg-fg-subtle" aria-hidden />
                {n}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2.5 text-[11px] leading-relaxed text-fg-subtle">{t("findings.drawer.confidenceNote")}</p>
      </Section>

      <Section icon={TriangleAlert} title={t("findings.drawer.impact")}>
        <div className="flex flex-wrap items-center gap-3">
          <SeverityBadge severity={f.severity} />
          <span className="text-xs text-fg-muted">{t("findings.drawer.riskScore")}</span>
          <RiskScore score={f.risk.score} level={f.risk.level} />
          <span className="text-xs text-fg-muted">
            {t("findings.drawer.riskLevel")} <span style={{ color: SEV_VAR[f.risk.level] }}>{t(`severity.${f.risk.level}`)}</span>
          </span>
        </div>
        {f.risk.factors.length > 0 ? (
          <table className="mt-3 w-full text-[13px]">
            <caption className="mb-1 text-left text-[11px] text-fg-subtle">{t("findings.drawer.factors")}</caption>
            <tbody>
              {f.risk.factors.map((x, i) => (
                <tr key={`${x.label}-${i}`} className="border-t border-line/60">
                  <th scope="row" className="py-1.5 pr-3 text-left font-normal text-fg">
                    {x.label}
                  </th>
                  <td className={cx("w-16 py-1.5 text-right font-semibold tabular-nums", x.delta > 0 ? "text-high" : x.delta < 0 ? "text-success" : "text-fg-muted")}>
                    {x.delta > 0 ? `+${x.delta}` : x.delta < 0 ? `−${Math.abs(x.delta)}` : "0"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="mt-2 text-xs text-fg-muted">{t("findings.drawer.noFactors")}</p>
        )}
      </Section>

      <Section icon={Activity} title={t("findings.drawer.howOften")}>
        <dl className="grid grid-cols-3 gap-x-4 gap-y-3">
          <Field label={t("findings.col.occurrences")}>
            <span className="text-[15px] font-semibold tabular-nums">{num(occ.length, lang)}</span>
          </Field>
          <Field label={t("findings.drawer.sessions")}>
            <span className="text-[15px] font-semibold tabular-nums">{num(stats.sessions, lang)}</span>
          </Field>
          <Field label={t("findings.drawer.projects")}>
            <span className="text-[15px] font-semibold tabular-nums">{num(stats.projects, lang)}</span>
          </Field>
          <Field label={t("findings.drawer.agents")}>{stats.agents.map((a) => t(`agent.${a}`)).join(", ")}</Field>
          <Field label={t("findings.col.firstSeen")}>{dateTime(detail.firstSeen, lang)}</Field>
          <Field label={t("findings.col.lastSeen")}>{dateTime(detail.lastSeen, lang)}</Field>
        </dl>
      </Section>

      <Section
        icon={MapPin}
        title={t("findings.drawer.where")}
        aside={
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-md text-xs text-accent hover:underline"
            onClick={() => {
              goFindings({ fingerprint: f.fingerprint });
              onClose();
            }}
          >
            <ListFilter className="size-3.5" aria-hidden />
            {t("findings.drawer.showInExplorer")}
          </button>
        }
      >
        <ul className="space-y-2">
          {occ.slice(0, shown).map((o) => (
            <Occurrence key={o.id} f={o} current={o.id === f.id} />
          ))}
        </ul>
        {occ.length > shown && (
          <Button size="sm" variant="ghost" className="mt-2" onClick={() => setShown((n) => n + 100)}>
            {t("findings.drawer.showMore", { n: num(occ.length - shown, lang) })}
          </Button>
        )}
        <p className="mt-2.5 text-[11px] leading-relaxed text-fg-subtle">{t("findings.drawer.readOnly")}</p>
      </Section>

      <Section icon={ClipboardCheck} title={t("findings.drawer.whatToDo")}>
        <div className="mb-2.5 text-[14px] font-semibold tracking-tight">{adviceTitle}</div>
        <div className="mb-3">
          <Notice tone="warn">{t("findings.drawer.revokeWarning")}</Notice>
        </div>
        <Checklist fingerprint={f.fingerprint} adviceKey={detail.advice.key} steps={steps} always={always} />
      </Section>

      <Section icon={FileSearch} title={t("findings.drawer.status")}>
        <StatusPanel key={`${f.fingerprint}:${detail.status?.updated_at ?? ""}`} fingerprint={f.fingerprint} detail={detail} onChanged={onChanged} onClose={onClose} />
      </Section>
    </div>
  );
}

interface Loaded {
  id: string;
  detail?: FindingDetail;
  error?: string;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function FindingDrawer() {
  const t = useT();
  const id = useAppStore((s) => s.selectedFinding);
  const openFinding = useAppStore((s) => s.openFinding);
  const onClose = useCallback(() => openFinding(null), [openFinding]);
  const open = id !== null;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [tick, setTick] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  const restore = useRef<HTMLElement | null>(null);

  // Remember what had focus before the drawer took it, and give it back on close.
  useLayoutEffect(() => {
    if (!open) return;
    const el = document.activeElement;
    restore.current = el instanceof HTMLElement && el !== document.body ? el : null;
    return () => {
      const target = restore.current;
      restore.current = null;
      if (target?.isConnected) target.focus({ preventScroll: true });
    };
  }, [open]);

  // Keep Tab inside the dialog while it is open.
  useEffect(() => {
    if (!open) return;
    const trap = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const dialog = body.current?.closest<HTMLElement>('[role="dialog"]');
      if (!dialog) return;
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (!dialog.contains(active) || active === dialog) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      }
    };
    document.addEventListener("keydown", trap);
    return () => document.removeEventListener("keydown", trap);
  }, [open]);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    api.findingDetail(id).then(
      (detail) => {
        if (alive) setLoaded({ id, detail });
      },
      (e: unknown) => {
        if (alive) setLoaded({ id, error: errMsg(e) });
      },
    );
    return () => {
      alive = false;
    };
  }, [id, tick]);

  const current = loaded && loaded.id === id ? loaded : null;
  const detail = current?.detail;
  const head = detail?.occurrences.find((o) => o.id === id) ?? detail?.occurrences[0];
  const reload = useCallback(() => setTick((n) => n + 1), []);

  const title = head ? (
    <div className="flex min-w-0 items-center gap-2.5">
      <SeverityBadge severity={head.severity} />
      <h2 className="min-w-0 truncate text-[15px] font-semibold tracking-tight" title={head.rule_name}>
        {head.rule_name}
      </h2>
    </div>
  ) : (
    <h2 className="text-[15px] font-semibold tracking-tight">{t("findings.drawer.title")}</h2>
  );

  return (
    <Drawer open={open} onClose={onClose} title={title} width={640}>
      <div ref={body} aria-busy={open && !current}>
        {!open ? null : current?.error ? (
          <div className="space-y-3 p-5">
            <Notice tone="danger">{t("findings.drawer.loadFailed", { error: current.error })}</Notice>
            <Button size="sm" onClick={reload}>
              {t("findings.drawer.retry")}
            </Button>
          </div>
        ) : detail && id ? (
          <DetailBody key={id} id={id} detail={detail} onChanged={reload} onClose={onClose} />
        ) : (
          <div className="space-y-4 p-5" role="status" aria-label={t("misc.loading")}>
            <Skeleton className="h-20" />
            <Skeleton className="h-28" />
            <Skeleton className="h-40" />
            <Skeleton className="h-32" />
          </div>
        )}
      </div>
    </Drawer>
  );
}
