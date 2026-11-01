import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
    watch: {
      // the atomic-save helpers used while authoring create transient .tmpdir
      // folders under the project root; watching them can lock the dev server
      ignored: ['**/node_modules/**', '**/.git/**', '**/.*.tmpdir/**', '**/scripts/**'],
    },
  },
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
  },
});
