// Central translation system. English is the source of truth; Dutch must provide every key
// (enforced by the `Dict` type and a unit test). Pages own their namespace in i18n/<lang>/<ns>.ts.

import { useAppStore } from "../store/app";
import { en } from "./en";
import { nl } from "./nl";

export type Lang = "en" | "nl";
export type Dict = typeof en;

type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : T[K] extends Record<string, unknown> ? Leaves<T[K], `${P}${K}.`> : never;
}[keyof T & string];

export type TKey = Leaves<Dict>;

const dicts: Record<Lang, Dict> = { en, nl };

function lookup(d: unknown, key: string): string | undefined {
  let cur: unknown = d;
  for (const part of key.split(".")) {
    if (cur && typeof cur === "object" && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof cur === "string" ? cur : undefined;
}

export function translate(lang: Lang, key: TKey | string, vars?: Record<string, string | number>): string {
  const raw = lookup(dicts[lang], key) ?? lookup(dicts.en, key) ?? key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

export type T = (key: TKey, vars?: Record<string, string | number>) => string;

/** Hook: `const t = useT(); t("nav.overview")`. */
export function useT(): T {
  const lang = useAppStore((s) => s.lang);
  return (key, vars) => translate(lang, key, vars);
}

export function useLang(): Lang {
  return useAppStore((s) => s.lang);
}

export { dicts };
