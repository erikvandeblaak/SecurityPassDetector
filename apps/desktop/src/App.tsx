import { AlertTriangle } from "lucide-react";
import { lazy, Suspense, useEffect, type ComponentType } from "react";
import { FindingDrawer } from "./components/FindingDrawer";
import { EmptyState, Skeleton } from "./components/ui";
import { useT } from "./i18n";
import { Shell } from "./layout/Shell";
import { useAppStore, type Route } from "./store/app";

const pages: Record<Route, ComponentType> = {
  overview: lazy(() => import("./pages/Overview")),
  findings: lazy(() => import("./pages/Findings")),
  sources: lazy(() => import("./pages/Sources")),
  projects: lazy(() => import("./pages/Projects")),
  sessions: lazy(() => import("./pages/Projects")),
  live: lazy(() => import("./pages/Live")),
  exposure: lazy(() => import("./pages/Exposure")),
  privacy: lazy(() => import("./pages/Privacy")),
  rules: lazy(() => import("./pages/Rules")),
  remediation: lazy(() => import("./pages/Remediation")),
  reports: lazy(() => import("./pages/Reports")),
  diagnostics: lazy(() => import("./pages/Diagnostics")),
  settings: lazy(() => import("./pages/Settings")),
  about: lazy(() => import("./pages/About")),
};

const Onboarding = lazy(() => import("./pages/Onboarding"));

function PageFallback() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-9 w-72" />
      <div className="grid grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
      <Skeleton className="h-72" />
    </div>
  );
}

/** Applies the theme preference (incl. "system") to <html data-theme>. */
function useThemeEffect() {
  const theme = useAppStore((s) => s.theme);
  const lang = useAppStore((s) => s.lang);
  useEffect(() => {
    const apply = () => {
      const dark = theme === "system" ? window.matchMedia("(prefers-color-scheme: dark)").matches : theme === "dark";
      document.documentElement.dataset.theme = dark ? "dark" : "light";
    };
    apply();
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
}

export default function App() {
  const t = useT();
  const route = useAppStore((s) => s.route);
  const init = useAppStore((s) => s.init);
  const onboarded = useAppStore((s) => s.onboarded);
  const loadError = useAppStore((s) => s.loadError);
  const info = useAppStore((s) => s.info);
  useThemeEffect();
  useEffect(() => {
    void init();
  }, [init]);

  if (loadError === "backend") {
    return <EmptyState icon={AlertTriangle} title={t("misc.backendUnavailable")} body="Start the application with `npm run tauri dev`." />;
  }
  if (!onboarded) {
    return (
      <Suspense fallback={null}>
        <Onboarding />
      </Suspense>
    );
  }
  const Page = pages[route];
  return (
    <Shell>
      <Suspense fallback={<PageFallback />}>{info ? <Page /> : <PageFallback />}</Suspense>
      <FindingDrawer />
    </Shell>
  );
}
