// Custom rule editor. The text is only ever sent to the backend validator / writer and shown
// back as plain text; nothing here is evaluated in the webview.

import { CheckCircle2, FileCode2, RotateCcw, Save, ShieldAlert } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Button, Card, cx, Notice } from "../../components/ui";
import { useT } from "../../i18n";
import { api, errMsg } from "../../lib/api";
import { bytes } from "../../lib/format";
import type { ValidationResult } from "../../lib/types";
import { useAppStore } from "../../store/app";
import { CUSTOM_TEMPLATE, groupErrors, RULE_FILE_LIMIT, utf8Length } from "./helpers";

export function CustomEditor({ savedText, customPath, onSaved }: { savedText: string; customPath: string; onSaved: () => void }) {
  const t = useT();
  const toast = useAppStore((s) => s.toast);
  const id = useId();
  const [text, setText] = useState(savedText);
  const [result, setResult] = useState<ValidationResult | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState<"validate" | "save" | null>(null);

  const size = useMemo(() => utf8Length(text), [text]);
  const tooLarge = size > RULE_FILE_LIMIT;
  const dirty = text !== savedText;
  const errors = useMemo(() => (result ? groupErrors(result.errors) : []), [result]);

  const edit = (next: string) => {
    setText(next);
    setResult(null);
    setFailure(null);
  };

  const run = async (kind: "validate" | "save") => {
    setBusy(kind);
    setFailure(null);
    try {
      const r = kind === "save" ? await api.saveCustomRules(text) : await api.validateCustomRules(text);
      setResult(r);
      if (kind === "save" && r.valid) {
        toast(t("rules.custom.saved"), "success");
        onSaved();
      }
    } catch (e) {
      setResult(null);
      setFailure(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <Card title={t("rules.custom.title")} subtitle={t("rules.custom.subtitle")}>
        <div className="space-y-3 pt-2">
          <Notice tone="warn" icon={ShieldAlert}>
            {t("rules.custom.warning")}
          </Notice>

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={id} className="text-xs font-medium text-fg-muted">
                {t("rules.custom.editorLabel")}
              </label>
              <span className={cx("text-xs tabular-nums", tooLarge ? "text-critical" : "text-fg-subtle")}>
                {dirty && <span className="mr-2 text-medium">{t("rules.custom.unsaved")}</span>}
                {t("rules.custom.size", { size: bytes(size) })}
              </span>
            </div>
            <textarea
              id={id}
              value={text}
              onChange={(e) => edit(e.target.value)}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              rows={22}
              wrap="off"
              aria-invalid={result ? !result.valid : undefined}
              aria-describedby={`${id}-result`}
              className="spd-mono block w-full resize-y rounded-xl border border-line bg-surface-2 p-3.5 text-[12.5px] leading-relaxed text-fg outline-none transition-colors placeholder:text-fg-subtle focus:border-accent"
              placeholder={'[[rule]]\nid = "my-rule"\n…'}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <Button icon={FileCode2} onClick={() => edit(text.trim() ? `${text.replace(/\s+$/, "")}\n\n${CUSTOM_TEMPLATE}` : CUSTOM_TEMPLATE)}>
                {t("rules.custom.insertTemplate")}
              </Button>
              <Button variant="ghost" icon={RotateCcw} disabled={!dirty} onClick={() => edit(savedText)}>
                {t("rules.custom.revert")}
              </Button>
            </div>
            <div className="flex gap-2">
              <Button icon={CheckCircle2} disabled={tooLarge || busy !== null} loading={busy === "validate"} onClick={() => void run("validate")}>
                {t("rules.custom.validate")}
              </Button>
              <Button variant="primary" icon={Save} disabled={tooLarge || busy !== null || !dirty} loading={busy === "save"} onClick={() => void run("save")}>
                {t("rules.custom.save")}
              </Button>
            </div>
          </div>

          <div id={`${id}-result`} role="status" aria-live="polite" className="space-y-2">
            {tooLarge && <Notice tone="danger">{t("rules.custom.tooLarge")}</Notice>}
            {failure && <Notice tone="danger">{t("rules.custom.failed", { error: failure })}</Notice>}
            {result?.valid && <Notice tone="success">{result.rules > 0 ? t("rules.custom.valid", { n: result.rules }) : t("rules.custom.validEmpty")}</Notice>}
            {result && !result.valid && (
              <Notice tone="danger">
                <p className="font-medium">{t("rules.custom.invalid", { n: result.errors.length })}</p>
                <ul className="mt-2 space-y-2">
                  {errors.map((g) => (
                    <li key={g.ruleId || "file"}>
                      <span className="spd-mono text-[12px] font-semibold">{g.ruleId ? t("rules.custom.ruleError", { id: g.ruleId }) : t("rules.custom.fileError")}</span>
                      <ul className="mt-0.5 list-disc space-y-0.5 pl-5 text-fg-muted">
                        {g.messages.map((m, i) => (
                          <li key={i} className="whitespace-pre-wrap break-words">
                            {m}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              </Notice>
            )}
          </div>
        </div>
      </Card>

      <div className="space-y-5">
        <Card title={t("rules.custom.path")}>
          <code className="spd-mono block break-all pt-1 text-[12px] text-fg-muted">{customPath}</code>
        </Card>
        <Card title={t("rules.custom.formatTitle")}>
          <p className="pt-1 text-[13px] leading-relaxed text-fg-muted">{t("rules.custom.formatBody")}</p>
        </Card>
      </div>
    </div>
  );
}
