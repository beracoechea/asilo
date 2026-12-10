/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        cream: {
          50: '#FDFCFA',
          DEFAULT: '#FAF7F2',
          100: '#F4EFE6',
          200: '#E9E0D1',
          300: '#D8CBB6',
        },
        sage: {
          50: '#F2F7F4',
          100: '#E0EDE5',
          200: '#C2DACB',
          300: '#9BBFA9',
          400: '#74A087',
          500: '#58836B',
          600: '#466B56',
          700: '#385646',
          800: '#2D4438',
          900: '#1E2E26',
        },
        terracotta: {
          50: '#FDF4F1',
          100: '#FBE5DE',
          500: '#C9644A',
          600: '#B24F36',
          700: '#8F3E2A',
        },
        ink: {
          DEFAULT: '#1F2D26',
          muted: '#5A6B62',
          soft: '#82938A',
        },
      },
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans"',
          'Inter',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
      },
      boxShadow: {
        warm: '0 4px 20px -2px rgba(31, 45, 38, 0.06), 0 2px 6px -1px rgba(31, 45, 38, 0.04)',
        'warm-lg': '0 12px 32px -4px rgba(31, 45, 38, 0.10), 0 4px 12px -2px rgba(31, 45, 38, 0.05)',
      },
      borderRadius: {
        '2xl': '1rem',
        '3xl': '1.375rem',
      },
    },
  },
  plugins: [],
};
