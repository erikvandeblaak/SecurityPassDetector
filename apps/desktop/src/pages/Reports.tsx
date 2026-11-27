// Reports: export the current findings (masked values + metadata only) and the Safe Redaction
// tool. Paths come from native dialogs; all file work happens in the backend.

import { Braces, Check, Download, Eraser, FileBarChart2, FileCode2, FileOutput, FileSearch, FileText, Printer, ShieldCheck, Table2, type LucideIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge, Button, Card, cx, Notice, PageHeader, Stat } from "../components/ui";
import { useLang, useT, type T, type TKey } from "../i18n";
import { api, errMsg, openFileDialog, saveDialog } from "../lib/api";
import { num, relative } from "../lib/format";
import type { RedactionSummary } from "../lib/types";
import { useAppStore } from "../store/app";
import { defaultRedactedTarget, EXPORT_FORMAT, EXPORT_KINDS, reportFileName, sortedCategories, type ExportKind } from "./reports/names";

/** Translated scan mode; an unknown mode is shown as stored. */
function modeLabel(t: T, mode: string): string {
  const key = `mode.${mode}`;
  const v = t(key as TKey);
  return v === key ? mode : v;
}

const ICON: Record<ExportKind, LucideIcon> = { html: FileText, pdf: Printer, json: Braces, csv: Table2, sarif: FileCode2 };

function ExportCard({ kind, busy, onExport }: { kind: ExportKind; busy: ExportKind | null; onExport: (k: ExportKind) => void }) {
  const t = useT();
  const Icon = ICON[kind];
  const name = t(`reports.format.${kind}.name`);
  return (
    <section className="spd-card flex flex-col p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl border border-line bg-surface-2">
            <Icon className="size-5 text-accent" aria-hidden />
          </div>
          <h3 className="text-[15px] font-semibold tracking-tight">{name}</h3>
        </div>
        <Badge className="spd-mono">{t(`reports.format.${kind}.tag`)}</Badge>
      </div>
      <p className="mt-3 text-[13px] leading-relaxed text-fg-muted">{t(`reports.format.${kind}.body`)}</p>
      <p className="mt-4 text-[11px] font-medium uppercase tracking-[0.06em] text-fg-subtle">{t("reports.export.contains")}</p>
      <ul className="mt-1.5 flex-1 space-y-1.5 text-[13px]">
        {(["p1", "p2", "p3"] as const).map((p) => (
          <li key={p} className="flex items-start gap-2">
            <Check className="mt-0.5 size-3.5 shrink-0 text-accent" aria-hidden />
            <span>{t(`reports.format.${kind}.${p}`)}</span>
          </li>
        ))}
      </ul>
      <Button className="mt-4 self-start" variant={kind === "html" ? "primary" : "secondary"} icon={Download} loading={busy === kind} disabled={busy !== null} aria-label={`${t("reports.export.button")} ${name}`} onClick={() => onExport(kind)}>
        {t("reports.export.button")}
      </Button>
    </section>
  );
}

function PathLine({ label, value, placeholder }: { label: string; value: string | null; placeholder: string }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-fg-subtle">{label}</div>
      {value ? <code className="spd-mono mt-1 block break-all text-[12px] text-fg">{value}</code> : <div className="mt-1 text-[13px] text-fg-muted">{placeholder}</div>}
    </div>
  );
}

function RedactionResult({ summary }: { summary: RedactionSummary }) {
  const t = useT();
  const lang = useLang();
  const cats = useMemo(() => sortedCategories(summary.by_category), [summary]);
  const max = cats[0]?.[1] ?? 1;
  const jsonl = summary.valid_jsonl_records;
  const clean = summary.remaining_findings === 0;
  return (
    <div className="space-y-4" role="status">
      <h3 className="text-[13px] font-semibold">{t("reports.redact.result.title")}</h3>
      <div className="grid gap-3 md:grid-cols-3">
        <Stat label={t("reports.redact.result.redactions")} value={num(summary.redactions, lang)} icon={Eraser} />
        <Stat
          label={t("reports.redact.result.remaining")}
          value={num(summary.remaining_findings, lang)}
          hint={t("reports.redact.result.remainingHint")}
          icon={ShieldCheck}
          tone={clean ? "var(--spd-success)" : "var(--spd-high)"}
        />
        <Stat
          label={t("reports.redact.result.jsonl")}
          value={jsonl ? `${num(jsonl[0], lang)} / ${num(jsonl[1], lang)}` : "—"}
          hint={jsonl ? (jsonl[0] === jsonl[1] ? t("reports.redact.result.jsonlValue", { valid: jsonl[0], total: jsonl[1] }) : t("reports.redact.result.jsonlHint")) : t("reports.redact.result.jsonlNone")}
          icon={Braces}
        />
      </div>

      <Notice tone={clean ? "success" : "danger"}>{clean ? t("reports.redact.result.verifiedClean") : t("reports.redact.result.verifiedDirty", { n: summary.remaining_findings })}</Notice>
      <Notice tone="warn">{t("reports.redact.result.warning")}</Notice>

      <div>
        <h4 className="text-[11px] font-medium uppercase tracking-[0.06em] text-fg-subtle">{t("reports.redact.result.byCategory")}</h4>
        {cats.length === 0 ? (
          <p className="mt-2 text-[13px] text-fg-muted">{t("reports.redact.result.none")}</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {cats.map(([label, n]) => (
              <li key={label} className="grid grid-cols-[minmax(0,260px)_1fr_48px] items-center gap-3 text-[13px]">
                <code className="spd-mono truncate text-[12px] text-fg">{label}</code>
                <span className="h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                  <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.max(4, (n / max) * 100)}%` }} />
                </span>
                <span className="text-right tabular-nums">{num(n, lang)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid gap-4 border-t border-line pt-4 md:grid-cols-2">
        <PathLine label={t("reports.redact.result.source")} value={summary.source} placeholder="" />
        <PathLine label={t("reports.redact.result.output")} value={summary.output} placeholder="" />
      </div>
    </div>
  );
}

function Redaction() {
  const t = useT();
  const [source, setSource] = useState<string | null>(null);
  const [output, setOutput] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<RedactionSummary | null>(null);
  const target = useMemo(() => (source ? defaultRedactedTarget(source) : null), [source]);

  const pickSource = async () => {
    const p = await openFileDialog();
    if (!p) return;
    setSource(p);
    setOutput(null);
    setSummary(null);
    setError(null);
  };

  const pickOutput = async () => {
    if (!target) return;
    const p = await saveDialog(target.path, target.ext);
    if (!p) return;
    setOutput(p);
    setSummary(null);
    setError(null);
  };

  const run = async () => {
    if (!source || !output) return;
    setBusy(true);
    setError(null);
    try {
      setSummary(await api.redactCopy(source, output));
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const step = "flex flex-wrap items-center gap-4 rounded-xl border border-line bg-surface-2 px-4 py-3";

  return (
    <Card title={t("reports.redact.title")} subtitle={t("reports.redact.subtitle")}>
      <div className="space-y-4 pt-2">
        <Notice tone="success" icon={ShieldCheck}>
          {t("reports.redact.originalUntouched")}
        </Notice>

        <div className={step}>
          <PathLine label={t("reports.redact.step1")} value={source} placeholder={t("reports.redact.noSource")} />
          <Button icon={FileSearch} disabled={busy} onClick={() => void pickSource()}>
            {t("reports.redact.chooseSource")}
          </Button>
        </div>
        <div className={cx(step, !source && "opacity-60")}>
          <PathLine label={t("reports.redact.step2")} value={output} placeholder={target ? t("reports.redact.outputHint", { name: target.name }) : t("reports.redact.noOutput")} />
          <Button icon={FileOutput} disabled={!source || busy} onClick={() => void pickOutput()}>
            {t("reports.redact.chooseOutput")}
          </Button>
        </div>
        <div className={cx(step, !(source && output) && "opacity-60")}>
          <div className="min-w-0 flex-1 text-[11px] font-medium uppercase tracking-[0.06em] text-fg-subtle" aria-live="polite">
            {busy ? t("reports.redact.running") : t("reports.redact.step3")}
          </div>
          <Button variant="primary" icon={Eraser} disabled={!source || !output || busy || summary !== null} loading={busy} onClick={() => void run()}>
            {t("reports.redact.run")}
          </Button>
        </div>

        {error && <Notice tone="danger">{t("reports.redact.failed", { error })}</Notice>}
        {summary && <RedactionResult summary={summary} />}
        {summary && (
          <Button
            variant="ghost"
            icon={FileSearch}
            onClick={() => {
              setSource(null);
              setOutput(null);
              setSummary(null);
            }}
          >
            {t("reports.redact.again")}
          </Button>
        )}
      </div>
    </Card>
  );
}

export default function Reports() {
  const t = useT();
  const lang = useLang();
  const snapshot = useAppStore((s) => s.snapshot);
  const toast = useAppStore((s) => s.toast);
  const [busy, setBusy] = useState<ExportKind | null>(null);
  const [last, setLast] = useState<string | null>(null);

  const exportAs = async (kind: ExportKind) => {
    const { format, ext } = EXPORT_FORMAT[kind];
    setBusy(kind);
    try {
      const path = await saveDialog(reportFileName(kind), ext);
      if (!path) return;
      const written = await api.exportReport(format, path);
      setLast(written);
      toast(t("reports.export.done", { path: written }), "success");
    } catch (e) {
      toast(t("reports.export.failed", { error: errMsg(e) }), "error");
    } finally {
      setBusy(null);
    }
  };

  const run = snapshot?.last_run ?? null;

  return (
    <div className="space-y-5">
      <PageHeader icon={FileBarChart2} title={t("reports.title")} subtitle={t("reports.subtitle")} />

      <Card title={t("reports.scope.title")}>
        <div className="space-y-3 pt-2">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-[13px]">
            <span className="font-semibold tabular-nums">{t("reports.scope.findings", { n: num(snapshot?.summary.total ?? 0, lang) })}</span>
            {snapshot && snapshot.suppressed > 0 && <span className="text-fg-muted">{t("reports.scope.suppressed", { n: num(snapshot.suppressed, lang) })}</span>}
            {run && <span className="text-fg-muted">{t("reports.scope.lastScan", { when: relative(run.finished_at, lang), mode: modeLabel(t, run.mode) })}</span>}
          </div>
          {!run && <Notice tone="warn">{t("reports.scope.noScan")}</Notice>}
          {snapshot?.demo && <Notice tone="warn">{t("reports.scope.demo")}</Notice>}
          <Notice icon={ShieldCheck}>{t("reports.scope.masked")}</Notice>
        </div>
      </Card>

      <section aria-labelledby="reports-export-title" className="space-y-3">
        <h2 id="reports-export-title" className="px-1 text-[13px] font-semibold tracking-tight">
          {t("reports.export.title")}
        </h2>
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {EXPORT_KINDS.map((k) => (
            <ExportCard key={k} kind={k} busy={busy} onExport={(kind) => void exportAs(kind)} />
          ))}
        </div>
        {last && (
          <p className="px-1 text-xs text-fg-muted" role="status">
            {t("reports.export.last")}: <code className="spd-mono break-all text-fg">{last}</code>
          </p>
        )}
      </section>

      <Redaction />
    </div>
  );
}
