module.exports = {
  content: [
    "./src/pages/Clientes/**/*.{html,js}",
    "./src/shared/**/*.{html,js}"
  ],
  theme: {
    extend: {
      colors: {
        primary: "#0d3fd1",
        "primary-container": "#eef2ff",
        "on-primary-container": "#001356",
        secondary: "#212e3e",
        tertiary: "#1ab466",
        background: "#ffffff",
        surface: "#ffffff",
        "on-surface": "#212e3e",
        "on-surface-variant": "#4b5563",
        "surface-container-lowest": "#ffffff",
        "surface-container-low": "#f8fafc",
        "surface-container": "#f1f5f9",
        "surface-container-high": "#e2e8f0",
        outline: "#94a3b8",
        "outline-variant": "#cbd5e1",
        error: "#dc2626",
      },
      borderRadius: {
        DEFAULT: "0.125rem",
        lg: "0.25rem",
        xl: "0.5rem",
        full: "0.75rem",
      },
      // Letra ligeiramente mais pequena (×15/16) para melhor leitura; text-xs (12px) fica igual.
      fontSize: {
        sm: ["0.8125rem", { lineHeight: "1.25rem" }],
        base: ["0.9375rem", { lineHeight: "1.5rem" }],
        lg: ["1.0625rem", { lineHeight: "1.75rem" }],
        xl: ["1.1875rem", { lineHeight: "1.75rem" }],
        "2xl": ["1.40625rem", { lineHeight: "2rem" }],
        "3xl": ["1.75rem", { lineHeight: "2.25rem" }],
        "4xl": ["2.125rem", { lineHeight: "2.5rem" }],
        "5xl": ["2.8125rem", { lineHeight: "1" }],
        "6xl": ["3.5rem", { lineHeight: "1" }],
      },
      fontFamily: {
        sans: ["Inter", "sans-serif"],
        inter: ["Inter", "sans-serif"],
        headline: ["Inter", "sans-serif"],
        body: ["Inter", "sans-serif"],
        label: ["Inter", "sans-serif"],
        display: ["Inter", "sans-serif"],
      },
    },
  },
  plugins: [require("@tailwindcss/forms")],
};
