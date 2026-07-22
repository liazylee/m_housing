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
        amber: palette.amber
      }
    }
  },
  plugins: []
};

export default config;
