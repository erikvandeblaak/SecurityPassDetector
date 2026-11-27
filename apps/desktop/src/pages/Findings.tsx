// Findings Explorer: virtualized, sortable, filterable view over the masked findings.
// The global store filter is the source of truth (charts elsewhere preset it via goFindings);
// multi-select project / rule and exposure are kept page-locally on top of it.

import { Bookmark, CalendarRange, FilterX, Info, ScanSearch, Search, SearchX, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { Button, EmptyState, Kbd, PageHeader, Segmented, Skeleton } from "../components/ui";
import { useLang, useT } from "../i18n";
import { api, errMsg } from "../lib/api";
import { countBy, useFindings } from "../lib/findings";
import { num, projectName } from "../lib/format";
import { SEVERITIES, STATUSES, type AgentId, type Exposure, type Origin, type RemediationStatus, type Severity } from "../lib/types";
import { useAppStore, type FindingFilter } from "../store/app";
import { MultiSelect, Popover, type Option } from "./findings/FilterPopover";
import { FindingsTable } from "./findings/FindingsTable";
import { categoryLabel } from "./findings/labels";
import { StatusSelect } from "./findings/StatusSelect";
import {
  buildRows,
  chunk,
  cleanFilter,
  facets,
  matchesExtra,
  selectedProjects,
  selectedRules,
  sortRows,
  withProjects,
  withRules,
  type ExplorerExtra,
  type RowMode,
  type SortState,
} from "./findings/model";
import { groupByNote } from "./remediation/lanes";
import { AGENTS, EXPOSURES, MAX_VIEWS, ORIGINS, loadViews, makeView, saveViews, type SavedView } from "./findings/savedViews";

const SEARCH_DEBOUNCE_MS = 160;
const BULK_CHUNK = 5000;

/** Options present in the data (or currently selected), in a fixed order, with counts. */
function present<V extends string>(order: readonly V[], counts: Map<string, number>, selected: readonly V[], label: (v: V) => string): Array<Option<V>> {
  return order.filter((v) => counts.has(v) || selected.includes(v)).map((v) => ({ value: v, label: label(v), count: counts.get(v) ?? 0 }));
}

function SearchBox({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const t = useT();
  const tipId = useId();
  const [text, setText] = useState(value);
  const [external, setExternal] = useState(value);
  if (value !== external) {
    // The filter was changed elsewhere (cleared, saved view, chart preset): follow it.
    setExternal(value);
    setText(value);
  }
  useEffect(() => {
    if (text === value) return;
    const h = window.setTimeout(() => onCommit(text), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(h);
  }, [text, value, onCommit]);

  return (
    <div className="relative flex min-w-[260px] flex-1 items-center">
      <Search className="pointer-events-none absolute left-3 size-4 text-fg-subtle" aria-hidden />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t("findings.search.placeholder")}
        aria-label={t("findings.search.placeholder")}
        aria-describedby={tipId}
        autoComplete="off"
        spellCheck={false}
        className="h-9 w-full rounded-lg border border-line bg-surface-2 pl-9 pr-9 text-sm text-fg outline-none transition-colors placeholder:text-fg-subtle focus:border-accent"
      />
      <span className="group absolute right-1.5 flex">
        <button type="button" aria-label={t("findings.search.about")} className="flex size-6 items-center justify-center rounded-md text-fg-subtle hover:text-fg">
          <Info className="size-3.5" aria-hidden />
        </button>
        <span
          id={tipId}
          role="tooltip"
          className="spd-card pointer-events-none invisible absolute right-0 top-full z-30 mt-2 w-80 px-3 py-2.5 text-xs leading-relaxed text-fg-muted opacity-0 transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100"
        >
          {t("findings.search.tooltip")}
        </span>
      </span>
    </div>
  );
}

interface Chip {
  key: string;
  group: string;
  label: string;
  title?: string;
  remove: () => void;
}

export default function Findings() {
  const t = useT();
  const lang = useLang();
  const { all, filtered, statuses, snapshot } = useFindings();
  const filter = useAppStore((s) => s.filter);
  const setFilter = useAppStore((s) => s.setFilter);
  const openFinding = useAppStore((s) => s.openFinding);
  const refresh = useAppStore((s) => s.refresh);
  const toast = useAppStore((s) => s.toast);
  const startScan = useAppStore((s) => s.startScan);
  const scanning = useAppStore((s) => s.scan.running);
  const loading = useAppStore((s) => s.loading);

  const [extra, setExtra] = useState<ExplorerExtra>({});
  const [mode, setMode] = useState<RowMode>("unique");
  const [sort, setSort] = useState<SortState>({ id: "risk", desc: true });
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [bulkStatus, setBulkStatus] = useState<RemediationStatus>("investigating");
  const [busy, setBusy] = useState(false);
  const [views, setViews] = useState<SavedView[]>(loadViews);
  const [viewName, setViewName] = useState("");

  /* ---------------------------------------------------------------- derivations */

  const counts = useMemo(() => countBy(all, (f) => f.fingerprint), [all]);
  const facet = useMemo(() => facets(all, statuses), [all, statuses]);
  const matching = useMemo(() => (Object.keys(extra).length ? filtered.filter((f) => matchesExtra(f, extra)) : filtered), [filtered, extra]);
  const seen = snapshot?.seen;
  const rows = useMemo(() => sortRows(buildRows(matching, mode, { seen: seen ?? {}, statuses, counts }), sort), [matching, mode, seen, statuses, counts, sort]);

  const selectedFps = useMemo(() => {
    if (selected.size === 0) return [];
    const out = new Set<string>();
    for (const r of rows) if (selected.has(r.fingerprint)) out.add(r.fingerprint);
    return [...out];
  }, [rows, selected]);

  /* ---------------------------------------------------------------- filter updates */

  const patch = useCallback(
    (p: Partial<FindingFilter>) => setFilter(cleanFilter({ ...useAppStore.getState().filter, ...p })),
    [setFilter],
  );
  const commitSearch = useCallback((v: string) => patch({ search: v.trim() ? v : undefined }), [patch]);
  const clearAll = useCallback(() => {
    setFilter({});
    setExtra({});
  }, [setFilter]);

  const pair = useMemo(() => ({ filter, extra }), [filter, extra]);
  const projects = selectedProjects(pair);
  const rules = selectedRules(pair);
  const setProjects = (values: string[]) => {
    const next = withProjects(pair, values);
    setFilter(next.filter);
    setExtra(next.extra);
  };
  const setRules = (values: string[]) => {
    const next = withRules(pair, values);
    setFilter(next.filter);
    setExtra(next.extra);
  };
  const setExposure = (values: Exposure[]) => setExtra((e) => cleanFilter({ ...e, exposure: values }));

  /* ---------------------------------------------------------------- filter options */

  const options = (() => {
    const byCount = (a: { count?: number }, b: { count?: number }) => (b.count ?? 0) - (a.count ?? 0);
    const categories = new Set([...facet.category.keys(), ...(filter.category ?? [])]);
    const projectKeys = new Set([...facet.project.keys(), ...projects]);
    const ruleKeys = new Set([...facet.rule.keys(), ...rules]);
    return {
      severity: SEVERITIES.map<Option<Severity>>((s) => ({ value: s, label: t(`severity.${s}`), count: facet.severity.get(s) ?? 0 })),
      agent: present<AgentId>(AGENTS, facet.agent, filter.agent ?? [], (a) => t(`agent.${a}`)),
      category: [...categories].map<Option<string>>((c) => ({ value: c, label: categoryLabel(lang, c), count: facet.category.get(c) ?? 0 })).sort(byCount),
      origin: present<Origin>(ORIGINS, facet.origin, filter.origin ?? [], (o) => t(`origin.${o}`)),
      exposure: present<Exposure>(EXPOSURES, facet.exposure, extra.exposure ?? [], (e) => t(`exposure.${e}`)),
      status: STATUSES.map<Option<RemediationStatus>>((s) => ({ value: s, label: t(`status.${s}`), count: facet.status.get(s) ?? 0 })),
      project: [...projectKeys].map<Option<string>>((p) => ({ value: p, label: projectName(p), title: p, count: facet.project.get(p) ?? 0 })).sort(byCount),
      rule: [...ruleKeys].map<Option<string>>((r) => ({ value: r, label: facet.rule.get(r)?.name ?? r, title: r, count: facet.rule.get(r)?.count ?? 0 })).sort(byCount),
    };
  })();

  /* ---------------------------------------------------------------- active filter chips */

  const chips: Chip[] = [];
  const without = <V,>(list: V[] | undefined, v: V) => (list ?? []).filter((x) => x !== v);
  if (filter.search) chips.push({ key: "search", group: t("findings.chips.search"), label: filter.search, remove: () => patch({ search: undefined }) });
  for (const s of filter.severity ?? []) chips.push({ key: `sev:${s}`, group: t("findings.filters.severity"), label: t(`severity.${s}`), remove: () => patch({ severity: without(filter.severity, s) }) });
  for (const a of filter.agent ?? []) chips.push({ key: `agent:${a}`, group: t("findings.filters.agent"), label: t(`agent.${a}`), remove: () => patch({ agent: without(filter.agent, a) }) });
  for (const c of filter.category ?? []) chips.push({ key: `cat:${c}`, group: t("findings.filters.category"), label: categoryLabel(lang, c), remove: () => patch({ category: without(filter.category, c) }) });
  for (const o of filter.origin ?? []) chips.push({ key: `origin:${o}`, group: t("findings.filters.origin"), label: t(`origin.${o}`), remove: () => patch({ origin: without(filter.origin, o) }) });
  for (const e of extra.exposure ?? []) chips.push({ key: `exp:${e}`, group: t("findings.filters.exposure"), label: t(`exposure.${e}`), remove: () => setExposure(without(extra.exposure, e)) });
  for (const s of filter.status ?? []) chips.push({ key: `status:${s}`, group: t("findings.filters.status"), label: t(`status.${s}`), remove: () => patch({ status: without(filter.status, s) }) });
  for (const p of projects) chips.push({ key: `project:${p}`, group: t("findings.filters.project"), label: projectName(p), title: p, remove: () => setProjects(without(projects, p)) });
  for (const r of rules) chips.push({ key: `rule:${r}`, group: t("findings.filters.rule"), label: facet.rule.get(r)?.name ?? r, title: r, remove: () => setRules(without(rules, r)) });
  if (filter.from) chips.push({ key: "from", group: t("findings.filters.from"), label: filter.from, remove: () => patch({ from: undefined }) });
  if (filter.to) chips.push({ key: "to", group: t("findings.filters.to"), label: filter.to, remove: () => patch({ to: undefined }) });
  if (filter.session) chips.push({ key: "session", group: t("findings.chips.session"), label: filter.session, remove: () => patch({ session: undefined }) });
  if (filter.fingerprint) chips.push({ key: "fp", group: t("findings.chips.fingerprint"), label: `${filter.fingerprint.slice(0, 12)}…`, title: filter.fingerprint, remove: () => patch({ fingerprint: undefined }) });
  if (filter.privacy !== undefined) chips.push({ key: "privacy", group: t("findings.chips.kind"), label: t(filter.privacy ? "findings.chips.privacyOnly" : "findings.chips.secretsOnly"), remove: () => patch({ privacy: undefined }) });

  /* ---------------------------------------------------------------- selection + bulk */

  const toggle = useCallback((fp: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(fp)) next.add(fp);
      return next;
    });
  }, []);
  const toggleAll = useCallback(
    (select: boolean) => {
      setSelected((prev) => {
        const next = new Set(prev);
        for (const r of rows) {
          if (select) next.add(r.fingerprint);
          else next.delete(r.fingerprint);
        }
        return next;
      });
    },
    [rows],
  );
  const open = useCallback((id: string) => openFinding(id), [openFinding]);

  const applyBulk = async () => {
    if (selectedFps.length === 0 || busy) return;
    setBusy(true);
    try {
      let updated = 0;
      // Status and note are stored together: resend each secret's existing note so it is kept.
      const notes = new Map((snapshot?.statuses ?? []).map((s) => [s.fingerprint, s.note]));
      for (const [note, fps] of groupByNote(selectedFps, notes)) {
        for (const part of chunk(fps, BULK_CHUNK)) updated += await api.setStatus(part, bulkStatus, note);
      }
      await refresh();
      setSelected(new Set());
      toast(t("findings.bulk.done", { n: updated, status: t(`status.${bulkStatus}`) }), "success");
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(false);
    }
  };

  /* ---------------------------------------------------------------- saved views */

  const persistViews = (next: SavedView[]) => {
    setViews(next);
    saveViews(next);
  };
  const saveView = () => {
    const name = viewName.trim();
    if (!name) return;
    const view = makeView(name, mode, filter, extra);
    persistViews([view, ...views.filter((v) => v.name !== view.name)].slice(0, MAX_VIEWS));
    setViewName("");
    toast(t("findings.views.saved", { name: view.name }), "success");
  };
  const applyView = (v: SavedView) => {
    setFilter(v.filter);
    setExtra(v.extra);
    setMode(v.mode);
  };

  /* ---------------------------------------------------------------- render */

  const hasScan = Boolean(snapshot?.last_run) || all.length > 0;
  const uniqueTotal = snapshot?.summary.unique_fingerprints ?? counts.size;

  const viewsMenu = (
    <Popover label={t("findings.views.button")} icon={Bookmark} count={views.length} align="right" width={320}>
      {(close) => (
        <div className="p-1.5">
          <div className="mb-2 text-xs text-fg-muted">{t("findings.views.hint")}</div>
          {views.length === 0 ? (
            <div className="rounded-md border border-dashed border-line px-3 py-4 text-center text-xs text-fg-muted">{t("findings.views.empty")}</div>
          ) : (
            <ul className="max-h-56 overflow-y-auto" aria-label={t("findings.views.button")}>
              {views.map((v) => (
                <li key={v.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      applyView(v);
                      close();
                    }}
                    className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-[13px] hover:bg-surface-2"
                  >
                    <span className="truncate">{v.name}</span>
                    <span className="ml-auto shrink-0 text-[11px] text-fg-subtle">{t(v.mode === "unique" ? "findings.mode.unique" : "findings.mode.all")}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={t("findings.views.delete", { name: v.name })}
                    title={t("findings.views.delete", { name: v.name })}
                    onClick={() => persistViews(views.filter((x) => x.id !== v.id))}
                    className="flex size-7 shrink-0 items-center justify-center rounded-md text-fg-subtle hover:bg-surface-2 hover:text-critical"
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="mt-2 flex items-center gap-1.5 border-t border-line pt-2"
            onSubmit={(e) => {
              e.preventDefault();
              saveView();
            }}
          >
            <input
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              maxLength={60}
              placeholder={t("findings.views.namePlaceholder")}
              aria-label={t("findings.views.namePlaceholder")}
              className="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface-2 px-2.5 text-xs text-fg outline-none placeholder:text-fg-subtle focus:border-accent"
            />
            <Button size="sm" variant="subtle" type="submit" disabled={!viewName.trim()}>
              {t("findings.views.save")}
            </Button>
          </form>
        </div>
      )}
    </Popover>
  );

  if (!snapshot) {
    return (
      <>
        <PageHeader title={t("findings.title")} subtitle={t("findings.subtitle")} icon={ScanSearch} />
        <Skeleton className="h-24" />
        <Skeleton className="mt-4 h-96" />
      </>
    );
  }

  return (
    <>
      <PageHeader title={t("findings.title")} subtitle={t("findings.subtitle")} icon={ScanSearch} actions={viewsMenu} />

      <section className="spd-card relative z-20 p-3" aria-label={t("findings.filters.label")}>
        <div className="flex flex-wrap items-center gap-2.5">
          <SearchBox value={filter.search ?? ""} onCommit={commitSearch} />
          <Segmented<RowMode>
            label={t("findings.mode.label")}
            value={mode}
            onChange={setMode}
            options={[
              { value: "unique", label: t("findings.mode.unique") },
              { value: "all", label: t("findings.mode.all") },
            ]}
          />
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <MultiSelect label={t("findings.filters.severity")} options={options.severity} selected={filter.severity ?? []} onChange={(v) => patch({ severity: v })} />
          <MultiSelect label={t("findings.filters.agent")} options={options.agent} selected={filter.agent ?? []} onChange={(v) => patch({ agent: v })} />
          <MultiSelect label={t("findings.filters.category")} options={options.category} selected={filter.category ?? []} onChange={(v) => patch({ category: v })} />
          <MultiSelect label={t("findings.filters.origin")} options={options.origin} selected={filter.origin ?? []} onChange={(v) => patch({ origin: v })} />
          <MultiSelect label={t("findings.filters.exposure")} options={options.exposure} selected={extra.exposure ?? []} onChange={setExposure} />
          <MultiSelect label={t("findings.filters.status")} options={options.status} selected={filter.status ?? []} onChange={(v) => patch({ status: v })} />
          <MultiSelect label={t("findings.filters.project")} options={options.project} selected={projects} onChange={setProjects} width={300} />
          <MultiSelect label={t("findings.filters.rule")} options={options.rule} selected={rules} onChange={setRules} width={300} />
          <Popover label={t("findings.filters.date")} icon={CalendarRange} count={(filter.from ? 1 : 0) + (filter.to ? 1 : 0)} width={248}>
            <div className="space-y-2 p-1.5">
              <label className="flex flex-col gap-1 text-xs text-fg-muted">
                {t("findings.filters.from")}
                <input
                  type="date"
                  value={filter.from ?? ""}
                  max={filter.to}
                  onChange={(e) => patch({ from: e.target.value || undefined })}
                  className="h-8 rounded-md border border-line bg-surface-2 px-2 text-sm text-fg outline-none focus:border-accent"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-fg-muted">
                {t("findings.filters.to")}
                <input
                  type="date"
                  value={filter.to ?? ""}
                  min={filter.from}
                  onChange={(e) => patch({ to: e.target.value || undefined })}
                  className="h-8 rounded-md border border-line bg-surface-2 px-2 text-sm text-fg outline-none focus:border-accent"
                />
              </label>
              <p className="text-[11px] leading-snug text-fg-subtle">{t("findings.filters.dateHint")}</p>
            </div>
          </Popover>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-line pt-2.5" aria-live="polite">
          <span className="mr-1 text-xs text-fg-muted">
            <span className="font-semibold text-fg tabular-nums">{num(rows.length, lang)}</span>{" "}
            {mode === "unique"
              ? t("findings.count.unique", { total: num(uniqueTotal, lang) })
              : t("findings.count.all", { total: num(all.length, lang) })}
          </span>
          {chips.length > 0 && <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">{t("findings.chips.label")}</span>}
          {chips.map((c) => (
            <span key={c.key} className="inline-flex h-6 max-w-[280px] items-center gap-1 rounded-md border border-line bg-surface-2 pl-2 text-[11px]" title={c.title}>
              <span className="shrink-0 text-fg-subtle">{c.group}:</span>
              <span className="truncate font-medium text-fg">{c.label}</span>
              <button
                type="button"
                onClick={c.remove}
                aria-label={t("findings.chips.remove", { filter: `${c.group}: ${c.label}` })}
                className="flex size-6 shrink-0 items-center justify-center rounded-md text-fg-subtle hover:text-fg"
              >
                <X className="size-3" aria-hidden />
              </button>
            </span>
          ))}
          {chips.length > 0 && (
            <Button size="sm" variant="ghost" icon={FilterX} onClick={clearAll}>
              {t("actions.clearFilters")}
            </Button>
          )}
        </div>
      </section>

      {selectedFps.length > 0 && (
        <section className="spd-card mt-3 flex flex-wrap items-center gap-3 border-accent/40 px-4 py-2.5" aria-label={t("findings.bulk.label")}>
          <span className="text-sm font-medium">{t("findings.bulk.selected", { n: num(selectedFps.length, lang) })}</span>
          <span className="text-xs text-fg-muted" aria-hidden>
            {t("findings.bulk.setTo")}
          </span>
          <StatusSelect label={t("findings.bulk.setTo")} value={bulkStatus} onChange={setBulkStatus} className="w-48" />
          <Button variant="primary" size="md" loading={busy} disabled={busy} onClick={() => void applyBulk()}>
            {t("findings.bulk.apply")}
          </Button>
          <Button variant="ghost" size="md" onClick={() => setSelected(new Set())}>
            {t("findings.bulk.clear")}
          </Button>
          <span className="ml-auto max-w-md text-xs text-fg-subtle">{t("findings.bulk.note")}</span>
        </section>
      )}

      <section className="spd-card mt-3 overflow-hidden" aria-busy={loading}>
        {!hasScan ? (
          <EmptyState
            icon={ScanSearch}
            title={t("findings.empty.noScanTitle")}
            body={t("findings.empty.noScanBody")}
            action={
              <Button variant="primary" icon={ScanSearch} disabled={scanning} onClick={() => void startScan({ mode: "quick" })}>
                {t("actions.quickScan")}
              </Button>
            }
          />
        ) : all.length === 0 ? (
          <EmptyState title={t("findings.empty.cleanTitle")} body={t("findings.empty.cleanBody")} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title={t("findings.empty.noMatchTitle")}
            body={t("findings.empty.noMatchBody")}
            action={
              <Button icon={FilterX} onClick={clearAll}>
                {t("actions.clearFilters")}
              </Button>
            }
          />
        ) : (
          <FindingsTable rows={rows} sort={sort} onSort={setSort} selected={selected} onToggle={toggle} onToggleAll={toggleAll} onOpen={open} height="max(360px, calc(100vh - 372px))" />
        )}
      </section>

      <footer className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-fg-subtle">
        <span className="inline-flex items-center gap-1.5">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          {t("findings.keys.move")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>Enter</Kbd>
          {t("findings.keys.open")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Kbd>Space</Kbd>
          {t("findings.keys.select")}
        </span>
        <span className="ml-auto">{t("misc.masked")}</span>
      </footer>
    </>
  );
}
