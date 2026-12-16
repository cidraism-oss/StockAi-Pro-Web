import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",

  content: [
    "./src/**/*.{js,ts,jsx,tsx,mdx}",
  ],

  theme: {
    extend: {
      colors: {
        brand: {
          50: "#f5f3ff",
          100: "#ede9fe",
          200: "#ddd6fe",
          300: "#c4b5fd",
          400: "#a78bfa",
          500: "#8b5cf6",
          600: "#7c3aed",
          700: "#6d28d9",
          800: "#5b21b6",
          900: "#4c1d95",
          950: "#2e1065",
        },

        accent: {
          50: "#ecfeff",
          100: "#cffafe",
          200: "#a5f3fc",
          300: "#67e8f9",
          400: "#22d3ee",
          500: "#06b6d4",
          600: "#0891b2",
          700: "#0e7490",
          800: "#155e75",
          900: "#164e63",
          950: "#083344",
        },

        dark: {
          950: "#050510",
          900: "#0a0118",
          800: "#130425",
          700: "#1a0533",
          600: "#241041",
          500: "#302054",
        },

        core: {
          background: "#050510",
          surface: "#0b1025",
          panel: "#10162e",
          elevated: "#171f3c",
          border: "#293458",
          primary: "#8b5cf6",
          secondary: "#3b82f6",
          highlight: "#67e8f9",
          text: "#f8fafc",
          muted: "#94a3b8",
        },

        engine: {
          website: "#22d3ee",
          apps: "#a78bfa",
          software: "#34d399",
          business: "#fbbf24",
        },

        status: {
          success: "#10b981",
          warning: "#f59e0b",
          danger: "#ef4444",
          info: "#38bdf8",
          pending: "#a78bfa",
        },
      },

      fontFamily: {
        sans: [
          "Inter",
          "Segoe UI",
          "Arial",
          "sans-serif",
        ],

        mono: [
          "Consolas",
          "Monaco",
          "monospace",
        ],
      },

      backgroundImage: {
        "gradient-radial":
          "radial-gradient(var(--tw-gradient-stops))",

        "gradient-conic":
          "conic-gradient(from 180deg at 50% 50%, var(--tw-gradient-stops))",

        "core-gradient":
          "linear-gradient(135deg, #3b82f6 0%, #8b5cf6 55%, #22d3ee 100%)",

        "website-gradient":
          "linear-gradient(135deg, #2563eb, #22d3ee)",

        "apps-gradient":
          "linear-gradient(135deg, #7c3aed, #c084fc)",

        "software-gradient":
          "linear-gradient(135deg, #059669, #34d399)",

        "business-gradient":
          "linear-gradient(135deg, #d97706, #fde68a)",

        "glass-gradient":
          "linear-gradient(145deg, rgba(255,255,255,0.09), rgba(255,255,255,0.025))",
      },

      boxShadow: {
        "core-glow":
          "0 0 45px rgba(139,92,246,0.3)",

        "cyan-glow":
          "0 0 35px rgba(34,211,238,0.3)",

        "purple-glow":
          "0 0 35px rgba(167,139,250,0.3)",

        "green-glow":
          "0 0 35px rgba(52,211,153,0.3)",

        "gold-glow":
          "0 0 35px rgba(251,191,36,0.3)",

        glass:
          "0 12px 45px rgba(0,0,0,0.35)",

        elevated:
          "0 25px 80px rgba(0,0,0,0.45)",
      },

      borderRadius: {
        "4xl": "2rem",
        "5xl": "2.5rem",
      },

      backdropBlur: {
        xs: "2px",
        "4xl": "72px",
      },

      animation: {
        "pulse-slow":
          "pulse 4s cubic-bezier(0.4, 0, 0.6, 1) infinite",

        float:
          "float 6s ease-in-out infinite",

        glow:
          "glow 3s ease-in-out infinite alternate",

        "core-spin":
          "spin 24s linear infinite",

        "core-spin-reverse":
          "spin 32s linear infinite reverse",

        "core-breathe":
          "coreBreathe 5s ease-in-out infinite",

        "fade-in":
          "fadeIn 0.6s ease-out both",

        "slide-up":
          "slideUp 0.7s ease-out both",

        "neural-pulse":
          "neuralPulse 3.5s ease-in-out infinite",

        "gradient-shift":
          "gradientShift 9s ease infinite",

        shimmer:
          "shimmer 4s linear infinite",
      },

      keyframes: {
        float: {
          "0%, 100%": {
            transform: "translateY(0px)",
          },

          "50%": {
            transform: "translateY(-16px)",
          },
        },

        glow: {
          "0%": {
            boxShadow:
              "0 0 20px rgba(139,92,246,0.3)",
          },

          "100%": {
            boxShadow:
              "0 0 45px rgba(139,92,246,0.6)",
          },
        },

        coreBreathe: {
          "0%, 100%": {
            transform: "scale(1)",
            opacity: "0.8",
          },

          "50%": {
            transform: "scale(1.04)",
            opacity: "1",
          },
        },

        fadeIn: {
          "0%": {
            opacity: "0",
          },

          "100%": {
            opacity: "1",
          },
        },

        slideUp: {
          "0%": {
            opacity: "0",
            transform: "translateY(24px)",
          },

          "100%": {
            opacity: "1",
            transform: "translateY(0)",
          },
        },

        neuralPulse: {
          "0%, 100%": {
            opacity: "0.35",
            transform: "scale(1)",
          },

          "50%": {
            opacity: "1",
            transform: "scale(1.12)",
          },
        },

        gradientShift: {
          "0%, 100%": {
            backgroundPosition: "0% 50%",
          },

          "50%": {
            backgroundPosition: "100% 50%",
          },
        },

        shimmer: {
          "0%": {
            backgroundPosition: "-200% 0",
          },

          "100%": {
            backgroundPosition: "200% 0",
          },
        },
      },

      transitionDuration: {
        "400": "400ms",
        "600": "600ms",
        "800": "800ms",
        "1200": "1200ms",
      },

      spacing: {
        "18": "4.5rem",
        "22": "5.5rem",
        "26": "6.5rem",
        "30": "7.5rem",
        "34": "8.5rem",
        "38": "9.5rem",
      },

      maxWidth: {
        "8xl": "88rem",
        "9xl": "96rem",
      },
    },
  },

  plugins: [],
};

export default config;
