import colors from 'tailwindcss/colors';

/**
 * Design system: one neutral scale + one brand accent.
 *
 * The accent is driven by CSS variables (see src/lib/theme.ts) so each client
 * deployment can be white-labelled with BRAND_ACCENT, without a rebuild.
 * Legacy colour names used across the app (blue, indigo, purple, teal...) are
 * mapped onto the accent so the whole product speaks one visual language.
 */
const accent = Object.fromEntries(
  [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((s) => [s, `rgb(var(--accent-${s}) / <alpha-value>)`]),
);

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        accent,
        primary: accent,
        blue: accent,
        indigo: accent,
        violet: accent,
        purple: accent,
        sky: accent,
        cyan: accent,
        teal: accent,
        gray: colors.zinc,
        slate: colors.zinc,
        ink: {
          DEFAULT: '#18181b',
          soft: '#3f3f46',
          muted: '#71717a',
          faint: '#a1a1aa',
        },
        surface: {
          DEFAULT: '#ffffff',
          subtle: '#fafafa',
          sunken: '#f4f4f5',
        },
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
      },
      boxShadow: {
        xs: '0 1px 2px 0 rgb(24 24 27 / 0.04)',
        sm: '0 1px 2px 0 rgb(24 24 27 / 0.05), 0 1px 3px 0 rgb(24 24 27 / 0.04)',
        DEFAULT: '0 1px 3px 0 rgb(24 24 27 / 0.06), 0 1px 2px -1px rgb(24 24 27 / 0.05)',
        md: '0 4px 12px -2px rgb(24 24 27 / 0.06), 0 2px 4px -2px rgb(24 24 27 / 0.04)',
        lg: '0 12px 24px -6px rgb(24 24 27 / 0.08), 0 4px 8px -4px rgb(24 24 27 / 0.04)',
        xl: '0 20px 40px -12px rgb(24 24 27 / 0.12)',
        '2xl': '0 32px 64px -16px rgb(24 24 27 / 0.18)',
        ring: '0 0 0 4px rgb(var(--accent-500) / 0.12)',
      },
      borderRadius: {
        '2xl': '0.875rem',
        '3xl': '1.125rem',
      },
      keyframes: {
        'fade-in': { from: { opacity: 0 }, to: { opacity: 1 } },
        'rise-in': { from: { opacity: 0, transform: 'translateY(6px)' }, to: { opacity: 1, transform: 'none' } },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
      },
      animation: {
        'fade-in': 'fade-in .25s ease-out both',
        'rise-in': 'rise-in .35s cubic-bezier(.2,.8,.2,1) both',
        shimmer: 'shimmer 1.6s infinite',
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
  plugins: [],
};
