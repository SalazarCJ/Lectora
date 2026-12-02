/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  darkMode: 'media',
  theme: {
    extend: {
      colors: {
        paper: { DEFAULT: '#FAF7F2', dark: '#121212' },
        ink: { DEFAULT: '#1C1B1A', muted: '#6B6862', dark: '#ECEAE6' },
        accent: { DEFAULT: '#B4532A', soft: '#F3E3D9' },
      },
    },
  },
  plugins: [],
};
