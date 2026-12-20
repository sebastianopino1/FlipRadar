import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: { extend: { colors: { ink: "#090B0E", panel: "#11151A", line: "#222A32", muted: "#87919C", neon: "#8CF2B0" } } },
  plugins: []
};
export default config;
