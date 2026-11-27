// Shared state for "what will be scanned": discovery (metadata only), the persisted selection and
// the default thread count. Used by the AI Sources page and the onboarding wizard.

import { useCallback, useEffect, useRef, useState } from "react";
import { api, errMsg } from "../../lib/api";
import type { SourceSummary } from "../../lib/types";
import { parseThreads, SETTING } from "../settings/parse";
import { EMPTY_SELECTION, parseSelection, serializeSelection, type ScanSelection } from "./selection";

export interface ScanSetup {
  sources: SourceSummary[] | null;
  loading: boolean;
  error: string | null;
  selection: ScanSelection;
  threads: number;
  setSelection: (s: ScanSelection) => void;
  setThreads: (n: number) => void;
  reload: () => Promise<void>;
}

export function useScanSetup(): ScanSetup {
  const [sources, setSources] = useState<SourceSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selection, setSel] = useState<ScanSelection>(EMPTY_SELECTION);
  const [threads, setThr] = useState(0);
  const alive = useRef(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [found, rawSel, rawThreads] = await Promise.all([
        api.discover(),
        api.getSetting(SETTING.scanSelection).catch(() => null),
        api.getSetting(SETTING.scanThreads).catch(() => null),
      ]);
      if (!alive.current) return;
      setSources(found);
      setSel(parseSelection(rawSel));
      setThr(parseThreads(rawThreads));
      setError(null);
    } catch (e) {
      if (!alive.current) return;
      setError(errMsg(e));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void reload();
    return () => {
      alive.current = false;
    };
  }, [reload]);

  const setSelection = useCallback((s: ScanSelection) => {
    setSel(s);
    api.setSetting(SETTING.scanSelection, serializeSelection(s)).catch((e: unknown) => {
      if (alive.current) setError(errMsg(e));
    });
  }, []);

  const setThreads = useCallback((n: number) => {
    setThr(n);
    api.setSetting(SETTING.scanThreads, String(n)).catch((e: unknown) => {
      if (alive.current) setError(errMsg(e));
    });
  }, []);

  return { sources, loading, error, selection, threads, setSelection, setThreads, reload };
}
