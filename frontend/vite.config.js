import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Task 5.1 wires the dev proxies (/api, /storage) and the vite-plugin-pwa
// manifest/workbox configuration; this file stays minimal until then.
export default defineConfig({
  plugins: [react()],
});
