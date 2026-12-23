import type { Config } from 'tailwindcss';

// Studio websites recolour these two families (src/lib/site-theme.ts); the fallbacks are Tailwind's own shades.
const site = (name: string, shades: Record<number, string>) =>
  Object.fromEntries(Object.entries(shades).map(([shade, rgb]) => [shade, `rgb(var(--site-${name}-${shade}, ${rgb}) / <alpha-value>)`]));

const config: Config = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    '../../packages/ui/src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          'var(--font-yoga-sans)',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          '"Helvetica Neue"',
          'Arial',
          'sans-serif',
        ],
        serif: [
          'var(--font-yoga-serif)',
          'Georgia',
          'Cambria',
          '"Times New Roman"',
          'Times',
          'serif',
        ],
      },
      colors: {
        yoga: {
          bg: 'var(--yoga-bg)',
          surface: 'var(--yoga-surface)',
          'surface-2': 'var(--yoga-surface-2)',
          'surface-hover': 'var(--yoga-surface-hover)',
          sage: 'var(--yoga-surface-sage)',
          ivory: 'var(--yoga-surface-ivory)',
          border: 'var(--yoga-border)',
          'border-strong': 'var(--yoga-border-strong)',
          text: 'var(--yoga-text)',
          'text-secondary': 'var(--yoga-text-secondary)',
          'text-muted': 'var(--yoga-text-muted)',
          accent: 'var(--yoga-accent)',
          'accent-hover': 'var(--yoga-accent-hover)',
          'accent-soft': 'var(--yoga-accent-soft)',
          'accent-text': 'var(--yoga-accent-text)',
          ring: 'var(--yoga-ring)',
        },
        emerald: site('main', { 50: '236 253 245', 100: '209 250 229', 200: '167 243 208', 300: '110 231 183', 400: '52 211 153', 500: '16 185 129', 600: '5 150 105', 700: '4 120 87', 800: '6 95 70', 900: '6 78 59', 950: '2 44 34' }),
        lime: site('accent', { 100: '236 252 203', 200: '217 249 157', 300: '190 242 100', 400: '163 230 53', 600: '101 163 13' }),
        brand: {
          50: '#ecfdf5',
          100: '#d1fae5',
          200: '#a7f3d0',
          300: '#6ee7b7',
          400: '#34d399',
          500: '#10b981',
          600: '#059669',
          700: '#047857',
          800: '#065f46',
          900: '#064e3b',
        },
      },
    },
  },
  plugins: [],
};

export default config;
