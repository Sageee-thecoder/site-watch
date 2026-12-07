/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter Variable', 'Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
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
          950: '#022c22',
        },
        ink: {
          50: '#f6f7f6',
          100: '#eceeec',
          200: '#dadedb',
          300: '#bcc4bf',
          400: '#8e9a93',
          500: '#6b776f',
          600: '#525d56',
          700: '#414a44',
          800: '#2a312d',
          900: '#181d1a',
          950: '#0b0f0d',
        },
      },
      boxShadow: {
        soft: '0 1px 2px rgba(12, 20, 16, 0.04), 0 8px 24px -12px rgba(12, 20, 16, 0.10)',
        lift: '0 1px 2px rgba(12, 20, 16, 0.05), 0 16px 40px -16px rgba(12, 20, 16, 0.18)',
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(4px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 160ms ease-out',
      },
    },
  },
  plugins: [],
};
