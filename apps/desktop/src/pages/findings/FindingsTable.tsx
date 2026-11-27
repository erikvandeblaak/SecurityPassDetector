// Virtualized findings grid (TanStack Table for columns/sorting state, react-virtual for rows).
// Only the rows in view are mounted, so it stays smooth with tens of thousands of findings.

import { flexRender, getCoreRowModel, useReactTable, type ColumnDef, type Row as TableRow, type SortingState } from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Masked, RiskScore, SeverityBadge, StatusBadge, cx } from "../../components/ui";
import { useLang, useT, type TKey } from "../../i18n";
import { dateOnly, dateTime, projectName, relative, shortPath } from "../../lib/format";
import type { FindingRow, SortId, SortState } from "./model";

const ROW_H = 40;
const HEAD_H = 36;

interface Column {
  id: SortId;
  label: TKey;
  /** CSS grid track. */
  track: string;
  align?: "right";
  Cell: (p: { row: FindingRow }) => ReactNode;
}

function Muted({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <span className="block truncate text-fg-muted" title={title}>
      {children}
    </span>
  );
}

const COLUMNS: Column[] = [
  { id: "severity", label: "findings.col.severity", track: "128px", Cell: ({ row }) => <SeverityBadge severity={row.finding.severity} /> },
  { id: "risk", label: "findings.col.risk", track: "112px", Cell: ({ row }) => <RiskScore score={row.finding.risk.score} level={row.finding.risk.level} /> },
  {
    id: "confidence",
    label: "findings.col.confidence",
    track: "128px",
    Cell: function ConfidenceCell({ row }) {
      const t = useT();
      return (
        <span className="block truncate">
          <span className="font-medium tabular-nums">{row.finding.confidence}%</span>
          <span className="ml-1.5 text-xs text-fg-muted">{t(`confidence.${row.finding.confidence_level}`)}</span>
        </span>
      );
    },
  },
  {
    id: "rule",
    label: "findings.col.rule",
    track: "minmax(200px,1.3fr)",
    Cell: ({ row }) => (
      <span className="block truncate font-medium" title={row.finding.rule_name}>
        {row.finding.rule_name}
      </span>
    ),
  },
  {
    id: "masked",
    label: "findings.col.masked",
    track: "200px",
    Cell: ({ row }) => <Masked value={row.finding.masked} className="block max-w-full truncate" />,
  },
  {
    id: "agent",
    label: "findings.col.agent",
    track: "124px",
    Cell: function AgentCell({ row }) {
      const t = useT();
      return <Muted>{t(`agent.${row.finding.agent}`)}</Muted>;
    },
  },
  {
    id: "project",
    label: "findings.col.project",
    track: "150px",
    Cell: ({ row }) => <Muted title={row.finding.project}>{projectName(row.finding.project)}</Muted>,
  },
  {
    id: "source",
    label: "findings.col.source",
    track: "minmax(230px,1.5fr)",
    Cell: ({ row }) => {
      const l = row.finding.location;
      return (
        <span className="block truncate" title={`${row.finding.area} · ${l.path}`}>
          <span className="text-fg-muted">{row.finding.area}</span>
          <span className="spd-mono ml-2 text-[12px] text-fg-subtle">
            {shortPath(l.path)}
            {l.line > 0 ? `:${l.line}` : ""}
          </span>
        </span>
      );
    },
  },
  {
    id: "firstSeen",
    label: "findings.col.firstSeen",
    track: "116px",
    Cell: function FirstSeenCell({ row }) {
      const lang = useLang();
      return <Muted title={dateTime(row.firstSeen, lang)}>{dateOnly(row.firstSeen, lang)}</Muted>;
    },
  },
  {
    id: "lastSeen",
    label: "findings.col.lastSeen",
    track: "124px",
    Cell: function LastSeenCell({ row }) {
      const lang = useLang();
      return <Muted title={dateTime(row.lastSeen, lang)}>{relative(row.lastSeen, lang)}</Muted>;
    },
  },
  {
    id: "occurrences",
    label: "findings.col.occurrences",
    track: "92px",
    align: "right",
    Cell: ({ row }) => <span className="block text-right tabular-nums">{row.occurrences}</span>,
  },
  {
    id: "exposure",
    label: "findings.col.exposure",
    track: "190px",
    Cell: function ExposureCell({ row }) {
      const t = useT();
      return <Muted>{t(`exposure.${row.finding.exposure}`)}</Muted>;
    },
  },
  { id: "status", label: "findings.col.status", track: "150px", Cell: ({ row }) => <StatusBadge status={row.status} /> },
];

const GRID = `40px ${COLUMNS.map((c) => c.track).join(" ")}`;
const MIN_WIDTH = 1960;

const TABLE_COLUMNS: Array<ColumnDef<FindingRow>> = COLUMNS.map((c) => ({
  id: c.id,
  // Sorting is done by `sortRows`; the accessor only marks the column as sortable.
  accessorFn: (row) => row.id,
  sortDescFirst: true,
  header: c.label,
  cell: (ctx) => <c.Cell row={ctx.row.original} />,
  enableSorting: true,
}));
const BY_ID = new Map(COLUMNS.map((c) => [c.id as string, c]));

interface RowProps {
  row: TableRow<FindingRow>;
  index: number;
  top: number;
  active: boolean;
  selected: boolean;
  domId: string;
  selectLabel: string;
  onOpen: (id: string, index: number) => void;
  onToggle: (fingerprint: string) => void;
}

const GridRow = memo(function GridRow({ row, index, top, active, selected, domId, selectLabel, onOpen, onToggle }: RowProps) {
  const r = row.original;
  return (
    <div
      id={domId}
      role="row"
      aria-rowindex={index + 2}
      aria-selected={selected}
      onClick={() => onOpen(r.id, index)}
      className={cx(
        "absolute left-0 top-0 grid w-full cursor-pointer items-center border-b border-line/60 text-[13px] transition-colors",
        selected ? "bg-accent-soft" : "hover:bg-surface-2/70",
        active && "shadow-[inset_2px_0_0_var(--spd-accent)] bg-surface-2",
      )}
      style={{ height: ROW_H, transform: `translateY(${top}px)`, gridTemplateColumns: GRID }}
    >
      <div role="gridcell" className="flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
        <input
          type="checkbox"
          tabIndex={-1}
          checked={selected}
          onChange={() => onToggle(r.fingerprint)}
          aria-label={selectLabel}
          className="size-4 cursor-pointer accent-[var(--spd-accent)]"
        />
      </div>
      {row.getVisibleCells().map((cell) => (
        <div key={cell.id} role="gridcell" className="min-w-0 px-2.5">
          {flexRender(cell.column.columnDef.cell, cell.getContext())}
        </div>
      ))}
    </div>
  );
});

export interface FindingsTableProps {
  /** Already filtered and sorted. */
  rows: FindingRow[];
  sort: SortState;
  onSort: (s: SortState) => void;
  selected: ReadonlySet<string>;
  onToggle: (fingerprint: string) => void;
  /** Select (true) or deselect (false) every row in view. */
  onToggleAll: (select: boolean) => void;
  onOpen: (findingId: string) => void;
  height: string;
}

export function FindingsTable({ rows, sort, onSort, selected, onToggle, onToggleAll, onOpen, height }: FindingsTableProps) {
  const t = useT();
  const gridId = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const headCheck = useRef<HTMLInputElement>(null);
  const [activeRaw, setActive] = useState(0);
  const active = Math.max(0, Math.min(activeRaw, rows.length - 1));

  const sorting = useMemo<SortingState>(() => [{ id: sort.id, desc: sort.desc }], [sort]);
  const table = useReactTable({
    data: rows,
    columns: TABLE_COLUMNS,
    state: { sorting },
    manualSorting: true,
    enableSortingRemoval: false,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (r) => r.id,
    onSortingChange: (updater) => {
      const next = typeof updater === "function" ? updater(sorting) : updater;
      const first = next[0];
      if (first) onSort({ id: first.id as SortId, desc: first.desc });
    },
  });
  const tableRows = table.getRowModel().rows;

  const virtualizer = useVirtualizer({
    count: tableRows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_H,
    overscan: 12,
    scrollMargin: HEAD_H,
    scrollPaddingStart: HEAD_H,
  });

  const selectedInView = useMemo(() => {
    if (selected.size === 0) return 0;
    const fps = new Set<string>();
    for (const r of rows) if (selected.has(r.fingerprint)) fps.add(r.fingerprint);
    return fps.size;
  }, [rows, selected]);
  const uniqueInView = useMemo(() => new Set(rows.map((r) => r.fingerprint)).size, [rows]);
  const allSelected = uniqueInView > 0 && selectedInView === uniqueInView;
  useEffect(() => {
    if (headCheck.current) headCheck.current.indeterminate = selectedInView > 0 && !allSelected;
  }, [selectedInView, allSelected]);

  const move = (to: number) => {
    const next = Math.max(0, Math.min(to, rows.length - 1));
    setActive(next);
    virtualizer.scrollToIndex(next, { align: "auto" });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || rows.length === 0) return;
    const page = Math.max(1, Math.floor((e.currentTarget.clientHeight - HEAD_H) / ROW_H) - 1);
    const current = rows[active];
    switch (e.key) {
      case "ArrowDown":
        move(active + 1);
        break;
      case "ArrowUp":
        move(active - 1);
        break;
      case "PageDown":
        move(active + page);
        break;
      case "PageUp":
        move(active - page);
        break;
      case "Home":
        move(0);
        break;
      case "End":
        move(rows.length - 1);
        break;
      case "Enter":
        if (current) onOpen(current.id);
        break;
      case " ":
        if (current) onToggle(current.fingerprint);
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  const openRow = useCallback(
    (id: string, index: number) => {
      setActive(index);
      onOpen(id);
    },
    [onOpen],
  );

  const rowDomId = (i: number) => `${gridId}-r${i}`;
  const selectLabel = t("findings.table.selectRow");

  return (
    <div
      ref={scroller}
      role="grid"
      tabIndex={0}
      aria-label={t("findings.table.label")}
      aria-rowcount={rows.length + 1}
      aria-colcount={COLUMNS.length + 1}
      aria-multiselectable="true"
      aria-activedescendant={rows.length > 0 ? rowDomId(active) : undefined}
      onKeyDown={onKeyDown}
      className="overflow-auto rounded-[13px] outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--spd-accent)]"
      style={{ height, contain: "strict" }}
    >
      <div style={{ minWidth: MIN_WIDTH }}>
        <div
          role="row"
          aria-rowindex={1}
          className="sticky top-0 z-10 grid items-center border-b border-line bg-surface-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-fg-muted"
          style={{ height: HEAD_H, gridTemplateColumns: GRID }}
        >
          <div role="columnheader" className="flex items-center justify-center">
            <input
              ref={headCheck}
              type="checkbox"
              checked={allSelected}
              onChange={() => onToggleAll(!allSelected)}
              aria-label={t("findings.table.selectAll")}
              className="size-4 cursor-pointer accent-[var(--spd-accent)]"
            />
          </div>
          {table.getHeaderGroups().flatMap((g) =>
            g.headers.map((h) => {
              const col = BY_ID.get(h.column.id);
              if (!col) return null;
              const dir = h.column.getIsSorted();
              const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ChevronsUpDown;
              return (
                <div key={h.id} role="columnheader" aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"} className="min-w-0 px-1">
                  <button
                    type="button"
                    onClick={h.column.getToggleSortingHandler()}
                    aria-label={t("findings.table.sortBy", { column: t(col.label) })}
                    title={t("findings.table.sortBy", { column: t(col.label) })}
                    className={cx(
                      "flex h-7 w-full items-center gap-1 rounded-md px-1.5 uppercase tracking-[0.06em] transition-colors hover:bg-surface-3 hover:text-fg",
                      col.align === "right" && "justify-end",
                      dir && "text-fg",
                    )}
                  >
                    <span className="truncate">{t(col.label)}</span>
                    <Icon className={cx("size-3 shrink-0", dir ? "text-accent" : "text-fg-subtle")} aria-hidden />
                  </button>
                </div>
              );
            }),
          )}
        </div>
        <div role="rowgroup" className="relative" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((v) => {
            const row = tableRows[v.index];
            if (!row) return null;
            return (
              <GridRow
                key={row.id}
                row={row}
                index={v.index}
                top={v.start - HEAD_H}
                active={v.index === active}
                selected={selected.has(row.original.fingerprint)}
                domId={rowDomId(v.index)}
                selectLabel={selectLabel}
                onOpen={openRow}
                onToggle={onToggle}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
