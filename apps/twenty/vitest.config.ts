import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// `act` (react) n'existe que dans le build de développement : un NODE_ENV=production hérité de
// l'environnement hôte le masquerait et ferrait échouer les tests composant jsdom.
process.env.NODE_ENV = 'test';

export default defineConfig({
  resolve: { alias: { src: fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['src/**/*.test.ts', 'src/**/*.test.tsx'], environment: 'node' },
});
