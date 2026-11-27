// Design-system primitives. Accessible by default (labels, focus, keyboard), theme-aware via CSS
// variables, and never rendering untrusted strings as HTML.

import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Circle,
  Info,
  Loader2,
  ShieldAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { useT } from "../i18n";
import type { RemediationStatus, Severity } from "../lib/types";

export function cx(...c: Array<string | false | null | undefined>): string {
  return c.filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------ Button */

type Variant = "primary" | "secondary" | "ghost" | "danger" | "subtle";
type Size = "sm" | "md" | "lg";

export function Button({
  variant = "secondary",
  size = "md",
  icon: Icon,
  loading,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; icon?: LucideIcon; loading?: boolean }) {
  const v: Record<Variant, string> = {
    primary:
      "bg-accent text-[#04201d] hover:bg-accent-strong font-semibold shadow-[0_0_0_1px_rgba(20,184,166,.4),0_6px_20px_-8px_rgba(20,184,166,.6)]",
    secondary: "bg-surface-2 text-fg border border-line hover:border-line-strong hover:bg-surface-3",
    ghost: "text-fg-muted hover:text-fg hover:bg-surface-2",
    danger: "bg-critical/15 text-critical border border-critical/40 hover:bg-critical/25",
    subtle: "bg-accent-soft text-accent hover:bg-accent/20",
  };
  const s: Record<Size, string> = {
    sm: "h-7 px-2.5 text-xs gap-1.5 rounded-md",
    md: "h-9 px-3.5 text-sm gap-2 rounded-lg",
    lg: "h-11 px-5 text-[15px] gap-2.5 rounded-xl",
  };
  return (
    <button
      type="button"
      className={cx(
        "inline-flex items-center justify-center whitespace-nowrap transition-colors duration-150 disabled:opacity-50 disabled:pointer-events-none select-none",
        v[variant],
        s[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : Icon ? <Icon className={size === "sm" ? "size-3.5" : "size-4"} aria-hidden /> : null}
      {children}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx("inline-flex size-8 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg", className)}
      {...rest}
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}

/* ------------------------------------------------------------------ Card */

export function Card({ children, className, title, subtitle, actions, padded = true }: { children?: ReactNode; className?: string; title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; padded?: boolean }) {
  return (
    <section className={cx("spd-card", className)}>
      {(title || actions) && (
        <header className="flex items-start justify-between gap-3 px-5 pt-4">
          <div className="min-w-0">
            {title && <h2 className="text-[13px] font-semibold tracking-tight text-fg">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-fg-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={padded ? "p-5 pt-3" : undefined}>{children}</div>
    </section>
  );
}

/* ------------------------------------------------------------------ Severity */

export const SEV_ICON: Record<Severity, LucideIcon> = {
  critical: AlertOctagon,
  high: ShieldAlert,
  medium: AlertTriangle,
  low: Info,
  info: Circle,
};

export const SEV_CLASS: Record<Severity, string> = {
  critical: "text-critical bg-critical/12 border-critical/35",
  high: "text-high bg-high/12 border-high/35",
  medium: "text-medium bg-medium/12 border-medium/35",
  low: "text-low bg-low/12 border-low/35",
  info: "text-info bg-info/12 border-info/30",
};

export const SEV_VAR: Record<Severity, string> = {
  critical: "var(--spd-critical)",
  high: "var(--spd-high)",
  medium: "var(--spd-medium)",
  low: "var(--spd-low)",
  info: "var(--spd-info)",
};

/** Severity badge: icon + label + color (never color alone). */
export function SeverityBadge({ severity, compact }: { severity: Severity; compact?: boolean }) {
  const t = useT();
  const Icon = SEV_ICON[severity];
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide", SEV_CLASS[severity])}>
      <Icon className="size-3" aria-hidden />
      {compact ? null : t(`severity.${severity}`)}
      {compact && <span className="sr-only">{t(`severity.${severity}`)}</span>}
    </span>
  );
}

const STATUS_CLASS: Record<RemediationStatus, string> = {
  new: "text-sky bg-sky/10 border-sky/30",
  investigating: "text-medium bg-medium/10 border-medium/30",
  confirmed: "text-high bg-high/10 border-high/30",
  rotation_required: "text-critical bg-critical/10 border-critical/30",
  false_positive: "text-fg-muted bg-surface-2 border-line",
  accepted_risk: "text-fg-muted bg-surface-2 border-line",
  rotated: "text-success bg-success/10 border-success/30",
  revoked: "text-success bg-success/10 border-success/30",
  resolved: "text-success bg-success/10 border-success/30",
};

export function StatusBadge({ status }: { status: RemediationStatus }) {
  const t = useT();
  return <span className={cx("inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-medium", STATUS_CLASS[status])}>{t(`status.${status}`)}</span>;
}

export function Badge({ children, className, tone = "neutral" }: { children: ReactNode; className?: string; tone?: "neutral" | "accent" | "sky" | "warn" | "danger" | "success" }) {
  const tones = {
    neutral: "text-fg-muted bg-surface-2 border-line",
    accent: "text-accent bg-accent-soft border-accent/30",
    sky: "text-sky bg-sky/10 border-sky/30",
    warn: "text-medium bg-medium/10 border-medium/30",
    danger: "text-critical bg-critical/10 border-critical/30",
    success: "text-success bg-success/10 border-success/30",
  };
  return <span className={cx("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium", tones[tone], className)}>{children}</span>;
}

/** Risk score 0-100 with a small bar. */
export function RiskScore({ score, level }: { score: number; level: Severity }) {
  return (
    <span className="inline-flex items-center gap-2" title={`Risk ${score}/100`}>
      <span className="w-7 text-right font-semibold tabular-nums" style={{ color: SEV_VAR[level] }}>
        {score}
      </span>
      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-surface-3" aria-hidden>
        <span className="block h-full rounded-full" style={{ width: `${score}%`, background: SEV_VAR[level] }} />
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------ Stat */

export function Stat({ label, value, hint, icon: Icon, tone, onClick }: { label: string; value: ReactNode; hint?: ReactNode; icon?: LucideIcon; tone?: string; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cx("spd-card group flex w-full flex-col gap-1.5 p-4 text-left", onClick && "transition-colors hover:border-line-strong")}
    >
      <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.08em] text-fg-muted">
        <span>{label}</span>
        {Icon && <Icon className="size-4 text-fg-subtle group-hover:text-fg-muted" style={tone ? { color: tone } : undefined} aria-hidden />}
      </div>
      <div className="text-[28px] font-semibold leading-none tracking-tight tabular-nums">{value}</div>
      {hint && <div className="text-xs text-fg-muted">{hint}</div>}
    </Tag>
  );
}

/* ------------------------------------------------------------------ Empty / skeleton */

export function EmptyState({ icon: Icon = CheckCircle2, title, body, action }: { icon?: LucideIcon; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      <div className="flex size-12 items-center justify-center rounded-2xl border border-line bg-surface-2">
        <Icon className="size-6 text-accent" aria-hidden />
      </div>
      <div className="text-[15px] font-semibold">{title}</div>
      {body && <div className="max-w-md text-sm text-fg-muted">{body}</div>}
      {action}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("spd-skeleton", className)} aria-hidden />;
}

/* ------------------------------------------------------------------ Form controls */

export function Input({ label, className, ...rest }: React.InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-xs text-fg-muted">
      {label}
      <input
        id={id}
        className={cx(
          "h-9 rounded-lg border border-line bg-surface-2 px-3 text-sm text-fg placeholder:text-fg-subtle outline-none transition-colors focus:border-accent",
          className,
        )}
        {...rest}
      />
    </label>
  );
}

export function Select<V extends string>({ label, value, onChange, options, className }: { label?: string; value: V; onChange: (v: V) => void; options: Array<{ value: V; label: string }>; className?: string }) {
  const id = useId();
  return (
    <label htmlFor={id} className={cx("flex flex-col gap-1 text-xs text-fg-muted", className)}>
      {label}
      <span className="relative">
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value as V)}
          className="h-9 w-full appearance-none rounded-lg border border-line bg-surface-2 pl-3 pr-8 text-sm text-fg outline-none focus:border-accent"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 size-4 text-fg-subtle" aria-hidden />
      </span>
    </label>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cx("flex cursor-pointer items-start justify-between gap-4", disabled && "opacity-50")}>
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-fg-muted">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx("relative mt-0.5 h-5 w-9 shrink-0 rounded-full border transition-colors", checked ? "border-accent bg-accent" : "border-line-strong bg-surface-3")}
      >
        <span className={cx("absolute left-0 top-0.5 size-3.5 rounded-full bg-white shadow transition-transform", checked ? "translate-x-[18px]" : "translate-x-0.5")} />
      </button>
    </label>
  );
}

export function Checkbox({ checked, onChange, label, className }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; className?: string }) {
  return (
    <label className={cx("inline-flex cursor-pointer items-center gap-2 text-sm", className)}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-[var(--spd-accent)]" />
      {label}
    </label>
  );
}

/** Segmented control (single choice). */
export function Segmented<V extends string>({ value, onChange, options, label }: { value: V; onChange: (v: V) => void; options: Array<{ value: V; label: string; icon?: LucideIcon }>; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-line bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors",
            value === o.value ? "bg-surface text-fg shadow-sm" : "text-fg-muted hover:text-fg",
          )}
        >
          {o.icon && <o.icon className="size-3.5" aria-hidden />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Progress */

export function ProgressBar({ value, indeterminate, className }: { value?: number; indeterminate?: boolean; className?: string }) {
  return (
    <div className={cx("relative h-1.5 overflow-hidden rounded-full bg-surface-3", className)} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={indeterminate ? undefined : Math.round(value ?? 0)}>
      {indeterminate ? (
        <div className="spd-scanbar absolute inset-y-0 w-1/3 rounded-full bg-gradient-to-r from-transparent via-accent to-transparent" />
      ) : (
        <div className="h-full rounded-full bg-gradient-to-r from-accent to-sky transition-[width] duration-300" style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Overlays */

function useEscape(onClose: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
}

/** Side drawer (detail panels). */
export function Drawer({ open, onClose, title, children, width = 560 }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; width?: number }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useEscape(onClose);
  useEffect(() => {
    if (open) ref.current?.focus();
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        className="spd-drawer relative flex h-full max-w-[92vw] flex-col border-l border-line bg-surface shadow-2xl outline-none"
        style={{ width }}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0 flex-1">{title}</div>
          <IconButton icon={X} label={t("actions.close")} onClick={onClose} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

/** Centered modal dialog. */
export function Dialog({ open, onClose, title, children, footer, width = 520 }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; width?: number }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useEscape(onClose);
  useEffect(() => {
    if (open) ref.current?.focus();
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" className="spd-page spd-card relative max-h-[86vh] overflow-hidden outline-none" style={{ width }}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="text-[15px] font-semibold">{title}</div>
          <IconButton icon={X} label={t("actions.close")} onClick={onClose} />
        </div>
        <div className="max-h-[64vh] overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Misc */

export function PageHeader({ title, subtitle, actions, icon: Icon }: { title: string; subtitle?: ReactNode; actions?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="flex items-center gap-3">
        {Icon && (
          <div className="flex size-10 items-center justify-center rounded-xl border border-line bg-surface-2">
            <Icon className="size-5 text-accent" aria-hidden />
          </div>
        )}
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-0.5 text-sm text-fg-muted">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">{children}</kbd>;
}

/** Masked value in monospace. Always a React text node. */
export function Masked({ value, className }: { value: string; className?: string }) {
  return <code className={cx("spd-mono rounded-md bg-surface-2 px-1.5 py-0.5 text-[12px] text-sky", className)}>{value}</code>;
}

export function Notice({ tone = "info", children, icon }: { tone?: "info" | "warn" | "danger" | "success"; children: ReactNode; icon?: LucideIcon }) {
  const map = {
    info: ["border-sky/30 bg-sky/8 text-fg", Info, "text-sky"],
    warn: ["border-medium/30 bg-medium/8 text-fg", AlertTriangle, "text-medium"],
    danger: ["border-critical/30 bg-critical/8 text-fg", AlertOctagon, "text-critical"],
    success: ["border-success/30 bg-success/8 text-fg", CheckCircle2, "text-success"],
  } as const;
  const [cls, DefIcon, ic] = map[tone];
  const I = icon ?? DefIcon;
  return (
    <div className={cx("flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[13px]", cls)}>
      <I className={cx("mt-0.5 size-4 shrink-0", ic)} aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
