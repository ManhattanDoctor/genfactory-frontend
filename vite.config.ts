import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { AI_MODEL_TIMEOUT } from './vendor/gnosis-common/ai/requestTimeout.json';
import { showcaseBase, modeMedia, posterSizes, singleColumnModes } from './src/lib/modeMedia';
const require = createRequire(import.meta.url);
export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const buildId = randomUUID();
  return {
    define: { __APP_BUILD_ID__: JSON.stringify(buildId) },
    plugins: [
      react(),
      {
        name: 'home-poster-preload',
        transformIndexHtml() {
          const base = showcaseBase(env.VITE_SHOWCASE_URL, command === 'serve');
          const sources = ['studio', 'images'] as const;
          const sets = sources.map((name) => modeMedia(base, name).srcSet);
          return [
            {
              tag: 'script',
              injectTo: 'head',
              children: `if (location.pathname === '/') {
              const link = document.createElement('link');
              link.rel = 'preload';
              link.as = 'image';
              link.fetchPriority = 'high';
              link.imageSizes = ${JSON.stringify(posterSizes)};
              link.imageSrcset = ${JSON.stringify(sets)}[matchMedia('${singleColumnModes}').matches ? 0 : 1];
              document.head.append(link);
            }`,
            },
          ];
        },
      },
      {
        name: 'genfactory-update-worker',
        apply: 'build',
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'generation-timeout.conf',
            source: `proxy_read_timeout ${AI_MODEL_TIMEOUT}ms;\nproxy_send_timeout ${AI_MODEL_TIMEOUT}ms;\n`,
          });
          this.emitFile({
            type: 'asset',
            fileName: 'genfactory-sw.js',
            source: `
const VERSION = ${JSON.stringify(buildId)};
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('message', event => {
  if (event.data?.type === 'GENFACTORY_ACTIVATE') event.waitUntil(self.skipWaiting());
  if (event.data?.type === 'GENFACTORY_VERSION') event.source?.postMessage({type:'GENFACTORY_VERSION', version:VERSION});
});
// Deliberately no fetch handler or CacheStorage: requests always use the network.
`,
          });
        },
      },
    ],
    resolve: {
      alias: {
        util: require.resolve('util/'),
        crypto: new URL('./src/lib/server-crypto.ts', import.meta.url).pathname,
      },
    },
    server: {
      watch: process.env.CI ? null : undefined,
      port: 5173,
      strictPort: true,
      proxy: {
        '/genfactory/api/': {
          target: env.GENFACTORY_API_TARGET || 'http://127.0.0.1:3025',
          changeOrigin: true,
          rewrite: (path) => path.slice('/genfactory/api'.length),
        },
        '/socket.io': {
          target: env.GNOSIS_API_TARGET || 'http://127.0.0.1:3015',
          ws: true,
          changeOrigin: true,
        },
        '/api': {
          target: env.GNOSIS_API_TARGET || 'http://127.0.0.1:3015',
          changeOrigin: true,
          timeout: AI_MODEL_TIMEOUT,
          proxyTimeout: AI_MODEL_TIMEOUT,
        },
      },
    },
    build: { sourcemap: false },
  };
});
