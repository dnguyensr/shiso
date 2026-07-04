/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  darkMode: 'media',
  theme: {
    extend: {
      colors: {
        // Brand-neutral chart palette placeholders; refine per dataviz skill in Phase 3.
        surface: {
          light: '#ffffff',
          dark: '#0f1419',
        },
      },
    },
  },
  plugins: [],
};
