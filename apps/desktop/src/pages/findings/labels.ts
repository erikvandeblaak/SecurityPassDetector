import { translate, type Lang } from "../../i18n";

/** Translated category label; unknown (custom-rule) categories fall back to their id. */
export function categoryLabel(lang: Lang, category: string): string {
  const key = `category.${category}`;
  const label = translate(lang, key);
  return label === key ? category : label;
}
