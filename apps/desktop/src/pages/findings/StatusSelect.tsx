import { ChevronDown } from "lucide-react";
import { cx } from "../../components/ui";
import { useT } from "../../i18n";
import { STATUSES, type RemediationStatus } from "../../lib/types";

/** Compact native status picker (fully keyboard accessible). `placeholder` turns it into a "move to…" menu. */
export function StatusSelect({
  label,
  value,
  onChange,
  placeholder,
  disabled,
  size = "md",
  className,
}: {
  label: string;
  value: RemediationStatus | null;
  onChange: (s: RemediationStatus) => void;
  placeholder?: string;
  disabled?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  const t = useT();
  return (
    <span className={cx("relative inline-flex", className)}>
      <select
        aria-label={label}
        value={placeholder ? "" : (value ?? "")}
        disabled={disabled}
        onChange={(e) => {
          const next = STATUSES.find((s) => s === e.target.value);
          if (next) onChange(next);
        }}
        className={cx(
          "w-full appearance-none rounded-lg border border-line bg-surface-2 pr-7 text-fg outline-none transition-colors hover:border-line-strong focus:border-accent disabled:opacity-50",
          size === "sm" ? "h-7 pl-2 text-xs" : "h-9 pl-3 text-sm",
        )}
      >
        {placeholder && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {STATUSES.map((s) => (
          <option key={s} value={s} disabled={Boolean(placeholder) && s === value}>
            {t(`status.${s}`)}
          </option>
        ))}
      </select>
      <ChevronDown className={cx("pointer-events-none absolute right-2 text-fg-subtle", size === "sm" ? "top-2 size-3" : "top-2.5 size-4")} aria-hidden />
    </span>
  );
}
