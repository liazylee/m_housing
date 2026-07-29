import type { Config } from "tailwindcss";
import { palette } from "./lib/palette";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: palette.ink,
        moss: palette.moss,
        clay: palette.clay,
        oat: palette.oat,
        paper: palette.paper,
        abyss: palette.abyss,
        amber: palette.amber
      },
      boxShadow: {
        panel: "0 8px 28px rgba(3, 7, 18, 0.55), inset 0 1px 0 rgba(230, 237, 247, 0.06)",
        glow: "0 0 18px rgba(34, 211, 238, 0.28)",
        "glow-sm": "0 0 10px rgba(34, 211, 238, 0.18)"
      }
    }
  },
  plugins: []
};

export default config;
