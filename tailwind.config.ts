import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Microsoft YaHei UI"', '"Segoe UI"', "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', '"Consolas"', '"Cascadia Mono"', "monospace"],
      },
      colors: {
        chrome: "#F7F8FA",
        editor: "#FFFFFF",
        subtle: "#EBECF0",
        strong: "#D1D5DB",
        hover: "#EDF0F5",
        selected: "#D4E2FF",
        selectedBlur: "#E8EAEE",
        ink: "#080808",
        inkMuted: "#6C707E",
        accent: "#3574F0",
      },
    },
  },
  plugins: [],
} satisfies Config;
