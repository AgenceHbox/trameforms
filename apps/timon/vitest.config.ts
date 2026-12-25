import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Timon provides @timon/ui in the browser: a stand-in replaces it here.
  resolve: { alias: { '@timon/ui': fileURLToPath(new URL('./demo/timon-ui.jsx', import.meta.url)) } },
  esbuild: { jsx: 'transform' },
  test: {
    include: ['test/**/*.test.{js,jsx}'],
    environment: 'node',
    // The shell may export production, where React has no test tools.
    env: { NODE_ENV: 'test' },
  },
});
