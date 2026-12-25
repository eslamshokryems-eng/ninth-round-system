import type { Config } from "tailwindcss";

/**
 * Web design tokens (UI/UX modernization, Phase 1). Every color reads a CSS variable defined once in app/globals.css,
 * so the theme lives in one place and opacity modifiers (bg-brand/10) keep working.
 *
 * Token names from the previous dark theme are kept so existing pages keep compiling. Their light-theme meaning:
 *   bg / surface / ink / muted   page background / cards / primary text (navy) / secondary text
 *   gold, gold-soft              the brand's gold, used only as the "positive / highlight" color (same as success)
 *   brand                        9th Round red (#D92731): primary actions, active navigation, links, focus
 * packages/ui/tokens (shared with the mobile app) is intentionally NOT read or changed here.
 */
const v = (name: string) => `rgb(var(--c-${name}) / <alpha-value>)`;

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}", "../../packages/ui/web/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        bg: v("bg"),
        surface: v("surface"),
        "surface-subtle": v("surface-subtle"),
        subtle: v("subtle"),
        line: v("line"),
        "line-strong": v("line-strong"),
        ink: v("ink"),
        "ink-2": v("ink-2"),
        muted: v("muted"),
        brand: v("brand"),
        "brand-hover": v("brand-hover"),
        "brand-active": v("brand-active"),
        "brand-bright": v("brand-bright"),
        "brand-soft": v("brand-soft"),
        solid: v("solid"),
        gold: v("success"),
        "gold-soft": v("success-soft"),
        success: v("success"),
        "success-soft": v("success-soft"),
        warning: v("warning"),
        "warning-soft": v("warning-soft"),
        danger: v("danger"),
        "danger-soft": v("danger-soft"),
        info: v("info"),
        "info-soft": v("info-soft"),
        "accent-purple": v("purple"),
      },
      fontFamily: {
        // Loaded by the member layout only (Athlete Mode headings and big numbers).
        display: ["var(--font-anton)", "Impact", "sans-serif"],
        sans: ["var(--font-inter)", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Arial", "sans-serif"],
      },
      fontSize: {
        // caption 12/16 · small 13/18 · body 14/20 · h3 16/24 · h2 18/28 · h1 24/32 · display 30/38
        "2xs": ["0.6875rem", { lineHeight: "1rem" }],
        "13": ["0.8125rem", { lineHeight: "1.125rem" }],
        "2xl": ["1.5rem", { lineHeight: "2rem", letterSpacing: "-0.01em" }],
        "3xl": ["1.875rem", { lineHeight: "2.375rem", letterSpacing: "-0.015em" }],
      },
      borderRadius: {
        // 8px controls (buttons, inputs) · 12px cards · 16px dialogs · full for badges and avatars
        control: "8px",
        card: "12px",
        dialog: "16px",
        pill: "999px",
      },
      boxShadow: {
        xs: "var(--shadow-xs)",
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
      },
    },
  },
  plugins: [],
};

export default config;
