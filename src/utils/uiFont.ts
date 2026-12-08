export const UI_FONT_FAMILIES = [
  "System UI",
  "Segoe UI",
  "Microsoft YaHei UI",
  "Inter",
  "PingFang SC",
  "Noto Sans SC",
  "System Sans-Serif",
] as const;

export const UI_FONT_SIZE_MIN = 10;
export const UI_FONT_SIZE_MAX = 20;
export const UI_FONT_SIZE_DEFAULT = 12;

export const UI_FONT_SIZE_PRESETS: Array<{ size: number; label: string }> = [
  { size: 11, label: "11px" },
  { size: 12, label: "12px (Default)" },
  { size: 13, label: "13px" },
  { size: 14, label: "14px" },
  { size: 16, label: "16px" },
];

export function resolveUiFontStack(family: string): string {
  switch (family) {
    case "System UI":
      return '"Segoe UI", "Microsoft YaHei UI", system-ui, -apple-system, sans-serif';
    case "System Sans-Serif":
      return 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    default:
      return `"${family}", "Segoe UI", "Microsoft YaHei UI", system-ui, sans-serif`;
  }
}

export function applyUiFontToDocument(family: string, size: number): void {
  const clamped = Math.min(UI_FONT_SIZE_MAX, Math.max(UI_FONT_SIZE_MIN, size));
  const scale = clamped / UI_FONT_SIZE_DEFAULT;
  const rowScale = Math.max(0.92, scale);
  const root = document.documentElement;
  root.style.setProperty("--ui-font-family", resolveUiFontStack(family));
  root.style.setProperty("--ui-font-size", `${clamped}px`);
  root.style.setProperty("--ui-font-scale", String(Number(scale.toFixed(4))));
  root.style.setProperty("--ui-row-scale", String(Number(rowScale.toFixed(4))));
}
