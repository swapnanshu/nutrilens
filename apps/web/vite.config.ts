import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [
    {
      name: 'strip-unused-ort-asyncify-wasm',
      generateBundle(_options, bundle) {
        for (const key of Object.keys(bundle)) {
          if (key.includes('ort-wasm-simd-threaded.asyncify') && key.endsWith('.wasm')) {
            delete bundle[key];
          }
        }
      },
    },
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/icon-192.svg', 'icons/icon-512.svg', 'icons/apple-touch-icon.svg'],
      manifest: {
        name: 'NutriLens',
        short_name: 'NutriLens',
        description: 'Offline-first pre-meal food intelligence for Indian home-cooked & packaged meals.',
        theme_color: '#090c10',
        background_color: '#090c10',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/icons/icon-192.svg',
            sizes: '192x192',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.svg',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,wasm}'],
        globIgnores: ['wasm/ort/**', 'assets/ort-wasm-*'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: /\/data\/.*\.(json\.gz|f16\.bin|json)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'nutrilens-catalog-v1',
              expiration: {
                maxEntries: 16,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
            },
          },
          {
            urlPattern: /\/wasm\/ort\/.*\.(wasm|mjs)$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'nutrilens-ort-wasm-v1',
              expiration: {
                maxEntries: 8,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
            },
          },
          {
            urlPattern: /^https:\/\/(huggingface\.co|cdn-lfs-us-1\.hf\.co)\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'nutrilens-siglip-weights-v1',
              expiration: {
                maxEntries: 32,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
            },
          },
          {
            urlPattern: /^\/api\//,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^https:\/\/world\.openfoodfacts\.org\//,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^https:\/\/generativelanguage\.googleapis\.com\//,
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@nutrilens/shared': resolve(__dirname, '../../packages/shared/src/index.ts'),
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
            return 'react-vendor';
          }
          if (id.includes('node_modules/dexie')) {
            return 'dexie-vendor';
          }
          if (id.includes('node_modules/zod')) {
            return 'zod-vendor';
          }
          if (id.includes('barcode-detector') || id.includes('zxing-wasm')) {
            return 'barcode-wasm';
          }
          if (id.includes('/features/backup/')) {
            return 'crypto-backup';
          }
          if (id.includes('/features/freshness/')) {
            return 'freshness';
          }
          if (
            id.includes('@huggingface/transformers') ||
            id.includes('onnxruntime-web') ||
            id.includes('/features/vision-t2/siglipEngine')
          ) {
            return 'vision-ondevice';
          }
          return undefined;
        },
      },
    },
  },
});
