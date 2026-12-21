import type { Config } from 'tailwindcss';

const leo = (name: string) => `rgb(var(--leo-c-${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    './src/lib/**/*.{ts,tsx}',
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
        // Unified YogaOS wellness semantic tokens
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
        // Assistant Leo tokens: they only resolve inside `.leo-theme` (src/app/leo.css)
        background: leo('background'),
        foreground: leo('foreground'),
        card: leo('card'),
        muted: { DEFAULT: leo('muted'), foreground: leo('muted-foreground') },
        border: leo('border'),
        input: leo('input'),
        primary: { DEFAULT: leo('primary'), foreground: leo('primary-foreground') },
        accent: leo('accent'),
        secondary: leo('secondary'),
        ring: leo('ring'),
        danger: leo('danger'),
        success: leo('success'),
        warning: leo('warning'),
        leo: {
          surface: leo('surface'),
          'surface-2': leo('surface-2'),
          'surface-hover': leo('surface-hover'),
          'accent-hover': leo('accent-hover'),
          'accent-soft-hover': leo('accent-soft-hover'),
          'accent-border': leo('accent-border'),
        },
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
