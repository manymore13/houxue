import { useCallback } from "react";
import { useUiStore } from "../stores/uiStore";
import { translate, type MessageKey } from "./messages";
import type { LanguageId, TranslationVars } from "./types";

export { LANGUAGE_OPTIONS, isLanguageId } from "./types";
export type { LanguageId, LanguageOption, TranslationVars } from "./types";
export type { MessageKey } from "./messages";
export { translate } from "./messages";

export function useLanguage(): LanguageId {
  return useUiStore((s) => s.language);
}

export function useT(): (key: MessageKey, vars?: TranslationVars) => string {
  const language = useUiStore((s) => s.language);
  return useCallback(
    (key: MessageKey, vars?: TranslationVars) => translate(language, key, vars),
    [language],
  );
}

export function t(key: MessageKey, vars?: TranslationVars): string {
  return translate(useUiStore.getState().language, key, vars);
}
