import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { defineConfig, loadEnv, type ViteDevServer, type PreviewServer } from 'vite';
import react from '@vitejs/plugin-react';
import { showcaseBase, modeMedia, posterSizes, singleColumnModes } from './src/lib/modeMedia';
const require = createRequire(import.meta.url);
export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '');
  function serveConfig(server: ViteDevServer | PreviewServer) {
    server.middlewares.use('/config.json', (_request, response) => {
      response.setHeader('Content-Type', 'application/json');
      response.setHeader('Cache-Control', 'no-store');
      response.end(JSON.stringify({ apiUrl: env.GENFACTORY_API_URL || 'http://127.0.0.1:3025' }));
    });
  }
  const buildId = randomUUID();
  return {
    define: { __APP_BUILD_ID__: JSON.stringify(buildId) },
    plugins: [
      react(),
      {
        name: 'runtime-config',
        configureServer: serveConfig,
        configurePreviewServer: serveConfig,
      },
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
    },
    build: { sourcemap: false },
  };
});
