// Filter chip + popover primitives of the Findings Explorer (keyboard accessible, no portal).

import { Check, ChevronDown, type LucideIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { cx } from "../../components/ui";
import { useT } from "../../i18n";

/** Button that opens a small anchored panel. Closes on outside click, Escape or focus leaving. */
export function Popover({
  label,
  icon: Icon,
  count = 0,
  align = "left",
  width = 264,
  children,
}: {
  label: string;
  icon?: LucideIcon;
  /** Number of active values, shown as a badge. */
  count?: number;
  align?: "left" | "right";
  width?: number;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      if (root.current && e.target instanceof Node && !root.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);

  const close = () => {
    setOpen(false);
    button.current?.focus();
  };

  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          close();
        }
      }}
      onBlur={(e) => {
        if (open && e.relatedTarget instanceof Node && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((o) => !o)}
        className={cx(
          "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors",
          count > 0 ? "border-accent/40 bg-accent-soft text-fg" : "border-line bg-surface-2 text-fg-muted hover:border-line-strong hover:text-fg",
        )}
      >
        {Icon && <Icon className="size-3.5" aria-hidden />}
        {label}
        {count > 0 && <span className="rounded-full bg-accent px-1.5 text-[10px] font-semibold leading-4 text-[#04201d] tabular-nums">{count}</span>}
        <ChevronDown className={cx("size-3.5 text-fg-subtle transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={label}
          className={cx("spd-card absolute top-full z-30 mt-1.5 p-1.5", align === "right" ? "right-0" : "left-0")}
          style={{ width }}
        >
          {typeof children === "function" ? children(close) : children}
        </div>
      )}
    </div>
  );
}

export interface Option<V extends string> {
  value: V;
  label: string;
  /** Tooltip (e.g. a full path when the label is shortened). */
  title?: string;
  count?: number;
}

/** Multi-select filter: a chip that opens a checkbox list (with a search box for long lists). */
export function MultiSelect<V extends string>({
  label,
  icon,
  options,
  selected,
  onChange,
  align,
  width,
}: {
  label: string;
  icon?: LucideIcon;
  options: Array<Option<V>>;
  selected: V[];
  onChange: (values: V[]) => void;
  align?: "left" | "right";
  width?: number;
}) {
  const t = useT();
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? options.filter((o) => o.label.toLowerCase().includes(needle) || (o.title ?? "").toLowerCase().includes(needle)) : options;
  }, [options, q]);
  const toggle = (v: V) => onChange(selected.includes(v) ? selected.filter((s) => s !== v) : [...selected, v]);

  return (
    <Popover label={label} icon={icon} count={selected.length} align={align} width={width}>
      {options.length > 8 && (
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("findings.filters.filterOptions")}
          aria-label={t("findings.filters.filterOptions")}
          className="mb-1.5 h-8 w-full rounded-md border border-line bg-surface-2 px-2.5 text-xs text-fg outline-none placeholder:text-fg-subtle focus:border-accent"
        />
      )}
      <ul className="max-h-64 overflow-y-auto" aria-label={label}>
        {shown.length === 0 && <li className="px-2 py-3 text-center text-xs text-fg-muted">{t("findings.filters.noOptions")}</li>}
        {shown.slice(0, 300).map((o) => {
          const on = selected.includes(o.value);
          return (
            <li key={o.value}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                title={o.title}
                onClick={() => toggle(o.value)}
                className={cx("flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] transition-colors hover:bg-surface-2", on ? "text-fg" : "text-fg-muted")}
              >
                <span className={cx("flex size-4 shrink-0 items-center justify-center rounded border", on ? "border-accent bg-accent text-[#04201d]" : "border-line-strong")} aria-hidden>
                  {on && <Check className="size-3" strokeWidth={3} />}
                </span>
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {o.count !== undefined && <span className="text-[11px] text-fg-subtle tabular-nums">{o.count}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {selected.length > 0 && (
        <div className="mt-1.5 border-t border-line pt-1.5">
          <button type="button" onClick={() => onChange([])} className="h-7 w-full rounded-md text-xs text-fg-muted hover:bg-surface-2 hover:text-fg">
            {t("findings.filters.clearOne")}
          </button>
        </div>
      )}
    </Popover>
  );
}
