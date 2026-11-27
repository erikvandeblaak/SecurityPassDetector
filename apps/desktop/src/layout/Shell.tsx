import {
  Activity,
  BookOpen,
  FileBarChart2,
  FolderGit2,
  Gauge,
  Info,
  Languages,
  ListChecks,
  Loader2,
  Moon,
  Network,
  Radar,
  ScanSearch,
  Search,
  Settings,
  ShieldCheck,
  Stethoscope,
  Sun,
  UserRoundSearch,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Logo } from "../components/Logo";
import { Button, cx, IconButton, Kbd, ProgressBar } from "../components/ui";
import { useT, type TKey } from "../i18n";
import { bytes, relative } from "../lib/format";
import { useAppStore, type Route } from "../store/app";

interface NavItem {
  route: Route;
  icon: LucideIcon;
  key: TKey;
}

export const NAV: Array<{ group: TKey; items: NavItem[] }> = [
  {
    group: "nav.groupMonitor",
    items: [
      { route: "overview", icon: Gauge, key: "nav.overview" },
      { route: "live", icon: Activity, key: "nav.live" },
      { route: "sources", icon: Radar, key: "nav.sources" },
    ],
  },
  {
    group: "nav.groupAnalyze",
    items: [
      { route: "findings", icon: ScanSearch, key: "nav.findings" },
      { route: "exposure", icon: Network, key: "nav.exposure" },
      { route: "projects", icon: FolderGit2, key: "nav.projects" },
      { route: "privacy", icon: UserRoundSearch, key: "nav.privacy" },
    ],
  },
  {
    group: "nav.groupRespond",
    items: [
      { route: "remediation", icon: Wrench, key: "nav.remediation" },
      { route: "reports", icon: FileBarChart2, key: "nav.reports" },
      { route: "rules", icon: BookOpen, key: "nav.rules" },
    ],
  },
  {
    group: "nav.groupSystem",
    items: [
      { route: "diagnostics", icon: Stethoscope, key: "nav.diagnostics" },
      { route: "settings", icon: Settings, key: "nav.settings" },
      { route: "about", icon: Info, key: "nav.about" },
    ],
  },
];

function Sidebar() {
  const t = useT();
  const route = useAppStore((s) => s.route);
  const navigate = useAppStore((s) => s.navigate);
  const snapshot = useAppStore((s) => s.snapshot);
  const open = useMemo(() => {
    if (!snapshot) return 0;
    const closed = new Set(snapshot.statuses.filter((s) => ["false_positive", "accepted_risk", "rotated", "revoked", "resolved"].includes(s.status)).map((s) => s.fingerprint));
    return new Set(snapshot.findings.filter((f) => !closed.has(f.fingerprint) && (f.risk.level === "critical" || f.risk.level === "high")).map((f) => f.fingerprint)).size;
  }, [snapshot]);
  return (
    <nav aria-label="Main" className="flex w-[232px] shrink-0 flex-col border-r border-line bg-surface/60">
      <div className="flex h-14 items-center gap-2.5 px-4">
        <Logo className="size-7" />
        <div className="leading-tight">
          <div className="text-[13px] font-semibold tracking-tight">SecurityPassDetector</div>
          <div className="text-[10px] uppercase tracking-[0.12em] text-fg-subtle">AI Session Security</div>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4">
        {NAV.map((g) => (
          <div key={g.group} className="mt-4">
            <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-fg-subtle">{t(g.group)}</div>
            {g.items.map((it) => {
              const active = route === it.route || (it.route === "projects" && route === "sessions");
              return (
                <button
                  key={it.route}
                  type="button"
                  onClick={() => navigate(it.route)}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "group relative flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-[13px] transition-colors",
                    active ? "bg-accent-soft font-medium text-fg" : "text-fg-muted hover:bg-surface-2 hover:text-fg",
                  )}
                >
                  {active && <span className="absolute -left-2.5 top-1.5 h-5 w-[3px] rounded-r bg-accent" aria-hidden />}
                  <it.icon className={cx("size-4", active ? "text-accent" : "text-fg-subtle group-hover:text-fg-muted")} aria-hidden />
                  <span className="flex-1 text-left">{t(it.key)}</span>
                  {it.route === "findings" && open > 0 && (
                    <span className="rounded-full bg-critical/15 px-1.5 text-[10px] font-semibold text-critical" title="Open high/critical secrets">
                      {open}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="border-t border-line px-4 py-3 text-[11px] text-fg-subtle">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className="size-3.5 text-accent" aria-hidden />
          {t("misc.localOnly")}
        </div>
      </div>
    </nav>
  );
}

function ScanControl() {
  const t = useT();
  const scan = useAppStore((s) => s.scan);
  const startScan = useAppStore((s) => s.startScan);
  const cancelScan = useAppStore((s) => s.cancelScan);
  const info = useAppStore((s) => s.info);
  if (scan.running) {
    const p = scan.progress;
    const pct = p && p.bytes_total > 0 ? (p.bytes_done / p.bytes_total) * 100 : undefined;
    return (
      <div className="flex items-center gap-3">
        <div className="w-64">
          <div className="mb-1 flex items-center justify-between text-[11px] text-fg-muted">
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="size-3 animate-spin text-accent" aria-hidden />
              {t("scan.running")}
            </span>
            {p && (
              <span className="tabular-nums">
                {p.files_done}/{p.files_total} · {bytes(p.bytes_done)}
              </span>
            )}
          </div>
          <ProgressBar value={pct} indeterminate={pct === undefined} />
        </div>
        <Button size="sm" variant="ghost" icon={X} onClick={() => void cancelScan()}>
          {t("actions.cancel")}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2">
      <Button size="sm" variant="secondary" onClick={() => void startScan({ mode: "quick" })} disabled={!info}>
        {t("actions.quickScan")}
      </Button>
      <Button size="sm" variant="primary" icon={ScanSearch} onClick={() => void startScan({ mode: "full" })} disabled={!info}>
        {t("actions.fullScan")}
      </Button>
    </div>
  );
}

function TopBar() {
  const t = useT();
  const lang = useAppStore((s) => s.lang);
  const setLang = useAppStore((s) => s.setLang);
  const theme = useAppStore((s) => s.theme);
  const setTheme = useAppStore((s) => s.setTheme);
  const setPalette = useAppStore((s) => s.setPalette);
  const snapshot = useAppStore((s) => s.snapshot);
  const info = useAppStore((s) => s.info);
  const setDemo = useAppStore((s) => s.setDemo);
  const last = snapshot?.last_run;
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-bg/80 px-5 backdrop-blur">
      <button
        type="button"
        onClick={() => setPalette(true)}
        className="flex h-8 w-72 items-center gap-2 rounded-lg border border-line bg-surface-2 px-2.5 text-[13px] text-fg-subtle transition-colors hover:border-line-strong"
      >
        <Search className="size-3.5" aria-hidden />
        <span className="flex-1 text-left">{t("palette.placeholder")}</span>
        <Kbd>{t("palette.hint")}</Kbd>
      </button>
      {info?.demo && (
        <button type="button" onClick={() => void setDemo(false)} className="rounded-md border border-medium/40 bg-medium/15 px-2 py-0.5 text-[11px] font-bold tracking-widest text-medium" title={t("demo.exit")}>
          {t("demo.badge")}
        </button>
      )}
      <div className="ml-auto flex items-center gap-3">
        <span className="hidden text-xs text-fg-subtle xl:inline">{last ? t("scan.lastScan", { when: relative(last.finished_at, lang) }) : t("scan.noData")}</span>
        <ScanControl />
        <div className="mx-1 h-5 w-px bg-line" aria-hidden />
        <IconButton icon={Languages} label={lang === "en" ? "Nederlands" : "English"} onClick={() => setLang(lang === "en" ? "nl" : "en")} />
        <IconButton icon={theme === "light" ? Moon : Sun} label={theme === "light" ? t("theme.dark") : t("theme.light")} onClick={() => setTheme(theme === "light" ? "dark" : "light")} />
      </div>
    </header>
  );
}

function CommandPalette() {
  const t = useT();
  const open = useAppStore((s) => s.paletteOpen);
  const setPalette = useAppStore((s) => s.setPalette);
  const navigate = useAppStore((s) => s.navigate);
  const startScan = useAppStore((s) => s.startScan);
  const setTheme = useAppStore((s) => s.setTheme);
  const setLang = useAppStore((s) => s.setLang);
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const commands = useMemo(() => {
    const pages = NAV.flatMap((g) => g.items.map((i) => ({ id: i.route, label: t(i.key), icon: i.icon, run: () => navigate(i.route) })));
    const acts = [
      { id: "scan-quick", label: t("actions.quickScan"), icon: ScanSearch, run: () => void startScan({ mode: "quick" }) },
      { id: "scan-full", label: t("actions.fullScan"), icon: ScanSearch, run: () => void startScan({ mode: "full" }) },
      { id: "scan-deep", label: t("actions.deepScan"), icon: ScanSearch, run: () => void startScan({ mode: "deep" }) },
      { id: "scan-privacy", label: t("actions.privacyScan"), icon: UserRoundSearch, run: () => void startScan({ mode: "privacy" }) },
      { id: "theme-dark", label: `${t("nav.settings")}: ${t("theme.dark")}`, icon: Moon, run: () => setTheme("dark") },
      { id: "theme-light", label: `${t("nav.settings")}: ${t("theme.light")}`, icon: Sun, run: () => setTheme("light") },
      { id: "lang-en", label: "Language: English", icon: Languages, run: () => setLang("en") },
      { id: "lang-nl", label: "Taal: Nederlands", icon: Languages, run: () => setLang("nl") },
      { id: "remediation", label: t("nav.remediation"), icon: ListChecks, run: () => navigate("remediation") },
    ];
    return [...pages, ...acts];
  }, [t, navigate, startScan, setTheme, setLang]);
  const results = commands.filter((c) => c.label.toLowerCase().includes(q.toLowerCase()));
  useEffect(() => {
    if (open) {
      setQ("");
      setIdx(0);
      setTimeout(() => input.current?.focus(), 0);
    }
  }, [open]);
  if (!open) return null;
  const run = (i: number) => {
    const c = results[i];
    if (c) {
      setPalette(false);
      c.run();
    }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh]" onKeyDown={(e) => e.key === "Escape" && setPalette(false)}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setPalette(false)} aria-hidden />
      <div role="dialog" aria-modal="true" aria-label={t("palette.placeholder")} className="spd-page spd-card relative w-[560px] overflow-hidden">
        <div className="flex items-center gap-2 border-b border-line px-4">
          <Search className="size-4 text-fg-subtle" aria-hidden />
          <input
            ref={input}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIdx((i) => Math.min(i + 1, results.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIdx((i) => Math.max(i - 1, 0));
              } else if (e.key === "Enter") {
                run(idx);
              }
            }}
            placeholder={t("palette.placeholder")}
            aria-label={t("palette.placeholder")}
            className="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-fg-subtle"
          />
        </div>
        <ul role="listbox" className="max-h-80 overflow-y-auto p-1.5">
          {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-fg-muted">{t("palette.noResults")}</li>}
          {results.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === idx}>
              <button
                type="button"
                onMouseEnter={() => setIdx(i)}
                onClick={() => run(i)}
                className={cx("flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm", i === idx ? "bg-accent-soft text-fg" : "text-fg-muted")}
              >
                <c.icon className="size-4 text-fg-subtle" aria-hidden />
                {c.label}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Toasts() {
  const toasts = useAppStore((s) => s.toasts);
  const dismiss = useAppStore((s) => s.dismissToast);
  const tone = { info: "border-sky/40", success: "border-success/40", warning: "border-medium/40", error: "border-critical/50" };
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-96 flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.id} className={cx("spd-page spd-card pointer-events-auto flex items-start gap-3 border-l-4 px-4 py-3 text-sm", tone[t.kind])}>
          <span className="flex-1">{t.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => dismiss(t.id)} className="text-fg-subtle hover:text-fg">
            <X className="size-4" aria-hidden />
          </button>
        </div>
      ))}
    </div>
  );
}

function DemoBanner() {
  const t = useT();
  const info = useAppStore((s) => s.info);
  const setDemo = useAppStore((s) => s.setDemo);
  if (!info?.demo) return null;
  return (
    <div role="status" className="flex items-center justify-center gap-3 border-b border-medium/30 bg-medium/10 px-4 py-1.5 text-xs text-fg">
      <span className="rounded bg-medium/25 px-1.5 font-bold tracking-widest text-medium">{t("demo.badge")}</span>
      {t("demo.banner")}
      <button type="button" className="font-medium text-medium underline-offset-2 hover:underline" onClick={() => void setDemo(false)}>
        {t("demo.exit")}
      </button>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const route = useAppStore((s) => s.route);
  const setPalette = useAppStore((s) => s.setPalette);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette(true);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [setPalette]);
  return (
    <div className="flex h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <DemoBanner />
        <TopBar />
        <main id="main" className="spd-glow min-h-0 flex-1 overflow-y-auto">
          <div key={route} className="spd-page mx-auto max-w-[1440px] px-7 py-6">
            {children}
          </div>
        </main>
      </div>
      <CommandPalette />
      <Toasts />
    </div>
  );
}
