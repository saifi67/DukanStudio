import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.VITE_BACKEND_URL || 'http://localhost:4000';
  // Default http-proxy behavior streams responses, so SSE is not buffered.
  const proxy = {
    '/api': { target, changeOrigin: true },
    '/storage': { target, changeOrigin: true },
  };

  return {
    plugins: [
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        manifestFilename: 'manifest.webmanifest',
        includeAssets: ['apple-touch-icon.png'],
        manifest: {
          name: 'DukaanStudio',
          short_name: 'DukaanStudio',
          description:
            'One-click AI sales kit for Pakistani online sellers: studio photos, copy, voiceover and a 30-second reel.',
          display: 'standalone',
          theme_color: '#111113',
          background_color: '#FAFAFA',
          start_url: '/',
          scope: '/',
          icons: [
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: 'pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,woff,woff2,png,svg,ico}'],
          cleanupOutdatedCaches: true,
          navigateFallbackDenylist: [/^\/api/, /^\/storage/],
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/storage/'),
              handler: 'NetworkOnly',
            },
          ],
        },
      }),
    ],
    server: { proxy },
    preview: { proxy },
  };
});
