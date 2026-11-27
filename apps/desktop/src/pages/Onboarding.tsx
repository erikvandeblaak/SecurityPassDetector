// First-run wizard (full screen, shown before the Shell). Seven steps: welcome, privacy promise,
// discovery, selection, preferences, first scan and the security overview. Discovery reads
// metadata only; nothing is scanned until the user starts the scan on step 6.

import "./onboarding/onboarding.css";

import { ArrowLeft, ArrowRight, Check, Languages, Monitor, Moon, Sun, WifiOff } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Logo } from "../components/Logo";
import { Badge, Button, cx, Kbd, Segmented } from "../components/ui";
import { useT } from "../i18n";
import type { ScanFinished, ScanMode } from "../lib/types";
import { useAppStore, type Lang, type ThemePref } from "../store/app";
import { CATEGORIES, DiscoveryStep, OverviewStep, PreferencesStep, PrivacyStep, ScanStep, SelectionStep, WelcomeStep, type Category, type ScanPhase } from "./onboarding/Steps";
import { clampStep, isEditingTarget, stepForKey, STEPS } from "./onboarding/wizard";
import { buildScanOptions, selectionTotals } from "./sources/selection";
import { useScanSetup } from "./sources/useScanSetup";

const SCAN_STEP = STEPS.indexOf("scan");
const LAST_STEP = STEPS.length - 1;

export default function Onboarding() {
  const t = useT();
  const lang = useAppStore((s) => s.lang);
  const theme = useAppStore((s) => s.theme);
  const setLang = useAppStore((s) => s.setLang);
  const setTheme = useAppStore((s) => s.setTheme);
  const setOnboarded = useAppStore((s) => s.setOnboarded);
  const navigate = useAppStore((s) => s.navigate);
  const goFindings = useAppStore((s) => s.goFindings);
  const scan = useAppStore((s) => s.scan);
  const startScan = useAppStore((s) => s.startScan);
  const cancelScan = useAppStore((s) => s.cancelScan);
  const snapshot = useAppStore((s) => s.snapshot);
  const demo = useAppStore((s) => s.info?.demo ?? false);
  const setDemo = useAppStore((s) => s.setDemo);

  const setup = useScanSetup();
  const { sources, selection, threads, reload } = setup;

  const [step, setStep] = useState(0);
  const [visited, setVisited] = useState(0);
  const [dir, setDir] = useState<"forward" | "back">("forward");
  const [mode, setMode] = useState<ScanMode>("full");
  const [categories, setCategories] = useState<Category[]>([...CATEGORIES]);
  const [demoBusy, setDemoBusy] = useState(false);
  const [autoStart, setAutoStart] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  /** `scan.last` at the moment this wizard started a scan; undefined = no scan started here. */
  const [baseline, setBaseline] = useState<ScanFinished | null | undefined>(undefined);
  const heading = useRef<HTMLHeadingElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const totals = useMemo(() => selectionTotals(selection, sources ?? [], mode), [selection, sources, mode]);
  const options = useMemo(
    () => buildScanOptions(selection, sources ?? [], mode, { threads, categories: categories.length === CATEGORIES.length ? [] : categories }),
    [selection, sources, mode, threads, categories],
  );

  const phase: ScanPhase = scan.running ? "running" : baseline === undefined ? "idle" : scan.error ? "error" : scan.last && scan.last !== baseline ? (scan.last.cancelled ? "cancelled" : "done") : "idle";
  const locked = scan.running || demoBusy;

  const go = useCallback(
    (target: number) => {
      const next = clampStep(target);
      if (next === step || locked) return;
      setDir(next > step ? "forward" : "back");
      setStep(next);
      setVisited((v) => Math.max(v, next));
    },
    [step, locked],
  );

  const finish = useCallback(() => {
    setOnboarded(true);
    navigate("overview");
  }, [setOnboarded, navigate]);

  const review = useCallback(() => {
    setOnboarded(true);
    goFindings({});
  }, [setOnboarded, goFindings]);

  const launch = useCallback(() => {
    if (!options || scan.running) return;
    setCancelling(false);
    setBaseline(scan.last);
    void startScan(options);
  }, [options, scan.running, scan.last, startScan]);

  const cancel = useCallback(() => {
    setCancelling(true);
    void cancelScan();
  }, [cancelScan]);

  const exploreDemo = useCallback(async () => {
    setDemoBusy(true);
    await setDemo(true);
    const ok = useAppStore.getState().info?.demo ?? false;
    if (ok) await reload();
    setDemoBusy(false);
    if (!ok) return;
    setDir("forward");
    setStep(SCAN_STEP);
    setVisited((v) => Math.max(v, SCAN_STEP));
    setAutoStart(true);
  }, [setDemo, reload]);

  // Demo path: start the scan as soon as the synthetic sources are discovered.
  useEffect(() => {
    if (!autoStart || step !== SCAN_STEP || !options || scan.running) return;
    setAutoStart(false);
    launch();
  }, [autoStart, step, options, scan.running, launch]);

  // Move focus to the step heading and scroll to the top on every step change.
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  // Keyboard: ← / → (or PageUp / PageDown) move between steps unless a control is using them.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || isEditingTarget(e.target)) return;
      const next = stepForKey(e.key, step, !locked);
      if (next === null) return;
      e.preventDefault();
      go(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, locked, go]);

  const id = STEPS[step] ?? "welcome";
  const nextLabel =
    id === "welcome" ? t("onboarding.welcome.start") : id === "privacy" ? t("onboarding.privacy.agree") : id === "scan" ? (phase === "done" || phase === "cancelled" ? t("onboarding.scan.viewResults") : t("actions.skip")) : id === "overview" ? t("onboarding.overview.cta") : t("actions.next");

  return (
    <div className="ob-root flex h-full overflow-hidden text-fg">
      <div className="ob-backdrop" aria-hidden />

      <aside className="hidden w-[292px] shrink-0 flex-col border-r border-line bg-surface/60 backdrop-blur-md lg:flex">
        <div className="flex items-center gap-3 px-6 pb-2 pt-7">
          <Logo className="h-9 w-auto text-fg" />
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold tracking-tight">{t("app.name")}</div>
            <div className="truncate text-[11px] text-fg-muted">{t("onboarding.title")}</div>
          </div>
        </div>

        <nav aria-label={t("onboarding.stepper")} className="min-h-0 flex-1 overflow-y-auto px-4 py-6">
          <ol className="relative">
            {STEPS.map((s, i) => {
              const current = i === step;
              const done = i < step;
              const reachable = i <= visited && !locked;
              return (
                <li key={s} className="relative pb-1.5 last:pb-0">
                  {i < LAST_STEP && <span className={cx("absolute left-[27px] top-10 h-[calc(100%-34px)] w-px", done ? "bg-accent/60" : "bg-line")} aria-hidden />}
                  <button
                    type="button"
                    disabled={!reachable && !current}
                    aria-current={current ? "step" : undefined}
                    onClick={() => go(i)}
                    className={cx(
                      "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors",
                      current ? "bg-accent-soft" : reachable ? "hover:bg-surface-2" : "cursor-default",
                    )}
                  >
                    <span
                      className={cx(
                        "flex size-[30px] shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums transition-colors",
                        current ? "border-accent bg-accent text-[#04201d]" : done ? "border-accent/60 bg-accent-soft text-accent" : "border-line-strong bg-surface text-fg-muted",
                      )}
                      aria-hidden
                    >
                      {done ? <Check className="size-4" /> : i + 1}
                    </span>
                    <span className={cx("min-w-0 truncate text-[13px]", current ? "font-semibold text-fg" : done ? "text-fg" : "text-fg-muted")}>
                      {t(`onboarding.steps.${s}`)}
                      <span className="sr-only">{current ? ` (${t("onboarding.stepCurrent")})` : done ? ` (${t("onboarding.stepDone")})` : ""}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <div className="flex items-center gap-2 border-t border-line px-6 py-4 text-xs text-fg-muted">
          <WifiOff className="size-3.5 shrink-0 text-accent" aria-hidden />
          {t("misc.localOnly")}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 lg:px-10">
          <div className="flex items-center gap-3">
            <p className="text-xs font-medium tabular-nums text-fg-muted" aria-live="polite">
              {t("onboarding.stepOf", { n: step + 1, total: STEPS.length })}
              <span className="lg:hidden"> · {t(`onboarding.steps.${id}`)}</span>
            </p>
            {demo && <Badge tone="warn">{t("demo.badge")}</Badge>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented<Lang>
              label={t("onboarding.language")}
              value={lang}
              onChange={setLang}
              options={[
                { value: "en", label: "EN", icon: Languages },
                { value: "nl", label: "NL" },
              ]}
            />
            <Segmented<ThemePref>
              label={t("onboarding.theme")}
              value={theme}
              onChange={setTheme}
              options={[
                { value: "dark", label: t("theme.dark"), icon: Moon },
                { value: "light", label: t("theme.light"), icon: Sun },
                { value: "system", label: t("theme.system"), icon: Monitor },
              ]}
            />
            {step < LAST_STEP && (
              <Button variant="ghost" size="sm" onClick={finish} title={t("onboarding.skipHint")} disabled={demoBusy}>
                {t("onboarding.skip")}
              </Button>
            )}
          </div>
        </header>

        <div className="h-0.5 bg-line/60" aria-hidden>
          <div className="h-full bg-gradient-to-r from-accent to-sky transition-[width] duration-500" style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} />
        </div>

        <main ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
          <div key={id} data-dir={dir} className="ob-step mx-auto max-w-[920px] px-6 py-10 lg:px-10">
            {id === "welcome" && <WelcomeStep ref={heading} onStart={() => go(step + 1)} onDemo={() => void exploreDemo()} demoBusy={demoBusy} />}
            {id === "privacy" && <PrivacyStep ref={heading} />}
            {id === "discovery" && <DiscoveryStep ref={heading} sources={sources} loading={setup.loading} error={setup.error} onRetry={() => void reload()} />}
            {id === "selection" && <SelectionStep ref={heading} sources={sources} selection={selection} totals={totals} onChange={setup.setSelection} />}
            {id === "preferences" && <PreferencesStep ref={heading} mode={mode} onMode={setMode} categories={categories} onCategories={setCategories} threads={threads} onThreads={setup.setThreads} />}
            {id === "scan" && (
              <ScanStep
                ref={heading}
                phase={phase}
                progress={scan.progress}
                last={scan.last}
                error={scan.error}
                mode={mode}
                totals={totals}
                demo={demo}
                canStart={options !== null}
                cancelling={cancelling}
                onStart={launch}
                onCancel={cancel}
                onNext={() => go(step + 1)}
              />
            )}
            {id === "overview" && <OverviewStep ref={heading} snapshot={snapshot} onFinish={finish} onReview={review} />}
          </div>
        </main>

        <footer className="flex items-center justify-between gap-4 border-t border-line bg-surface/60 px-6 py-3.5 backdrop-blur-md lg:px-10">
          <Button variant="ghost" icon={ArrowLeft} onClick={() => go(step - 1)} disabled={step === 0 || locked}>
            {t("actions.back")}
          </Button>
          <p className="hidden items-center gap-2 text-xs text-fg-subtle md:flex">
            <Kbd>←</Kbd>
            <Kbd>→</Kbd>
            {t("onboarding.keyboard")}
          </p>
          <Button variant={id === "scan" && phase !== "done" && phase !== "cancelled" ? "secondary" : "primary"} onClick={() => (step === LAST_STEP ? finish() : go(step + 1))} disabled={locked}>
            {nextLabel}
            <ArrowRight className="size-4" aria-hidden />
          </Button>
        </footer>
      </div>
    </div>
  );
}
