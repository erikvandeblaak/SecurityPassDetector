// AI Sources: what was discovered (metadata only), what the user allows to be scanned, and the
// scan launcher. Paths come from the backend and are rendered as plain text nodes.

import { Clock, FileSearch, FolderSearch, KeyRound, Play, Radar, RefreshCw, ShieldOff } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { Badge, Button, Card, Checkbox, cx, EmptyState, Notice, PageHeader, Skeleton } from "../components/ui";
import { useLang, useT } from "../i18n";
import { openDirDialog, openFileDialog } from "../lib/api";
import { bytes, dateTime, num, relative } from "../lib/format";
import type { ScanMode, SourceSummary } from "../lib/types";
import { useAppStore } from "../store/app";
import { AreaTable, ModePicker } from "./sources/parts";
import { agentEnabled, areaEnabled, buildScanOptions, selectionTotals, withAgent, withArea, type ScanSelection } from "./sources/selection";
import { useScanSetup } from "./sources/useScanSetup";

/** Adapters on the roadmap. Product names only; nothing here is detected or scanned. */
const PLANNED: readonly string[] = ["Cursor", "Gemini CLI", "GitHub Copilot", "Windsurf", "Cline", "Roo Code", "Aider", "OpenCode"];

const STATUS_TONE = { supported: "success", not_found: "neutral", unreadable: "danger" } as const;

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium uppercase tracking-[0.06em] text-fg-subtle">{label}</dt>
      <dd className="mt-0.5 text-[13px] text-fg">{children}</dd>
    </div>
  );
}

function AgentCard({ source, selection, onChange, busy }: { source: SourceSummary; selection: ScanSelection; onChange: (s: ScanSelection) => void; busy: boolean }) {
  const t = useT();
  const lang = useLang();
  const name = t(`agent.${source.agent}`);
  const enabled = agentEnabled(selection, source.agent);
  const supported = source.status === "supported";

  const origin =
    source.root_origin === "default" ? t("sources.origin.default") : source.root_origin === "demo" ? t("sources.origin.demo") : t("sources.origin.env", { name: source.root_origin });

  const unreadableAreas = source.areas.filter((a) => a.exists && !a.readable).length;
  const readability =
    source.status === "not_found"
      ? t("sources.readability.missing")
      : source.status === "unreadable"
        ? t("sources.readability.none")
        : unreadableAreas === 0
          ? t("sources.readability.ok")
          : t("sources.readability.partial", { n: unreadableAreas });

  return (
    <Card padded={false}>
      <div className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl border border-line bg-surface-2">
            <Radar className={cx("size-5", supported ? "text-accent" : "text-fg-subtle")} aria-hidden />
          </div>
          <div>
            <h2 className="flex items-center gap-2 text-[16px] font-semibold tracking-tight">
              {name}
              <Badge tone={STATUS_TONE[source.status]}>{t(`sources.status.${source.status}`)}</Badge>
              {source.root_origin === "demo" && <Badge tone="warn">{t("demo.badge")}</Badge>}
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">{supported && !enabled ? t("sources.agentExcluded") : origin}</p>
          </div>
        </div>
        {supported && <Checkbox checked={enabled} onChange={(v) => onChange(withAgent(selection, source.agent, v))} label={t("sources.includeAgent", { agent: name })} />}
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 px-5 py-5 md:grid-cols-4">
        <div className="col-span-2 min-w-0">
          <Field label={t("sources.field.root")}>
            <code className="spd-mono block break-all text-[12px] text-fg">{source.root}</code>
          </Field>
        </div>
        <Field label={t("sources.field.origin")}>{origin}</Field>
        <Field label={t("sources.field.format")}>{source.format_hint.includes("zstd") ? t("sources.format.zstd") : t("sources.format.jsonl")}</Field>
        <Field label={t("sources.field.files")}>
          <span className="tabular-nums">{num(source.files, lang)}</span>
        </Field>
        <Field label={t("sources.field.sessions")}>
          <span className="tabular-nums">{num(source.sessions, lang)}</span>
        </Field>
        <Field label={t("sources.field.size")}>
          <span className="tabular-nums">{bytes(source.bytes)}</span>
        </Field>
        <Field label={t("sources.field.lastChange")}>
          <span title={dateTime(source.last_modified, lang)} className="inline-flex items-center gap-1.5">
            <Clock className="size-3.5 text-fg-subtle" aria-hidden />
            {relative(source.last_modified, lang)}
          </span>
        </Field>
        <div className="col-span-2 md:col-span-4">
          <Field label={t("sources.field.readability")}>{readability}</Field>
        </div>
      </dl>

      {source.status === "not_found" && (
        <div className="px-5 pb-5">
          <Notice>{t("sources.notFoundBody")}</Notice>
        </div>
      )}
      {source.status === "unreadable" && (
        <div className="px-5 pb-5">
          <Notice tone="danger">{t("sources.unreadableBody")}</Notice>
        </div>
      )}
      {supported && (
        <div className={cx("border-t border-line", !enabled && "opacity-55")}>
          <h3 className="px-5 pt-4 text-[13px] font-semibold">{t("sources.areas.title")}</h3>
          <div className="px-2 pb-2 pt-1">
            <AreaTable source={source} selection={selection} disabled={!enabled || busy} onToggle={(id, v) => onChange(withArea(selection, id, v))} />
          </div>
        </div>
      )}
    </Card>
  );
}

export default function Sources() {
  const t = useT();
  const lang = useLang();
  const setup = useScanSetup();
  const scanning = useAppStore((s) => s.scan.running);
  const startScan = useAppStore((s) => s.startScan);
  const toast = useAppStore((s) => s.toast);
  const [mode, setMode] = useState<ScanMode>("full");
  const { sources, selection, threads } = setup;

  const totals = useMemo(() => selectionTotals(selection, sources ?? [], mode), [selection, sources, mode]);
  const options = useMemo(() => buildScanOptions(selection, sources ?? [], mode, { threads }), [selection, sources, mode, threads]);
  const deepTickedButSkipped = useMemo(
    () => mode !== "deep" && (sources ?? []).some((s) => s.status === "supported" && agentEnabled(selection, s.agent) && s.areas.some((a) => a.deep_only && areaEnabled(selection, a))),
    [mode, sources, selection],
  );

  const launch = useCallback(() => {
    if (options) void startScan(options);
  }, [options, startScan]);

  const scanCustom = async (pick: () => Promise<string | null>) => {
    const path = await pick();
    if (!path) return;
    toast(t("sources.custom.started", { mode: t(`mode.${mode}`) }), "info");
    await startScan({ mode, customPaths: [path], ...(threads > 0 ? { threads } : {}) });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Radar}
        title={t("sources.title")}
        subtitle={t("sources.subtitle")}
        actions={
          <Button icon={RefreshCw} loading={setup.loading} onClick={() => void setup.reload()}>
            {t("sources.rediscover")}
          </Button>
        }
      />

      <div className="grid gap-3 lg:grid-cols-2">
        <Notice icon={FileSearch}>{t("sources.metadataOnly")}</Notice>
        <Notice tone="success" icon={KeyRound}>
          {t("sources.credentialStores")}
        </Notice>
      </div>

      {setup.error && <Notice tone="danger">{t("sources.discoverFailed", { error: setup.error })}</Notice>}

      {!sources ? (
        setup.loading ? (
          <div className="space-y-4">
            <Skeleton className="h-64" />
            <Skeleton className="h-64" />
          </div>
        ) : null
      ) : sources.length === 0 ? (
        <Card>
          <EmptyState icon={ShieldOff} title={t("sources.status.not_found")} body={t("sources.notFoundBody")} />
        </Card>
      ) : (
        sources.map((s) => <AgentCard key={s.agent} source={s} selection={selection} onChange={setup.setSelection} busy={scanning} />)
      )}

      {sources && sources.length > 0 && <p className="px-1 text-xs text-fg-muted">{t("sources.areas.linksNote")}</p>}

      <Card title={t("sources.scan.title")} subtitle={t("sources.scan.subtitle")}>
        <div className="space-y-4 pt-2">
          <ModePicker value={mode} onChange={setMode} disabled={scanning} />
          {deepTickedButSkipped && <Notice>{t("sources.scan.deepExcluded")}</Notice>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] text-fg-muted" aria-live="polite">
              {scanning
                ? t("sources.scan.running")
                : options
                  ? t("sources.scan.covers", { areas: totals.areas, agents: totals.agents, files: num(totals.files, lang), bytes: bytes(totals.bytes) })
                  : t("sources.scan.nothing")}
            </p>
            <Button variant="primary" icon={Play} disabled={!options || scanning} loading={scanning} onClick={launch}>
              {t("sources.scan.start", { mode: t(`mode.${mode}`) })}
            </Button>
          </div>
        </div>
      </Card>

      <Card title={t("sources.custom.title")} subtitle={t("sources.custom.body")}>
        <div className="flex flex-wrap gap-2 pt-2">
          <Button icon={FolderSearch} disabled={scanning} onClick={() => void scanCustom(openDirDialog)}>
            {t("sources.custom.folder")}
          </Button>
          <Button icon={FileSearch} disabled={scanning} onClick={() => void scanCustom(openFileDialog)}>
            {t("sources.custom.file")}
          </Button>
        </div>
      </Card>

      <Card title={t("sources.planned.title")} subtitle={t("sources.planned.subtitle")}>
        <ul className="grid grid-cols-2 gap-2 pt-2 md:grid-cols-4">
          {PLANNED.map((name) => (
            <li key={name} className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-line px-3 py-2.5 text-[13px] text-fg-muted">
              <span>{name}</span>
              <Badge>{t("sources.planned.badge")}</Badge>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-fg-muted">{t("sources.planned.workaround")}</p>
      </Card>
    </div>
  );
}
