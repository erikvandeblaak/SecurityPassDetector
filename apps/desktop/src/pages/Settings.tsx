// Settings. Language / theme live in the store (localStorage); everything else is persisted by
// the backend through get_setting / set_setting.

import { ChevronDown, Languages, Monitor, Moon, Settings as SettingsIcon, Sun, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button, Card, Dialog, Notice, PageHeader, Segmented, Toggle } from "../components/ui";
import { useT } from "../i18n";
import { api, errMsg } from "../lib/api";
import { useAppStore, type Lang, type ThemePref } from "../store/app";
import { DEBOUNCE_CHOICES, DEBOUNCE_DEFAULT, hardwareThreads, parseBool, parseDebounce, parseThreads, SETTING, threadChoices } from "./settings/parse";

function SettingRow({ label, labelId, hint, children }: { label: string; labelId?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-2 border-b border-line/60 py-4 first:pt-2 last:border-0 last:pb-1">
      <div className="min-w-0 max-w-xl flex-1">
        <div id={labelId} className="text-sm font-medium">
          {label}
        </div>
        {hint && <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** Native select labelled by the row's visible label. */
function RowSelect({ labelledBy, value, onChange, options }: { labelledBy: string; value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }> }) {
  return (
    <span className="relative block w-44">
      <select
        aria-labelledby={labelledBy}
        value={value}
        onChange={(e) => onChange(e.target.value)}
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
  );
}

export default function Settings() {
  const t = useT();
  const lang = useAppStore((s) => s.lang);
  const theme = useAppStore((s) => s.theme);
  const setLang = useAppStore((s) => s.setLang);
  const setTheme = useAppStore((s) => s.setTheme);
  const info = useAppStore((s) => s.info);
  const scanning = useAppStore((s) => s.scan.running);
  const setDemo = useAppStore((s) => s.setDemo);
  const refresh = useAppStore((s) => s.refresh);
  const toast = useAppStore((s) => s.toast);

  const demo = info?.demo ?? false;
  const [closeToTray, setCloseToTray] = useState(false);
  const [debounce, setDebounce] = useState(DEBOUNCE_DEFAULT);
  const [threads, setThreads] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [purging, setPurging] = useState(false);

  // Settings live in the active database, which changes with demo mode: reload on switch.
  useEffect(() => {
    let alive = true;
    Promise.all([api.getSetting(SETTING.closeToTray), api.getSetting(SETTING.monitorDebounceMs), api.getSetting(SETTING.scanThreads)])
      .then(([tray, deb, thr]) => {
        if (!alive) return;
        setCloseToTray(parseBool(tray));
        setDebounce(parseDebounce(deb));
        setThreads(parseThreads(thr));
        setLoadError(null);
      })
      .catch((e: unknown) => {
        if (alive) setLoadError(errMsg(e));
      });
    return () => {
      alive = false;
    };
  }, [demo]);

  /** Optimistic update; rolls back and reports when the backend refuses. */
  const persist = <V,>(key: string, value: V, stored: string, apply: (v: V) => void, previous: V) => {
    apply(value);
    api.setSetting(key, stored).catch((e: unknown) => {
      apply(previous);
      toast(t("settings.saveFailed", { error: errMsg(e) }), "error");
    });
  };

  const switchDemo = async (v: boolean) => {
    setDemoBusy(true);
    await setDemo(v);
    setDemoBusy(false);
  };

  const purge = async () => {
    setPurging(true);
    try {
      await api.purgeData();
      await refresh();
      setConfirm(false);
      toast(t("settings.danger.done"), "success");
    } catch (e) {
      toast(t("settings.danger.failed", { error: errMsg(e) }), "error");
    } finally {
      setPurging(false);
    }
  };

  const debounceOptions = useMemo(() => {
    const values = DEBOUNCE_CHOICES.includes(debounce) ? DEBOUNCE_CHOICES : [...DEBOUNCE_CHOICES, debounce].sort((a, b) => a - b);
    return values.map((ms) => ({ value: String(ms), label: ms < 1000 ? t("settings.scanning.debounceMs", { n: ms }) : t("settings.scanning.debounceS", { n: ms / 1000 }) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- labels depend on the language only
  }, [debounce, lang]);

  const threadOptions = useMemo(
    () => threadChoices(hardwareThreads(), threads).map((n) => ({ value: String(n), label: n === 0 ? t("settings.scanning.threadsAuto") : t("settings.scanning.threadsN", { n }) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- labels depend on the language only
    [threads, lang],
  );

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader icon={SettingsIcon} title={t("settings.title")} subtitle={t("settings.subtitle")} />
      {loadError && <Notice tone="danger">{t("settings.loadFailed", { error: loadError })}</Notice>}

      <Card title={t("settings.appearance.title")}>
        <SettingRow label={t("settings.appearance.language")} hint={t("settings.appearance.languageHint")}>
          <Segmented<Lang>
            label={t("settings.appearance.language")}
            value={lang}
            onChange={setLang}
            options={[
              { value: "en", label: t("settings.appearance.english"), icon: Languages },
              { value: "nl", label: t("settings.appearance.dutch"), icon: Languages },
            ]}
          />
        </SettingRow>
        <SettingRow label={t("settings.appearance.theme")} hint={t("settings.appearance.themeHint")}>
          <Segmented<ThemePref>
            label={t("settings.appearance.theme")}
            value={theme}
            onChange={setTheme}
            options={[
              { value: "dark", label: t("theme.dark"), icon: Moon },
              { value: "light", label: t("theme.light"), icon: Sun },
              { value: "system", label: t("theme.system"), icon: Monitor },
            ]}
          />
        </SettingRow>
      </Card>

      <Card title={t("settings.behaviour.title")}>
        <div className="space-y-5 pt-2">
          <Toggle
            checked={closeToTray}
            onChange={(v) => persist(SETTING.closeToTray, v, v ? "true" : "false", setCloseToTray, closeToTray)}
            label={t("settings.behaviour.closeToTray")}
            description={t("settings.behaviour.closeToTrayHint")}
          />
          <Toggle
            checked={demo}
            disabled={scanning || demoBusy}
            onChange={(v) => void switchDemo(v)}
            label={t("settings.behaviour.demo")}
            description={scanning ? t("settings.behaviour.demoBusy") : t("settings.behaviour.demoHint")}
          />
          <p className="sr-only" role="status">
            {demo ? t("settings.behaviour.demoOn") : t("settings.behaviour.demoOff")}
          </p>
        </div>
      </Card>

      <Card title={t("settings.scanning.title")}>
        <SettingRow label={t("settings.scanning.debounce")} labelId="settings-debounce" hint={t("settings.scanning.debounceHint")}>
          <RowSelect
            labelledBy="settings-debounce"
            value={String(debounce)}
            onChange={(v) => persist(SETTING.monitorDebounceMs, parseDebounce(v), String(parseDebounce(v)), setDebounce, debounce)}
            options={debounceOptions}
          />
        </SettingRow>
        <SettingRow label={t("settings.scanning.threads")} labelId="settings-threads" hint={t("settings.scanning.threadsHint")}>
          <RowSelect
            labelledBy="settings-threads"
            value={String(threads)}
            onChange={(v) => persist(SETTING.scanThreads, parseThreads(v), String(parseThreads(v)), setThreads, threads)}
            options={threadOptions}
          />
        </SettingRow>
      </Card>

      <Card title={t("settings.data.title")}>
        <SettingRow label={t("settings.data.location")} hint={t("settings.data.locationHint")}>
          <code className="spd-mono block max-w-md select-all break-all rounded-lg border border-line bg-surface-2 px-3 py-2 text-[12px] text-fg">{info?.data_dir ?? t("settings.data.unknown")}</code>
        </SettingRow>
      </Card>

      <section className="spd-card border-critical/35 p-5" aria-labelledby="settings-danger-title">
        <h2 id="settings-danger-title" className="text-[13px] font-semibold tracking-tight text-critical">
          {t("settings.danger.title")}
        </h2>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-fg-muted">{t("settings.danger.body")}</p>
        <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-fg-muted">{t("settings.danger.sourcesUntouched")}</p>
        <Button className="mt-4" variant="danger" icon={Trash2} disabled={scanning} onClick={() => setConfirm(true)}>
          {t("settings.danger.button")}
        </Button>
      </section>

      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={t("settings.danger.confirmTitle")}
        footer={
          <>
            <Button onClick={() => setConfirm(false)} disabled={purging}>
              {t("actions.cancel")}
            </Button>
            <Button variant="danger" icon={Trash2} loading={purging} disabled={purging} onClick={() => void purge()}>
              {t("settings.danger.confirm")}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-[13px] leading-relaxed">
          <p>{t("settings.danger.confirmBody")}</p>
          {demo && <Notice tone="warn">{t("settings.danger.demoScope")}</Notice>}
          <Notice tone="success">{t("settings.danger.sourcesUntouched")}</Notice>
          <Notice tone="warn">{t("settings.danger.secureDelete")}</Notice>
        </div>
      </Dialog>
    </div>
  );
}
