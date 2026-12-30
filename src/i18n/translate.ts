import type { LanguageId, TranslationVars } from "./types.ts";

export function formatMessage(template: string, vars?: TranslationVars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = vars[key];
    return value !== undefined ? String(value) : match;
  });
}

export function createTranslator<K extends string>(
  dictionaries: Record<LanguageId, Record<K, string>>,
  fallbackLang: LanguageId = "en",
) {
  return function translate(
    lang: LanguageId,
    key: K,
    vars?: TranslationVars,
  ): string {
    const dict = dictionaries[lang] ?? dictionaries[fallbackLang];
    const template = dict[key] ?? dictionaries[fallbackLang][key] ?? key;
    return formatMessage(template, vars);
  };
}
