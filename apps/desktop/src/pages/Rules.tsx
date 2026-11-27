// Rules: the catalog (grouped by category, with a detail panel), the custom rule editor and the
// exception list. Rule text (names, descriptions, patterns) is rendered as plain text only.

import { BookOpen, Search, SearchX } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, Button, Card, cx, EmptyState, Notice, PageHeader, Segmented, Select, SeverityBadge, Skeleton } from "../components/ui";
import { useT, type T } from "../i18n";
import { api, errMsg } from "../lib/api";
import { SEVERITIES, type RuleInfo, type RulesDto, type Severity } from "../lib/types";
import { useAppStore } from "../store/app";
import { CustomEditor } from "./rules/CustomEditor";
import { Exceptions } from "./rules/Exceptions";
import { filterRules, groupByCategory, isCustomRule, type RuleFlag } from "./rules/helpers";
import { categoryLabel } from "./sources/parts";

type Tab = "catalog" | "custom" | "exceptions";
const TABS: readonly Tab[] = ["catalog", "custom", "exceptions"];
const FLAGS: readonly RuleFlag[] = ["all", "privacy", "deep", "custom"];
const FLAG_KEY = { all: "rules.filter.flagAll", privacy: "rules.filter.flagPrivacy", deep: "rules.filter.flagDeep", custom: "rules.filter.flagCustom" } as const;

function validatorLabel(t: T, v: string): string {
  return !v || v === "none" ? t("rules.validator.none") : v;
}

function originLabel(t: T, origin: string): string {
  return origin.startsWith("builtin:") ? t("rules.detail.builtin", { file: origin.slice("builtin:".length) }) : origin;
}

function Flags({ rule }: { rule: RuleInfo }) {
  const t = useT();
  return (
    <>
      {rule.privacy && <Badge tone="sky">{t("rules.flag.privacy")}</Badge>}
      {rule.deep_only && <Badge tone="warn">{t("rules.flag.deep")}</Badge>}
      {isCustomRule(rule) && <Badge tone="accent">{t("rules.flag.custom")}</Badge>}
    </>
  );
}

const COLS = "grid grid-cols-[minmax(0,1fr)_112px_56px] items-center gap-3 lg:grid-cols-[minmax(0,1.5fr)_112px_56px_minmax(0,1fr)_84px_minmax(0,0.8fr)]";

function RuleRow({ rule, active, onSelect }: { rule: RuleInfo; active: boolean; onSelect: () => void }) {
  const t = useT();
  const shown = rule.keywords.slice(0, 3);
  return (
    <li>
      <button
        type="button"
        aria-pressed={active}
        onClick={onSelect}
        className={cx(COLS, "w-full border-l-2 px-4 py-2.5 text-left text-[13px] transition-colors", active ? "border-accent bg-accent-soft" : "border-transparent hover:bg-surface-2")}
      >
        <span className="min-w-0">
          <span className="block truncate font-medium text-fg">{rule.name}</span>
          <span className="spd-mono block truncate text-[11px] text-fg-subtle">{rule.id}</span>
        </span>
        <span>
          <SeverityBadge severity={rule.severity} />
        </span>
        <span className="tabular-nums text-fg-muted">
          <span className="sr-only">{t("rules.list.confidence")}: </span>
          {rule.confidence}
        </span>
        <span className="hidden min-w-0 flex-wrap gap-1 lg:flex">
          {shown.map((k) => (
            <code key={k} className="spd-mono max-w-full truncate rounded bg-surface-2 px-1.5 py-0.5 text-[11px] text-fg-muted">
              {k}
            </code>
          ))}
          {rule.keywords.length > shown.length && <span className="text-[11px] text-fg-subtle">{t("rules.list.moreKeywords", { n: rule.keywords.length - shown.length })}</span>}
        </span>
        <span className="spd-mono hidden truncate text-[12px] text-fg-muted lg:block">{validatorLabel(t, rule.validator)}</span>
        <span className="hidden flex-wrap gap-1 lg:flex">
          <Flags rule={rule} />
        </span>
      </button>
    </li>
  );
}

function Term({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] font-medium uppercase tracking-[0.06em] text-fg-subtle">{label}</dt>
      <dd className="mt-1 text-[13px] text-fg">{children}</dd>
      {hint && <dd className="mt-1 text-xs leading-relaxed text-fg-muted">{hint}</dd>}
    </div>
  );
}

function RuleDetail({ rule }: { rule: RuleInfo | null }) {
  const t = useT();
  const goFindings = useAppStore((s) => s.goFindings);
  if (!rule) {
    return (
      <Card title={t("rules.detail.title")}>
        <p className="py-6 text-center text-[13px] text-fg-muted">{t("rules.detail.empty")}</p>
      </Card>
    );
  }
  return (
    <Card padded={false}>
      <div className="border-b border-line px-5 py-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <SeverityBadge severity={rule.severity} />
          <Badge>{categoryLabel(t, rule.category)}</Badge>
          <Flags rule={rule} />
        </div>
        <h2 className="mt-2.5 text-[17px] font-semibold tracking-tight">{rule.name}</h2>
        {rule.description && <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed text-fg-muted">{rule.description}</p>}
      </div>
      <dl className="space-y-4 px-5 py-4">
        <Term label={t("rules.detail.id")}>
          <code className="spd-mono text-[12px]">{rule.id}</code>
        </Term>
        <Term label={t("rules.detail.regex")} hint={t("rules.detail.regexHint")}>
          <pre className="spd-mono max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-line bg-surface-2 p-3 text-[12px] leading-relaxed text-sky" tabIndex={0}>
            {rule.regex}
          </pre>
        </Term>
        <Term label={t("rules.detail.keywords")} hint={rule.keywords.length > 0 ? t("rules.detail.keywordsHint") : undefined}>
          {rule.keywords.length > 0 ? (
            <span className="flex flex-wrap gap-1">
              {rule.keywords.map((k) => (
                <code key={k} className="spd-mono rounded bg-surface-2 px-1.5 py-0.5 text-[11px] text-fg-muted">
                  {k}
                </code>
              ))}
            </span>
          ) : (
            <span className="text-fg-muted">{t("rules.detail.noKeywords")}</span>
          )}
        </Term>
        <div className="grid grid-cols-2 gap-4">
          <Term label={t("rules.detail.confidence")} hint={t("rules.detail.confidenceHint")}>
            <span className="tabular-nums">{rule.confidence} / 100</span>
          </Term>
          <Term label={t("rules.detail.validator")} hint={t("rules.detail.validatorHint")}>
            <span className="spd-mono text-[12px]">{validatorLabel(t, rule.validator)}</span>
          </Term>
        </div>
        {rule.remediation && (
          <Term label={t("rules.detail.remediation")}>
            <code className="spd-mono text-[12px]">{rule.remediation}</code>
          </Term>
        )}
        <Term label={t("rules.detail.origin")}>
          <code className="spd-mono break-all text-[12px] text-fg-muted">{originLabel(t, rule.origin)}</code>
        </Term>
        {rule.privacy && <Notice>{t("rules.detail.privacyNote")}</Notice>}
        {rule.deep_only && <Notice tone="warn">{t("rules.detail.deepNote")}</Notice>}
      </dl>
      <div className="border-t border-line px-5 py-3">
        <Button variant="subtle" icon={Search} onClick={() => goFindings({ ruleId: rule.id })}>
          {t("rules.detail.showFindings")}
        </Button>
      </div>
    </Card>
  );
}

function Catalog({ rules }: { rules: RuleInfo[] }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [severity, setSeverity] = useState<Severity | "all">("all");
  const [flag, setFlag] = useState<RuleFlag>("all");
  const [selected, setSelected] = useState<string | null>(null);

  const filtered = useMemo(() => filterRules(rules, { query, severity, flag }), [rules, query, severity, flag]);
  const groups = useMemo(() => groupByCategory(filtered), [filtered]);
  const current = useMemo(() => rules.find((r) => r.id === selected) ?? null, [rules, selected]);
  const header = "text-[11px] font-medium uppercase tracking-[0.06em] text-fg-subtle";

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="space-y-4">
        <Card>
          <div className="flex flex-wrap items-end gap-3 pt-2">
            <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs text-fg-muted">
              {t("rules.filter.search")}
              <span className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-fg-subtle" aria-hidden />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("rules.filter.searchPlaceholder")}
                  className="h-9 w-full rounded-lg border border-line bg-surface-2 pl-9 pr-3 text-sm text-fg outline-none transition-colors placeholder:text-fg-subtle focus:border-accent"
                />
              </span>
            </label>
            <Select
              label={t("rules.filter.severity")}
              value={severity}
              onChange={setSeverity}
              className="w-44"
              options={[{ value: "all" as const, label: t("misc.all") }, ...SEVERITIES.map((s) => ({ value: s, label: t(`severity.${s}`) }))]}
            />
            <Select label={t("rules.filter.flag")} value={flag} onChange={setFlag} className="w-48" options={FLAGS.map((f) => ({ value: f, label: t(FLAG_KEY[f]) }))} />
            <p className="ml-auto pb-2 text-xs tabular-nums text-fg-muted" aria-live="polite">
              {t("rules.filter.showing", { shown: filtered.length, total: rules.length })}
            </p>
          </div>
        </Card>

        {groups.length === 0 ? (
          <Card>
            <EmptyState icon={SearchX} title={t("rules.list.empty")} body={t("rules.list.emptyBody")} />
          </Card>
        ) : (
          groups.map((g) => (
            <Card key={g.category} padded={false}>
              <div className="flex items-center justify-between gap-3 px-5 pt-4">
                <h2 className="text-[13px] font-semibold tracking-tight">{categoryLabel(t, g.category)}</h2>
                <span className="text-xs tabular-nums text-fg-muted">{g.rules.length}</span>
              </div>
              <div className={cx(COLS, "mt-3 border-y border-line px-4 py-2")} aria-hidden>
                <span className={header}>{t("rules.list.rule")}</span>
                <span className={header}>{t("rules.list.severity")}</span>
                <span className={header} title={t("rules.list.confidence")}>
                  %
                </span>
                <span className={cx(header, "hidden lg:block")}>{t("rules.list.keywords")}</span>
                <span className={cx(header, "hidden lg:block")}>{t("rules.list.validator")}</span>
                <span className={cx(header, "hidden lg:block")}>{t("rules.list.flags")}</span>
              </div>
              <ul aria-label={t("rules.list.caption", { category: categoryLabel(t, g.category) })} className="divide-y divide-line/60 pb-1">
                {g.rules.map((r) => (
                  <RuleRow key={r.id} rule={r} active={r.id === selected} onSelect={() => setSelected(r.id)} />
                ))}
              </ul>
            </Card>
          ))
        )}
      </div>
      <aside className="xl:sticky xl:top-0" aria-label={t("rules.detail.title")}>
        <RuleDetail rule={current} />
      </aside>
    </div>
  );
}

export default function Rules() {
  const t = useT();
  const [tab, setTab] = useState<Tab>("catalog");
  const [data, setData] = useState<RulesDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api.listRules());
      setError(null);
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-5">
      <PageHeader
        icon={BookOpen}
        title={t("rules.title")}
        subtitle={data ? t("rules.subtitle", { n: data.rules.length, version: data.version }) : undefined}
        actions={<Segmented label={t("rules.tabs.label")} value={tab} onChange={setTab} options={TABS.map((x) => ({ value: x, label: t(`rules.tabs.${x}`) }))} />}
      />
      {error && <Notice tone="danger">{t("rules.loadFailed", { error })}</Notice>}
      {data?.error && <Notice tone="warn">{t("rules.ruleSetError", { error: data.error })}</Notice>}

      {tab === "exceptions" && <Exceptions />}
      {tab !== "exceptions" && !data && !error && (
        <div className="space-y-4">
          <Skeleton className="h-20" />
          <Skeleton className="h-80" />
        </div>
      )}
      {data && tab === "catalog" && <Catalog rules={data.rules} />}
      {data && (
        // Kept mounted so unsaved edits survive switching tabs.
        <div hidden={tab !== "custom"}>
          <CustomEditor savedText={data.customText} customPath={data.customPath} onSaved={() => void load()} />
        </div>
      )}
    </div>
  );
}
