import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // DAVAN brand — orange (matches Figma file variables; white text on
        // #F36F21 fails AA at 14px, so primary buttons use ink labels)
        brand: {
          50: '#fff1e8', // nav-active tint
          100: '#ffeadb',
          200: '#ffd5b8',
          300: '#ffb785',
          400: '#fc9a5a',
          500: '#f97f3d',
          600: '#f36f21', // primary
          700: '#d95f16', // hover
          800: '#b44d10',
          900: '#96400f',
          950: '#5c2408',
        },
        ink: {
          50: '#f5f6f8', // page background
          100: '#eef0f3',
          200: '#e6e9ef', // border
          300: '#d0d5dd',
          400: '#98a2b3', // on-dark muted
          500: '#667085', // text secondary
          600: '#475467',
          700: '#344054',
          800: '#1d2939',
          900: '#111827', // text primary / sidebar
          950: '#111827',
        },
      },
      fontFamily: {
        sans: [
          'Manrope',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'Helvetica Neue',
          'Arial',
          'sans-serif',
        ],
        mono: [
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'monospace',
        ],
      },
      boxShadow: {
        card: '0 1px 2px 0 rgb(15 23 42 / 0.06), 0 1px 3px 0 rgb(15 23 42 / 0.04)',
        pop: '0 10px 38px -10px rgb(15 23 42 / 0.25), 0 4px 12px -6px rgb(15 23 42 / 0.12)',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'pulse-dot': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.4' },
        },
      },
      animation: {
        'fade-up': 'fade-up 0.25s ease-out',
        'pulse-dot': 'pulse-dot 1.4s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;
