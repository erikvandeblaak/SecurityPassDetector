// Building blocks shared by the AI Sources page and the onboarding wizard: scan-mode picker and
// the per-agent area table with explicit include checkboxes.

import { Layers, Microscope, UserRoundSearch, Zap, type LucideIcon } from "lucide-react";
import { useId } from "react";
import { Badge, cx } from "../../components/ui";
import { useLang, useT, type T, type TKey } from "../../i18n";
import { bytes, num, relative } from "../../lib/format";
import type { AreaSummary, ScanMode, SourceSummary } from "../../lib/types";
import { areaEnabled, areaKind, type AreaKind, type ScanSelection } from "./selection";

export const MODES: readonly ScanMode[] = ["quick", "full", "deep", "privacy"];

export const MODE_ICON: Record<ScanMode, LucideIcon> = {
  quick: Zap,
  full: Layers,
  deep: Microscope,
  privacy: UserRoundSearch,
};

/** Translated label + description of an area; falls back to the backend's English text. */
export function areaText(t: T, a: Pick<AreaSummary, "id" | "label" | "description">): { label: string; description: string } {
  const base = `sources.area.${a.id.replace(/\./g, "_")}`;
  const label = t(`${base}.label` as TKey);
  const description = t(`${base}.description` as TKey);
  return {
    label: label === `${base}.label` ? a.label : label,
    description: description === `${base}.description` ? a.description : description,
  };
}

/** Translated category name; unknown (custom) categories are shown as-is. */
export function categoryLabel(t: T, category: string): string {
  const key = `category.${category}`;
  const v = t(key as TKey);
  return v === key ? category : v;
}

/** Scan mode as a group of radio cards, each with its explanation. */
export function ModePicker({ value, onChange, disabled, columns = 4 }: { value: ScanMode; onChange: (m: ScanMode) => void; disabled?: boolean; columns?: 2 | 4 }) {
  const t = useT();
  const name = useId();
  return (
    <fieldset disabled={disabled} className={cx("grid gap-3", columns === 4 ? "sm:grid-cols-2 xl:grid-cols-4" : "sm:grid-cols-2")}>
      <legend className="sr-only">{t("sources.scan.modeLabel")}</legend>
      {MODES.map((m) => {
        const Icon = MODE_ICON[m];
        const active = value === m;
        return (
          <label
            key={m}
            className={cx(
              "relative flex cursor-pointer flex-col gap-1.5 rounded-xl border p-3.5 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent",
              active ? "border-accent bg-accent-soft" : "border-line bg-surface-2 hover:border-line-strong",
              disabled && "cursor-not-allowed opacity-60",
            )}
          >
            <input type="radio" name={name} value={m} checked={active} onChange={() => onChange(m)} className="sr-only" />
            <span className="flex items-center gap-2 text-sm font-semibold">
              <Icon className={cx("size-4", active ? "text-accent" : "text-fg-muted")} aria-hidden />
              {t(`mode.${m}`)}
            </span>
            <span className="text-xs leading-relaxed text-fg-muted">{t(`sources.mode.${m}`)}</span>
          </label>
        );
      })}
    </fieldset>
  );
}

const KIND_TONE: Record<AreaKind, "accent" | "warn" | "sky"> = { default: "accent", optin: "warn", deep: "sky" };

export function KindBadge({ kind }: { kind: AreaKind }) {
  const t = useT();
  return (
    <span title={t(`sources.kindHint.${kind}`)}>
      <Badge tone={KIND_TONE[kind]}>{t(`sources.kind.${kind}`)}</Badge>
    </span>
  );
}

/** Areas of one agent with include checkboxes. `compact` drops the secondary columns. */
export function AreaTable({
  source,
  selection,
  onToggle,
  disabled,
  compact,
}: {
  source: SourceSummary;
  selection: ScanSelection;
  onToggle: (areaId: string, enabled: boolean) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const t = useT();
  const lang = useLang();
  const th = "px-3 py-2 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-fg-subtle";
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] border-collapse text-[13px]">
        <caption className="sr-only">{t("sources.areas.caption", { agent: t(`agent.${source.agent}`) })}</caption>
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={cx(th, "w-12")}>
              {t("sources.areas.scan")}
            </th>
            <th scope="col" className={th}>
              {t("sources.areas.area")}
            </th>
            <th scope="col" className={th}>
              {t("sources.areas.kind")}
            </th>
            <th scope="col" className={cx(th, "text-right")}>
              {t("sources.areas.files")}
            </th>
            {!compact && (
              <th scope="col" className={cx(th, "text-right")}>
                {t("sources.areas.sessions")}
              </th>
            )}
            <th scope="col" className={cx(th, "text-right")}>
              {t("sources.areas.size")}
            </th>
            {!compact && (
              <>
                <th scope="col" className={th}>
                  {t("sources.areas.lastChange")}
                </th>
                <th scope="col" className={th}>
                  {t("sources.areas.state")}
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {source.areas.map((a) => {
            const txt = areaText(t, a);
            const kind = areaKind(a);
            const checked = areaEnabled(selection, a);
            return (
              <tr key={a.id} className={cx("border-b border-line/60 align-top last:border-0", !a.exists && "text-fg-muted")}>
                <td className="px-3 py-2.5">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--spd-accent)]"
                    checked={checked}
                    disabled={disabled}
                    aria-label={t("sources.areas.include", { area: txt.label })}
                    onChange={(e) => onToggle(a.id, e.target.checked)}
                  />
                </td>
                <th scope="row" className="max-w-[420px] px-3 py-2.5 text-left font-normal">
                  <span className="block font-medium text-fg">{txt.label}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-fg-muted">{txt.description}</span>
                  {kind === "deep" && <span className="mt-0.5 block text-xs text-sky">{t("sources.areas.deepNote")}</span>}
                </th>
                <td className="px-3 py-2.5">
                  <KindBadge kind={kind} />
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{a.exists ? num(a.files, lang) : "—"}</td>
                {!compact && <td className="px-3 py-2.5 text-right tabular-nums">{a.exists && a.sessions > 0 ? num(a.sessions, lang) : "—"}</td>}
                <td className="px-3 py-2.5 text-right tabular-nums">{a.exists ? bytes(a.bytes) : "—"}</td>
                {!compact && (
                  <>
                    <td className="whitespace-nowrap px-3 py-2.5 text-fg-muted">{relative(a.last_modified, lang)}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {!a.exists ? (
                          <Badge>{t("sources.areas.missing")}</Badge>
                        ) : a.readable ? (
                          <Badge tone="success">{t("sources.areas.present")}</Badge>
                        ) : (
                          <Badge tone="danger">{t("sources.areas.unreadable")}</Badge>
                        )}
                        {a.compressed_files > 0 && <Badge tone="sky">{t("sources.areas.compressed", { n: a.compressed_files })}</Badge>}
                        {a.skipped_links > 0 && <Badge tone="warn">{t("sources.areas.skippedLinks", { n: a.skipped_links })}</Badge>}
                      </div>
                    </td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
