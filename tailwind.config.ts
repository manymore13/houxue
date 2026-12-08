import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Segoe UI"', '"Microsoft YaHei UI"', "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', '"Consolas"', '"Cascadia Mono"', "monospace"],
      },
      colors: {
        chrome: "var(--bg-chrome)",
        chromeAlt: "var(--bg-chrome-alt)",
        editor: "var(--bg-editor)",
        subtle: "var(--border-subtle)",
        inner: "var(--border-inner)",
        strong: "var(--border-strong)",
        hover: "var(--bg-hover)",
        rowHover: "var(--bg-row-hover)",
        railActive: "var(--bg-rail-active)",
        selected: "var(--bg-selected-focused)",
        selectedBlur: "var(--bg-selected-unfocused)",
        ink: "var(--text-primary)",
        inkSecondary: "var(--text-secondary)",
        inkMuted: "var(--text-muted)",
        accent: "var(--accent-blue)",
        accentBtn: "var(--accent-blue-btn)",
      },
    },
  },
  plugins: [],
} satisfies Config;
