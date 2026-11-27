// Privacy Center: possible personal, financial and infrastructure data in AI session history.
// Guidance texts are predefined and local; nothing is looked up online.

import { BookOpenCheck, ChevronRight, CreditCard, Scale, Server, ShieldQuestion, UserRound, UserRoundSearch, type LucideIcon } from "lucide-react";
import { useMemo } from "react";
import { Badge, Button, Card, EmptyState, Masked, Notice, PageHeader, SeverityBadge, Stat } from "../components/ui";
import type { TKey } from "../i18n";
import { useAppStore } from "../store/app";
import { clean } from "./overview/chartkit";
import { LoadError, NoScan, PageSkeleton, useSnapshotState, useTexts } from "./overview/shared";
import { groupByRule, isPrivacyFinding, kindCounts, kindFilter, PRIVACY_KINDS, ruleFilter, type PrivacyKind, type RuleGroup } from "./privacy/data";

const KIND_ICON: Record<PrivacyKind, LucideIcon> = { personal: UserRound, financial: CreditCard, infrastructure: Server, other: ShieldQuestion };
const GUIDANCE: Array<{ title: TKey; body: TKey }> = [
  { title: "privacy.guidance.minimise.title", body: "privacy.guidance.minimise.body" },
  { title: "privacy.guidance.assess.title", body: "privacy.guidance.assess.body" },
  { title: "privacy.guidance.special.title", body: "privacy.guidance.special.body" },
  { title: "privacy.guidance.retention.title", body: "privacy.guidance.retention.body" },
  { title: "privacy.guidance.breach.title", body: "privacy.guidance.breach.body" },
  { title: "privacy.guidance.processor.title", body: "privacy.guidance.processor.body" },
];

function PrivacyScanButton({ variant = "primary" }: { variant?: "primary" | "secondary" }) {
  const { t } = useTexts();
  const startScan = useAppStore((s) => s.startScan);
  const running = useAppStore((s) => s.scan.running);
  return (
    <Button variant={variant} icon={UserRoundSearch} loading={running} disabled={running} onClick={() => void startScan({ mode: "privacy" })}>
      {t("privacy.scan")}
    </Button>
  );
}

function RuleRow({ group, max }: { group: RuleGroup; max: number }) {
  const { t, n, label } = useTexts();
  const goFindings = useAppStore((s) => s.goFindings);
  return (
    <li>
      <button type="button" onClick={() => goFindings(ruleFilter(group))} className="group flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-surface-2">
        <SeverityBadge severity={group.level} compact />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate text-[13px] font-medium">{clean(group.ruleName)}</span>
            <Badge>{label("category", group.category)}</Badge>
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-1.5">
            {group.samples.map((s) => (
              <Masked key={s} value={clean(s)} className="max-w-[220px] truncate" />
            ))}
            {group.unique > group.samples.length && <span className="text-xs text-fg-subtle">{t("privacy.list.more", { n: n(group.unique - group.samples.length) })}</span>}
          </span>
          <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-surface-3" aria-hidden>
            <span className="block h-full rounded-full bg-sky" style={{ width: `${Math.max(3, (group.count / Math.max(1, max)) * 100)}%` }} />
          </span>
          <span className="mt-1 block text-xs text-fg-muted">{t("privacy.list.meta", { unique: n(group.unique), sessions: n(group.sessions), projects: n(group.projects) })}</span>
        </span>
        <span className="text-right">
          <span className="block text-lg font-semibold leading-none tabular-nums">{n(group.count)}</span>
          <span className="text-[11px] text-fg-subtle">{t("privacy.list.findings")}</span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-fg-subtle transition-transform group-hover:translate-x-0.5" aria-hidden />
      </button>
    </li>
  );
}

function GuidanceCard() {
  const { t } = useTexts();
  return (
    <Card title={t("privacy.guidance.title")} subtitle={t("privacy.guidance.subtitle")}>
      <ol className="space-y-3.5">
        {GUIDANCE.map((g, i) => (
          <li key={g.title} className="flex gap-3">
            <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-line bg-surface-2 text-[11px] font-semibold tabular-nums text-fg-muted" aria-hidden>
              {i + 1}
            </span>
            <div>
              <div className="text-[13px] font-semibold">{t(g.title)}</div>
              <p className="mt-0.5 text-[13px] leading-relaxed text-fg-muted">{t(g.body)}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-4 flex items-start gap-2 border-t border-line pt-3 text-xs text-fg-subtle">
        <Scale className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {t("privacy.guidance.disclaimer")}
      </div>
    </Card>
  );
}

export default function Privacy() {
  const { t, n } = useTexts();
  const { snapshot, state, loadError } = useSnapshotState();
  const goFindings = useAppStore((s) => s.goFindings);
  const d = useMemo(() => {
    const findings = (snapshot?.findings ?? []).filter(isPrivacyFinding);
    return { findings, kinds: kindCounts(findings), rules: groupByRule(findings), unique: new Set(findings.map((f) => f.fingerprint)).size };
  }, [snapshot]);

  if (state === "loading") {
    return (
      <>
        <PageHeader icon={UserRoundSearch} title={t("privacy.title")} subtitle={t("privacy.subtitle")} />
        <PageSkeleton label={t("misc.loading")} />
      </>
    );
  }
  if (state === "error" || !snapshot) {
    return (
      <>
        <PageHeader icon={UserRoundSearch} title={t("privacy.title")} subtitle={t("privacy.subtitle")} />
        <LoadError message={loadError ?? t("misc.backendUnavailable")} />
      </>
    );
  }

  const noScan = !snapshot.last_run && snapshot.findings.length === 0;
  const max = d.rules[0]?.count ?? 0;
  const kinds = PRIVACY_KINDS.filter((k) => k !== "other" || d.kinds.other.findings > 0);
  return (
    <>
      <PageHeader icon={UserRoundSearch} title={t("privacy.title")} subtitle={t("privacy.subtitle")} actions={noScan ? undefined : <PrivacyScanButton />} />
      <div className="space-y-4">
        <Notice tone="warn">
          <strong className="font-semibold">{t("privacy.caveat.title")}</strong> {t("privacy.caveat.body")}
        </Notice>

        {noScan ? (
          <NoScan icon={UserRoundSearch} mode="privacy" title={t("privacy.noScan.title")} body={t("privacy.noScan.body")} actionLabel={t("privacy.scan")} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Stat
                label={t("privacy.stat.total")}
                value={n(d.findings.length)}
                hint={t("privacy.stat.unique", { n: n(d.unique) })}
                icon={UserRoundSearch}
                onClick={d.findings.length > 0 ? () => goFindings({ privacy: true }) : undefined}
              />
              {kinds
                .filter((k) => k !== "other")
                .map((k) => (
                  <Stat
                    key={k}
                    label={t(`privacy.kind.${k}`)}
                    value={n(d.kinds[k].findings)}
                    hint={t("privacy.stat.unique", { n: n(d.kinds[k].unique) })}
                    icon={KIND_ICON[k]}
                    onClick={d.kinds[k].findings > 0 ? () => goFindings(kindFilter(k, d.kinds[k])) : undefined}
                  />
                ))}
            </div>
            {d.kinds.other.findings > 0 && (
              <button type="button" onClick={() => goFindings(kindFilter("other", d.kinds.other))} className="text-xs text-fg-muted underline-offset-2 hover:text-fg hover:underline">
                {t("privacy.stat.other", { n: n(d.kinds.other.findings) })}
              </button>
            )}
          </>
        )}

        <div className="grid items-start gap-4 xl:grid-cols-12">
          {!noScan && (
            <div className="xl:col-span-7">
              <Card title={t("privacy.list.title")} subtitle={t("privacy.list.subtitle")} padded={false}>
                {d.rules.length === 0 ? (
                  <EmptyState title={t("privacy.empty.title")} body={t("privacy.empty.body")} action={<PrivacyScanButton variant="secondary" />} />
                ) : (
                  <ul className="mt-2 divide-y divide-line pb-2">
                    {d.rules.map((g) => (
                      <RuleRow key={g.ruleId} group={g} max={max} />
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          )}
          <div className={noScan ? "xl:col-span-12" : "space-y-4 xl:col-span-5"}>
            <GuidanceCard />
            <Card title={t("privacy.method.title")}>
              <ul className="space-y-2 text-[13px] text-fg-muted">
                {(["privacy.method.patterns", "privacy.method.checksum", "privacy.method.masked", "privacy.method.local"] as const).map((k) => (
                  <li key={k} className="flex gap-2">
                    <BookOpenCheck className="mt-0.5 size-3.5 shrink-0 text-accent" aria-hidden />
                    {t(k)}
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}
