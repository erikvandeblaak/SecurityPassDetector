import { describe, expect, it } from "vitest";
import { dicts, translate } from "./index";

function keys(o: unknown, prefix = ""): string[] {
  if (typeof o !== "object" || o === null) return [prefix];
  return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}

describe("i18n", () => {
  it("Dutch provides exactly the English keys", () => {
    expect(keys(dicts.nl).sort()).toEqual(keys(dicts.en).sort());
  });

  it("no empty translations", () => {
    for (const lang of ["en", "nl"] as const) {
      for (const k of keys(dicts[lang])) {
        expect(translate(lang, k).trim().length, `${lang}:${k}`).toBeGreaterThan(0);
      }
    }
  });

  it("placeholders match between languages", () => {
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");
    for (const k of keys(dicts.en)) {
      expect(ph(translate("nl", k)), k).toBe(ph(translate("en", k)));
    }
  });

  it("interpolates variables", () => {
    expect(translate("en", "scan.newHighRisk", { n: 3 })).toContain("3");
  });
});
