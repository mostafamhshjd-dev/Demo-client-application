import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, type UserConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ command }): UserConfig => ({
  base: command === 'serve' ? '/' : (process.env.VITE_BASE_PATH || '/client-app/'),
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        manifest: false,
        includeAssets: ['manifest.json'],
        workbox: {
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          globPatterns: [
            'index.html',
            'icon.svg',
            'apple-touch-icon.png',
            'pwa-*.png',
            'assets/index-*.{js,css}',
            'assets/aistudio/webstack-logo_*.png',
            '**/*.woff2',
          ],
          globIgnores: ['src/**', 'download.html'],
          ignoreURLParametersMatching: [/^source$/, /^app$/, /^mode$/, /^i$/, /^c$/],
          navigateFallbackDenylist: [/^\/api\//, /\.php$/i, /download\.html$/i],
          runtimeCaching: [
            {
              urlPattern: ({ url }) =>
                url.pathname.includes('/api/') ||
                /\.php$/i.test(url.pathname),
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [200],
                },
                plugins: [
                  {
                    cacheWillUpdate: async ({ response }) => {
                      if (!response || response.type !== 'basic' || response.status >= 400) {
                        return null;
                      }
                      return response;
                    },
                  },
                ],
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [200],
                },
                plugins: [
                  {
                    cacheWillUpdate: async ({ response }) => {
                      if (!response || response.type !== 'basic' || response.status >= 400) {
                        return null;
                      }
                      return response;
                    },
                  },
                ],
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      hmr: process.env.DISABLE_HMR !== 'true',
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
  },
}));
