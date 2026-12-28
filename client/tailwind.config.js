/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef4ff',
          100: '#dce8ff',
          500: '#4f7cff',
          600: '#3b5ff2',
          700: '#2f46c9',
        },
      },
    },
  },
  plugins: [],
};