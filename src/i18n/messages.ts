import { enChrome } from "./locales/en/chrome.ts";
import { enCommon } from "./locales/en/common.ts";
import { enGit } from "./locales/en/git.ts";
import { enModals } from "./locales/en/modals.ts";
import { enSettings } from "./locales/en/settings.ts";
import { enWorkspace } from "./locales/en/workspace.ts";
import { zhChrome } from "./locales/zh-CN/chrome.ts";
import { zhCommon } from "./locales/zh-CN/common.ts";
import { zhGit } from "./locales/zh-CN/git.ts";
import { zhModals } from "./locales/zh-CN/modals.ts";
import { zhSettings } from "./locales/zh-CN/settings.ts";
import { zhWorkspace } from "./locales/zh-CN/workspace.ts";
import { createTranslator } from "./translate.ts";
import type { LanguageId } from "./types.ts";

export const enMessages = {
  ...enCommon,
  ...enChrome,
  ...enSettings,
  ...enWorkspace,
  ...enGit,
  ...enModals,
} as const;

export type MessageKey = keyof typeof enMessages;

export const zhCNMessages = {
  ...zhCommon,
  ...zhChrome,
  ...zhSettings,
  ...zhWorkspace,
  ...zhGit,
  ...zhModals,
} satisfies Record<MessageKey, string>;

export const dictionaries: Record<LanguageId, Record<MessageKey, string>> = {
  en: enMessages,
  "zh-CN": zhCNMessages,
};

export const translate = createTranslator<MessageKey>(dictionaries, "en");
