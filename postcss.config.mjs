// Tailwind CSS 4 (devDependency) : compile admin.css (theme, preflight, utilitaires) au build.
// Les feuilles sans directive Tailwind (globals.css, form.css, Bootstrap) passent sans changement.
const config = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};

export default config;
