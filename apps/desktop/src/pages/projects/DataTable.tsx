// Small sortable table for aggregated metadata (projects, sessions). Rows are keyboard-activatable.

import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Button, cx } from "../../components/ui";
import { useT } from "../../i18n";
import { sortedBy } from "./aggregate";

export interface DataColumn<T> {
  id: string;
  label: string;
  align?: "right";
  /** Tailwind width class for the column. */
  width?: string;
  compare: (a: T, b: T) => number;
  cell: (row: T) => ReactNode;
}

const PAGE = 200;

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  rowLabel,
  onRow,
  initialSort,
}: {
  caption: string;
  columns: Array<DataColumn<T>>;
  rows: T[];
  rowKey: (row: T) => string;
  /** Accessible name of the row action. */
  rowLabel: (row: T) => string;
  onRow: (row: T) => void;
  initialSort: { id: string; desc: boolean };
}) {
  const t = useT();
  const [sort, setSort] = useState(initialSort);
  const [shown, setShown] = useState(PAGE);
  const sorted = useMemo(() => {
    const col = columns.find((c) => c.id === sort.id);
    return col ? sortedBy(rows, col.compare, sort.desc) : rows;
  }, [rows, columns, sort]);

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[900px] table-fixed border-collapse text-[13px]">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line bg-surface-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-fg-muted">
            {columns.map((c) => {
              const dir = sort.id === c.id ? (sort.desc ? "desc" : "asc") : null;
              const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ChevronsUpDown;
              return (
                <th key={c.id} scope="col" aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"} className={cx("px-2 py-1.5 font-semibold first:pl-3 last:pr-3", c.width)}>
                  <button
                    type="button"
                    onClick={() => setSort((s) => ({ id: c.id, desc: s.id === c.id ? !s.desc : true }))}
                    className={cx(
                      "flex h-7 w-full items-center gap-1 rounded-md px-1.5 uppercase tracking-[0.06em] transition-colors hover:bg-surface-3 hover:text-fg",
                      c.align === "right" && "justify-end",
                      dir && "text-fg",
                    )}
                  >
                    <span className="truncate">{c.label}</span>
                    <Icon className={cx("size-3 shrink-0", dir ? "text-accent" : "text-fg-subtle")} aria-hidden />
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, shown).map((row) => (
            <tr
              key={rowKey(row)}
              tabIndex={0}
              aria-label={rowLabel(row)}
              onClick={() => onRow(row)}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  onRow(row);
                }
              }}
              className="cursor-pointer border-b border-line/60 transition-colors last:border-b-0 hover:bg-surface-2/70 focus-visible:bg-surface-2"
            >
              {columns.map((c) => (
                <td key={c.id} className={cx("h-10 overflow-hidden px-3.5 first:pl-[18px] last:pr-[18px]", c.align === "right" && "text-right tabular-nums")}>
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {sorted.length > shown && (
        <div className="border-t border-line p-2 text-center">
          <Button size="sm" variant="ghost" onClick={() => setShown((n) => n + PAGE)}>
            {t("projects.showMore", { n: sorted.length - shown })}
          </Button>
        </div>
      )}
    </div>
  );
}
