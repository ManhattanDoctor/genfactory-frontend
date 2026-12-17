import { mockApi } from '../e2e/apiRoutes';
import { mockSession } from '../e2e/session';
import { catalogPage, catalogProvider } from '../e2e/modelCatalog';
import { test, expect, type Page } from '@playwright/test';
import { createServer, type Server } from 'node:https';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join, extname } from 'node:path';
import { execFileSync } from 'node:child_process';
let server: Server;
let directory: string;
let updated = false;
const worker = readFileSync(resolve('dist/genfactory-sw.js'), 'utf8');
const buildId = worker.match(/const VERSION = "([^"]+)"/)![1];
const agent = JSON.parse(readFileSync(resolve('tests/fixtures/agent.json'), 'utf8'));
test.beforeAll(async () => {
  directory = mkdtempSync(join(tmpdir(), 'genfactory-sw-test-'));
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      join(directory, 'key.pem'),
      '-out',
      join(directory, 'cert.pem'),
      '-days',
      '1',
      '-subj',
      '/CN=genfactory.test',
    ],
    { stdio: 'ignore' },
  );
  server = createServer(
    { key: readFileSync(join(directory, 'key.pem')), cert: readFileSync(join(directory, 'cert.pem')) },
    (req, res) => {
      const path = new URL(req.url!, 'https://genfactory.test').pathname;
      const target =
        path === '/genfactory-sw.js' || path.startsWith('/assets/') || path.startsWith('/media/')
          ? path.slice(1)
          : 'index.html';
      try {
        let data = readFileSync(resolve('dist', target));
        if (updated && target.endsWith('.js'))
          data = Buffer.from(data.toString().replaceAll(buildId, 'release-two'));
        res.writeHead(200, {
          'Content-Type':
            (
              {
                '.js': 'application/javascript',
                '.css': 'text/css',
                '.html': 'text/html',
                '.woff2': 'font/woff2',
                '.svg': 'image/svg+xml',
              } as Record<string, string>
            )[extname(target)] || 'application/octet-stream',
          'Cache-Control': 'no-store',
        });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end();
      }
    },
  );
  await new Promise<void>((r) => server.listen(5443, '0.0.0.0', r));
});
test.afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(directory, { recursive: true, force: true });
});
test.beforeEach(() => {
  updated = false;
});
async function setup(page: Page, running = false, path = '/agent', accountReady?: Promise<void>) {
  let writes = 0;
  await mockSession(page, 'test-session');
  await mockApi(page, async (route) => {
    if (route.request().method() !== 'GET') writes++;
    const url = new URL(route.request().url());
    if (url.pathname === '/api/init' || url.pathname === '/genfactory/api/session') await accountReady;
    let body: unknown = {};
    if (url.pathname === '/api/init') body = { user: { id: 7 }, balances: { RUB: '100' } };
    else if (url.pathname === '/genfactory/api/session') body = { resources: { genfactory: [] } };
    else if (url.pathname === '/genfactory/api/template') body = { items: [], pages: 0, total: 0 };
    else if (url.pathname === '/api/openId/resources') body = [];
    else if (url.pathname === '/api/aimodels')
      body = catalogPage(catalogProvider(url) === agent.reference.provider ? [agent] : []);
    else if (url.pathname.startsWith('/api/aimodel/')) body = { tools: [] };
    else if (url.pathname === '/api/conversation')
      body = {
        items: running ? [{ id: 1, userId: 7, name: 'Running work', status: 'LOADING' }] : [],
        pages: 1,
        total: running ? 1 : 0,
      };
    return route.fulfill({ json: body });
  });
  await page.goto(path);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  // The account changes the editor key. Start the update scenario in the signed-in editor.
  if (!accountReady && path === '/agent')
    await expect(page.getByRole('link', { name: 'Мой аккаунт' })).toContainText('1,00 GF');
  await expect(page.getByRole('button', { name: 'Обновить приложение' })).toHaveCount(0);
  return () => writes;
}
async function release(page: Page) {
  updated = true;
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration())!.update();
  });
  await expect(page.getByRole('button', { name: 'Обновить приложение' })).toBeVisible();
}
test('the same Git revision keeps the existing worker without an update notice', async ({ page }) => {
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  expect(buildId).toBe(revision);
  await setup(page);
  const state = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.update();
    return { installing: !!registration.installing, waiting: !!registration.waiting };
  });
  expect(state).toEqual({ installing: false, waiting: false });
  await expect(page.getByRole('button', { name: 'Обновить приложение' })).toHaveCount(0);
});

test('a fresh tab ignores the old controller when reconnecting with a waiting worker', async ({
  page,
  context,
}) => {
  await setup(page);
  await release(page);
  const fresh = await context.newPage();
  await fresh.setViewportSize({ width: 390, height: 844 });
  await setup(fresh, false, '/chat');
  await expect(fresh.getByLabel('Запрос', { exact: true })).toBeVisible();
  const versions = await fresh.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const controller = navigator.serviceWorker.controller!;
    const waiting = registration.waiting!;
    return new Promise<string[]>((resolve) => {
      const versions = new Map<MessageEventSource, string>();
      const receive = (event: MessageEvent) => {
        if (event.data?.type !== 'GENFACTORY_VERSION' || !event.source) return;
        versions.set(event.source, event.data.version);
        if (!versions.has(controller) || !versions.has(waiting)) return;
        navigator.serviceWorker.removeEventListener('message', receive);
        resolve([versions.get(controller)!, versions.get(waiting)!]);
      };
      navigator.serviceWorker.addEventListener('message', receive);
      window.dispatchEvent(new Event('online'));
      controller.postMessage({ type: 'GENFACTORY_VERSION' });
    });
  });
  expect(versions).toEqual([buildId, 'release-two']);
  await expect(fresh.getByRole('button', { name: 'Обновить приложение' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Обновить приложение' })).toBeVisible();
});

test('production worker updates on demand, preserves draft and never resends a request', async ({ page }) => {
  const writes = await setup(page);
  await page.getByLabel('Вопрос', { exact: true }).fill('Сохранить этот черновик после обновления');
  await release(page);
  await expect(page.getByLabel('Вопрос', { exact: true })).toHaveValue(
    'Сохранить этот черновик после обновления',
  );
  await page.getByRole('button', { name: 'Обновить приложение' }).click();
  await page.waitForLoadState('load');
  await page.getByRole('button', { name: /Восстановить/ }).click();
  await expect(page.getByLabel('Вопрос', { exact: true })).toHaveValue(
    'Сохранить этот черновик после обновления',
  );
  await expect(page.getByRole('button', { name: 'Обновить приложение' })).toHaveCount(0);
  expect(writes()).toBe(0);
  expect(await page.evaluate(() => caches.keys())).toEqual([]);
});
test('a missing worker activation notification falls back to reload and preserves the draft', async ({
  page,
}) => {
  await page.addInitScript(() => {
    navigator.serviceWorker.addEventListener('controllerchange', (event) => {
      if (sessionStorage.getItem('test-skip-controller-notification')) {
        sessionStorage.removeItem('test-skip-controller-notification');
        event.stopImmediatePropagation();
      }
    });
  });
  let resolveAccount!: () => void;
  const accountReady = new Promise<void>((resolve) => {
    resolveAccount = resolve;
  });
  const writes = await setup(page, false, '/chat', accountReady);
  const draft = page.getByLabel('Запрос', { exact: true });
  try {
    await expect(page.getByRole('status', { name: 'Загружаем аккаунт' })).toBeVisible();
    await expect(draft).toHaveCount(0);
  } finally {
    resolveAccount();
  }
  await draft.fill('Сохранить черновик при задержке обновления');
  await release(page);
  await page.evaluate(() => sessionStorage.setItem('test-skip-controller-notification', 'true'));
  const button = page.getByRole('button', { name: 'Обновить приложение' });
  const navigation = page.waitForEvent('load');
  await button.click();
  await expect(button).toHaveAttribute('aria-busy', 'true');
  await navigation;
  await expect(draft).toHaveValue('Сохранить черновик при задержке обновления');
  await expect(button).toHaveCount(0);
  expect(writes()).toBe(0);
});

test('update is disabled while a server generation is running', async ({ page }) => {
  await setup(page, true);
  await release(page);
  await expect(page.getByRole('button', { name: 'Обновить приложение' })).toBeDisabled();
});
test('a busy update notice can be dismissed without reloading or sending a request', async ({ page }) => {
  const writes = await setup(page, true);
  await page.getByLabel('Вопрос', { exact: true }).fill('Не терять черновик');
  await release(page);
  await expect(page.getByRole('button', { name: 'Обновить приложение' })).toBeDisabled();
  const navigation = await page.evaluate(() => performance.timeOrigin);
  await page.getByRole('button', { name: 'Позже', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Обновление приложения' })).toHaveCount(0);
  await expect(page.getByLabel('Вопрос', { exact: true })).toHaveValue('Не терять черновик');
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(navigation);
  expect(writes()).toBe(0);
});
test('storage failure prevents reload and preserves the typed draft', async ({ page }) => {
  await setup(page);
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('genfactory.draft.')) throw new Error('Quota exceeded');
      original.call(this, key, value);
    };
  });
  await page.getByLabel('Вопрос', { exact: true }).fill('Черновик нельзя потерять');
  await release(page);
  await page.getByRole('button', { name: 'Обновить приложение' }).click();
  await expect(page.getByRole('alert')).toContainText('Не удалось сохранить черновик');
  await expect(page.getByLabel('Вопрос', { exact: true })).toHaveValue('Черновик нельзя потерять');
});
test('a production bundle on localhost does not register the worker', async ({ page }) => {
  await page.goto('https://localhost:5443/');
  await expect(page.getByRole('heading').first()).toBeVisible();
  expect(await page.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length))).toBe(0);
});

test('updating one tab does not reload another tab with an unfinished draft', async ({ page, context }) => {
  await setup(page);
  const other = await context.newPage();
  await setup(other);
  const draft = other.getByLabel('Вопрос', { exact: true });
  await draft.fill('Не перезагружать другую вкладку');
  await expect(draft).toHaveValue('Не перезагружать другую вкладку');
  await release(page);
  await page.getByRole('button', { name: 'Обновить приложение' }).click();
  await expect(other.getByRole('button', { name: 'Обновить приложение' })).toBeVisible();
  await expect(other.getByLabel('Вопрос', { exact: true })).toHaveValue('Не перезагружать другую вкладку');
});

test('a pending POST blocks reload even before the server reports a running job', async ({ page }) => {
  await setup(page);
  let entered = false;
  let finish!: () => void;
  const wait = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route('**/api/conversation', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    entered = true;
    await wait;
    await route.fulfill({ status: 503, json: { message: 'Test rejection; no generation submitted' } });
  });
  await page.getByLabel('Вопрос', { exact: true }).fill('Запрос ещё отправляется');
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect.poll(() => entered).toBeTruthy();
  try {
    await release(page);
    await expect(page.getByRole('button', { name: 'Обновить приложение' })).toBeDisabled();
  } finally {
    finish();
  }
  await expect(page.getByRole('button', { name: 'Обновить приложение' })).toBeEnabled();
});

test('content studio preserves its draft and controls across a worker update without sending', async ({
  page,
}) => {
  const writes = await setup(page, false, '/chat');
  await page.getByLabel('Запрос', { exact: true }).fill('Сохранить идею студии при обновлении');
  await page.getByRole('button', { name: 'Изображение', exact: true }).click();
  await release(page);
  await Promise.all([
    page.waitForEvent('load'),
    page.getByRole('button', { name: 'Обновить приложение' }).click(),
  ]);
  await expect(page.getByLabel('Запрос', { exact: true })).toHaveValue(
    'Сохранить идею студии при обновлении',
  );
  await expect(page.getByRole('button', { name: 'Изображение', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Обновить приложение' })).toHaveCount(0);
  expect(writes()).toBe(0);
});

test('content studio refuses a worker update when its draft cannot be saved', async ({ page }) => {
  const writes = await setup(page, false, '/chat');
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('genfactory.draft.')) throw new Error('Quota exceeded');
      original.call(this, key, value);
    };
  });
  await page.getByLabel('Запрос', { exact: true }).fill('Не потерять черновик студии');
  await release(page);
  await page.getByRole('button', { name: 'Обновить приложение' }).click();
  await expect(page.getByRole('alert')).toContainText('Не удалось сохранить черновик');
  await expect(page.getByLabel('Запрос', { exact: true })).toHaveValue('Не потерять черновик студии');
  expect(writes()).toBe(0);
});
