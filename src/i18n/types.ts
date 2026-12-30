export type LanguageId = "en" | "zh-CN";

export type TranslationVars = Record<string, string | number>;

export interface LanguageOption {
  id: LanguageId;
  nativeLabel: string;
  englishLabel: string;
}

export const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  { id: "en", nativeLabel: "English", englishLabel: "English" },
  { id: "zh-CN", nativeLabel: "简体中文", englishLabel: "Simplified Chinese" },
] as const;

export function isLanguageId(value: unknown): value is LanguageId {
  return value === "en" || value === "zh-CN";
}
