import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// A relative base lets the same build run at a domain root, in a sub-folder
// (GitHub Pages) or from any static host, with no rebuild.
export default defineConfig({
  base: './',
  define: {
    __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 10).replace(/-/g, '.')),
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 900,
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      // The page registers the worker itself, relative to wherever it is served.
      injectRegister: false,
      scope: './',
      base: './',
      manifest: {
        id: './',
        name: 'Avatar 3D',
        short_name: 'Avatar 3D',
        description: 'Open a scanned figure on a phone, turn it through 360 degrees and zoom in.',
        lang: 'en',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        background_color: '#ebe6de',
        theme_color: '#ebe6de',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // The app shell is stored at install time. Scans, the scan list and the settings
        // file are stored the first time they are read (see runtimeCaching below).
        globPatterns: ['**/*.{js,css,html,woff2,svg,png,webmanifest}'],
        // Decoders for compressed scans are large and rarely needed, so they are not stored up front.
        globIgnores: ['assets/draco_*', 'assets/basis_*'],
        // A link such as ?a=visitor-0142 is still the same page.
        ignoreURLParametersMatching: [/.*/],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [
          {
            // Scans are large and never change once made: keep each one after its first download.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/avatars\/[^/]+\.(glb|gltf|bin|ktx2)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'avatar-scans',
              expiration: { maxEntries: 24, maxAgeSeconds: 60 * 60 * 24 * 60, purgeOnQuotaError: true },
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/(avatars\/index|config)\.json$/.test(url.pathname),
            handler: 'NetworkFirst',
            options: { cacheName: 'avatar-lists', networkTimeoutSeconds: 4 },
          },
          {
            // Decoders for compressed scans, fetched only when a scan needs them.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/assets\/(draco|basis)_/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'avatar-decoders' },
          },
        ],
      },
    }),
  ],
});
