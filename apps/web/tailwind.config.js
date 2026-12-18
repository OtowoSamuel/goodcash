/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: '#7145d2',
          hover: '#5b39a9',
          light: '#bcaef9',
          glow: 'rgba(113, 69, 210, 0.4)',
        },
        dark: {
          purple: '#2b2344',
          surface: '#151024',
          subtle: '#201a33',
          border: 'rgba(164, 132, 215, 0.25)',
        },
      },
      fontFamily: {
        manrope: ['Manrope', 'sans-serif'],
        cabin: ['Cabin', 'sans-serif'],
        serif: ['"Instrument Serif"', 'serif'],
        sans: ['Inter', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
