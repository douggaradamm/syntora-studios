import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root,
  build: {
    rollupOptions: {
      input: {
        main: `${root}index.html`,
        admin: `${root}admin.html`
      }
    }
  }
});
