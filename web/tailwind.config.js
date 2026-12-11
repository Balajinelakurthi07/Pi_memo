/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', "system-ui", "-apple-system", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        editorial: {
          bg: "#FFFFFF",
          surface: "#F4F6F0",
          border: "#E2E5DC",
          ink: "#1D211D",
          muted: "#5A6158",
          forest: "#2F5E41",
          amber: "#B45309",
          slate: "#1D4ED8",
        },
      },
    },
  },
  plugins: [],
};
