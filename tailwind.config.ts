import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#18211f",
        moss: "#2d5a4f",
        clay: "#b65f3b",
        oat: "#f4efe6",
        paper: "#fffaf2"
      }
    }
  },
  plugins: []
};

export default config;
