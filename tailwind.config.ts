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
        chrome: "#F2F2F2",
        chromeAlt: "#EBEBEB",
        editor: "#FFFFFF",
        subtle: "#D1D1D1",
        inner: "#E5E5E5",
        strong: "#C4C4C4",
        hover: "#DFDFDF",
        rowHover: "#EDF5FC",
        railActive: "#CFCFCF",
        selected: "#2675BF",
        selectedBlur: "#D5D5D5",
        ink: "#000000",
        inkSecondary: "#595959",
        inkMuted: "#787878",
        accent: "#4083C9",
        accentBtn: "#3672B8",
      },
    },
  },
  plugins: [],
} satisfies Config;
