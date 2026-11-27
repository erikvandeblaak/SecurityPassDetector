// Global application state (zustand). Holds only masked data from the backend. UI preferences
// (language, theme, onboarding) are persisted in localStorage — never findings or secrets.

import { create } from "zustand";
import { api, errMsg, inTauri, onProgress, onScanError, onScanFinished } from "../lib/api";
import type {
  AgentId,
  AppInfo,
  Origin,
  Progress,
  RemediationStatus,
  ScanFinished,
  ScanOptions,
  Severity,
  Snapshot,
} from "../lib/types";

export type Route =
  | "overview"
  | "findings"
  | "sources"
  | "projects"
  | "sessions"
  | "live"
  | "exposure"
  | "privacy"
  | "rules"
  | "remediation"
  | "reports"
  | "diagnostics"
  | "settings"
  | "about";

export const ROUTES: Route[] = [
  "overview",
  "findings",
  "sources",
  "projects",
  "sessions",
  "live",
  "exposure",
  "privacy",
  "rules",
  "remediation",
  "reports",
  "diagnostics",
  "settings",
  "about",
];

export type ThemePref = "dark" | "light" | "system";
export type Lang = "en" | "nl";

/** Filters of the Findings Explorer; charts and other pages set these and navigate there. */
export interface FindingFilter {
  search?: string;
  severity?: Severity[];
  agent?: AgentId[];
  category?: string[];
  origin?: Origin[];
  status?: RemediationStatus[];
  project?: string;
  session?: string;
  fingerprint?: string;
  ruleId?: string;
  privacy?: boolean;
  /** ISO date (inclusive) */
  from?: string;
  to?: string;
}

export interface Toast {
  id: number;
  kind: "info" | "success" | "warning" | "error";
  text: string;
}

interface ScanState {
  running: boolean;
  progress: Progress | null;
  last: ScanFinished | null;
  error: string | null;
  mode: ScanOptions["mode"] | null;
}

interface AppState {
  route: Route;
  lang: Lang;
  theme: ThemePref;
  onboarded: boolean;
  info: AppInfo | null;
  snapshot: Snapshot | null;
  loading: boolean;
  loadError: string | null;
  scan: ScanState;
  filter: FindingFilter;
  selectedFinding: string | null;
  paletteOpen: boolean;
  toasts: Toast[];

  navigate: (r: Route) => void;
  goFindings: (f: FindingFilter) => void;
  setFilter: (f: FindingFilter) => void;
  openFinding: (id: string | null) => void;
  setLang: (l: Lang) => void;
  setTheme: (t: ThemePref) => void;
  setOnboarded: (v: boolean) => void;
  setPalette: (v: boolean) => void;
  toast: (text: string, kind?: Toast["kind"]) => void;
  dismissToast: (id: number) => void;
  init: () => Promise<void>;
  refresh: () => Promise<void>;
  startScan: (o: ScanOptions) => Promise<void>;
  cancelScan: () => Promise<void>;
  setDemo: (v: boolean) => Promise<void>;
}

const LS = {
  lang: "spd.lang",
  theme: "spd.theme",
  onboarded: "spd.onboarded",
};

function readLS(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLS(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: preference is not persisted */
  }
}

function initialLang(): Lang {
  const s = readLS(LS.lang);
  if (s === "en" || s === "nl") return s;
  return typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("nl") ? "nl" : "en";
}

function initialTheme(): ThemePref {
  const s = readLS(LS.theme);
  return s === "light" || s === "dark" || s === "system" ? s : "dark";
}

let toastSeq = 0;
let listening = false;

export const useAppStore = create<AppState>((set, get) => ({
  route: "overview",
  lang: initialLang(),
  theme: initialTheme(),
  onboarded: readLS(LS.onboarded) === "1",
  info: null,
  snapshot: null,
  loading: false,
  loadError: null,
  scan: { running: false, progress: null, last: null, error: null, mode: null },
  filter: {},
  selectedFinding: null,
  paletteOpen: false,
  toasts: [],

  navigate: (route) => set({ route, paletteOpen: false }),
  goFindings: (filter) => set({ filter, route: "findings", paletteOpen: false }),
  setFilter: (filter) => set({ filter }),
  openFinding: (selectedFinding) => set({ selectedFinding }),
  setLang: (lang) => {
    writeLS(LS.lang, lang);
    document.documentElement.lang = lang;
    set({ lang });
  },
  setTheme: (theme) => {
    writeLS(LS.theme, theme);
    set({ theme });
  },
  setOnboarded: (v) => {
    writeLS(LS.onboarded, v ? "1" : "0");
    set({ onboarded: v });
  },
  setPalette: (paletteOpen) => set({ paletteOpen }),
  toast: (text, kind = "info") => {
    const id = ++toastSeq;
    set({ toasts: [...get().toasts, { id, kind, text }].slice(-4) });
    window.setTimeout(() => get().dismissToast(id), kind === "error" ? 9000 : 5000);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),

  init: async () => {
    if (!inTauri()) {
      set({ loadError: "backend" });
      return;
    }
    if (!listening) {
      listening = true;
      await onProgress((p) => set({ scan: { ...get().scan, running: true, progress: p } }));
      await onScanFinished((r) => {
        set({ scan: { ...get().scan, running: false, last: r, error: null } });
        void get().refresh();
      });
      await onScanError((msg) => set({ scan: { ...get().scan, running: false, error: msg } }));
    }
    try {
      const [info, running] = await Promise.all([api.appInfo(), api.scanRunning()]);
      set({ info, scan: { ...get().scan, running } });
    } catch (e) {
      set({ loadError: errMsg(e) });
    }
    await get().refresh();
  },

  refresh: async () => {
    set({ loading: true });
    try {
      const snapshot = await api.snapshot();
      set({ snapshot, loading: false, loadError: null });
    } catch (e) {
      set({ loading: false, loadError: errMsg(e) });
    }
  },

  startScan: async (o) => {
    set({ scan: { running: true, progress: null, last: get().scan.last, error: null, mode: o.mode } });
    try {
      await api.startScan(o);
    } catch (e) {
      set({ scan: { ...get().scan, running: false, error: errMsg(e) } });
      get().toast(errMsg(e), "error");
    }
  },

  cancelScan: async () => {
    try {
      await api.cancelScan();
    } catch (e) {
      get().toast(errMsg(e), "error");
    }
  },

  setDemo: async (v) => {
    try {
      await api.setDemo(v);
      const info = await api.appInfo();
      set({ info, snapshot: null, filter: {}, selectedFinding: null });
      await get().refresh();
    } catch (e) {
      get().toast(errMsg(e), "error");
    }
  },
}));
