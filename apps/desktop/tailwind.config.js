/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  // Class-based so an explicit in-app toggle can override the OS setting; the
  // store stamps `.dark` on <html> (mirroring prefers-color-scheme in 'system').
  darkMode: 'class',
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
