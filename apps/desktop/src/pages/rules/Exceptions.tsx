// Exceptions: suppress findings by fingerprint, rule or path. Values and reasons are user input
// and are rendered as plain text.

import { Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Badge, Button, Card, cx, EmptyState, Input, Notice, Segmented, Skeleton } from "../../components/ui";
import { useLang, useT } from "../../i18n";
import { api, errMsg } from "../../lib/api";
import { dateOnly } from "../../lib/format";
import type { Exception } from "../../lib/types";
import { useAppStore } from "../../store/app";
import { exceptionProblem, isExpired, type ExceptionKind } from "./helpers";

const KINDS: readonly ExceptionKind[] = ["fingerprint", "rule", "path"];

export function Exceptions() {
  const t = useT();
  const lang = useLang();
  const toast = useAppStore((s) => s.toast);
  const refresh = useAppStore((s) => s.refresh);
  const [items, setItems] = useState<Exception[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<ExceptionKind>("fingerprint");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [expires, setExpires] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems(await api.exceptions());
      setError(null);
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const problem = exceptionProblem(kind, value, expires);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (problem) return;
    setBusy(true);
    try {
      const v = kind === "fingerprint" ? value.trim().toLowerCase() : value.trim();
      await api.addException(kind, v, reason.trim(), expires || undefined);
      setValue("");
      setReason("");
      setExpires("");
      setTouched(false);
      toast(t("rules.exceptions.added"), "success");
      await load();
      void refresh();
    } catch (err) {
      toast(t("rules.exceptions.failed", { error: errMsg(err) }), "error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    try {
      await api.removeException(id);
      toast(t("rules.exceptions.removed"), "success");
      await load();
      void refresh();
    } catch (err) {
      toast(errMsg(err), "error");
    }
  };

  const th = "px-4 py-2.5 text-left text-[11px] font-medium uppercase tracking-[0.06em] text-fg-subtle";

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <Card title={t("rules.exceptions.title")} subtitle={t("rules.exceptions.subtitle")} padded={false}>
        {error && (
          <div className="p-5">
            <Notice tone="danger">{error}</Notice>
          </div>
        )}
        {!items && !error ? (
          <div className="space-y-2 p-5">
            <Skeleton className="h-9" />
            <Skeleton className="h-9" />
          </div>
        ) : items && items.length === 0 ? (
          <EmptyState icon={ShieldCheck} title={t("rules.exceptions.empty")} body={t("rules.exceptions.emptyBody")} />
        ) : items ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <caption className="sr-only">{t("rules.exceptions.caption")}</caption>
              <thead>
                <tr className="border-y border-line">
                  <th scope="col" className={th}>
                    {t("rules.exceptions.kind")}
                  </th>
                  <th scope="col" className={th}>
                    {t("rules.exceptions.value")}
                  </th>
                  <th scope="col" className={th}>
                    {t("rules.exceptions.reason")}
                  </th>
                  <th scope="col" className={th}>
                    {t("rules.exceptions.expires")}
                  </th>
                  <th scope="col" className={th}>
                    {t("rules.exceptions.created")}
                  </th>
                  <th scope="col" className={cx(th, "w-12")}>
                    <span className="sr-only">{t("rules.exceptions.remove")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((x) => {
                  const expired = isExpired(x);
                  return (
                    <tr key={x.id} className={cx("border-b border-line/60 align-top last:border-0", expired && "text-fg-muted")}>
                      <td className="px-4 py-2.5">
                        <Badge tone={x.kind === "fingerprint" ? "accent" : x.kind === "rule" ? "sky" : "neutral"}>{t(`rules.exceptions.kinds.${x.kind}`)}</Badge>
                      </td>
                      <td className="max-w-[320px] px-4 py-2.5">
                        <code className="spd-mono break-all text-[12px]">{x.value}</code>
                      </td>
                      <td className="max-w-[320px] whitespace-pre-wrap break-words px-4 py-2.5 text-fg-muted">{x.reason || "—"}</td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {x.expires_at ? (
                          <span className="inline-flex items-center gap-1.5">
                            {dateOnly(x.expires_at, lang)}
                            {expired && <Badge tone="warn">{t("rules.exceptions.expired")}</Badge>}
                          </span>
                        ) : (
                          <span className="text-fg-muted">{t("rules.exceptions.never")}</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-fg-muted">{dateOnly(x.created_at, lang)}</td>
                      <td className="px-2 py-1.5">
                        <button
                          type="button"
                          aria-label={t("rules.exceptions.removeLabel", { value: x.value })}
                          title={t("rules.exceptions.remove")}
                          onClick={() => void remove(x.id)}
                          className="inline-flex size-8 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-critical/10 hover:text-critical"
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>

      <Card title={t("rules.exceptions.addTitle")}>
        <form className="space-y-3.5 pt-2" onSubmit={(e) => void submit(e)} noValidate>
          <Segmented
            label={t("rules.exceptions.kind")}
            value={kind}
            onChange={(k) => {
              setKind(k);
              setTouched(false);
            }}
            options={KINDS.map((k) => ({ value: k, label: t(`rules.exceptions.kinds.${k}`) }))}
          />
          <p className="text-xs leading-relaxed text-fg-muted">{t(`rules.exceptions.kindHint.${kind}`)}</p>
          <Input
            label={t(`rules.exceptions.valueLabel.${kind}`)}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="spd-mono"
            spellCheck={false}
            autoComplete="off"
            maxLength={1024}
            aria-invalid={touched && problem !== null && problem !== "expiry"}
          />
          <Input label={t("rules.exceptions.reasonLabel")} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("rules.exceptions.reasonPlaceholder")} maxLength={500} />
          <Input label={t("rules.exceptions.expiresLabel")} type="date" value={expires} onChange={(e) => setExpires(e.target.value)} aria-invalid={touched && problem === "expiry"} />
          {touched && problem && (
            <p role="alert" className="text-xs text-critical">
              {t(`rules.exceptions.problem.${problem}`)}
            </p>
          )}
          <Button type="submit" variant="primary" icon={Plus} loading={busy} disabled={busy}>
            {t("rules.exceptions.add")}
          </Button>
        </form>
      </Card>
    </div>
  );
}
