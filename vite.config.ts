
import { fileURLToPath, URL } from 'node:url';
import { readFileSync, rmSync } from 'node:fs';
import { resolve, relative, isAbsolute, join } from 'node:path';
import { loadEnv } from 'vite';
import type { ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { configDefaults, defineConfig } from 'vitest/config';
import { loadSeoData } from './scripts/seo-metadata.mjs';

const seoPages = loadSeoData(fileURLToPath(new URL('.', import.meta.url))).pages;

const pkg = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
) as { version: string };

export default defineConfig(({ mode, command }) => {
  let privatePackOutput: string | undefined;
  const apiBase = process.env.VITE_API_BASE ?? loadEnv(mode, process.cwd(), 'VITE_API_BASE').VITE_API_BASE;
  const proxyPrefix = `/__dayenglish_api/${encodeURIComponent(apiBase?.replace(/\/$/, '') ?? '')}`;
  const accountProxy = apiBase && /^https?:\/\//.test(apiBase) ? {
    [proxyPrefix]: {
      target: apiBase.replace(/\/$/, ''),
      changeOrigin: true,
      rewrite: (path: string) => path.slice(proxyPrefix.length),
    },
  } : undefined;
  const pilotEnv = loadEnv(mode, process.cwd(), 'AI_CALL_LOCAL_PILOT');
  const pilot = command === 'serve' && mode === 'development' &&
    (process.env.AI_CALL_LOCAL_PILOT ?? pilotEnv.AI_CALL_LOCAL_PILOT) === 'true';
  const pilotPort = Number(process.env.AI_CALL_LOCAL_PILOT_PORT ?? pilotEnv.AI_CALL_LOCAL_PILOT_PORT ?? 4202);
  const pilotOrigin = `http://127.0.0.1:${Number.isInteger(pilotPort) && pilotPort > 0 && pilotPort < 65536 ? pilotPort : 4202}`;
  const proxy: Record<string, ProxyOptions> = { ...accountProxy, ...(pilot ? {
    '/__ai_call_pilot': {
      target: pilotOrigin, changeOrigin: true,
      rewrite: (path: string) => path.replace(/^\/__ai_call_pilot/, ''),
      configure: (server) => {
        server.on('proxyReq', (request, incoming) => {
          const origin = incoming.headers.origin;
          if (origin && /^http:\/\/(localhost|127\.0\.0\.1):517[34]$/.test(origin)) request.setHeader('origin', pilotOrigin);
        });
      },
    },
  } : {}) };
  return {
  server: {
    proxy,
    watch: { awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 20 } },
  },
  preview: { proxy },
  define: {
    __AI_CALL_LOCAL_PILOT__: JSON.stringify(pilot),
    __APP_VERSION__: JSON.stringify(pkg.version),
    __SEO_PAGES__: JSON.stringify(seoPages),
    __APP_BUILD__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'exclude-private-telephoning-pack',
      apply: 'build',
      configResolved(config) {
        const output = resolve(config.root, config.build.outDir);
        const target = resolve(output, 'packs/english-for-telephoning');
        const outputRelative = relative(config.root, output);
        if (!outputRelative || isAbsolute(outputRelative) || outputRelative.startsWith('..') || relative(output, target) !== join('packs', 'english-for-telephoning')) throw new Error('Unexpected private pack output');
        privatePackOutput = target;
      },
      closeBundle() {
        if (privatePackOutput) rmSync(privatePackOutput, { recursive: true, force: true });
      },
    },
    VitePWA({
      // 'autoUpdate', not 'prompt': the SW self-activates (skipWaiting + clientsClaim) and the page
      // reloads onto the fresh build. This is what heals a client stuck on an OLD cached SW — a
      // prompt-mode SW only updates on the user's click, so a stale course.json kept hiding new days
      // on installed PWAs / returning visitors. Update checks run on focus/visibility, not a timer,
      // so an actively-used session isn't reloaded mid-exercise (see src/features/pwa/update.ts).
      registerType: 'autoUpdate',
      includeAssets: ['icons/app-256.png', 'icons/app-512.png', 'icons/app-512-maskable.png'],
      manifest: {
        name: 'DayEnglish',
        short_name: 'DayEnglish',
        description: 'Offline-first English course, A1 → B2, with a book reader.',
        theme_color: '#12141c',
        background_color: '#12141c',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icons/app-256.png', sizes: '256x256', type: 'image/png', purpose: 'any' },
          { src: 'icons/app-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/app-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Precache ONLY the app shell — NOT the content packs. Precaching the whole library
        // (~50MB / 2000+ audio+JSON files) made the service worker download everything on first
        // visit, choking the initial load. Pack media is runtime-cached on demand below (and stays
        // available offline once opened).
        globPatterns: ['**/*.{js,css,html,woff2,svg,png}'],
        // `rustore-probe.html` is a throwaway diagnostic opened by hand on one phone. Precaching it
        // would push it onto every user's device, which is how an unlinked page stops being unlinked.
        globIgnores: ['**/packs/**', '**/onboarding/**', '**/seo/**', 'rustore-probe.html'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/packs\//],
        cleanupOutdatedCaches: true,
        maximumFileSizeToCacheInBytes: 3_000_000,
        runtimeCaching: [
          {
            urlPattern: /\/onboarding\/2026-11-02\/.*\.(?:gif|png)(?:\?.*)?$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'onboarding-media-v1',
              matchOptions: { ignoreSearch: true },
              expiration: { maxEntries: 88, maxAgeSeconds: 60 * 60 * 24 * 90, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Reader word lists (frequency, lemma, CEFR): lazy, rarely rebuilt — instant from cache and
            // offline, refreshed in the background. Deliberately not precached (size).
            urlPattern: /\/reader\/en-[\w-]+\.json$/,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'reader-data',
              expiration: { maxEntries: 10, purgeOnQuotaError: true },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Pack JSON (course.json, days/*.json, manifest.json) CHANGES when content is added or
            // edited, so it must revalidate — CacheFirst would pin the first course.json forever and
            // new days would never appear. NetworkFirst serves fresh when online (new content shows
            // up on the next load) and falls back to cache offline after a short timeout.
            urlPattern: /\/packs\/.*\.json(\?.*)?$/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'content-json',
              networkTimeoutSeconds: 4,
              expiration: {
                maxEntries: 500,
                maxAgeSeconds: 60 * 60 * 24 * 90,
                purgeOnQuotaError: true,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Pack media (audio, images) is immutable — new assets get new filenames — so CacheFirst
            // keeps it offline-first without ever needing revalidation.
            urlPattern: /\/packs\//,
            handler: 'CacheFirst',
            options: {
              cacheName: 'content-packs',
              expiration: {
                maxEntries: 3000,
                maxAgeSeconds: 60 * 60 * 24 * 90,
                purgeOnQuotaError: true,
              },
              cacheableResponse: { statuses: [0, 200] },
              rangeRequests: true,
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    globals: true,
    exclude: [...configDefaults.exclude, 'docs/**', '.planning/**', '.agents/**'],
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    css: true,
  },
  };
});
