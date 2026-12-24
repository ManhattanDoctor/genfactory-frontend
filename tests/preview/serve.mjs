import { createServer } from 'vite';

const host = '127.0.0.1';
const port = 5188;
const origin = 'http://' + host + ':' + port;
let data;
const base = {
  id: 64,
  operationId: 'task:42',
  userId: 203,
  type: 'IMAGE',
  model: 'black-forest-labs/flux.2-klein-4b',
  createdDate: '2026-12-22T13:00:00Z',
  payer: { type: 'GROUP', id: 11 },
  reason: 'SAVE_FAILED',
  usd: '0.012345',
  rub: null,
};
const failures = [
  base,
  {
    ...base,
    id: 63,
    operationId: 'async-job:13',
    createdDate: '2026-12-22T12:45:00Z',
    type: 'VIDEO',
    model: 'bytedance/seedance-2.5',
    reason: 'CANCELLED',
    usd: null,
  },
  {
    ...base,
    id: 62,
    operationId: 'task:41',
    createdDate: '2026-12-22T12:00:00Z',
    payer: { type: 'USER', id: 203 },
    reason: 'CONTENT_MODERATION',
    usd: '0',
  },
];

const plugin = {
  name: 'local-preview',
  enforce: 'pre',
  transformIndexHtml() {
    const { id, token } = data;
    const init = `localStorage.setItem('genfactory.keycloak.tokens', JSON.stringify(${JSON.stringify({ id, token })}));
      localStorage.setItem('genfactory.session', '${id}');`;
    return [{ tag: 'script', children: init, injectTo: 'head-prepend' }];
  },
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const { pathname: p, searchParams: q } = new URL(req.url, origin);
      if (
        p != '/config.json' &&
        !p.startsWith('/api/') &&
        !p.startsWith('/genfactory/api/') &&
        !p.startsWith('/socket.io/')
      )
        return next();
      const { models } = data;
      const send = (obj) => {
        res.setHeader('content-type', 'application/json');
        res.setHeader('cache-control', 'no-store');
        res.end(JSON.stringify(obj));
      };
      const page = (items) => {
        send({ items, total: items.length, pages: items.length ? 1 : 0, pageIndex: 0, pageSize: 20 });
      };
      if (p === '/api/task/estimate') return send({ status: 'UNAVAILABLE' });
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.statusCode = 403;
        return send({ message: 'Локальный просмотр без изменений и генерации' });
      }
      if (p === '/config.json') return send({ apiUrl: '/genfactory/api' });
      if (p === '/genfactory/api/config') return send({ gnosisApiUrl: '/api' });
      if (p === '/genfactory/api/session')
        return send({
          user: { id: 203, login: 'Анна' },
          balances: {},
          groups: [],
          resources: {
            genfactory: [],
            gnosis: [
              { name: 'payment-transaction', scopes: ['list'] },
              { name: 'user', scopes: ['search'] },
              { name: 'billing-rule', scopes: ['read'] },
            ],
          },
        });
      if (p === '/api/init') return send({ user: { id: 203, login: 'Анна' }, balances: {} });
      if (p === '/api/aimodels') {
        let filter;
        try {
          filter = JSON.parse(q.get('conditions') || '{}');
        } catch {
          res.statusCode = 400;
          return send({});
        }
        if (!filter?.provider || filter.status !== 'ACTIVE') {
          res.statusCode = 400;
          return send({});
        }
        const rows = models.filter((m) => m.reference.provider === filter.provider);
        const pageSize = Math.min(500, Math.max(1, Number(q.get('pageSize')) || 500)),
          pageIndex = Math.max(0, Number(q.get('pageIndex')) || 0);

        return send({
          items: rows.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize),
          total: rows.length,
          pages: Math.ceil(rows.length / pageSize),
          pageIndex,
          pageSize,
        });
      }
      if (p === '/api/aimodels/details') {
        const model = models.find(
          (m) => m.reference.model === q.get('model') && m.reference.provider === q.get('provider'),
        );
        if (!model) res.statusCode = 404;
        return send(model || {});
      }
      if (p === '/api/aimodel/OPEN_ROUTER_CONVERSATION')
        return send({
          tools: ['IMAGE', 'VIDEO', 'TTS', 'STT'].map((uid) => ({ uid, providers: ['OPEN_ROUTER_' + uid] })),
        });
      if (p === '/api/task' || p === '/api/group') return send([]);
      if (p === '/api/task/failure/list')
        return page(
          failures
            .filter(
              (t) =>
                t.userId === 203 &&
                (!q.get('from') || Date.parse(t.createdDate) >= Date.parse(q.get('from'))),
            )
            .map(({ id, type, userId, reason, createdDate, model }) => ({
              id,
              type,
              userId,
              reason,
              createdDate,
              model,
            })),
        );
      if (p.startsWith('/api/userSearch/')) return send([{ id: 203, login: 'Анна' }]);
      if (p.includes('statistics/groups/')) return send([{ id: 11, name: 'Студия' }]);
      if (p.endsWith('/statistics')) return send([]);
      if (p === '/api/management/task/failure/list')
        return page(
          failures.filter(
            (t) =>
              (!q.get('operationId') || t.operationId === q.get('operationId')) &&
              (!q.get('userId') || t.userId === +q.get('userId')) &&
              (!q.get('groupId') || (t.payer.type === 'GROUP' && t.payer.id === +q.get('groupId'))) &&
              (!q.get('from') || Date.parse(t.createdDate) >= Date.parse(q.get('from'))) &&
              (!q.get('to') || Date.parse(t.createdDate) < Date.parse(q.get('to'))),
          ),
        );
      return page([]);
    });
  },
};
const server = await createServer({
  plugins: [plugin],
  server: { host, port, strictPort: true, hmr: false, watch: null, cors: false },
  optimizeDeps: { entries: ['index.html'] },
});

try {
  data = await server.ssrLoadModule('/tests/preview/data.ts');
  await server.listen();
  await data.checkPreviewCatalog(origin);
  await data.checkPreviewMedia(origin);
  console.log('Локальный стенд готов. Каталог и медиа проверены. Генерации отключены.');
  if (process.argv.includes('--check')) await server.close();
  else server.printUrls();
} catch (error) {
  await server.close();
  throw error;
}
