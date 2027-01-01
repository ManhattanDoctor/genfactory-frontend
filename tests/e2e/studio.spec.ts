import { editingModel } from './mediaTaskMock';
import { audioModels } from '../fixtures/audioModels';
import { videoBaselines } from '../fixtures/videoBaselines';
import { mockApi as interceptApi } from './apiRoutes';
import { withStudioContext } from '../../src/features/content-studio/studioAgent';
import { catalogProvider, catalogPage, catalogResponse } from './modelCatalog';
import { modelTitle } from '../../src/features/catalog/presentation';
import { test, expect, type Page, type WebSocketRoute } from '@playwright/test';
import { expectFooterSpacing } from './footerSpacing';
import { CoinId } from '../../.gnosis-client/coin/CoinId';
import { readFileSync } from 'node:fs';
import {
  FileReferenceType,
  type IConversation,
  type IConversationMessage,
  type IModelDescription,
  type ISessionGroup,
} from '../../src/lib/types';
const templates: {
  id: string;
  kind: string;
  title: string;
  src: string;
  previewSrc?: string;
  poster?: string;
  genre?: string;
  ratio?: string;
}[] = JSON.parse(
  readFileSync(new URL('../fixtures/legacy-templates/templates.json', import.meta.url), 'utf8'),
);
const catalog: IModelDescription[] = JSON.parse(
  readFileSync(new URL('../fixtures/catalog.json', import.meta.url), 'utf8'),
);
const agent: IModelDescription = JSON.parse(
  readFileSync(new URL('../fixtures/agent.json', import.meta.url), 'utf8'),
);
const file = {
  id: 12,
  uid: 'test-file',
  userId: 7,
  name: 'Test result',
  path: '/media/gallery-1.jpg',
  type: 'IMAGE',
  mime: 'image/png',
  createdDate: '2026-11-01T10:00:00Z',
};
const pagination = <T>(items: T[], pageSize = 24) => ({
  items,
  total: items.length,
  pages: 1,
  pageSize,
  pageIndex: 0,
});
function savedConversation(id = 101): IConversation {
  return {
    id,
    userId: 7,
    name: 'Saved creative work',
    status: 'LOADED',
    model: agent.reference.provider,
    options: {
      model: agent.reference.model,
      tools: [
        {
          uid: 'IMAGE',
          settings: {
            model: catalog.find((item) => item.reference.provider === 'OPEN_ROUTER_IMAGE')!.reference,
            options: {},
            isLockSelection: true,
          },
        },
        { uid: 'VIDEO' },
      ],
    },
    tags: ['genfactory'],
    createdDate: file.createdDate,
  };
}
// Старые редакторы остаются доступны по URL; их пункты убраны из меню прототипа.
async function navigateLegacyRoute(page: Page, path: string) {
  await page.evaluate((path) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  if (!path.startsWith('/image') && !path.startsWith('/video'))
    await expect(page.locator('.image-workspace')).toHaveCount(0);
}
async function selectLibraryFile(page: Page, name: string): Promise<void> {
  const picker = page.getByRole('dialog', { name: 'Библиотека' });
  await picker.getByText(name, { exact: true }).click();
  const confirm = picker.getByRole('button', { name: /^Добавить \(\d+\)$/ });
  if (await confirm.isVisible()) await confirm.click();
}

async function openViewerActions(page: Page) {
  const trigger = page.locator('.preview-menu > summary');
  if ((await trigger.isVisible()) && (await trigger.locator('..').getAttribute('open')) === null)
    await trigger.click();
}
async function openFileMenuGroup(page: Page, label = 'Дополнительно'): Promise<void> {
  const summary = page
    .locator('details[open] > .preview-menu-panel > .file-menu-group > summary')
    .filter({ hasText: label });
  if ((await summary.locator('..').getAttribute('open')) === null) await summary.click();
}

function authToken(sub = 'test-session', exp = 4000000000): string {
  return [
    Buffer.from('{"alg":"RS256"}').toString('base64url'),
    Buffer.from(JSON.stringify({ sub, exp })).toString('base64url'),
    'signature',
  ].join('.');
}
function authTokens(sub = 'test-session') {
  return { access: authToken(sub), refresh: authToken(`${sub}-refresh`), id: authToken(`${sub}-id`) };
}

function sessionFixture(groups: Partial<ISessionGroup>[] = []) {
  return { user: { id: 7 }, balances: { RUB: '1250.50' }, groups, resources: { gnosis: [], genfactory: [] } };
}

async function mockTeams(page: Page, groups: Partial<ISessionGroup>[]) {
  await page.route('**/api/group', (route) => route.fulfill({ json: groups }));
  await page.route('**/genfactory/api/session', (route) => route.fulfill({ json: sessionFixture(groups) }));
}

async function mockApi(page: Page, signedIn = true) {
  await page.route('**/test-video.mp4', (route) =>
    route.fulfill({
      contentType: 'video/mp4',
      body: readFileSync(new URL('../fixtures/preview.mp4', import.meta.url)),
    }),
  );
  const state = {
    conversations: [] as IConversation[],
    messages: new Map<number, IConversationMessage[]>(),
    creates: [] as any[],
    sends: [] as any[],
    tasks: [] as any[],
    generated: [] as any[],
    forbidden: [] as string[],
    abortAfterAccept: false,
    uploads: 0,
    edits: [] as any[],
    patches: [] as any[],
    progress: null as unknown,
    socket: undefined as WebSocketRoute | undefined,
    joinedRooms: [] as string[],
    pongs: 0,
  };
  await page.routeWebSocket('**/socket.io/**', (socket) => {
    state.socket = socket;
    socket.send(
      '0' +
        JSON.stringify({
          sid: 'mock-engine',
          upgrades: [],
          pingInterval: 25000,
          pingTimeout: 20000,
          maxPayload: 1000000,
        }),
    );
    socket.onMessage((message) => {
      const text = String(message);
      if (text.startsWith('40/gnosisai,')) {
        socket.send('40/gnosisai,' + JSON.stringify({ sid: 'mock-namespace' }));
        socket.send('42/gnosisai,' + JSON.stringify(['transportSocketConnected']));
      } else if (text.startsWith('42/gnosisai,')) {
        const [name, command] = JSON.parse(text.slice(text.indexOf('[')));
        if (name === 'transportSocketCommandRequest') {
          if (command.request.action === 'ADD') state.joinedRooms.push(command.request.name);
          if (command.isNeedReply)
            socket.send(
              '42/gnosisai,' +
                JSON.stringify([
                  'transportSocketCommandResponse',
                  { id: command.id, response: command.request.name },
                ]),
            );
        }
      } else if (text === '3') {
        state.pongs++;
      }
    });
  });
  if (signedIn)
    await page.addInitScript(
      ({ origin, token }) => {
        if (location.origin !== origin || sessionStorage.getItem('test.auth.initialized')) return;
        sessionStorage.setItem('test.auth.initialized', 'true');
        if (!localStorage.getItem('genfactory.keycloak.tokens')) {
          localStorage.setItem('genfactory.keycloak.tokens', JSON.stringify({ id: 'test-session', token }));
          localStorage.setItem('genfactory.session', 'test-session');
        }
      },
      { origin: new URL(test.info().project.use.baseURL!).origin, token: authTokens() },
    );
  await page.route('https://sso.example.test/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>SSO logout</h1>' }),
  );
  await interceptApi(page, async (route) => {
    if (new URL(route.request().url()).pathname === '/api/task' && route.request().method() === 'GET')
      return route.fulfill({ json: [] });
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    let body: unknown;
    let status = 200;
    const messageMatch = path.match(/^\/api\/conversation\/(\d+)\/message$/);
    const conversationMatch = path.match(/^\/api\/conversation\/(\d+)$/);
    if (path === '/genfactory/api/session' && method === 'GET') body = sessionFixture();
    else if (/^\/genfactory\/api\/template\/\d+$/.test(path) && method === 'GET') {
      const id = path.split('/').pop()!;
      const item = templates[Number(id) - 1];
      if (!item) return route.fulfill({ status: 404, json: { message: 'Unknown template' } });
      const prompts = JSON.parse(
        readFileSync(
          new URL('../fixtures/legacy-templates/template-prompts/' + item.kind + '.json', import.meta.url),
          'utf8',
        ),
      );
      const reference = (item as { referenceVideoSrc?: string }).referenceVideoSrc;
      body = {
        ...item,
        id,
        ...(reference ? { referenceVideoSrc: new URL(reference, 'https://cdn.example.test').href } : {}),
        prompt: prompts[item.id],
        fields: { PRODUCT: { labels: { ru: 'Название вашего продукта' } } },
      };
    } else if (path === '/api/group' && method === 'GET') body = [];
    else if (path === '/genfactory/api/template' && method === 'GET') {
      const section = url.searchParams.get('section');
      const items = templates
        .map((item, i) => ({
          ...item,
          id: String(i + 1),
          tags: item.genre ? [item.genre] : [],
          previewRatio: item.ratio?.replace(':', ' / '),
        }))
        .filter((item) => item.kind !== 'presentation' && (section === 'studio' || item.kind === section));
      const pageIndex = Number(url.searchParams.get('pageIndex') || 0);
      const pageSize = Number(url.searchParams.get('pageSize') || 100);
      body = {
        items: items.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize),
        total: items.length,
        pages: Math.ceil(items.length / pageSize),
        pageIndex,
        pageSize,
      };
    } else if (path === '/api/init')
      body = {
        user: { id: 7, preferences: { name: 'Anna', email: 'anna@example.test' } },
        balances: { RUB: '1250.50' },
      };
    else if (path === '/api/openId/resources' && method === 'GET') body = [];
    else if (path === '/api/config')
      body = { keycloak: { url: 'https://sso.example.test', realm: 'gnosis', clientId: 'gnosis' } };
    else if (path === '/api/task/estimate' && method === 'POST') body = { status: 'UNAVAILABLE' };
    else if (path === '/api/task' && method === 'POST') {
      const input = route.request().postDataJSON();
      state.tasks.push(input);
      const video = input.model === 'OPEN_ROUTER_VIDEO';
      const result = {
        ...file,
        ...(video ? { type: 'VIDEO', mime: 'video/mp4', path: '/test-video.mp4' } : {}),
        origin: {
          kind: 'GENERATION',
          sourceFileIds:
            input.task.references
              ?.filter((item: { type: string }) => item.type === 'FILE')
              .map((item: { id: number }) => item.id) || [],
          generation: {
            model: { provider: input.model, model: input.options.model },
            prompt: input.task.prompt,
            options: input.options,
          },
        },
      };
      state.generated = [result];
      body = {
        result: video ? { externalId: 'video-test', fileId: result.id } : [],
        cost: { status: 'FINAL', amounts: [{ amount: '1', coinId: 'RUB' }] },
        files: [result],
      };
      if (state.abortAfterAccept) {
        await route.abort('failed');
        return;
      }
    } else if (path.startsWith('/api/task/conversation')) body = state.progress;
    else if (['/api/aimodel/OPEN_AI_CONVERSATION', '/api/aimodel/OPEN_ROUTER_CONVERSATION'].includes(path))
      body = {
        tools: [
          { uid: 'YANDEX' },
          { uid: 'IMAGE' },
          { uid: 'VIDEO' },
          { uid: 'DOCUMENT_READ' },
          { uid: 'mcp:TEST', name: 'Test connector' },
        ],
      };
    else if (path === '/api/aimodels')
      body =
        catalogProvider(url) === 'OPEN_ROUTER_CONVERSATION'
          ? [agent]
          : catalog.filter((m) => m.reference.provider === catalogProvider(url));
    else if (path === '/api/conversation' && method === 'POST') {
      const data = route.request().postDataJSON();
      state.creates.push(data);
      const conversation = { ...savedConversation(101 + state.conversations.length), ...data };
      state.conversations.push(conversation);
      body = conversation;
      status = 201;
    } else if (path === '/api/conversation') {
      const conditions = JSON.parse(url.searchParams.get('conditions')!);
      expect(conditions.userId).toBe(
        route.request().headers().authorization === `Bearer ${authToken('second-user')}` ? 8 : 7,
      );
      body = pagination(
        state.conversations.filter(
          (c) =>
            c.userId === conditions.userId &&
            (!conditions.status || c.status === conditions.status) &&
            (conditions.isArchived === undefined || !!c.isArchived === conditions.isArchived) &&
            (conditions.isFavorite === undefined || !!c.isFavorite === conditions.isFavorite),
        ),
      );
    } else if (messageMatch) {
      const id = Number(messageMatch[1]);
      if (method === 'GET') {
        expect(JSON.parse(url.searchParams.get('conditions')!).conversationId).toBe(id);
        body = pagination([...(state.messages.get(id) || [])].reverse(), 20);
      } else {
        const data = route.request().postDataJSON();
        state.sends.push({ id, ...data });
        const messages = state.messages.get(id) || [];
        messages.push({
          id: messages.length + 1,
          role: 'USER',
          text: data.text,
          references: data.references,
          settings: data.settings,
          files:
            data.references?.some((reference: any) => reference.type === 'FILE') || data.files?.length
              ? [file]
              : [],
          createdDate: file.createdDate,
        });
        const result = {
          ...file,
          ...(data.settings.tools[0]?.uid === 'VIDEO'
            ? { type: 'VIDEO', mime: 'video/mp4', path: '/test-video.mp4' }
            : {}),
        };
        body = {
          id: messages.length + 1,
          role: 'ASSISTANT',
          text: data.text.includes('[Genfactory:prompt-input] ')
            ? JSON.stringify({
                status: 'ready',
                title: 'Готовый промпт',
                prompt: 'Точный промпт для генерации.',
                observations: [],
                clarifications: [],
                limitations: [],
              })
            : data.settings?.isToolsDisabled || data.text.startsWith('[Genfactory:')
              ? 'Точный промпт для генерации.'
              : 'Готово: результат сохранён.',
          files: data.settings?.isToolsDisabled || data.text.startsWith('[Genfactory:') ? [] : [result],
          createdDate: file.createdDate,
        };
        messages.push(body as IConversationMessage);
        state.messages.set(id, messages);
        const conversation = state.conversations.find((c) => c.id === id);
        if (conversation) conversation.status = 'LOADED';
        if (state.abortAfterAccept) {
          await route.abort('failed');
          return;
        }
      }
    } else if (conversationMatch) {
      const found = state.conversations.find((c) => c.id === Number(conversationMatch[1]));
      if (method === 'PATCH' && found) {
        const changes = route.request().postDataJSON();
        state.patches.push(changes);
        Object.assign(found, changes);
      }
      if (method === 'PUT' && found) {
        const changes = route.request().postDataJSON();
        state.edits.push(changes);
        Object.assign(found, changes);
      }
      body = found;
      if (!body) {
        status = 404;
        body = { message: 'Conversation not found' };
      }
    } else if (path === '/api/file' && method === 'GET')
      body = pagination(state.generated.length ? state.generated : [file]);
    else if (path === '/api/file' && method === 'POST') body = { ...file, id: 12 + state.uploads++ };
    else if (path === '/api/file/12') body = file;
    else if (/^\/api\/file\/\d+$/.test(path) && Number(path.split('/').pop()) < 12 + state.uploads)
      body = { ...file, id: Number(path.split('/').pop()) };
    else if (/^\/api\/file\/\d+\/download$/.test(path)) body = {};
    else if (path === '/api/paymentTransaction') body = pagination([]);
    else if (path === '/api/openId/logoutByRefreshToken') body = {};
    else {
      state.forbidden.push(path);
      status = 404;
      body = { message: 'Unexpected endpoint' };
    }
    await route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(catalogResponse(route.request().url(), body)),
    });
  });
  return state;
}
async function submit(page: Page, prompt = 'A calm cinematic forest', kind = 'image') {
  await page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ }).fill(prompt);
  await page
    .getByRole('button', {
      name:
        kind === 'image' ? /^(Создать изображение|Собрать изображение)$/ : /^(Создать видео|Собрать видео)$/,
      exact: true,
    })
    .click();
}
async function chooseModel(page: Page, key: string) {
  const control = page.getByLabel('Модель', { exact: true });
  await expect(control).toBeEnabled();
  if (await control.evaluate((el) => el.tagName === 'SELECT')) await control.selectOption(key);
  else {
    await control.click();
    const model = catalog.find((m) => `${m.reference.provider}:${m.reference.model}` === key)!;
    await page.getByRole('option', { name: modelTitle(model), exact: true }).click();
  }
}
async function expectCompleted(page: Page) {
  await expect(page.locator('.image-workspace, .video-workspace, .studio').first()).toBeVisible();
  if (await page.locator('.image-workspace, .video-workspace').count())
    await expect(page.locator('.image-result, .video-result')).toHaveCount(1);
  else await expect(page.getByText('Готово: результат сохранён.', { exact: true })).toBeVisible();
}
async function expectQuality(page: Page, quality: string) {
  const settings = page.getByRole('button', { name: 'Настройки', exact: true });
  if (await settings.isVisible()) {
    await settings.click();
    await expect(page.getByRole('radio', { name: quality, exact: true })).toBeChecked();
    await page.keyboard.press('Escape');
  } else {
    await expect(page.getByLabel('Разрешение', { exact: true })).toHaveValue(JSON.stringify(quality));
  }
}
test('guest can explore and open a studio without fabricated models', { tag: '@smoke' }, async ({ page }) => {
  await mockApi(page, false);
  await page.goto('/');
  await page.screenshot({ path: 'test-results/home-desktop.png', fullPage: true });
  await page.getByRole('link', { name: 'Изображения', exact: true }).click();
  await submit(page, 'Гостевая идея');
  await expect(page).toHaveURL(/sso\.example\.test.*openid-connect\/auth/);
  expect(new URL(page.url()).searchParams.get('theme')).toBe('genfactory');
});
test(
  'image studio sends a direct task with saved results and creates no conversation',
  { tag: '@smoke' },
  async ({ page }) => {
    const state = await mockApi(page);
    await page.goto('/image');
    await submit(page);
    await expectCompleted(page);
    expect(state.creates).toHaveLength(0);
    expect(state.sends).toHaveLength(0);
    expect(state.tasks).toHaveLength(1);
    expect(state.tasks[0]).toMatchObject({
      model: catalog.find((model) => model.reference.provider === 'OPEN_ROUTER_IMAGE')!.reference.provider,
      isSaveResult: true,
      options: {
        model: catalog.find((model) => model.reference.provider === 'OPEN_ROUTER_IMAGE')!.reference.model,
      },
    });
    expect(state.tasks[0].task.prompt).toBe('A calm cinematic forest');
    expect(state.forbidden).toEqual([]);
    await expect(page).not.toHaveURL(/conversation=/);
    await page.screenshot({ path: 'test-results/studio-desktop.png', fullPage: true });
    await navigateLegacyRoute(page, '/library');
    await expect(page.getByRole('button', { name: /Test result/ })).toBeVisible();
  },
);
test('output team for a direct image is independent of conversation settings', async ({ page }) => {
  const state = await mockApi(page);
  await mockTeams(page, [{ id: 3, name: 'Студия', ownerId: 7 }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/image');
  await page.getByRole('button', { name: 'Настройки результата · Личный счёт' }).click();
  await page
    .getByRole('region', { name: 'Настройки результата' })
    .getByLabel('Кому доступны результаты')
    .selectOption('3');
  await page.keyboard.press('Escape');
  await submit(page);
  await expect.poll(() => state.tasks.length).toBe(1);
  expect(state.tasks[0].fileOutput).toMatchObject({ groupId: 3 });
});

test('model choices and options scroll inside their panels across media workspaces', async ({ page }) => {
  test.slow();
  await mockApi(page);
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: width === 390 ? 690 : 600 });
    for (const path of ['/image', '/video', '/chat']) {
      await page.goto(path);
      if (path === '/chat') await page.getByRole('button', { name: 'Изображение', exact: true }).click();
      const controls = page.locator('.model-settings-control');
      for (const selector of ['.cw-chip, .cw-model', '.image-aspect-trigger']) {
        const button = controls.locator(selector).first();
        await button.click();
        const body = page
          .locator('.panel-scroll:visible')
          .filter({ has: page.locator('button, select, input') })
          .last();
        await expect(body).toBeVisible();
        await expect(body).toHaveCSS('overscroll-behavior-y', 'contain');
        const result = await body.evaluate((el) => {
          const pageTop = window.scrollY;
          el.scrollTop = el.scrollHeight;
          return el.scrollTop + el.clientHeight >= el.scrollHeight - 1 && window.scrollY === pageTop;
        });
        expect(result).toBe(true);
        await page.keyboard.press('Escape');
        await expect(body).toHaveCount(0);
      }
    }
  }
});

test('session supplies teams across workspaces without duplicate reads', async ({ page }) => {
  test.slow();
  await mockApi(page);
  let userId = 7;
  const reads: string[] = [];
  const paths = ['/genfactory/api/session', '/api/group', '/api/init', '/api/openId/resources'];
  await page.route('**/genfactory/api/session', (route) =>
    route.fulfill({
      json: {
        user: { id: userId },
        balances: { RUB: '1000' },
        resources: { gnosis: [], genfactory: [] },
        groups: [{ id: 3, name: 'Редакция', ownerId: 7, coinId: 'RUB', budget: '100.0050000000000001' }],
      },
    }),
  );
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (paths.includes(path) && request.method() === 'GET') reads.push(path);
  });
  await page.goto('/image');
  for (const path of ['/image', '/video', '/chat']) {
    if (path !== '/image')
      await page
        .locator('a[href="' + path + '"]:visible')
        .first()
        .click();
    await expect(page).toHaveURL(new RegExp(path + '$'));
    const settings = page.getByRole('button', { name: /^Настройки результата/ });
    await settings.click();
    const wallet = page.getByRole('combobox', { name: 'Счёт списания' });
    const tags = page.getByLabel('Теги результатов через запятую');
    await expect(wallet).toContainText('Редакция · 100,01 GF');
    if (path === '/image') {
      await wallet.selectOption('3');
      await tags.fill('Черновик');
    }
    await expect(wallet).toHaveValue('3');
    await expect(tags).toHaveValue('Черновик');
    await page.keyboard.press('Escape');
  }
  expect(reads).toEqual(['/genfactory/api/session']);
  const settings = page.getByRole('button', { name: /^Настройки результата/ });
  const wallet = page.getByRole('combobox', { name: 'Счёт списания' });
  for (const id of [8, 7]) {
    userId = id;
    const sessionId = id === 7 ? 'test-session' : 'second-user';
    await page.evaluate(
      ({ sessionId, token }) => {
        localStorage.setItem('genfactory.session', sessionId);
        localStorage.setItem('genfactory.keycloak.tokens', JSON.stringify({ id: sessionId, token }));
      },
      { sessionId, token: authTokens(sessionId) },
    );
    await page.goto('/video');
    await settings.click();
    await expect(wallet).toHaveValue(id === 7 ? '3' : 'personal');
    await expect(page.getByLabel('Теги результатов через запятую')).toHaveValue(id === 7 ? 'Черновик' : '');
  }
  await wallet.selectOption('personal');
  await page.reload();
  await settings.click();
  await expect(wallet).toHaveValue('personal');
});

test('content studio saves team access for the conversation', async ({ page }) => {
  const state = await mockApi(page);
  await mockTeams(page, [{ id: 3, name: 'Студия', ownerId: 7, coinId: CoinId.RUB }]);
  const folder = { ...file, id: 80, uid: 'campaign-results', name: 'Кампания', type: 'DIRECTORY' };
  await page.route('**/api/file?*', (route) => {
    const conditions = JSON.parse(new URL(route.request().url()).searchParams.get('conditions') || '{}');
    return route.fulfill({
      json: pagination(conditions.uid || typeof conditions.directory !== 'string' ? [folder] : []),
    });
  });
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Изображение', exact: true }).click();
  await page
    .locator('.studio-send-actions')
    .getByRole('button', { name: /^Настройки результата/ })
    .click();
  const dialog = page.getByRole('region', { name: 'Настройки результата' });
  await dialog.getByRole('combobox', { name: 'Счёт списания' }).selectOption('3');
  const folderButton = dialog.getByRole('button', { name: 'Папка результатов' });
  await expect(folderButton).toHaveText('Корень библиотеки');
  await expect(folderButton).toHaveAttribute('aria-haspopup', 'dialog');
  const select = dialog.getByRole('combobox', { name: 'Счёт списания' });
  for (const property of ['height', 'border-radius', 'background-color', 'padding-left', 'font-size'])
    await expect(folderButton).toHaveCSS(
      property,
      await select.evaluate((el, key) => getComputedStyle(el).getPropertyValue(key), property),
    );
  await folderButton.click();
  const picker = page.getByRole('dialog', { name: 'Папка результатов' });
  await picker.getByRole('button', { name: /^Кампания Папка/ }).click();
  await picker.getByRole('button', { name: 'Выбрать', exact: true }).click();
  await dialog.getByLabel('Кому доступны результаты').selectOption('3');
  await dialog.getByLabel('Теги результатов через запятую').fill('товар, каталог');
  await expect(dialog.getByRole('button', { name: 'Готово' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(state.creates).toHaveLength(0);
  await page.reload();
  await page.getByRole('button', { name: 'Настройки результата · Командный счёт' }).click();
  await expect(dialog.getByRole('button', { name: 'Папка результатов' })).toHaveText('Кампания');
  await expect(dialog.getByLabel('Кому доступны результаты')).toHaveValue('3');
  await expect(dialog.getByLabel('Теги результатов через запятую')).toHaveValue('товар,каталог');
  await expect(dialog.getByRole('combobox', { name: 'Счёт списания' })).toHaveValue('3');
  expect(
    await dialog.evaluate(
      (el) =>
        Math.abs(el.getBoundingClientRect().width - el.closest('form')!.getBoundingClientRect().width) < 1 &&
        el.scrollWidth <= el.clientWidth,
    ),
  ).toBe(true);
  await page.keyboard.press('Escape');
  await page.locator('#cw-draft').fill('Чашка на белом фоне');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.creates[0].payer).toEqual({ type: 'GROUP', id: 3 });
  expect(state.sends[0].settings.payer).toEqual(state.creates[0].payer);
  expect(state.creates[0].fileOutput).toMatchObject({
    directory: 'campaign-results',
    groupId: 3,
    tags: ['товар', 'каталог'],
  });
  expect(state.sends[0].settings.fileOutput).toBeUndefined();
});

test('an existing conversation saves generation settings without sending a message', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/chat?conversation=101');
  const button = page
    .locator('.studio-send-actions')
    .getByRole('button', { name: 'Папка и теги результата' });
  await button.click();
  const dialog = page.getByRole('region', { name: 'Настройки результата' });
  await dialog.getByLabel('Теги результатов через запятую').fill('кампания');
  await expect(dialog.getByRole('button', { name: 'Готово' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect.poll(() => state.edits).toContainEqual({ payer: null, fileOutput: { tags: ['кампания'] } });
  await button.click();
  await expect(dialog.getByLabel('Теги результатов через запятую')).toHaveValue('кампания');
  expect(state.sends).toHaveLength(0);
});

test('advanced editor: invalid parameters do not create or execute a conversation', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto('/image?studio=advanced');
  await expect(page.getByLabel('Модель', { exact: true })).toBeEnabled();
  await page.getByLabel('Размер', { exact: true }).fill('invalid');
  await submit(page);
  await expect(page.getByRole('alert')).toContainText('Неверный размер');
  await expect(page.getByRole('alert')).not.toContainText(/pattern|must|options/);
  await page.setViewportSize({ width: 390, height: 844 });
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Неверный размер');
  await expect(alert).toBeVisible();
  expect(await alert.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  expect(state.tasks).toHaveLength(0);
  expect(state.creates).toHaveLength(0);
  expect(state.sends).toHaveLength(0);
});
test('video settings use a direct video task and server-saved files', { tag: '@smoke' }, async ({ page }) => {
  const state = await mockApi(page);
  await page.goto('/video');
  await submit(page, 'City camera movement', 'video');
  await expectCompleted(page);
  expect(state.tasks).toHaveLength(1);
  expect(state.tasks[0]).toMatchObject({ model: 'OPEN_ROUTER_VIDEO', isSaveResult: true });
  expect(state.creates).toHaveLength(0);
  expect(state.sends).toHaveLength(0);
  await expect(page.locator('.result-grid video, .video-result video')).toHaveCount(1);
  expect(state.forbidden).toEqual([]);
});
test(
  'saved direct task result recovers from the library after a lost response without a second POST',
  { tag: '@smoke' },
  async ({ page }) => {
    const state = await mockApi(page);
    state.abortAfterAccept = true;
    await page.goto('/image');
    await submit(page);
    await expect(page.getByRole('alert')).toContainText('Проверьте');
    await page.reload();
    await expectCompleted(page);
    expect(state.tasks).toHaveLength(1);
    expect(state.sends).toHaveLength(0);
    expect(state.creates).toHaveLength(0);
    expect(
      await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('genfactory.jobs'))),
    ).toBe(false);
  },
);
test('history opens existing conversation results and a new generation uses a direct task', async ({
  page,
}) => {
  test.slow();
  const state = await mockApi(page);
  const saved = savedConversation();
  const selected = catalog.find((model) => model.reference.provider === 'OPEN_ROUTER_IMAGE')!;
  saved.options.tools = [
    { uid: 'IMAGE', settings: { model: selected.reference, options: { resolution: '2K' } } },
  ];
  state.conversations.push(saved);
  state.generated = [
    {
      ...file,
      origin: {
        kind: 'GENERATION',
        generation: {
          model: selected.reference,
          prompt: 'Existing server result',
          options: { resolution: '2K' },
        },
      },
    },
  ];
  state.messages.set(101, [
    {
      id: 1,
      role: 'ASSISTANT',
      text: 'Existing server result',
      files: [state.generated[0]],
      createdDate: file.createdDate,
    },
  ]);
  await page.goto('/history');
  await expect(page.locator('.history-card')).toHaveCount(1);
  await page.goto('/image?conversation=101');
  await expect(page.locator('.image-result')).toHaveCount(1);
  await expectQuality(page, '1K');
  await expect(page.locator('.image-result .media-loading-skeleton')).toHaveCount(0);
  await page.locator('.image-result').hover();
  await page.getByLabel('Действия с «Test result»', { exact: true }).click();
  await page.getByRole('button', { name: 'Переделать Test result', exact: true }).click();
  await expectQuality(page, '2K');
  await submit(page, 'Another landscape');
  await expect.poll(() => state.tasks.length).toBe(1);
  await expectCompleted(page);
  expect(state.creates).toHaveLength(0);
  expect(state.sends).toHaveLength(0);
  expect(state.tasks).toHaveLength(1);
  expect(state.tasks[0].options.resolution).toBe('2K');
  expect(state.tasks[0].task.prompt).toBe('Another landscape');
});
test('advanced editor: image to video starts a direct video task with the chosen file ID', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto('/image?studio=advanced');
  await submit(page);
  await page.getByRole('button', { name: 'Оживить', exact: true }).click();
  await expect(page).toHaveURL(/video\?conversation=101/);
  await expect(page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Убрать Test result' })).toBeVisible();
  await submit(page, 'Animate this image', 'video');
  await expect.poll(() => state.tasks.length).toBe(1);
  expect(state.tasks[0]).toMatchObject({
    model: 'OPEN_ROUTER_VIDEO',
    isSaveResult: true,
    task: { references: [{ type: 'FILE', id: 12 }] },
  });
  expect(state.sends).toHaveLength(1);
  expect(state.creates).toHaveLength(1);
});
test('library reference is attached to the direct generation task', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto('/library');
  await page.getByRole('button', { name: /Test result/ }).click();
  await openViewerActions(page);
  await openFileMenuGroup(page, 'Использовать в…');
  await page.getByRole('button', { name: 'Как референс' }).click();
  await expect(page.getByRole('button', { name: 'Убрать Test result' })).toBeVisible();
  await submit(page, 'Change lighting');
  await expect.poll(() => state.tasks.length).toBe(1);
  expect(state.tasks[0].task.references).toEqual([12].map((id) => ({ type: 'FILE', id })));
});
test('a team member can use a published library file as an image reference', async ({ page }) => {
  const state = await mockApi(page);
  const shared = { ...file, userId: 8, groupId: 3 };
  await mockTeams(page, [{ id: 3, name: 'Студия', ownerId: 8 }]);
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([shared]) }));
  await page.route('**/api/file/12', (route) => route.fulfill({ json: shared }));
  await page.goto('/library');
  await page.getByRole('combobox', { name: 'Библиотека' }).selectOption('3');
  await page
    .getByRole('button', { name: /Test result/ })
    .first()
    .click();
  await openViewerActions(page);
  await expect(page.getByRole('button', { name: 'Удалить', exact: true })).toHaveCount(0);
  await openFileMenuGroup(page, 'Использовать в…');
  await page.getByRole('button', { name: 'Как референс' }).click();
  await expect(page.getByRole('button', { name: 'Убрать Test result' })).toBeVisible();
  await submit(page, 'Change team image');
  await expect.poll(() => state.tasks.length).toBe(1);
  expect(state.tasks[0].task.references).toEqual([{ type: 'FILE', id: 12 }]);
});

test('library owner can publish a file and withdraw it without deleting the original', async ({ page }) => {
  await mockApi(page);
  const teamName = 'Команда с очень длинным названием для проверки отображения в меню';
  let groupId: number | null = null;
  const methods: string[] = [];
  await mockTeams(page, [{ id: 3, name: teamName, ownerId: 8 }]);
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([{ ...file, groupId }]) }));
  await page.route('**/api/file/12/group/3', (route) => {
    methods.push(route.request().method());
    groupId = route.request().method() === 'PUT' ? 3 : null;
    return route.fulfill({ status: 204 });
  });
  await page.goto('/library');
  const menu = page.getByLabel('Действия с «Test result»', { exact: true });
  await menu.click();
  await openFileMenuGroup(page, 'Открыть команде');
  const option = page.getByRole('button', { name: teamName, exact: true });
  const label = option.locator('.menu-label');
  await expect(label).toHaveCSS('text-overflow', 'ellipsis');
  expect(await label.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  await option.click();
  const notice = page.locator('.app-toast');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(notice).toBeVisible();
  await expect(notice).toHaveText('Файл открыт команде');
  await expect(page.getByText('Групповой', { exact: false }).first()).toBeVisible();
  await menu.click();
  await page.getByRole('button', { name: 'Убрать из команды' }).click();
  await expect.poll(() => methods).toEqual(['PUT', 'DELETE']);
  await expect(notice).toHaveText('Файл убран из команды');
  await expect(notice).toBeHidden({ timeout: 8000 });
  await expect(page.getByText('Групповой', { exact: false })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: file.name })).toBeVisible();
});

test('a delayed duplicate socket event preserves the latest team balance without reloading the team', async ({
  page,
}) => {
  const state = await mockApi(page);
  const member = { id: 1, userId: 7, role: 'ADMIN' };
  const team = { id: 3, ownerId: 7, name: 'Студия', coinId: 'RUB', budget: '0', member, members: [member] };
  const accountReads: string[] = [];
  await page.route('**/genfactory/api/session', (route) =>
    route.fulfill({
      json: {
        user: { id: 7 },
        balances: { RUB: '1000' },
        resources: { gnosis: [], genfactory: [] },
        groups: [team],
      },
    }),
  );
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (['/api/init', '/api/group', '/api/openId/resources'].includes(path)) accountReads.push(path);
  });
  let reads = 0;
  await page.route('**/api/group/3', (route) => {
    reads++;
    return route.fulfill({ json: team });
  });
  await page.goto('/group/3');
  const balance = page.locator('.balance-card .balance-row strong');
  await expect(balance).toHaveText('0,00');
  await expect.poll(() => !!state.socket).toBe(true);
  const initialReads = reads;
  const send = (uid: string, budget: string) =>
    state.socket!.send(
      '42/gnosisai,' +
        JSON.stringify([
          'transportSocketEvent',
          { uid, name: 'GroupChangedEvent', data: { id: team.id, item: { ...team, budget } } },
        ]),
    );
  const first = crypto.randomUUID();
  send(first, '10');
  await expect(balance).toHaveText('10,00');
  send(crypto.randomUUID(), '20');
  await expect(balance).toHaveText('20,00');
  send(first, '10');
  const pongs = state.pongs;
  state.socket!.send('2');
  await expect.poll(() => state.pongs).toBeGreaterThan(pongs);
  await expect(balance).toHaveText('20,00');
  await page.route('**/api/group/3/budget', async (route) => {
    send(crypto.randomUUID(), '22');
    state.socket!.send(
      '42/gnosisai,' +
        JSON.stringify([
          'transportSocketEvent',
          {
            uid: crypto.randomUUID(),
            name: 'CoinBalanceChangedEvent',
            data: { RUB: '800' },
          },
        ]),
    );
    await route.fulfill({ status: 204 });
  });
  await page.getByRole('button', { name: 'Пополнить баланс команды' }).click();
  await page.getByLabel('Сумма, GF').fill('2');
  await page.getByRole('button', { name: 'Перевести' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(balance).toHaveText('22,00');
  await expect(page.locator('.gf-account-meta')).toContainText('8,00 GF');
  expect(accountReads).toEqual([]);
  expect(reads).toBe(initialReads);
});

test('a team socket event removes a withdrawn file from the open library and viewer', async ({ page }) => {
  const state = await mockApi(page);
  let available = true;
  const shared = { ...file, userId: 8, groupId: 3 };
  await mockTeams(page, [{ id: 3, name: 'Студия', ownerId: 8 }]);
  await page.route('**/api/file?*', (route) =>
    route.fulfill({ json: pagination(available ? [shared] : []) }),
  );
  await page.route('**/api/file/12', (route) =>
    available ? route.fulfill({ json: shared }) : route.fulfill({ status: 403, json: {} }),
  );
  await page.goto('/library');
  await page.getByRole('heading', { name: file.name, exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  available = false;
  await expect.poll(() => !!state.socket).toBe(true);
  state.socket!.send(
    '42/gnosisai,' +
      JSON.stringify([
        'transportSocketEvent',
        {
          uid: crypto.randomUUID(),
          name: 'FileGroupChangedEvent',
          data: { id: file.id, groupId: 3 },
        },
      ]),
  );
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15000 });
  await expect(page.getByRole('heading', { name: file.name, exact: true })).toHaveCount(0);
});

test('library reference survives returning to a studio with a cached catalog', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto('/image');
  await expect(page.getByRole('button', { name: 'Модель', exact: true })).toBeVisible();
  await navigateLegacyRoute(page, '/library');
  await page.getByRole('button', { name: /Test result/ }).click();
  await openViewerActions(page);
  await openFileMenuGroup(page, 'Использовать в…');
  await page.getByRole('button', { name: 'Как референс' }).click();
  await expect(page.getByRole('button', { name: 'Убрать Test result' })).toBeVisible();
  await submit(page, 'Use this reference');
  await expect.poll(() => state.tasks.length).toBe(1);
  expect(state.tasks[0].task.references).toEqual([12].map((id) => ({ type: 'FILE', id })));
  expect(state.tasks[0].task.fileIds).toBeUndefined();
});
test('sidebar conversation marker follows the socket status without moving its title', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push({ ...savedConversation(), tags: ['genfactory', 'content-studio'] });
  await page.goto('/chat');
  const dialog = page.locator('.agent-nav-project[href="/chat?conversation=101"]');
  await expect(dialog).toBeVisible();
  const label = dialog.locator('.menu-label');
  const position = await label.boundingBox();
  await expect.poll(() => !!state.socket).toBe(true);
  for (const status of ['LOADING', 'LOADED'] as const) {
    state.conversations[0].status = status;
    state.socket!.send(
      '42/gnosisai,' +
        JSON.stringify([
          'transportSocketEvent',
          {
            uid: crypto.randomUUID(),
            name: 'ConversationChangedEvent',
            data: { id: 101, item: { status } },
          },
        ]),
    );
    await expect(dialog.locator('.spinner')).toHaveCount(status === 'LOADING' ? 1 : 0, { timeout: 12000 });
    if (status === 'LOADING') {
      await expect(dialog.locator('.spinner')).toHaveCSS('width', '8px');
      await expect(dialog.locator('.spinner')).toHaveCSS('border-top-width', '1px');
    }
    expect(await label.boundingBox()).toEqual(position);
  }
});
test('running conversation recovers its result and an empty image form starts no extra work', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push({ ...savedConversation(), status: 'LOADING' });
  await page.goto('/image?conversation=101');
  await expect(page.getByText('Создаём изображение…', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Собрать изображение' }).click();
  await expect(page.getByText('Напишите, что нарисовать', { exact: true })).toBeVisible();
  state.conversations[0].status = 'LOADED';
  state.messages.set(101, [
    { id: 1, role: 'ASSISTANT', text: 'Recovered result', files: [file], createdDate: file.createdDate },
  ]);
  await expect.poll(() => !!state.socket).toBeTruthy();
  state.socket!.send(
    '42/gnosisai,' +
      JSON.stringify([
        'transportSocketEvent',
        {
          uid: crypto.randomUUID(),
          name: 'ConversationChangedEvent',
          data: { id: 101, item: { status: 'LOADED' } },
        },
      ]),
  );
  await expect(page.locator('.image-result')).toHaveCount(1, { timeout: 10000 });
  expect(state.sends).toHaveLength(0);
  expect(state.tasks).toHaveLength(0);
});
test('advanced editor: new work creates a new conversation while subsequent prompts reuse the current one', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto('/image?studio=advanced');
  await submit(page, 'First landscape');
  await expect(page.getByText('Готово: результат сохранён.', { exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Создать с нуля', exact: true }).click();
  await submit(page, 'Second landscape');
  await expect(page.getByText('Готово: результат сохранён.', { exact: true })).toHaveCount(2);
  expect(state.creates).toHaveLength(1);
  await page.getByRole('button', { name: 'Новая работа', exact: true }).click();
  await submit(page, 'Separate work');
  await expect(page).toHaveURL(/conversation=102/);
  await expect.poll(() => state.sends.length).toBe(3);
  const traces = state.sends.map((item) => item.traceId);
  expect(traces.every(Boolean)).toBe(true);
  expect(new Set(traces).size).toBe(3);
  expect(state.creates).toHaveLength(2);
});
test('mobile navigation and layout remain usable', { tag: '@smoke' }, async ({ page }) => {
  await mockApi(page, false);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/home-mobile.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'Открыть меню' }).click();
  await page
    .getByRole('navigation', { name: 'Основное меню' })
    .getByRole('link', { name: 'Видео', exact: true })
    .click();
  await expect(page.getByRole('region', { name: 'Видео', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/studio-mobile.png', fullPage: true, animations: 'disabled' });
});

test('session expiry clears account and a private file preview', async ({ page }) => {
  await mockApi(page);
  await page.goto('/library');
  await page.getByRole('button', { name: /Test result/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.route('**/api/init', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Expired' }),
    }),
  );
  // The server rejection drives the application's ordinary session-expiry path.
  await page.evaluate(async () => {
    const path = '/src/lib/api.ts';
    const { api } = await import(path);
    await api.init().catch(() => {});
  });
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(
    page.getByRole('main').getByRole('button', { name: 'Войти в аккаунт', exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('genfactory.session'))).toBeNull();
});

test(
  'OAuth callback rejects a mismatched state without exchanging the code',
  { tag: '@smoke' },
  async ({ page }) => {
    await mockApi(page, false);
    let exchanges = 0;
    page.on('request', (r) => {
      if (new URL(r.url()).pathname === '/api/login') exchanges++;
    });
    await page.addInitScript(() =>
      sessionStorage.setItem(
        'genfactory.oauth',
        JSON.stringify({
          state: 'expected',
          createdAt: Date.now(),
          redirectUri: location.origin + '/auth/callback',
        }),
      ),
    );
    await page.goto('/auth/callback?state=wrong&code=must-not-exchange');
    await expect(page.getByRole('heading', { name: 'Не удалось войти' })).toBeVisible();
    expect(exchanges).toBe(0);
    expect(new URL(page.url()).search).toBe('');
    expect(await page.evaluate(() => sessionStorage.getItem('genfactory.oauth'))).toBeNull();
    await page.getByRole('button', { name: 'Попробовать войти снова', exact: true }).click();
    await expect(page).toHaveURL(/sso\.example\.test.*openid-connect\/auth/);
    expect(new URL(page.url()).searchParams.get('state')).not.toBe('expected');
    expect(exchanges).toBe(0);
  },
);

for (const path of ['/chat', '/image']) {
  test(`conversation access follows backend permission on ${path}`, async ({ page }) => {
    const state = await mockApi(page);
    state.conversations.push({ ...savedConversation(), userId: 8, name: 'Shared work' });
    state.messages.set(101, [
      { id: 1, role: 'ASSISTANT', text: 'Result allowed by API', files: [], createdDate: file.createdDate },
    ]);
    await page.goto(`${path}?conversation=101`);
    await expect(page.getByText('Result allowed by API', { exact: true })).toBeVisible();
    expect(state.sends).toHaveLength(0);
    expect(state.edits).toHaveLength(0);
  });
  test(`conversation access preserves backend denial on ${path}`, async ({ page }) => {
    await mockApi(page);
    await page.route('**/api/conversation/101', (route) =>
      route.fulfill({ status: 403, json: { message: 'Access denied' } }),
    );
    let messages = 0;
    await page.route('**/api/conversation/101/message?*', (route) => {
      messages++;
      return route.fulfill({ json: pagination([]) });
    });
    await page.goto(`${path}?conversation=101`);
    await expect(page.getByRole('alert').first()).toBeVisible();
    expect(messages).toBe(0);
  });
}

test('leaving during conversation creation never starts a paid message in the background', async ({
  page,
}) => {
  const state = await mockApi(page);
  let accept!: () => void;
  const waiting = new Promise<void>((resolve) => {
    accept = resolve;
  });
  await page.route('**/api/conversation', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.fallback();
      return;
    }
    await waiting;
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify(savedConversation()),
    });
  });
  await page.goto('/image?studio=advanced');
  const started = page.waitForRequest(
    (r) => new URL(r.url()).pathname === '/api/conversation' && r.method() === 'POST',
  );
  await submit(page);
  await started;
  await navigateLegacyRoute(page, '/library');
  const completed = page.waitForResponse(
    (r) => new URL(r.url()).pathname === '/api/conversation' && r.request().method() === 'POST',
  );
  accept();
  await completed;
  await expect(page.getByRole('heading', { name: 'Библиотека', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/library$/);
  expect(state.sends).toHaveLength(0);
});

test('login persists in a new tab and logout clears both tabs immediately', async ({ page, context }) => {
  await mockApi(page);
  await page.goto('/account');
  await expect(page.getByRole('button', { name: 'Выйти из аккаунта', exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('genfactory.session'))).toBe('test-session');
  const second = await context.newPage();
  await mockApi(second, false);
  await second.goto('/account');
  await expect(second.getByRole('button', { name: 'Выйти из аккаунта', exact: true })).toBeVisible();
  await second.getByRole('button', { name: 'Выйти из аккаунта', exact: true }).click();
  await second
    .getByRole('dialog', { name: 'Выйти из аккаунта?' })
    .getByRole('button', { name: 'Выйти', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Выйти из аккаунта', exact: true })).not.toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('genfactory.session'))).toBeNull();
  // The test context owns both tabs and closes them during fixture teardown.
});

test('socket tool progress is scoped to the conversation and errors remain visible', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push({ ...savedConversation(), status: 'LOADING' });
  await page.goto('/image?conversation=101');
  await expect.poll(() => state.joinedRooms.includes('conversation101')).toBe(true);
  const emit = (session: string, tools: unknown[]) =>
    state.socket!.send(
      '42/gnosisai,' +
        JSON.stringify([
          'transportSocketEvent',
          { uid: crypto.randomUUID(), name: 'TaskProgressedEvent', data: { session, data: { tools } } },
        ]),
    );
  emit('conversation999', [{ uid: 'VIDEO' }]);
  await expect(page.getByText('Ожидаем готовое видео', { exact: true })).not.toBeVisible();
  emit('conversation101', [{ uid: 'IMAGE', args: 'hidden internal arguments' }]);
  await expect(page.getByText('Создаём изображение', { exact: true })).toBeVisible();
  await expect(page.getByText('hidden internal arguments')).not.toBeVisible();
  emit('conversation101', [{ uid: 'IMAGE', status: 'ERRORED' }]);
  await expect(page.getByText('Генерация изображения: ошибка')).toBeVisible();
});

test('HTTP progress restores video activity after reload without resubmitting', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push({ ...savedConversation(), status: 'LOADING' });
  state.progress = { data: { tools: [{ uid: 'VIDEO' }] } };
  await page.goto('/video?conversation=101');
  await expect(page.getByText('Ожидаем готовое видео', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Ожидаем готовое видео', { exact: true })).toBeVisible();
  expect(state.sends).toHaveLength(0);
});

for (const route of ['/chat', '/image', '/video']) {
  test(`saved moderation reason survives a reload in ${route}`, async ({ page }) => {
    const state = await mockApi(page);
    const conversation: IConversation = {
      ...savedConversation(),
      status: 'ERROR',
      error: { code: 'AI_VENDOR_ERROR', message: 'Generated video rejected by content moderation.' },
    };
    state.conversations.push(conversation);
    state.messages.set(conversation.id, [
      { id: 1, role: 'USER', text: 'Создай видео', files: [file], createdDate: file.createdDate },
    ]);
    await page.goto(`${route}?conversation=101`);
    await expect(
      page.getByText('Видео отклонено модерацией провайдера', { exact: false }).first(),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByText('Видео отклонено модерацией провайдера', { exact: false }).first(),
    ).toBeVisible();
    conversation.status = 'LOADING';
    delete conversation.error;
    await page.reload();
    await expect(page.getByRole('button', { name: 'Активные работы: 1' })).toBeVisible();
    await expect(page.getByText('Видео отклонено модерацией провайдера', { exact: false })).toHaveCount(0);
    expect(state.sends).toHaveLength(0);
  });
}

for (const payer of ['USER', 'GROUP'] as const) {
  test(`studio shows the funding error for ${payer} and opens only the personal payment dialog`, async ({
    page,
  }) => {
    test.slow();
    const state = await mockApi(page);
    await mockTeams(page, [
      { id: 3, name: 'Редакция', coinId: CoinId.RUB, budget: '450' },
      { id: 4, name: 'Студия', coinId: CoinId.RUB, budget: '100' },
      { id: 5, name: 'Пустой счёт', coinId: CoinId.RUB, budget: '0' },
    ]);
    const conversation: IConversation = { ...savedConversation(), status: 'LOADING' };
    conversation.fileOutput = { groupId: 3, tags: ['Материалы беседы'] };
    state.conversations.push(conversation);
    state.messages.set(conversation.id, [
      { id: 1, role: 'USER', text: 'Создай изображение', createdDate: file.createdDate },
    ]);
    await page.goto('/chat?conversation=101');
    await expect.poll(() => state.joinedRooms.includes('conversation101'), { timeout: 15000 }).toBe(true);
    conversation.status = 'ERROR';
    conversation.error = { code: 'INSUFFICIENT_FUNDS', message: 'INSUFFICIENT_FUNDS', details: payer };
    state.socket!.send(
      '42/gnosisai,' +
        JSON.stringify([
          'transportSocketEvent',
          {
            uid: crypto.randomUUID(),
            name: 'ConversationErroredEvent',
            data: { id: conversation.id, error: conversation.error },
          },
        ]),
    );
    const dialog = page.getByRole('dialog', { name: 'Пополнить баланс' });
    if (payer === 'USER') {
      await expect(dialog).toBeVisible();
      const team = dialog.getByRole('combobox', { name: 'Счёт команды' });
      await expect(team.getByRole('option')).toHaveCount(2);
      await team.selectOption('4');
      await dialog.getByRole('button', { name: 'Выбрать', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect.poll(() => conversation.payer?.id).toBe(4);
      expect(conversation.fileOutput).toMatchObject({ groupId: 3, tags: ['Материалы беседы'] });
      expect(
        await page.evaluate(
          () =>
            JSON.parse(localStorage.getItem('genfactory.preferences.v1.7')!).generationSettings.fileOutput,
        ),
      ).toEqual({});
    }
    await expect(page.getByRole('alert')).toContainText(
      payer === 'USER' ? 'личном счёте' : 'средств команды',
    );
    await page.reload();
    await expect(page.getByRole('alert')).toContainText(
      payer === 'USER' ? 'личном счёте' : 'средств команды',
    );
    await expect(dialog).toHaveCount(0);
    expect(state.sends).toHaveLength(0);
    if (payer === 'USER') {
      state.conversations.push(savedConversation(102));
      for (const path of ['/image', '/video', '/chat', '/chat?conversation=102']) {
        await page.goto(path);
        await page.getByRole('button', { name: 'Настройки результата · Командный счёт' }).click();
        await expect(page.getByRole('combobox', { name: 'Счёт списания' })).toHaveValue('4');
        await page.keyboard.press('Escape');
      }
      await page.locator('#cw-draft').fill('Новая генерация с командного счёта');
      await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
      await expect.poll(() => state.sends[0]?.settings.payer).toEqual({ type: 'GROUP', id: 4 });
    }
  });
}

test('content studio explains moderation from the socket and clears it on the next run', async ({ page }) => {
  const state = await mockApi(page);
  const conversation = { ...savedConversation(), status: 'LOADING' as IConversation['status'] };
  state.conversations.push(conversation);
  state.messages.set(conversation.id, [
    { id: 1, role: 'USER', text: 'Создай видео', files: [file], createdDate: file.createdDate },
  ]);
  await page.goto('/chat?conversation=101');
  await expect.poll(() => state.joinedRooms.includes('conversation101')).toBe(true);
  const emit = (name: string, data: unknown) =>
    state.socket!.send(
      '42/gnosisai,' + JSON.stringify(['transportSocketEvent', { uid: crypto.randomUUID(), name, data }]),
    );
  conversation.status = 'ERROR';
  emit('ConversationErroredEvent', {
    id: 101,
    error: {
      code: 'AI_VENDOR_ERROR',
      message: 'AiVendorError',
      details: 'Generated video rejected by content moderation.',
      status: 400,
    },
  });
  await expect(page.getByRole('alert')).toContainText('Видео отклонено модерацией провайдера');
  conversation.status = 'LOADING';
  emit('ConversationChangedEvent', { id: 101, item: { status: 'LOADING' } });
  await expect(page.getByText('Видео отклонено модерацией провайдера', { exact: false })).toHaveCount(0);
  conversation.status = 'ERROR';
  emit('ConversationErroredEvent', {
    id: 101,
    error: { code: 'AI_VENDOR_ERROR', details: 'OpenRouter insufficient funds', status: 400 },
  });
  await expect(page.getByRole('alert')).toContainText('На стороне провайдера исчерпаны средства или лимит');
  await expect(page.getByRole('alert')).toContainText('OpenRouter insufficient funds');
  expect(state.sends).toHaveLength(0);
});

test('image history reloads after a failure without submitting the draft', async ({ page }) => {
  const state = await mockApi(page);
  let recovered = false;
  await page.route('**/api/file?*', (route) => {
    const conditions = new URL(route.request().url()).searchParams.get('conditions');
    if (!conditions || JSON.parse(conditions).type !== 'IMAGE') return route.fallback();
    return recovered
      ? route.fulfill({ json: pagination([file]) })
      : route.fulfill({ status: 503, json: { message: 'Temporary history failure' } });
  });
  await page.goto('/image');
  await page.getByRole('tab', { name: 'Генерации' }).click();
  const draft = page.locator('#img-draft');
  const alert = page.getByRole('alert').filter({ hasText: 'Не удалось загрузить историю изображений' });
  await expect(alert).toBeVisible({ timeout: 15_000 });
  await draft.fill('Сохранённый черновик');
  recovered = true;
  const retry = alert.getByRole('button', { name: 'Загрузить снова' });
  await expect(retry).toHaveCSS('color', 'rgb(244, 244, 240)');
  await expect(retry).toHaveCSS('font-weight', '600');
  await expect(retry.locator('svg')).toHaveCount(0);
  await retry.click();
  await expect(alert).toHaveCount(0);
  await expect(draft).toHaveValue('Сохранённый черновик');
  expect(state.tasks).toHaveLength(0);
});

test('structured error has matching copy in HTTP, socket and history', async ({ page }) => {
  const state = await mockApi(page);
  const failure = {
    code: 'AI_VENDOR_ERROR',
    message: 'HTTP 400: private provider diagnostics',
    details: { code: 'INPUT_IMAGE_TOO_SMALL', status: 400, minReferenceSidePixels: 14 },
  };
  const text = 'Референс слишком маленький. Загрузите изображение со сторонами не меньше 14 пикселей.';
  let submissions = 0;
  await page.route('**/api/task', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    submissions++;
    return route.fulfill({ status: 400, json: failure });
  });
  await page.goto('/image');
  await expect(page.locator('#img-draft')).toBeEnabled();
  await submit(page, 'Проверка ответа от модели');
  await expect(page.getByRole('alert')).toHaveText(text);
  expect(submissions).toBe(1);

  const conversation: IConversation = { ...savedConversation(), status: 'LOADING' };
  state.conversations.push(conversation);
  await page.goto('/chat?conversation=101');
  await expect.poll(() => state.joinedRooms.includes('conversation101')).toBe(true);
  conversation.status = 'ERROR';
  state.socket!.send(
    '42/gnosisai,' +
      JSON.stringify([
        'transportSocketEvent',
        {
          uid: crypto.randomUUID(),
          name: 'ConversationErroredEvent',
          data: { id: 101, error: failure },
        },
      ]),
  );
  await expect(page.getByRole('alert')).toHaveText(text, { timeout: 15_000 });
  conversation.error = failure;
  await page.reload();
  await expect(page.getByRole('alert')).toContainText(text);
  expect(submissions).toBe(1);
});

test('advanced editor: select arrows stay inside controls at desktop and mobile widths with long model names', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/image?studio=advanced');
  await expect(page.getByLabel('Модель', { exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Дополнительные настройки' }).click();
  await page.evaluate(() => {
    const select = document.querySelector<HTMLSelectElement>('#model')!;
    select.selectedOptions[0].text = 'Очень длинное название модели с дополнительным описанием возможностей';
  });
  for (const width of [1440, 900, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const selects = page.locator('.select-control');
    await expect(selects.first()).toBeVisible();
    const aligned = await selects.evaluateAll((controls) =>
      controls.every((control) => {
        const box = control.getBoundingClientRect();
        const icon = control.querySelector('.select-chevron')!.getBoundingClientRect();
        return (
          icon.right <= box.right - 8 &&
          icon.left >= box.left &&
          Math.abs(icon.top + icon.height / 2 - (box.top + box.height / 2)) < 1
        );
      }),
    );
    expect(aligned).toBe(true);
    const overflow = await page.evaluate(() => ({
      width: innerWidth,
      document: document.documentElement.scrollWidth,
      elements: [...document.querySelectorAll('main *')]
        .filter((el) => el.getBoundingClientRect().right > innerWidth)
        .slice(0, 10)
        .map((el) => ({ tag: el.tagName, class: el.className, right: el.getBoundingClientRect().right })),
    }));
    expect(overflow.document <= width, JSON.stringify(overflow)).toBe(true);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: 'test-results/studio-controls-mobile.png',
    fullPage: true,
    animations: 'disabled',
  });
});

async function mockDigestCatalog(page: Page) {
  await mockApi(page);
  const models = JSON.parse(
    readFileSync(new URL('../fixtures/banana-catalog.json', import.meta.url), 'utf8'),
  );
  await page.route(
    (url) => url.pathname === '/api/aimodels' && catalogProvider(url) === 'OPEN_ROUTER_IMAGE',
    (route) => route.fulfill({ json: catalogPage(models) }),
  );
}

test('home wall keeps a clean skeleton while scrolling to a pending preview', async ({ page }) => {
  await mockDigestCatalog(page);
  const wall: { src: string; width: number; height: number }[] = JSON.parse(
    readFileSync(new URL('../../src/app/home/content.json', import.meta.url), 'utf8'),
  ).wall;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/previews/**', async (route) => {
    await gate;
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    const item = wall.find(({ src }) => path.endsWith(src.replace('/media/home/', '/previews/') + '.webp'));
    await route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${item?.width ?? 64}" height="${item?.height ?? 64}"/>`,
    });
  });
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const card = page.locator('.gf-wall-item').last();
    const image = card.locator('img');
    await card.scrollIntoViewIfNeeded();
    await card.hover();
    await expect(image).toHaveAttribute('data-image-loading', 'true');
    await expect(card.locator('.gf-wall-overlay')).toBeHidden();
    await expect(image).toHaveCSS('opacity', '0');
    await expect(card).toHaveCSS('background-image', /linear-gradient/);
    const before = await card.boundingBox();
    release();
    await expect(image).not.toHaveAttribute('data-image-loading');
    await expect(image).toHaveCSS('opacity', '1');
    await expect(card.locator('.gf-wall-overlay')).toBeVisible();
    expect((await card.boundingBox())!.height).toBeCloseTo(before!.height, 0);
  } finally {
    release();
  }
});

test('home model digests show customer guidance and restore focus', async ({ page, browserName }) => {
  await mockDigestCatalog(page);
  await page.goto('/');
  await page.getByRole('tab', { name: 'Дайджесты' }).click();
  const trigger = page.getByRole('button', { name: 'Открыть дайджест Nano Banana 2.1', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Nano Banana 2.1', exact: true });
  for (const title of ['Когда брать', 'Когда не брать']) {
    await expect(dialog.getByRole('heading', { name: title })).toBeVisible();
  }
  await expect(dialog.locator('.gf-detail-gallery img').first()).toBeVisible();
  await expect(dialog.locator('.modal-footer').getByRole('link', { name: 'Изображения' })).toBeInViewport();
  await expect(dialog).toBeFocused();
  await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
  await expect(dialog.getByRole('button', { name: 'Назад' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('recent UI fixes: guest routes share an identical sign-in screen', async ({ page }) => {
  await mockApi(page, false);
  await page.setViewportSize({ width: 390, height: 844 });
  let expectedBox;
  for (const path of ['/library', '/artifacts', '/account']) {
    await page.goto(path);
    const main = page.getByRole('main');
    await expect(main.getByText('Войдите, чтобы открыть этот раздел.')).toBeVisible();
    const signIn = main.getByRole('button', { name: 'Войти в аккаунт', exact: true });
    await expect(signIn).toBeVisible();
    await expect(signIn).toBeEnabled();
    const box = await signIn.boundingBox();
    if (expectedBox) expect(box).toEqual(expectedBox);
    else expectedBox = box;
  }
});

test('recent UI fixes: digest examples scroll vertically inside the mobile viewport', async ({ page }) => {
  await mockDigestCatalog(page);
  await page.route('**/showcase/previews/**', (route) =>
    route.fulfill({
      contentType: 'image/jpeg',
      path: new URL('../../public/media/gallery-1.jpg', import.meta.url).pathname,
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('tab', { name: 'Дайджесты' }).click();
  await page.getByRole('button', { name: 'Открыть дайджест Nano Banana 2.1', exact: true }).click();
  const gallery = page.locator('.gf-detail-gallery');
  const images = gallery.locator('img');
  await expect(images).toHaveCount(24);
  await expect.poll(() => gallery.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await images.last().scrollIntoViewIfNeeded();
  await expect(images.last()).toBeInViewport();
  await expect
    .poll(() => images.last().evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  expect(await gallery.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

test('Studio template tags scroll in a single row inside the panel', async ({ page }) => {
  await mockApi(page);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/chat');
    if (width === 390) await page.getByRole('button', { name: 'Шаблоны и настройки', exact: true }).click();
    const tab = page.getByRole('tab', { name: 'Шаблоны', exact: true });
    if (!(await tab.isVisible())) await page.getByRole('button', { name: 'Развернуть панель' }).click();
    await tab.click();
    const filters = page.locator('#studio-gallery .cw-genres');
    await expect.poll(() => filters.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    const buttons = filters.getByRole('button');
    const first = await buttons.first().boundingBox();
    await buttons.last().focus();
    await expect.poll(() => filters.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    expect((await buttons.last().boundingBox())!.y).toBeCloseTo(first!.y, 0);
    await buttons.last().press('Enter');
    await expect(buttons.last()).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test(
  'mobile Studio template columns keep even spacing and filters stay visible',
  { tag: ['@smoke', '@mobile-layout'] },
  async ({ page, browserName }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/chat');
    const trigger = page.getByRole('button', { name: 'Шаблоны и настройки', exact: true });
    await trigger.click();
    const sheet = page.getByRole('dialog', { name: 'Шаблоны и настройки', exact: true });
    await expect(sheet).toBeFocused();
    await sheet.getByRole('tab', { name: 'Шаблоны', exact: true }).click();
    const tags = sheet.getByRole('group', { name: 'Теги', exact: true });
    const list = sheet.locator('#cw-gallery');
    const cards = list.locator('.cw-card');
    await expect(cards.nth(2)).toBeVisible();
    await expect
      .poll(() =>
        cards.evaluateAll((items) => {
          const [left, right, nextLeft, nextRight] = items
            .slice(0, 4)
            .map((item) => item.getBoundingClientRect());
          return [
            Math.abs(left.width - right.width) < 1,
            Math.round(nextLeft.top - left.bottom),
            Math.round(nextRight.top - right.bottom),
          ];
        }),
      )
      .toEqual([true, 10, 10]);
    const top = await tags.evaluate((el) => el.getBoundingClientRect().top);
    await list.evaluate((el) => (el.scrollTop = 200));
    expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await tags.evaluate((el) => el.getBoundingClientRect().top)).toBeCloseTo(top, 0);
    const grip = sheet.getByRole('button', { name: 'Закрыть шаблоны и настройки', exact: true });
    if (browserName === 'chromium') {
      const box = (await grip.boundingBox())!;
      const cdp = await page.context().newCDPSession(page);
      for (const [type, dy] of [
        ['touchStart', 0],
        ['touchMove', 28],
        ['touchMove', 84],
        ['touchEnd', 84],
      ] as const) {
        await cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchEnd' ? [] : [{ x: box.x + box.width / 2, y: box.y + 5 + dy }],
        });
      }
    } else {
      await grip.click();
    }
    await expect(sheet).toBeHidden();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    if (browserName === 'chromium') await expect(trigger).toBeFocused();
  },
);

test('recent UI fixes: video templates use equal widths and natural heights and duration uses the shared settings', async ({
  page,
}) => {
  await mockApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/video');
  const previews = page.locator('.design-feed .card[data-kind="template"] .feed-preview');
  await expect(previews.first()).toBeVisible({ timeout: 20_000 });
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(() =>
        previews.evaluateAll((items) => {
          const sizes = items.slice(0, 12).map((item) => item.getBoundingClientRect());
          return [
            sizes.length > 1 && sizes.every((item) => Math.abs(item.width - sizes[0].width) < 1),
            sizes.some((item) => Math.abs(item.height - sizes[0].height) > 5),
          ];
        }),
      )
      .toEqual([true, true]);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Настройки' });
  await expect(sheet.getByRole('group', { name: 'Длительность', exact: true })).toBeVisible();
});

test('advanced editor: animation reuses the image from the saved conversation', async ({ page }) => {
  const state = await mockApi(page);
  const videoModels = catalog.filter((m) => m.reference.provider === 'OPEN_ROUTER_VIDEO');
  const conversation = savedConversation();
  conversation.options.tools = [
    {
      uid: 'IMAGE',
      settings: { model: catalog.find((item) => item.reference.provider === 'OPEN_ROUTER_IMAGE')!.reference },
    },
    { uid: 'VIDEO', settings: { model: videoModels[1].reference } },
  ];
  state.conversations.push(conversation);
  state.messages.set(101, [{ id: 1, role: 'ASSISTANT', files: [file], createdDate: file.createdDate }]);
  await page.goto('/image?conversation=101&studio=advanced');
  await page.getByRole('button', { name: 'Оживить', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Модель', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Убрать Test result' })).toBeVisible();
  await submit(page, 'Animate the reference', 'video');
  await expect.poll(() => state.tasks.length).toBe(1);
  expect(state.tasks[0].task.references).toEqual([12].map((id) => ({ type: 'FILE', id })));
});

test('advanced editor: upload attaches a file, removal excludes it from the message', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto('/image?studio=advanced');
  await expect(page.getByLabel('Модель', { exact: true })).toBeEnabled();
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'reference.png', mimeType: 'image/png', buffer: Buffer.from('test') });
  await expect(page.getByRole('button', { name: 'Убрать Test result' })).toBeVisible();
  await page.getByRole('button', { name: 'Убрать Test result' }).click();
  await submit(page);
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].references).toEqual([].map((id) => ({ type: 'FILE', id })));
});

test('advanced editor: upload rejects unsupported format and too many references before any upload', async ({
  page,
}) => {
  await mockApi(page);
  let uploads = 0;
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/file' && r.method() === 'POST') uploads++;
  });
  await page.goto('/image?studio=advanced');
  await expect(page.getByLabel('Модель', { exact: true })).toBeEnabled();
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('test') });
  await expect(page.getByRole('alert')).toContainText('PNG, JPEG, WebP или HEIC/HEIF');
  await page.locator('input[type=file]').setInputFiles(
    Array.from({ length: 5 }, (_, i) => ({
      name: `image${i}.png`,
      mimeType: 'image/png',
      buffer: Buffer.from('test'),
    })),
  );
  await expect(page.getByRole('alert')).toContainText('до 4 референсов');
  expect(uploads).toBe(0);
});

test('advanced editor: a late upload does not attach to a new work', async ({ page }) => {
  await mockApi(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = false;
  await page.route('**/api/file', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    started = true;
    await pending;
    await route.fulfill({ json: file });
  });
  await page.goto('/image?studio=advanced');
  await expect(page.getByLabel('Модель', { exact: true })).toBeEnabled();
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'reference.png', mimeType: 'image/png', buffer: Buffer.from('test') });
  await expect.poll(() => started).toBe(true);
  await page.getByRole('button', { name: 'Новая работа' }).click();
  const finished = page.waitForResponse(
    (r) => new URL(r.url()).pathname === '/api/file' && r.request().method() === 'POST',
  );
  release();
  await finished;
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(page.getByRole('button', { name: /Добавить референс/ })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Убрать Test result' })).toHaveCount(0);
});

test('empty library search explains that no matching files were found', async ({ page }) => {
  await mockApi(page);
  await page.goto('/library');
  await expect(page.getByRole('button', { name: /Test result/ })).toBeVisible();
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([]) }));
  await page.getByLabel('Поиск по всем файлам').fill('no-such-file');
  await expect(page.getByText('По вашему запросу ничего не найдено', { exact: true })).toBeVisible();
});

test('advanced editor: invalid and missing conversations do not show an endless loading indicator', async ({
  page,
}) => {
  await mockApi(page);
  for (const id of ['invalid', '999']) {
    await page.goto(`/image?conversation=${id}&studio=advanced`);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByText('Загружаем рабочую беседу…')).toHaveCount(0);
    await page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ }).fill('Try generation');
    await expect(
      page.getByRole('button', { name: /^(Создать изображение|Собрать изображение)$/, exact: true }),
    ).toBeDisabled();
    await page.getByRole('button', { name: 'Новая работа' }).click();
    await expect(page).toHaveURL(/\/image(?:\?studio=advanced)?$/);
    await expect(page.getByRole('alert')).toHaveCount(0);
  }
});

test('every catalog model can create a request with its default settings', async ({ page }) => {
  // This scenario loads and submits every fixture model sequentially.
  test.slow();
  const state = await mockApi(page);
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([file]) }));
  const providers = ['OPEN_ROUTER_IMAGE', 'OPEN_ROUTER_VIDEO'];
  const models = catalog.filter(({ reference }) => providers.includes(reference.provider));
  expect(models.map(({ reference }) => reference.provider)).toEqual(expect.arrayContaining(providers));
  for (const [index, model] of models.entries()) {
    const kind = model.reference.provider === 'OPEN_ROUTER_VIDEO' ? 'video' : 'image';
    await page.goto(`/${kind}`);
    await expect(page.getByLabel('Модель', { exact: true })).toBeEnabled();
    await chooseModel(page, `${model.reference.provider}:${model.reference.model}`);
    if (model.schema.properties?.task?.required?.includes('fileIds')) {
      await page.getByRole('button', { name: 'Добавить изображение', exact: true }).click();
      await selectLibraryFile(page, 'Test result');
      await expect(page.getByRole('button', { name: 'Убрать Test result' })).toBeVisible();
    }
    await submit(page, `Catalog model ${index}`, kind);
    await expect.poll(() => state.tasks.length).toBe(index + 1);
    expect(state.tasks[index]).toMatchObject({
      model: model.reference.provider,
      options: { model: model.reference.model },
    });
  }
  expect(state.forbidden).toEqual([]);
});

test('library pagination, type filter, preview and original link work', async ({ page }) => {
  await mockApi(page);
  const video = { ...file, id: 13, type: 'VIDEO', mime: 'video/mp4', path: '/test-video.mp4' };
  await page.route('**/api/file/13', (route) => route.fulfill({ json: video }));
  await page.route('**/api/file?*', async (route) => {
    const url = new URL(route.request().url());
    const index = Number(url.searchParams.get('pageIndex'));
    const conditions = JSON.parse(url.searchParams.get('conditions')!);
    const type = conditions.mime?.value?.startsWith('video/') ? 'VIDEO' : 'IMAGE';
    const item = {
      ...(type === 'VIDEO' ? video : file),
      name: `${type} page ${index}`,
      type,
    };
    await route.fulfill({ json: { ...pagination([item]), pageIndex: index, pages: 2, total: 25 } });
  });
  await page.goto('/library');
  await page.getByRole('button', { name: /IMAGE page 0/ }).click();
  await openViewerActions(page);
  await openFileMenuGroup(page);
  await expect(page.getByRole('link', { name: 'Оригинал' })).toHaveAttribute('href', /gallery-1.jpg$/);
  await page.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await page.getByRole('button', { name: 'Следующая страница' }).click();
  await expect(page.getByRole('button', { name: /IMAGE page 1/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Следующая страница' })).toBeDisabled();
  await page.getByRole('button', { name: 'Видео', exact: true }).click();
  await page.getByRole('button', { name: /VIDEO page 0/ }).click();
  await expect(page.getByRole('dialog').locator('video')).toHaveAttribute('controls', '');
  await expect(page.getByRole('button', { name: 'Как референс' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('history and messages request the selected server page', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  await page.route('**/api/conversation?*', async (route) => {
    const index = Number(new URL(route.request().url()).searchParams.get('pageIndex'));
    await route.fulfill({
      json: {
        ...pagination([{ ...savedConversation(), name: `Work page ${index}` }]),
        pages: 2,
        pageIndex: index,
        total: 25,
      },
    });
  });
  await page.route('**/api/conversation/101/message?*', async (route) => {
    const index = Number(new URL(route.request().url()).searchParams.get('pageIndex'));
    await route.fulfill({
      json: {
        ...pagination([
          { id: 1, role: 'ASSISTANT', text: `Messages page ${index}`, createdDate: file.createdDate },
        ]),
        pages: 2,
        pageIndex: index,
        total: 21,
      },
    });
  });
  await page.goto('/history');
  await expect(page.getByText('Work page 0')).toBeVisible();
  await page.getByRole('button', { name: 'Следующая страница', exact: true }).click();
  await expect(page.getByText('Work page 1')).toBeVisible();
  await page.getByRole('button', { name: 'Предыдущая страница' }).click();
  await expect(page.getByText('Work page 0')).toBeVisible();
  await page.goto('/image?conversation=101&studio=advanced');
  await expect(page.getByText('Messages page 0')).toBeVisible();
  await page.getByRole('button', { name: 'Ранее', exact: true }).click();
  await expect(page.getByText('Messages page 1')).toBeVisible();
  await submit(page, 'Continue this work');
  await page.getByRole('dialog').getByRole('button', { name: 'Создать с нуля', exact: true }).click();
  expect(state.sends).toHaveLength(0);
  await submit(page, 'Continue this work');
  await expect.poll(() => state.sends.length).toBe(1);
  await expect(page.getByText('Messages page 0')).toBeVisible();
});

for (const kind of ['image', 'video']) {
  test('empty active catalog disables generation in ' + kind, { tag: '@smoke' }, async ({ page }) => {
    const state = await mockApi(page);
    const provider = kind === 'image' ? 'OPEN_ROUTER_IMAGE' : 'OPEN_ROUTER_VIDEO';
    const requests: string[] = [];
    await page.route(
      (url) => url.pathname === '/api/aimodels' && catalogProvider(url) === provider,
      (route) => {
        requests.push(route.request().url());
        return route.fulfill({ json: catalogPage([]) });
      },
    );
    await page.goto('/' + kind);
    await expect(page.getByText('Сейчас нет доступных моделей.', { exact: true })).toBeVisible();
    expect(requests).toHaveLength(1);
    await page
      .getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ })
      .fill('Панорама города на рассвете');
    await expect(
      page.getByRole('button', {
        name:
          kind === 'image'
            ? /^(Создать изображение|Собрать изображение)$/
            : /^(Создать видео|Собрать видео)$/,
      }),
    ).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Загрузить снова' })).toHaveCount(0);
    expect(state.tasks).toHaveLength(0);
  });
}

test('catalog failure is recoverable and prevents generation', { tag: '@smoke' }, async ({ page }) => {
  const state = await mockApi(page);
  let failing = true;
  await page.route('**/api/aimodels?*', (route) =>
    failing ? route.fulfill({ status: 503, json: { message: 'Unavailable' } }) : route.fallback(),
  );
  await page.goto('/image');
  await page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ }).fill('A new idea');
  await expect(
    page.getByRole('button', { name: /^(Создать изображение|Собрать изображение)$/, exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Загрузить снова' })).toBeVisible();
  failing = false;
  await page.getByRole('button', { name: 'Загрузить снова' }).click();
  await submit(page);
  await expect.poll(() => state.tasks.length).toBe(1);
});

test('server errors in library can be retried without losing the session', async ({ page }) => {
  await mockApi(page);
  let failing = true;
  await page.route('**/api/file?*', (route) =>
    failing
      ? route.fulfill({ status: 503, json: { message: 'Storage temporarily unavailable' } })
      : route.fallback(),
  );
  await page.goto('/library');
  await expect(page.getByRole('alert')).toContainText(
    'Не удалось выполнить запрос. Сервис временно недоступен.',
  );
  failing = false;
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect(page.getByRole('button', { name: /Test result/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Мой аккаунт' })).toBeVisible();
});

test('account balance refresh uses minor units and logout succeeds locally when server is unavailable', async ({
  page,
}) => {
  await mockApi(page);
  let amount = '1250.50';
  await page.route('**/api/init', (route) =>
    route.fulfill({ json: { user: { id: 7, preferences: { name: 'Anna' } }, balances: { RUB: amount } } }),
  );
  await page.goto('/account');
  await expect(page.locator('.balance-row strong')).toHaveText('12,51');
  amount = '9950';
  await page.getByRole('button', { name: 'Обновить баланс' }).click();
  await expect(page.locator('.balance-row strong')).toHaveText('99,50');
  await page.route('**/api/openId/logoutByRefreshToken', (route) =>
    route.fulfill({ status: 503, json: { message: 'Unavailable' } }),
  );
  await page.getByRole('button', { name: 'Выйти из аккаунта', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Выйти из аккаунта?' })
    .getByRole('button', { name: 'Выйти', exact: true })
    .click();
  await expect(page).toHaveURL(/sso\.example\.test.*openid-connect\/logout/);
  const state = await page.context().storageState();
  expect(
    state.origins
      .find((o) => o.origin === 'http://127.0.0.1:5173')
      ?.localStorage.some((item) => item.name === 'genfactory.session'),
  ).toBeFalsy();
});

for (const scenario of ['report', 'retry', 'denied', 'conversation'] as const) {
  test('OAuth restores a protected link after login: ' + scenario, { tag: '@smoke' }, async ({ page }) => {
    await mockApi(page, false);
    const states: string[] = [];
    let reads = 0;
    await page.route('https://sso.example.test/**', async (route) => {
      const params = new URL(route.request().url()).searchParams;
      const target = new URL(params.get('redirect_uri')!);
      expect(target.pathname + target.search).toBe('/auth/callback');
      const state = params.get('state')!;
      expect(states).not.toContain(state);
      states.push(state);
      target.searchParams.set('state', state);
      if (scenario === 'retry' && states.length === 1) target.searchParams.set('error', 'access_denied');
      else target.searchParams.set('code', 'protected-link');
      await route.fulfill({
        contentType: 'text/html',
        body: `<script>location.replace(${JSON.stringify(target.href)})</script>`,
      });
    });
    await page.route('**/api/login', (route) =>
      route.fulfill({ json: { token: authTokens('protected-link') } }),
    );
    await page.route('**/genfactory/api/session', (route) =>
      route.fulfill({
        json: {
          user: { id: 7 },
          balances: {},
          groups: [],
          resources: {
            gnosis: scenario === 'denied' ? [] : [{ name: 'payment-transaction', scopes: ['list'] }],
            genfactory: [],
          },
        },
      }),
    );
    await page.route('**/genfactory/api/admin/notification/list?*', (route) =>
      route.fulfill({ json: { items: [], pages: 0, total: 0 } }),
    );
    await page.route('**/genfactory/api/admin/notification/get?id=42', (route) => {
      reads++;
      return route.fulfill({
        json: {
          id: 42,
          level: 3,
          status: 'SENT',
          attempts: 1,
          sentDate: '2026-12-22T13:00:01Z',
          message: 'Отчёт за день',
          createdDate: '2026-12-22T13:00:00Z',
        },
      });
    });
    if (scenario === 'conversation') {
      await page.route('**/api/conversation/101', (route) =>
        route.fulfill({ json: { id: 101, userId: 7, tags: ['image'], options: {} } }),
      );
      await page.goto('/open?conversation=101');
      await page.locator('.page-content').getByRole('button', { name: 'Войти', exact: true }).click();
      await expect(page).toHaveURL(/\/image\?conversation=101/);
      return;
    }
    const target =
      scenario === 'report'
        ? '/admin/statistics?notification=42#report'
        : '/admin/statistics?tab=notifications&notification=42#report';
    await page.goto(target);
    await page.getByRole('button', { name: 'Войти в аккаунт', exact: true }).click();
    if (scenario === 'retry') await page.getByRole('button', { name: 'Попробовать войти снова' }).click();
    await expect(page).toHaveURL(target);
    await expect(
      page.getByText(scenario === 'denied' ? 'Нет доступа к аналитике.' : 'Отчёт за день', { exact: true }),
    ).toBeVisible();
    expect(reads).toBe(scenario === 'denied' ? 0 : 1);
    expect(await page.evaluate(() => sessionStorage.getItem('genfactory.oauth'))).toBeNull();
  });
}

test('OAuth restores the personal top-up form from creditsBuy', { tag: '@smoke' }, async ({ page }) => {
  await mockApi(page, false);
  await page.route('https://sso.example.test/**', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const target = new URL(params.get('redirect_uri')!);
    target.searchParams.set('state', params.get('state')!);
    target.searchParams.set('code', 'account-top-up');
    await route.fulfill({
      contentType: 'text/html',
      body: `<meta charset="utf-8"><script>location.replace(${JSON.stringify(target.href)})</script>`,
    });
  });
  await page.route('**/api/login', (route) => route.fulfill({ json: { token: authTokens('top-up') } }));
  await page.goto('/account?creditsBuy');
  await page.getByRole('button', { name: 'Войти в аккаунт', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Пополнить баланс' })).toBeVisible();
  await expect(page).toHaveURL(/\/account\?creditsBuy$/);
  await page
    .getByRole('dialog', { name: 'Пополнить баланс' })
    .getByRole('button', { name: 'Закрыть' })
    .click();
  await expect(page).toHaveURL(/\/account$/);
});

test(
  'OAuth returns from first-time consent to the requested account in one attempt',
  { tag: '@smoke' },
  async ({ page }) => {
    await mockApi(page, false);
    let exchanges = 0;
    await page.route('https://sso.example.test/**', async (route) => {
      const url = new URL(route.request().url());
      const redirect = new URL(url.searchParams.get('redirect_uri')!);
      await route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<meta charset="utf-8"><form action="${redirect.origin}${redirect.pathname}">
        <input type="hidden" name="state" value="${url.searchParams.get('state')}">
        <input type="hidden" name="code" value="first-login">
        <label><input type="checkbox" required>Согласие</label><button>Дальше</button>
      </form>`,
      });
    });
    await page.route('**/api/login', async (route) => {
      exchanges++;
      expect(route.request().postDataJSON().data.codeOrToken).toBe('first-login');
      await route.fulfill({ json: { token: authTokens('new-session') } });
    });
    await page.goto('/account');
    await page.getByRole('button', { name: 'Войти в аккаунт', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Согласие' }).check();
    await page.getByRole('button', { name: 'Дальше' }).click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole('button', { name: 'Выйти из аккаунта', exact: true })).toBeVisible();
    expect(exchanges).toBe(1);
  },
);

test(
  'valid OAuth callback exchanges the code once and removes it from the URL',
  { tag: '@smoke' },
  async ({ page }) => {
    await mockApi(page, false);
    await page.addInitScript(() =>
      sessionStorage.setItem(
        'genfactory.oauth',
        JSON.stringify({
          state: 'valid-state',
          createdAt: Date.now(),
          redirectUri: `${location.origin}/auth/callback`,
        }),
      ),
    );
    let exchanges = 0;
    await page.route('**/api/login', async (route) => {
      exchanges++;
      expect(route.request().postDataJSON().data).toEqual({
        codeOrToken: 'test-code',
        redirectUri: 'http://127.0.0.1:5173/auth/callback',
      });
      await route.fulfill({ json: { token: authTokens('new-session') } });
    });
    await page.goto('/auth/callback?state=valid-state&code=test-code');
    await expect(page).toHaveURL(/\/image(?:\?studio=advanced)?$/);
    await expect(page.getByRole('link', { name: 'Мой аккаунт', exact: true })).toBeVisible();
    expect(exchanges).toBe(1);
    expect(
      await page.evaluate(() => JSON.parse(localStorage.getItem('genfactory.keycloak.tokens')!).token.access),
    ).toBe(authToken('new-session'));
  },
);

test('expired OAuth callback and provider denial never exchange a code', async ({ page }) => {
  const state = await mockApi(page, false);
  await page.addInitScript(() =>
    sessionStorage.setItem(
      'genfactory.oauth',
      JSON.stringify({
        state: 'valid-state',
        createdAt: Date.now() - 11 * 60_000,
        redirectUri: `${location.origin}/auth/callback`,
      }),
    ),
  );
  await page.goto('/auth/callback?state=valid-state&code=test-code');
  await expect(page.getByText('Сессия входа истекла. Начните вход заново.')).toBeVisible();
  await page.addInitScript(() =>
    sessionStorage.setItem(
      'genfactory.oauth',
      JSON.stringify({
        state: 'valid-state',
        createdAt: Date.now(),
        redirectUri: `${location.origin}/auth/callback`,
      }),
    ),
  );
  await page.goto('/auth/callback?state=valid-state&error=access_denied');
  await expect(page.getByText('Вход не завершён. Попробуйте ещё раз.')).toBeVisible();
  expect(state.forbidden).toEqual([]);
});

test('empty pages and unknown routes give a usable next action', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([]) }));
  await page.goto('/library');
  await page.route('**/api/artifact?*', (route) => route.fulfill({ json: pagination([]) }));
  await expect(page.getByText(/В этой папке пока пусто/)).toBeVisible();
  await page.getByRole('link', { name: 'История', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'История пока пуста' })).toBeVisible();
  await page.goto('/does-not-exist');
  await page.getByRole('link', { name: 'Вернуться в студию' }).click();
  await expect(page).toHaveURL(/^http:\/\/127\.0\.0\.1:\d+\/$/);
});

test('edit-only models explain the required reference and never submit without it', async ({ page }) => {
  const state = await mockApi(page);
  const model = catalog.find((m) => m.reference.model === 'krea/k3-edit')!;
  await page.goto('/image');
  await expect(page.getByLabel('Модель', { exact: true })).toBeEnabled();
  await chooseModel(page, `${model.reference.provider}:${model.reference.model}`);
  await expect(page.getByRole('button', { name: 'Модель', exact: true })).toHaveText(modelTitle(model));
  await submit(page, 'Change the image');
  await expect(page.getByRole('alert')).toContainText('Добавьте референсы');
  expect(state.creates).toHaveLength(0);
  expect(state.sends).toHaveLength(0);
});

test('unavailable image and video previews show a readable fallback', async ({ page }) => {
  await mockApi(page);
  await page.route('**/media/gallery-1.jpg', (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto('/library');
  await expect(page.getByRole('img', { name: /^(Изображение|Видео): Test result$/ })).toBeVisible();
  await page.getByRole('button', { name: /Test result/ }).click();
  await expect(
    page.getByRole('dialog').getByRole('img', { name: 'Изображение: Test result', exact: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await page.route('**/api/file?*', (route) =>
    route.fulfill({
      json: pagination([{ ...file, type: 'VIDEO', mime: 'video/mp4', path: '/missing-audit-video.mp4' }]),
    }),
  );
  await page.route('**/missing-audit-video.mp4', (route) => route.fulfill({ status: 404, body: '' }));
  await page.getByRole('button', { name: 'Видео', exact: true }).click();
  await expect(page.getByRole('img', { name: /^(Изображение|Видео): Test result$/ })).toBeVisible();
});

test('workspace chat defaults to no tools, continues a server conversation and shows plain user text', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto('/agent?studio=advanced');
  await page.getByLabel('Ваш запрос', { exact: true }).fill('Помоги придумать рекламную идею');
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(page.getByText('Точный промпт для генерации.', { exact: true })).toBeVisible();
  expect(state.creates[0].options.tools).toEqual([]);
  expect(state.sends[0].text).toContain('[Genfactory:chat]');
  await expect(page.locator('.conversation-text')).toHaveText('Помоги придумать рекламную идею');
  await page.getByLabel('Ваш запрос', { exact: true }).fill('Уточни второй вариант');
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(2);
  expect(state.creates).toHaveLength(1);
  expect(state.sends[1].id).toBe(101);
  expect(state.forbidden).toEqual([]);
});

test('workspace Generate Prompt transfers its answer and reference into image generation', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto('/prompt');
  await page.getByRole('button', { name: 'Добавить изображение или видео', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await page.locator('#gp-note').fill('Сохрани объект и замени фон');
  await page.getByRole('button', { name: 'Собрать промпт', exact: true }).click();
  await expect(page.getByText('Точный промпт для генерации.', { exact: true })).toBeVisible();
  await expect(page.locator('.img-dock .composer-attachment')).toHaveCount(0);
  expect(state.sends[0].references).toEqual([12].map((id) => ({ type: 'FILE', id })));
  expect(state.sends[0].text).toContain('English');
  await page.locator('.prompt-card').hover();
  await page.getByRole('button', { name: 'В генератор', exact: true }).last().click();
  await expect(page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ })).toHaveValue(
    'Точный промпт для генерации.',
  );
  await expect(page.getByRole('button', { name: 'Убрать Test result' })).toBeVisible();
  expect(state.sends).toHaveLength(1);
  await submit(page, 'Готовый промпт с референсом');
  await expect.poll(() => state.tasks.length).toBe(1);
  expect(state.tasks[0].task.references).toEqual([12].map((id) => ({ type: 'FILE', id })));
  expect(state.tasks[0].task.fileIds).toBeUndefined();
});

test('workspace script stays in the same conversation when changing text modes', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto('/script');
  await page.getByLabel('Ваш запрос', { exact: true }).fill('Реклама кофе, 8 секунд, утро');
  await page.getByRole('button', { name: 'Подготовить сценарий', exact: true }).click();
  await expect(page).toHaveURL(/script\?conversation=101/);
  await expect(page.getByText('Точный промпт для генерации.', { exact: true })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Режим работы' })
    .getByRole('link', { name: 'Обсудить', exact: true })
    .click();
  await expect(page).toHaveURL(/agent\?conversation=101/);
  await expect(page.locator('#agent-draft')).toBeVisible();
  await page.locator('#agent-draft').fill('Измени концовку');
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(2);
  expect(state.sends[0].text).toContain('Не запускай генерацию');
  expect(state.creates).toHaveLength(1);
});

test('workspace tools use the existing catalog and preserve conversation attachments on save', async ({
  page,
}) => {
  const state = await mockApi(page);
  const c = { ...savedConversation(), files: [file], options: { model: agent.reference.model, tools: [] } };
  state.conversations.push(c);
  await page.goto('/agent?conversation=101&studio=advanced');
  await page.getByText('Инструменты · 0', { exact: true }).click();
  await page.getByLabel('Поиск в Яндексе', { exact: true }).check();
  await page.getByRole('button', { name: 'Сохранить инструменты' }).click();
  await expect(page.getByText('Инструменты сохранены.')).toBeVisible();
  expect(state.edits[0].files).toEqual([12]);
  expect(state.edits[0].options.tools).toEqual([{ uid: 'YANDEX' }]);
  expect(state.sends).toHaveLength(0);
});

test('advanced editor: workspace brand versions are opt-in, survive reload and enter generation instructions', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto('/brand');
  await page.getByLabel('Правила оформления').fill('Только зелёный и белый. Никаких надписей.');
  await page.getByRole('button', { name: 'Сохранить версию' }).click();
  await expect(page.getByText('Правила сохранены.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Правила оформления')).toHaveValue(
    'Только зелёный и белый. Никаких надписей.',
  );
  await page.goto('/image?studio=advanced');
  await page.getByLabel('Использовать правила бренда').check();
  await page.getByText('Съёмка и стиль', { exact: true }).click();
  await page.getByLabel('Свет', { exact: true }).fill('Мягкий боковой');
  await submit(page, 'Предметный кадр');
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].text).toContain('Только зелёный и белый');
  expect(state.sends[0].text).toContain('Мягкий боковой');
});

test('advanced editor: workspace custom templates restore prompt model and options', async ({ page }) => {
  await mockApi(page);
  await page.goto('/image?studio=advanced');
  await expect(page.getByLabel('Модель', { exact: true })).toBeEnabled();
  await page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ }).fill('Мой предметный кадр');
  await page.getByLabel('Разрешение', { exact: true }).selectOption('"2K"');
  await page.getByText('Сохранить как шаблон', { exact: true }).click();
  await page.getByLabel('Название шаблона').fill('Мой сценарий');
  await page
    .locator('details')
    .filter({ has: page.getByText('Сохранить как шаблон', { exact: true }) })
    .getByRole('button', { name: 'Сохранить', exact: true })
    .click();
  await navigateLegacyRoute(page, '/templates');
  await page.getByRole('button', { name: 'Мои', exact: true }).click();
  await page.getByRole('button', { name: 'Использовать шаблон', exact: true }).click();
  await expect(page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ })).toHaveValue(
    'Мой предметный кадр',
  );
  await expectQuality(page, '2K');
});

test('workspace library picker attaches a reference without leaving the image editor', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto('/image');
  await page.getByRole('button', { name: 'Добавить изображение', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Test result/ })
    .click();
  await page.getByRole('dialog').getByRole('button', { name: 'Добавить (1)' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await submit(page, 'Use the selected image');
  await expect.poll(() => state.tasks.length).toBe(1);
  expect(state.tasks[0].task.references).toEqual([12].map((id) => ({ type: 'FILE', id })));
  expect(state.tasks[0].task.fileIds).toBeUndefined();
});

test('workspace history supports rename server archive and a running filter', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push({ ...savedConversation(), files: [file] });
  await page.goto('/history');
  await page.locator('.history-actions summary').click();
  await page.getByRole('button', { name: 'Переименовать', exact: true }).click();
  await page.getByLabel('Новое название').fill('Новая кампания');
  await page.getByRole('button', { name: 'Сохранить название' }).click();
  await expect(page.getByRole('heading', { name: 'Новая кампания' })).toBeVisible();
  expect(state.edits[0].files).toEqual([12]);
  await page.locator('.history-actions summary').click();

  await page.getByRole('button', { name: 'В архив', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Новая кампания' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Архив', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Новая кампания' })).toBeVisible();
  await page.locator('.history-actions summary').click();
  await page.getByRole('button', { name: 'Вернуть из архива', exact: true }).click();
  const request = page.waitForRequest(
    (r) =>
      new URL(r.url()).pathname === '/api/conversation' &&
      JSON.parse(new URL(r.url()).searchParams.get('conditions') || '{}').status === 'LOADING',
  );
  await page.getByRole('button', { name: 'В работе', exact: true }).click();
  await request;
});

test('workspace video analysis uploads the original and sends VIDEO_RECOGNITION', async ({ page }) => {
  const state = await mockApi(page);
  const video = { ...file, type: 'VIDEO', mime: 'video/mp4', size: 1000, name: 'Видео.mp4' };
  await page.route(
    (url) => url.pathname === '/api/aimodels' && catalogProvider(url) === 'OPEN_ROUTER_TEXT',
    (route) =>
      route.fulfill({
        json: catalogPage([
          {
            reference: { provider: 'OPEN_ROUTER_TEXT', model: 'google/gemini-2.5-pro' },
            capabilities: ['VIDEO_INPUT', 'TEXT_OUTPUT'],
            name: 'Gemini',
            schema: {},
          },
        ]),
      }),
  );
  await page.route('**/api/file', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    state.uploads++;
    return route.fulfill({ json: video });
  });
  await page.route('**/api/file/12', (route) => route.fulfill({ json: video }));
  await page.goto('/agent?studio=advanced');
  await expect(page.getByLabel('Ассистент', { exact: true })).toBeEnabled();
  await page
    .locator('input[type=file]')
    .setInputFiles(new URL('../fixtures/preview.mp4', import.meta.url).pathname);
  await expect(page.getByText('Видео будет проанализировано инструментом «Анализ видео».')).toBeVisible();
  expect(state.uploads).toBe(1);
  await expect(page.locator('.composer-attachment')).toHaveCount(1);
  await page.getByLabel('Ваш запрос', { exact: true }).fill('Опиши визуальный стиль');
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].references).toEqual([12].map((id) => ({ type: 'FILE', id })));
  expect(state.sends[0].settings.tools[0]).toMatchObject({
    uid: 'VIDEO_RECOGNITION',
    settings: { isLockSelection: true, options: { maxTokens: 4096 } },
  });
});

test('workspace lost response reports the error after the new conversation navigation', async ({ page }) => {
  const state = await mockApi(page);
  state.abortAfterAccept = true;
  await page.goto('/agent?studio=advanced');
  await page.getByLabel('Ваш запрос', { exact: true }).fill('Помоги с идеей');
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(page).toHaveURL(/conversation=101/);
  await expect(page.getByRole('alert')).toContainText('Проверьте историю');
  await expect(page.getByText('Точный промпт для генерации.', { exact: true })).toBeVisible();
  expect(state.sends).toHaveLength(1);
});

test('workspace documents require an appropriate tool and remain file attachments', async ({ page }) => {
  const state = await mockApi(page);
  await page.route('**/api/file', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ json: { ...file, type: 'DOCUMENT', mime: 'application/pdf', name: 'brief.pdf' } })
      : route.fallback(),
  );
  await page.goto('/agent?studio=advanced');
  await expect(page.getByLabel('Ассистент', { exact: true })).toBeEnabled();
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'brief.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-test') });
  await expect(page.getByRole('button', { name: 'Убрать brief.pdf' })).toBeVisible();
  await page.getByLabel('Ваш запрос', { exact: true }).fill('Прочитай бриф');
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Подключите инструмент');
  expect(state.sends).toHaveLength(0);
  await page.getByText('Инструменты · 0', { exact: true }).click();
  await page.getByLabel('Чтение документов', { exact: true }).check();
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.creates[0].options.tools).toEqual([{ uid: 'DOCUMENT_READ' }]);
  expect(state.sends[0].references).toEqual([12].map((id) => ({ type: 'FILE', id })));
});

test('workspace local brand and templates remain isolated between accounts', async ({ page }) => {
  await mockApi(page);
  await page.addInitScript(() =>
    localStorage.setItem(
      'genfactory.preferences.v1.7',
      JSON.stringify({
        brand: 'PRIVATE BRAND',
        presets: [
          { id: 'mine', name: 'PRIVATE TEMPLATE', category: 'Мои', kind: 'image', prompt: 'Private prompt' },
        ],
      }),
    ),
  );
  await page.goto('/brand');
  await expect(page.getByLabel('Правила оформления')).toHaveValue('PRIVATE BRAND');
  await page.route('**/genfactory/api/session', (route) => {
    // An in-flight refresh for the first session must still return its own account.
    if (route.request().headers().authorization !== `Bearer ${authToken('second-user')}`)
      return route.fallback();
    return route.fulfill({
      json: {
        ...sessionFixture(),
        user: { id: 8, preferences: { name: 'Other user' } },
        balances: { RUB: '0' },
      },
    });
  });
  await page.evaluate((token) => {
    localStorage.setItem('genfactory.session', 'second-user');
    localStorage.setItem('genfactory.keycloak.tokens', JSON.stringify({ id: 'second-user', token }));
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'genfactory.keycloak.tokens',
        newValue: localStorage.getItem('genfactory.keycloak.tokens'),
        storageArea: localStorage,
      }),
    );
  }, authTokens('second-user'));
  await expect(page.getByLabel('Правила оформления')).toHaveValue('');
  await navigateLegacyRoute(page, '/templates');
  await expect(page.getByText('PRIVATE TEMPLATE')).toHaveCount(0);
});

test('advanced editor: persists and restores media drafts with account-owned references', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto('/image?studio=advanced');
  const modelKey = `OPEN_ROUTER_IMAGE:qwen/qwen-image-2.1-turbo`;
  await chooseModel(page, modelKey);
  await page.getByLabel('Разрешение', { exact: true }).selectOption('"2K"');
  await page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ }).fill('Сохранённая идея');
  await page.getByRole('button', { name: 'Из библиотеки', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await expect(page.getByRole('button', { name: 'Убрать Test result', exact: true })).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('genfactory.draft.v1.7.image'))),
    )
    .toBe(true);
  await page.reload();
  await page.getByRole('button', { name: 'Восстановить черновик' }).click();
  await expect(page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ })).toHaveValue(
    'Сохранённая идея',
  );
  await expect(page.getByLabel('Модель', { exact: true })).toHaveValue(modelKey);
  await expectQuality(page, '2K');
  await expect(page.getByRole('button', { name: 'Убрать Test result', exact: true })).toBeVisible();
  expect(state.sends).toHaveLength(0);
});

test('restores text draft after navigation without sending a message', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto('/prompt');
  await page.locator('#gp-note').fill('Черновик промпта');
  await navigateLegacyRoute(page, '/library');
  await page.goto('/prompt');
  await page.getByRole('button', { name: 'Восстановить черновик' }).click();
  await expect(page.locator('#gp-note')).toHaveValue('Черновик промпта');
  expect(state.sends).toHaveLength(0);
});

test('favorite models rise to the top across image and content studio without changing selection', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto('/image');
  const picker = page.getByRole('button', { name: 'Модель', exact: true });
  await expect(picker).toContainText('Riverflow V2.6 Pro');
  await picker.click();
  await page.getByRole('button', { name: 'В избранные: Qwen Image 2.1 Turbo', exact: true }).click();
  await expect(page.getByRole('option').first()).toHaveAttribute('aria-label', 'Qwen Image 2.1 Turbo');
  await expect(picker).toContainText('Riverflow V2.6 Pro');
  await page.reload();
  await picker.click();
  await expect(page.getByRole('option').first()).toHaveAttribute('aria-label', 'Qwen Image 2.1 Turbo');
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Изображение', exact: true }).click();
  await page.locator('.cw-model').click();

  await expect(page.getByRole('option').first()).toHaveAttribute('aria-label', 'Qwen Image 2.1 Turbo');
  await page.getByRole('button', { name: 'Убрать из избранных: Qwen Image 2.1 Turbo', exact: true }).click();
  await expect(page.getByRole('option').first()).not.toHaveAttribute('aria-label', 'Qwen Image 2.1 Turbo');
  expect(state.sends).toHaveLength(0);
});

test('imports settings only after review and excludes session from export', async ({ page }) => {
  await mockApi(page);
  await page.goto('/brand');
  const data = {
    format: 'genfactory-settings',
    version: 1,
    brand: 'Новый стиль',
    presets: [],
    favoriteModels: [],
    favoriteTemplates: [],
  };
  await page.getByLabel('Импорт настроек JSON').setInputFiles({
    name: 'settings.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await expect(page.getByRole('button', { name: 'Применить импорт' })).toBeVisible();
  await expect(page.getByLabel('Правила оформления')).toHaveValue('');
  await page.getByRole('button', { name: 'Применить импорт' }).click();
  await page.reload();
  await expect(page.getByLabel('Правила оформления')).toHaveValue('Новый стиль');
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Экспорт настроек' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('genfactory-settings.json');
  const exported = readFileSync((await download.path())!, 'utf8');
  expect(JSON.parse(exported).brand).toBe('Новый стиль');
  expect(exported).not.toContain('session');
});

test('tracks running jobs and confirms terminal state before notifying', async ({ page }) => {
  const state = await mockApi(page);
  const c = savedConversation();
  c.status = 'LOADING';
  state.conversations.push(c);
  state.messages.set(c.id, [
    { id: 1, role: 'ASSISTANT', files: [file], createdDate: file.createdDate },
    {
      id: 2,
      role: 'USER',
      text: 'Создай видео по исходному кадру',
      files: [{ ...file, id: 82, name: 'Исходный кадр' }],
      createdDate: file.createdDate,
    },
  ]);
  await page.goto('/library');
  await page.getByRole('button', { name: 'Активные работы: 1' }).click();
  await expect(page.getByRole('dialog').getByText('Saved creative work')).toBeVisible();
  await expect(page.getByRole('dialog').locator('.job-card-preview .file-placeholder')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('img', { name: 'Исходный кадр' })).toHaveCount(0);
  await expect(page.getByRole('dialog').getByRole('img', { name: 'Test result' })).toHaveCount(0);
  c.status = 'ERROR';
  await page.getByRole('button', { name: 'Обновить статусы' }).click();
  await expect(page.getByRole('dialog').getByText('Нет выполняющихся работ.')).toBeVisible();
  await expect(page.getByRole('dialog').locator('.completed-jobs')).toHaveCSS('border-bottom-width', '0px');
  await page.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Активные работы: 0', exact: true })).toContainText('•');
  await page.getByRole('button', { name: 'Активные работы: 0', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('Нужна проверка', { exact: true })).toBeVisible();
});

test('advanced editor: pastes and reorders reference files and preserves order in the request', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto('/image?studio=advanced');
  await expect(page.getByLabel('Модель', { exact: true })).toBeEnabled();
  for (const [index, name] of ['first.png', 'second.png'].entries()) {
    await page.locator('#prompt').evaluate((element, name) => {
      const data = new DataTransfer();
      data.items.add(new File(['image'], name, { type: 'image/png' }));
      element.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      );
    }, name);
    await expect(page.locator('.reference-item')).toHaveCount(index + 1);
    await expect(page.getByRole('button', { name: /Добавить референс/ })).toBeEnabled();
  }
  await expect.poll(() => state.uploads).toBe(2);
  await page
    .locator('.reference-item')
    .nth(1)
    .getByRole('button', { name: 'Переместить Test result раньше', exact: true })
    .click();
  await submit(page, 'Use ordered references');
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].references).toEqual([13, 12].map((id) => ({ type: 'FILE', id })));
});

test('viewer navigates images and transfers the currently displayed file', async ({ page }) => {
  await mockApi(page);
  const second = { ...file, id: 13, name: 'Second image', path: '/media/gallery-2.jpg' };
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([file, second]) }));
  await page.goto('/library');
  await page.getByRole('button', { name: /Test result/ }).click();
  await expect(page.getByLabel('Сравнить с изображением')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Следующий файл' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Предыдущий файл' })).toHaveCount(0);
  await page.getByRole('dialog').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Second image' })).toBeVisible();
  await openViewerActions(page);
  await openFileMenuGroup(page, 'Использовать в…');
  await page.getByRole('button', { name: 'Как референс', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Убрать Second image', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ })).toBeFocused();
});

test('advanced editor: mobile workspace and model browser stay within the viewport', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/image', '/video', '/prompt', '/brand', '/library']) {
    await page.goto(path);
    await page.getByRole('button', { name: 'Открыть меню' }).click();
    await expect(page.getByRole('link', { name: 'Мой аккаунт', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Закрыть меню' }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.goto('/image?studio=advanced');
  await page.getByRole('button', { name: 'Поиск и избранные модели' }).click();
  expect(await page.getByRole('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('advanced editor: repeat restores the exact local run settings and never sends until confirmed', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto('/image?studio=advanced');
  const key = `OPEN_ROUTER_IMAGE:qwen/qwen-image-2.1-turbo`;
  await chooseModel(page, key);
  await page.getByLabel('Разрешение', { exact: true }).selectOption('"2K"');
  await page.getByRole('button', { name: 'Из библиотеки', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await submit(page, 'Вариант для повторения');
  await expect.poll(() => state.sends.length).toBe(1);
  await page.reload();
  await page.getByText('История вариантов', { exact: true }).click();
  await page.getByRole('button', { name: 'Повторить с изменениями' }).click();
  await expect(page).toHaveURL(/\/image(?:\?studio=advanced)?$/);
  await expect(page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ })).toHaveValue(
    'Вариант для повторения',
  );
  await expect(page.getByLabel('Модель', { exact: true })).toHaveValue(key);
  await expectQuality(page, '2K');
  expect(state.sends).toHaveLength(1);
  expect(state.creates).toHaveLength(1);
  await submit(page, 'Изменённый вариант');
  await expect.poll(() => state.sends.length).toBe(2);
  expect(state.creates).toHaveLength(2);
  expect(state.sends[1].references).toEqual([12].map((id) => ({ type: 'FILE', id })));
});

test('advanced editor: old variants explain unknown settings instead of using conversation defaults as history', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  state.messages.set(101, [
    {
      id: 1,
      role: 'USER',
      text: 'Создай изображение с помощью IMAGE.\nСоздай с нуля, без референсов из предыдущих сообщений.\n\nСтарый запрос',
      files: [],
      createdDate: file.createdDate,
    },
    { id: 2, role: 'ASSISTANT', text: 'Готово', files: [file], createdDate: file.createdDate },
  ]);
  await page.goto('/image?conversation=101&studio=advanced');
  await page.getByText('История вариантов', { exact: true }).click();
  await expect(page.getByText('Исходные модель и настройки неизвестны.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Повторить с изменениями' }).click();
  await expect(page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ })).toHaveValue(
    'Старый запрос',
  );
  await expect(page.getByText(/Исходные параметры запуска неизвестны/)).toBeVisible();
  expect(state.sends).toHaveLength(0);
});

test('advanced editor: expanded editor sections have consistent spacing on desktop and mobile', async ({
  page,
}) => {
  await mockApi(page);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/image?studio=advanced');
    await page.getByText('Сохранить как шаблон', { exact: true }).click();
    const section = page
      .locator('details')
      .filter({ has: page.getByText('Сохранить как шаблон', { exact: true }) });
    const gap = await section.evaluate((el) => {
      const summary = el.querySelector('summary')!.getBoundingClientRect();
      const label = el.querySelector('label')!.getBoundingClientRect();
      const input = el.querySelector('input')!.getBoundingClientRect();
      const button = el.querySelector('button')!.getBoundingClientRect();
      return { top: label.top - summary.bottom, bottom: button.top - input.bottom };
    });
    expect(gap.top).toBeGreaterThanOrEqual(16);
    expect(gap.bottom).toBeGreaterThanOrEqual(16);
    await page.getByText('Съёмка и стиль', { exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `/tmp/genfactory-sections-${width}.png`, fullPage: true });
  }
});

test('advanced editor: leaving during repeat attachment checks does not navigate back into the editor', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  state.messages.set(101, [
    {
      id: 1,
      role: 'USER',
      text: 'Создай изображение с помощью IMAGE.\nРеференсы (fileIds, порядок важен): 12.\n\nПовтори кадр',
      files: [file],
      createdDate: file.createdDate,
    },
    { id: 2, role: 'ASSISTANT', text: 'Готово', files: [file], createdDate: file.createdDate },
  ]);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requested = false;
  await page.route('**/api/file/12', async (route) => {
    requested = true;
    await pending;
    await route.fulfill({ json: file });
  });
  await page.goto('/image?conversation=101&studio=advanced');
  await page.getByText('История вариантов', { exact: true }).click();
  await page.getByRole('button', { name: 'Повторить с изменениями' }).click();
  await expect.poll(() => requested).toBe(true);
  await navigateLegacyRoute(page, '/library');
  release();
  await expect(page).toHaveURL(/\/library$/);
  await expect(page.getByRole('heading', { name: 'Библиотека', exact: true })).toBeVisible();
  expect(state.sends).toHaveLength(0);
});

test('continuation requires a visible reference choice before any paid request and migrates legacy instructions', async ({
  page,
}) => {
  const state = await mockApi(page);
  const conversation = savedConversation();
  conversation.system =
    'Custom prefix. Если референсы не указаны, создавай с нуля: IMAGE isDrawNew=true, VIDEO fileIds=[]. Custom suffix.';
  state.conversations.push(conversation);
  state.messages.set(101, [{ id: 1, role: 'ASSISTANT', files: [file], createdDate: file.createdDate }]);
  await page.goto('/video?conversation=101&studio=advanced');
  await submit(page, 'Пусть над ней кружит пчела', 'video');
  const dialog = page.getByRole('dialog', { name: 'Предыдущий результат' });
  await expect(dialog).toBeVisible();
  expect(state.sends).toHaveLength(0);
  expect(state.edits).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Использовать', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Убрать Test result' })).toBeVisible();
  expect(state.sends).toHaveLength(0);
  await page.getByRole('button', { name: 'Создать видео', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].references).toEqual([12].map((id) => ({ type: 'FILE', id })));
  expect(state.sends[0].settings.instructions).not.toContain('Создай с нуля');
  expect(state.edits).toHaveLength(2);
  expect(state.edits.filter((edit) => edit.system)).toHaveLength(1);
  expect(state.edits.find((edit) => edit.options)?.options.tools).toContainEqual(
    expect.objectContaining({ uid: 'VIDEO', settings: expect.objectContaining({ isLockSelection: true }) }),
  );
  expect(state.edits.find((edit) => edit.system).system).toContain('Только при явном выборе');
  expect(state.edits.find((edit) => edit.system).system).toContain('Custom suffix.');
  await expect(page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ })).toHaveValue('');
  await submit(page, 'Теперь добавь свет', 'video');
  await expect.poll(() => state.sends.length).toBe(2);
  expect(state.sends[1].references).toEqual([12].map((id) => ({ type: 'FILE', id })));
  expect(state.edits).toHaveLength(3);
  expect(state.edits.filter((edit) => edit.system)).toHaveLength(1);
});

test('advanced editor: fresh choice and cancelling the chooser do not submit; choosing another uses the library', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  state.messages.set(101, [{ id: 1, role: 'ASSISTANT', files: [file], createdDate: file.createdDate }]);
  await page.goto('/image?conversation=101&studio=advanced');
  await submit(page, 'Другой сюжет');
  const dialog = page.getByRole('dialog', { name: 'Предыдущий результат' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  expect(state.sends).toHaveLength(0);
  await page
    .getByRole('button', { name: /^(Создать изображение|Собрать изображение)$/, exact: true })
    .click();
  await dialog.getByRole('button', { name: 'Выбрать другой' }).click();
  await page
    .getByRole('dialog', { name: 'Библиотека' })
    .getByRole('button', { name: /Test result/ })
    .click();
  await expect(page.getByRole('button', { name: 'Убрать Test result' })).toBeVisible();
  expect(state.sends).toHaveLength(0);
  await page.getByRole('button', { name: 'Создать с нуля', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Убрать Test result' })).not.toBeVisible();
  await page
    .getByRole('button', { name: /^(Создать изображение|Собрать изображение)$/, exact: true })
    .click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].references).toEqual([].map((id) => ({ type: 'FILE', id })));
  expect(state.sends[0].settings.instructions).toContain('Создай с нуля');
});

test('advanced editor: missing reference blocks paid submission instead of silently generating from scratch', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  state.messages.set(101, [{ id: 1, role: 'ASSISTANT', files: [file], createdDate: file.createdDate }]);
  await page.route('**/api/file/12', (route) =>
    route.fulfill({ status: 404, json: { message: 'Reference unavailable' } }),
  );
  await page.goto('/image?conversation=101&studio=advanced');
  await page.getByRole('button', { name: 'Изменить', exact: true }).click();
  await submit(page, 'Добавь свет');
  await expect(page.getByText(/Reference unavailable/)).toBeVisible();
  expect(state.sends).toHaveLength(0);
});

test('reference chooser finds older images beyond the latest page and fits mobile with long names', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  const longFile = { ...file, name: 'birthday_mug_on_sunny_table_1793603048420.png' };
  await page.route('**/api/conversation/101/message?*', (route) => {
    const index = Number(new URL(route.request().url()).searchParams.get('pageIndex'));
    return route.fulfill({
      json: {
        ...pagination([
          {
            id: index + 1,
            role: 'ASSISTANT',
            text: 'Result',
            files: index ? [longFile] : [],
            createdDate: file.createdDate,
          },
        ]),
        pages: 2,
        pageIndex: index,
      },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/video?conversation=101&studio=advanced');
  await page.getByRole('button', { name: 'Выбрать из беседы', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Предыдущий результат' });
  await expect(dialog.getByText(longFile.name)).toBeVisible();
  await page.screenshot({ path: 'test-results/reference-choice-mobile.png' });
  await dialog.getByRole('button', { name: 'Использовать', exact: true }).click();
  await expect(page.getByRole('button', { name: `Убрать ${longFile.name}` })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(state.sends).toHaveLength(0);
});

test('advanced editor: failed legacy instruction update blocks generation and keeps the chosen reference', async ({
  page,
}) => {
  const state = await mockApi(page);
  const conversation = savedConversation();
  conversation.system =
    'Если референсы не указаны, создавай с нуля: IMAGE isDrawNew=true, VIDEO fileIds=[]. ';
  state.conversations.push(conversation);
  state.messages.set(101, [{ id: 1, role: 'ASSISTANT', files: [file], createdDate: file.createdDate }]);
  await page.route('**/api/conversation/101', (route) =>
    route.request().method() === 'PUT'
      ? route.fulfill({ status: 500, json: { message: 'Instruction update failed' } })
      : route.fallback(),
  );
  await page.goto('/image?conversation=101&studio=advanced');
  await page.getByRole('button', { name: 'Изменить', exact: true }).click();
  await submit(page, 'Добавь свет');
  await expect(page.getByRole('alert')).toContainText(
    'Не удалось выполнить запрос. Сервис временно недоступен.',
  );
  await expect(page.getByRole('button', { name: 'Убрать Test result' })).toBeVisible();
  expect(state.sends).toHaveLength(0);
});

test('a template can start a new work while another image task is still pending', async ({ page }) => {
  const state = await mockApi(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let accepted = false;
  await page.route('**/api/task', async (route) => {
    if (route.request().method() === 'POST' && !accepted) {
      accepted = true;
      await pending;
    }
    await route.fallback();
  });
  try {
    await page.goto('/image');
    await submit(page, 'Долгая первая генерация');
    await expect.poll(() => accepted).toBe(true);
    await navigateLegacyRoute(page, '/templates');
    await page.getByRole('button', { name: 'Использовать шаблон', exact: true }).first().click();
    await expect(page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ })).not.toHaveValue('');
    const generate = page.getByRole('button', {
      name: /^(Создать изображение|Собрать изображение)$/,
      exact: true,
    });
    const nextPrompt = await page.locator('#img-draft').inputValue();
    await expect(generate).toBeEnabled();
    expect(state.tasks).toHaveLength(0);
    await generate.click();
    await expect.poll(() => state.tasks.length).toBe(1);
    expect(state.tasks[0].task.prompt).toBe(nextPrompt);
  } finally {
    release();
  }
});

test(
  'balance history shows exact costs and sends date filters with session scope and pagination',
  { tag: '@smoke' },
  async ({ page }) => {
    await mockApi(page);
    const requests: URLSearchParams[] = [];
    await page.route('**/api/paymentTransaction?*', (route) => {
      const url = new URL(route.request().url());
      const index = Number(url.searchParams.get('pageIndex'));
      requests.push(url.searchParams);
      return route.fulfill({
        json: {
          ...pagination([
            {
              id: 242 + index,
              userId: 7,
              type: 'GROUP_TASK_PURCHASE',
              groupId: 5,
              group: { id: 5, name: 'Студия' },
              debet: 'CO-00',
              credit: 'GR-00',
              coinId: 'RUB',
              amount: '965.16',
              createdDate: file.createdDate,
              activatedDate: file.createdDate,
              details: {
                model: 'OPEN_AI_CONVERSATION',
                source: { type: 'CONVERSATION', id: 49 },
                amounts: [{ amount: '0.096516', coinId: 'USD' }],
                rates: [{ from: 'USD', to: 'RUB', value: '100' }],
                consumption: {
                  tools: [
                    {
                      type: 'IMAGE',
                      models: [{ provider: 'OPEN_AI_IMAGE_GPT', model: 'gpt-image-1-mini' }],
                      status: 'FINAL',
                      amounts: [{ amount: '0.08219', coinId: 'USD' }],
                    },
                  ],
                },
              },
            },
          ]),
          pages: 2,
          total: 21,
          pageIndex: index,
        },
      });
    });
    await page.goto('/account');
    const history = page.locator('#balance-history');
    await expect(history.getByText('Команда «Студия»', { exact: true })).toBeVisible();
    await expect(history.getByText('−9,65 GF', { exact: true })).toBeVisible();
    await history.locator('.transaction-main').first().click();
    await expect(history.getByText('9,6516 GF', { exact: true })).toBeVisible();
    await expect(history.getByText('Модель вызова · Изображение', { exact: true })).toBeVisible();
    await expect(history.getByText('GPT Image 1 Mini', { exact: true })).toBeVisible();
    await expect(history.getByText('8,219 GF', { exact: true })).toBeVisible();
    await expect(history.getByText('1,4326 GF', { exact: true })).toBeVisible();
    await expect(history.getByRole('link', { name: 'Беседа', exact: true })).toHaveAttribute(
      'href',
      '/open?conversation=49',
    );
    for (const width of [320, 390, 780, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const row = history.locator('.transaction-main').first();
      const title = await row.locator('h3').boundingBox();
      const amount = await row.locator('.transaction-amount strong').boundingBox();
      expect(Math.abs(title!.y - amount!.y)).toBeLessThanOrEqual(3);
      expect(amount!.x).toBeGreaterThanOrEqual(title!.x + title!.width);
      expect(amount!.x + amount!.width).toBeLessThanOrEqual(width);
    }
    const bottom = await history.evaluate(
      (el) =>
        el.getBoundingClientRect().bottom -
        el.querySelector('.pagination button')!.getBoundingClientRect().bottom,
    );
    expect(Math.abs(bottom - 25)).toBeLessThanOrEqual(1); // 24px gutter and the card border.
    await history.getByRole('button', { name: 'Следующая страница' }).click();
    await expect.poll(() => requests.at(-1)?.get('pageIndex')).toBe('1');
    await history.getByLabel('Период', { exact: true }).selectOption('7');
    await expect.poll(() => requests.at(-1)?.get('pageIndex')).toBe('0');
    await expect.poll(() => requests.at(-1)?.has('from')).toBe(true);
    expect(Date.parse(requests.at(-1)!.get('from')!)).toBeGreaterThan(Date.now() - 8 * 86400000);
    expect(requests.every((r) => r.get('scope') === 'mine' && !r.has('userId'))).toBe(true);
    await history.getByLabel('Операции', { exact: true }).selectOption('expense');
    await expect.poll(() => requests.at(-1)?.get('direction')).toBe('expense');
    await expect(history.getByLabel('Валюта', { exact: true })).toHaveCount(0);
    await expect.poll(() => requests.at(-1)?.get('coinId')).toBe('RUB');
  },
);

test('balance history rejects foreign or non-personal transactions and recovers from errors', async ({
  page,
}) => {
  await mockApi(page);
  let foreign = true;
  await page.route('**/api/paymentTransaction?*', (route) =>
    route.fulfill({
      json: pagination(
        foreign
          ? [
              {
                id: 99,
                userId: 8,
                type: 'PURCHASE',
                debet: 'PR-00',
                credit: 'CO-00',
                coinId: 'RUB',
                amount: '100',
                createdDate: file.createdDate,
              },
            ]
          : [],
      ),
    }),
  );
  await page.goto('/account');
  await expect(page.getByText(/Сервер вернул операции другого счёта/)).toBeVisible();
  await expect(page.locator('.transaction-row')).toHaveCount(0);
  foreign = false;
  await page.getByRole('button', { name: 'Повторить загрузку истории' }).click();
  await expect(page.getByRole('heading', { name: 'Пока нет операций' })).toBeVisible();
});

test('history cards keep readable spacing and fit mobile during rename', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push({
    ...savedConversation(),
    name: 'Очень длинное название работы с чашкой и праздничной надписью',
  });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/history');
    const card = page.locator('article.history-card');
    await expect(card).toBeVisible();
    await expect(page.getByRole('heading', { name: 'История', exact: true })).toHaveCount(0);
    await expect(page.getByText(/ПУТЬ ОТ ИДЕИ|Ваши беседы сохраняются|Беседа сохранена/)).toHaveCount(0);
    await card.locator('.history-actions summary').click();
    await card.getByRole('button', { name: 'Переименовать' }).click();
    await expect(card.getByLabel('Новое название')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/history-release-${width}.png`, fullPage: true });
  }
});

test(
  'logout confirmation can be dismissed without ending the session',
  { tag: '@smoke' },
  async ({ page }) => {
    await mockApi(page);
    let requests = 0;
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/openId/logoutByRefreshToken') requests++;
    });
    await page.goto('/account');
    const trigger = page.getByRole('button', { name: 'Выйти из аккаунта', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Выйти из аккаунта?' });
    await trigger.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Отмена' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await trigger.click();
    await dialog.getByRole('button', { name: 'Закрыть' }).click();
    await expect(dialog).toHaveCount(0);
    expect(requests).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem('genfactory.session'))).toBe('test-session');
    await expect(page).toHaveURL(/\/account$/);
  },
);

for (const withIdToken of [true, false]) {
  test(
    `logout ends Keycloak SSO ${withIdToken ? 'with ID token' : 'without ID token'}`,
    { tag: '@smoke' },
    async ({ page }) => {
      await mockApi(page);
      await page.goto('/account');
      await page.evaluate((withIdToken) => {
        const stored = JSON.parse(localStorage.getItem('genfactory.keycloak.tokens')!);
        if (withIdToken) stored.token.id = 'test-id-token';
        else delete stored.token.id;
        localStorage.setItem('genfactory.keycloak.tokens', JSON.stringify(stored));
      }, withIdToken);
      const logout = page.waitForRequest(
        (r) => new URL(r.url()).pathname === '/api/openId/logoutByRefreshToken',
      );
      await page.getByRole('button', { name: 'Выйти из аккаунта', exact: true }).click();
      await page
        .getByRole('dialog', { name: 'Выйти из аккаунта?' })
        .getByRole('button', { name: 'Выйти', exact: true })
        .click();
      expect((await logout).postDataJSON()).toEqual({ token: authToken('test-session-refresh') });
      await expect(page).toHaveURL(/sso\.example\.test.*openid-connect\/logout/);
      const url = new URL(page.url());
      expect(url.searchParams.get('client_id')).toBe('gnosis');
      expect(url.searchParams.get('post_logout_redirect_uri')).toBe('http://127.0.0.1:5173/account');
      expect(url.searchParams.get('id_token_hint')).toBe(withIdToken ? 'test-id-token' : null);
      const state = await page.context().storageState();
      expect(
        state.origins
          .find((o) => o.origin === 'http://127.0.0.1:5173')
          ?.localStorage.some((item) => item.name === 'genfactory.session'),
      ).toBeFalsy();
    },
  );
}

test('ready previews are thumbnails while the dialog and download keep the original', async ({ page }) => {
  await mockApi(page);
  const item = {
    ...file,
    preview: {
      image: {
        status: 'READY',
        url: '/media/gallery-2.jpg',
        mime: 'image/webp',
        width: 768,
        height: 512,
        size: 100,
      },
    },
  };
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([item]) }));
  await page.route('**/api/file/' + file.id, (route) => route.fulfill({ json: item }));
  await page.goto('/library');
  const card = page.getByRole('button', { name: new RegExp(file.name) }).first();
  await expect(card.locator('img')).toHaveAttribute('src', /gallery-2.jpg$/);
  await card.click();
  await expect(page.getByRole('dialog').locator('.preview-status')).toHaveCount(0);
  await expect(page.getByRole('dialog').locator('img')).toHaveAttribute('src', /gallery-1.jpg$/);
  await openViewerActions(page);
  await openFileMenuGroup(page);
  await expect(page.getByRole('link', { name: 'Оригинал' })).toHaveAttribute('href', /gallery-1.jpg$/);
});

test('full-size viewer recovers an expired original using the current file details', async ({ page }) => {
  await mockApi(page);
  const original = '/media/gallery-1.jpg?X-Amz-Signature=';
  const item = {
    ...file,
    path: original + 'expired',
    preview: { image: { status: 'READY', url: '/media/gallery-2.jpg' } },
  };
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([item]) }));
  await page.route('**/api/file/' + file.id, (route) =>
    route.fulfill({ json: { ...item, path: original + 'renewed' } }),
  );
  await page.route('**/gallery-1.jpg?X-Amz-Signature=expired', (route) => route.fulfill({ status: 403 }));
  await page.goto('/library');
  await page
    .getByRole('button', { name: new RegExp(file.name) })
    .first()
    .click();
  const image = page.getByRole('dialog').locator('img');
  await expect(image).toHaveAttribute('src', /X-Amz-Signature=renewed$/);
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
});

test('a failed preview can be retried beside its status and socket displays completion', async ({ page }) => {
  const state = await mockApi(page);
  let started = false;
  const ready = { image: { status: 'READY', url: '/media/gallery-2.jpg' } };
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([file]) }));
  await page.route('**/api/file/' + file.id, (route) =>
    route.fulfill({ json: { ...file, preview: started ? ready : { image: { status: 'FAILED' } } } }),
  );
  await page.route('**/api/file/' + file.id + '/preview', (route) => {
    expect(route.request().method()).toBe('POST');
    started = true;
    return route.fulfill({ json: { image: { status: 'PENDING' } } });
  });
  await page.goto('/library');
  await page
    .getByRole('button', { name: new RegExp(file.name) })
    .first()
    .click();
  await openViewerActions(page);
  await expect(page.getByRole('button', { name: 'Создать превью', exact: true })).toHaveCount(0);
  await page.locator('.preview-menu > summary').click();
  await page
    .locator('.preview-status')
    .getByRole('button', { name: 'Повторить создание превью', exact: true })
    .click();
  await expect(page.getByText('Превью создаётся…')).toBeVisible();
  state.socket!.send(
    '42/gnosisai,' +
      JSON.stringify([
        'transportSocketEvent',
        { uid: crypto.randomUUID(), name: 'FilePreviewChangedEvent', data: { id: file.id } },
      ]),
  );
  await expect(page.getByRole('dialog').locator('.preview-status')).toHaveCount(0, { timeout: 10000 });
});

test('an unavailable preview and original settle on a fallback without repeated requests', async ({
  page,
}) => {
  await mockApi(page);
  let previewRequests = 0;
  let originalRequests = 0;
  await page.route('**/broken-preview.webp', (route) => {
    previewRequests++;
    return route.abort();
  });
  await page.route('**/broken-original.png', (route) => {
    originalRequests++;
    return route.abort();
  });
  await page.route('**/api/file?*', (route) =>
    route.fulfill({
      json: pagination([
        {
          ...file,
          path: '/broken-original.png',
          preview: { image: { status: 'READY', url: '/broken-preview.webp' } },
        },
      ]),
    }),
  );
  await page.goto('/library');
  await expect(page.getByRole('img', { name: /^(Изображение|Видео): Test result$/ })).toBeVisible();
  expect(previewRequests).toBe(1);
  expect(originalRequests).toBe(1);
});

test('mobile video defers file history and sidebar history until opened', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  let fileReads = 0;
  let sidebarReads = 0;
  page.on('request', (request) => {
    if (request.method() !== 'GET') return;
    const url = new URL(request.url());
    if (url.pathname === '/api/file') fileReads++;
    if (url.pathname === '/api/conversation' && JSON.parse(url.searchParams.get('conditions') || '{}').tags)
      sidebarReads++;
  });
  await page.goto('/video');
  await expect(page.getByRole('tab', { name: 'Шаблоны', exact: true })).toBeVisible();
  expect(fileReads).toBe(0);
  expect(sidebarReads).toBe(0);

  await page.getByRole('button', { name: 'Открыть меню', exact: true }).click();
  await expect.poll(() => sidebarReads).toBe(1);
  expect(fileReads).toBe(0);
  await page.getByRole('button', { name: 'Закрыть меню', exact: true }).click();
  await page.getByRole('tab', { name: 'Генерации', exact: true }).click();
  await expect.poll(() => fileReads).toBe(1);
  expect(sidebarReads).toBe(1);
});

test('idle connected pages do not poll and a user-room event refreshes active jobs', async ({ page }) => {
  const state = await mockApi(page);
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'GET' && request.url().includes('/api/'))
      requests.push(new URL(request.url()).pathname);
  });
  await page.goto('/library');
  await expect(page.getByRole('button', { name: 'Активные работы: 0' })).toBeVisible();
  await page.waitForTimeout(500); // initial load and connection reconciliation
  await page.clock.install();
  const before = requests.length;
  await page.clock.runFor(12000);
  expect(requests.length).toBe(before);
  state.conversations.push({ ...savedConversation(), status: 'LOADING' });
  state.socket!.send(
    '42/gnosisai,' +
      JSON.stringify([
        'transportSocketEvent',
        {
          uid: crypto.randomUUID(),
          name: 'ConversationChangedEvent',
          data: { id: 101, item: { status: 'LOADING' } },
        },
      ]),
  );
  await page.clock.runFor(200);
  await expect(page.getByRole('button', { name: 'Активные работы: 1' })).toBeVisible();
});

test('advanced editor: edit action focuses the prompt without sending another generation', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  state.messages.set(101, [{ id: 1, role: 'ASSISTANT', files: [file], createdDate: file.createdDate }]);
  await page.goto('/image?conversation=101&studio=advanced');
  await page.getByRole('button', { name: 'Изменить', exact: true }).click();
  await expect(page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Убрать Test result' })).toBeVisible();
  expect(state.sends).toHaveLength(0);
});

test('history displays ready covers and refreshes pending covers from socket', async ({ page }) => {
  const state = await mockApi(page);
  const conversation = savedConversation();
  conversation.preview = { image: { status: 'PROCESSING' } };
  state.conversations.push(conversation, { ...savedConversation(102), name: 'Old work' });
  await page.goto('/history');
  await expect(page.getByText('Создаётся…', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Беседа: Old work', exact: true })).toBeVisible();
  await expect.poll(() => !!state.socket).toBeTruthy();
  conversation.preview = { image: { status: 'READY', url: '/media/gallery-1.jpg' } };
  state.socket!.send(
    '42/gnosisai,' +
      JSON.stringify([
        'transportSocketEvent',
        {
          name: 'FilePreviewChangedEvent',
          uid: crypto.randomUUID(),
          data: { id: 12 },
        },
      ]),
  );
  await expect(page.getByAltText('Превью: Saved creative work')).toBeVisible();
  await expect(page.locator('.history-cover img').first()).toBeVisible();
});

test('history broken video poster falls back', async ({ page }) => {
  const state = await mockApi(page);
  const conversation = savedConversation();
  conversation.preview = {
    image: { status: 'READY', url: '/missing-history-poster.webp' },
    video: { status: 'READY', url: '/test-video.mp4' },
  };
  state.conversations.push(conversation);
  await page.route('**/missing-history-poster.webp', (route) => route.fulfill({ status: 404 }));
  await page.goto('/history');
  const cover = page.locator('.history-cover');
  await expect(cover.getByRole('img', { name: 'Беседа: ' + conversation.name })).toBeVisible();
});

test('file browser navigates folders, edits metadata, moves to root and confirms deletion', async ({
  page,
}) => {
  await mockApi(page);
  const folder = {
    ...file,
    id: 80,
    uid: 'folder-80',
    name: 'Project folder',
    type: 'DIRECTORY',
    directory: null,
  };
  let items: any[] = [folder, { ...file, directory: folder.uid }];
  const writes: any[] = [];
  await page.route('**/api/file?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get('foldersFirst')).toBe('true');
    expect(JSON.parse(params.get('sort')!)).toEqual({ createdDate: false, id: false });
    const conditions = JSON.parse(params.get('conditions')!);
    const directory = typeof conditions.directory === 'string' ? conditions.directory : null;
    return route.fulfill({ json: pagination(items.filter((f) => (f.directory || null) === directory)) });
  });
  await page.route('**/api/file/12', async (route) => {
    const method = route.request().method();
    if (method === 'PUT') {
      const changes = route.request().postDataJSON();
      writes.push(changes);
      items = items.map((f) => (f.id === 12 ? { ...f, ...changes } : f));
    }
    if (method === 'DELETE') {
      items = items.filter((f) => f.id !== 12);
      await route.fulfill({ status: 204 });
      return;
    }
    await route.fulfill({ json: items.find((f) => f.id === 12) });
  });
  await page.goto('/library');
  await expect(page.getByRole('button', { name: 'Выбрать для удаления' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Project folder Папка(?:\s|$)/ }).click();
  await page.locator('.file-actions > summary').click();
  await openFileMenuGroup(page);
  await page.getByRole('button', { name: 'Название и теги', exact: true }).click();
  await page.getByLabel('Название', { exact: true }).fill('Updated material');
  await page.getByLabel('Теги через запятую').fill('campaign, campaign, ready');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('button', { name: /Updated material/ })).toBeVisible();
  expect(writes[0]).toEqual({ name: 'Updated material', tags: ['campaign', 'ready'] });
  await page.locator('.file-actions > summary').click();
  await openFileMenuGroup(page);
  await page.getByRole('button', { name: 'Переместить', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Переместить', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(writes[1]).toEqual({ directory: null });
  await expect(page.getByRole('button', { name: 'Корень библиотеки', exact: true })).toHaveCount(0);
  const entry = page.locator('.file-entry').filter({ hasText: 'Updated material' });
  await entry.locator('.file-actions > summary').click();
  await entry.getByRole('button', { name: 'Удалить', exact: true }).click();
  expect(items.some((f) => f.id === 12)).toBe(true);
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(entry).toHaveCount(0);
});

test('library picker resolves an alias to the original and rejects a broken alias', async ({ page }) => {
  await mockApi(page);
  const alias = { ...file, id: 90, name: 'Reference alias', type: 'LINK', linkTo: file.id };
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([alias]) }));
  await page.goto('/image');
  await page.getByRole('button', { name: 'Добавить изображение', exact: true }).click();
  await selectLibraryFile(page, 'Reference alias');
  await expect(page.getByRole('button', { name: `Убрать ${file.name}`, exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Убрать ${file.name}`, exact: true }).click();
  await page.route('**/api/file/12', (route) =>
    route.fulfill({ status: 404, json: { message: 'Файл удалён' } }),
  );
  await page.getByRole('button', { name: 'Добавить изображение', exact: true }).click();
  await page.getByRole('button', { name: /Reference alias/ }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Файл удалён');
  await expect(page.getByRole('button', { name: `Убрать ${file.name}`, exact: true })).toHaveCount(0);
});

test('file search is server-side across folders and handles an empty result', async ({ page }) => {
  await mockApi(page);
  const queries: any[] = [];
  await page.route('**/api/file?*', (route) => {
    const conditions = JSON.parse(new URL(route.request().url()).searchParams.get('conditions')!);
    queries.push(conditions);
    return route.fulfill({ json: pagination(conditions.name ? [] : [file]) });
  });
  await page.goto('/library');
  await page.getByLabel('Поиск по всем файлам').fill('missing');
  await expect(page.getByText('По вашему запросу ничего не найдено', { exact: true })).toBeVisible();
  expect(queries.at(-1)).toEqual({ name: { condition: 'CONTAINS', type: 'STRING', value: '%missing%' } });
});

test('advanced editor: new conversation carries result folder and tags without changing reference IDs', async ({
  page,
}) => {
  const state = await mockApi(page);
  const folder = { ...file, id: 80, uid: 'results-folder', name: 'Campaign results', type: 'DIRECTORY' };
  await page.route('**/api/file?*', (route) => {
    const conditions = JSON.parse(new URL(route.request().url()).searchParams.get('conditions')!);
    if (conditions.uid) return route.fulfill({ json: pagination([folder]) });
    expect(conditions.type).toBeUndefined();
    return route.fulfill({ json: pagination(conditions.directory === folder.uid ? [file] : [folder]) });
  });
  await page.goto('/image?studio=advanced');
  await page.getByText('Куда сохранять результаты', { exact: true }).click();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole('button', { name: 'Папка результатов', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Папка результатов' });
    const confirm = dialog.getByRole('button', { name: 'Выбрать', exact: true });
    const position = await confirm.boundingBox();
    await dialog.getByRole('button', { name: /^Campaign results Папка(?:\s|$)/ }).click();
    await expect(dialog.getByRole('button', { name: 'Назад в родительскую папку' })).toBeVisible();
    await dialog.locator('.file-entry').filter({ hasText: file.name }).getByRole('button').first().click();
    const preview = page.locator('dialog.file-preview-dialog');
    await expect(preview).toBeVisible();
    await preview.getByRole('button', { name: 'Закрыть', exact: true }).click();
    await expect(preview).toHaveCount(0);
    expect(await confirm.boundingBox()).toEqual(position);
    if (width === 1440) await dialog.getByRole('button', { name: 'Отмена' }).click();
    else await confirm.click();
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByLabel('Теги результатов через запятую').fill('catalog,summer');
  expect(state.creates).toHaveLength(0);
  expect(state.sends).toHaveLength(0);
  await submit(page, 'Draw a product');
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.creates[0].fileOutput).toEqual({ directory: 'results-folder', tags: ['catalog', 'summer'] });
  expect(state.sends[0].references).toEqual([].map((id) => ({ type: 'FILE', id })));
});

test('thumbnail actions float above the card and close with Escape without opening the viewer', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/library');
  const entry = page.locator('.file-entry').first();
  await expect(entry).toBeVisible();
  const initial = await entry.boundingBox();
  await entry.locator('.file-actions > summary').click();
  await openFileMenuGroup(page);
  await expect(entry.getByRole('button', { name: 'Название и теги', exact: true })).toBeVisible();
  expect((await entry.boundingBox())!.height).toBeCloseTo(initial!.height, 1);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(entry.locator('.file-actions')).not.toHaveAttribute('open');
  await entry.locator('.file-actions > summary').click();
  await page.getByRole('textbox', { name: 'Поиск по всем файлам', exact: true }).click();
  await expect(entry.locator('.file-actions')).not.toHaveAttribute('open');
});

test('file viewer centers image and video and keeps actions in an overlay menu at both viewport sizes', async ({
  page,
}) => {
  await mockApi(page);
  let item = { ...file };
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([item]) }));
  await page.route('**/api/file/12', (route) => route.fulfill({ json: item }));
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const type of ['IMAGE', 'VIDEO']) {
      item = { ...file, type, ...(type === 'VIDEO' ? { mime: 'video/mp4', path: '/test-video.mp4' } : {}) };
      await page.goto('/library');
      await page
        .getByRole('button', { name: /Test result/ })
        .first()
        .click();
      const dialog = page.getByRole('dialog');
      const media = dialog.locator(type === 'IMAGE' ? '.media-preview img' : '.media-preview video');
      await expect
        .poll(() =>
          media.evaluate((el) =>
            el instanceof HTMLImageElement
              ? el.complete && el.naturalWidth > 0
              : (el as HTMLVideoElement).readyState >= 1,
          ),
        )
        .toBe(true);
      const box = await dialog.locator('.media-preview').boundingBox();
      const content = await media.boundingBox();
      expect(Math.abs(content!.x + content!.width / 2 - box!.x - box!.width / 2)).toBeLessThan(1);
      expect(Math.abs(content!.y + content!.height / 2 - box!.y - box!.height / 2)).toBeLessThan(1);
      await expect(dialog.getByRole('button', { name: 'Скачать файл', exact: true })).toBeHidden();
      await openViewerActions(page);
      await expect(dialog.getByRole('button', { name: 'Скачать файл', exact: true })).toBeVisible();
      const menu = await dialog.locator('.preview-menu-panel').boundingBox();
      expect(menu!.x).toBeGreaterThanOrEqual(0);
      expect(menu!.x + menu!.width).toBeLessThanOrEqual(width);
      expect((await dialog.locator('.media-preview').boundingBox())!.height).toBeCloseTo(box!.height, 1);
      await page.screenshot({ path: `test-results/viewer-${type}-${width}.png` });
      await page.keyboard.press('Escape');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('.preview-menu')).not.toHaveAttribute('open');
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  }
});

async function mockAudio(page: Page) {
  const state = await mockApi(page);
  const models = audioModels;
  await page.route('**/api/aimodel/OPEN_ROUTER_CONVERSATION', (route) =>
    route.fulfill({
      json: { tools: ['TTS', 'STT'].map((uid) => ({ uid, providers: [`OPEN_ROUTER_${uid}`] })) },
    }),
  );
  await page.route(
    (url) =>
      url.pathname === '/api/aimodels' &&
      ['OPEN_ROUTER_TTS', 'OPEN_ROUTER_STT'].includes(catalogProvider(url) || ''),
    (route) =>
      route.fulfill({
        json: catalogPage(
          models.filter((m) => m.reference.provider === catalogProvider(route.request().url())),
        ),
      }),
  );
  return state;
}

test('audio and script model catalogs keep the page fixed while scrolling', async ({ page }) => {
  await mockAudio(page);
  await page.route(
    (url) =>
      url.pathname === '/api/aimodels' &&
      ['OPEN_ROUTER_CONVERSATION', 'OPEN_ROUTER_TTS'].includes(catalogProvider(url) || ''),
    async (route) => {
      const provider = catalogProvider(route.request().url())!;
      const entries = Array.from({ length: 20 }, (_, i) => ({
        ...agent,
        name: 'Catalog model ' + i,
        reference: { provider, model: 'catalog-model-' + i },
      }));
      await route.fulfill({ json: catalogPage(entries) });
    },
  );
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 720 });
    for (const path of ['/script', '/audio']) {
      await page.goto(path);
      await page.getByRole('button', { name: 'Поиск моделей' }).click();
      const list = page.getByRole('dialog').getByRole('listbox');
      await expect(list).toHaveCSS('overscroll-behavior-y', 'contain');
      const scrolled = await list.evaluate((el) => {
        const top = window.scrollY;
        el.scrollTop = el.scrollHeight;
        return el.scrollTop > 0 && window.scrollY === top;
      });
      expect(scrolled).toBe(true);
      await page.keyboard.press('Escape');
    }
  }
});

test('audio TTS uses catalog settings, validates text, and restores saved preferences', async ({ page }) => {
  const state = await mockAudio(page);
  await page.goto('/audio');
  await expect(page.getByLabel('Голос', { exact: true })).toHaveValue('"catalog-voice"');
  await page.getByLabel('Текст для озвучки', { exact: true }).fill('a'.repeat(101));
  await page.getByRole('button', { name: 'Озвучить текст', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('100');
  expect(state.sends).toHaveLength(0);
  await page.getByLabel('Текст для озвучки', { exact: true }).fill('Точный текст для озвучки.');
  await page.getByLabel('Голос', { exact: true }).selectOption('"second-voice"');
  await page.getByLabel('Формат файла', { exact: true }).selectOption('"flac"');
  await page.getByRole('button', { name: 'Озвучить текст', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.creates[0].options.tools[0]).toMatchObject({
    uid: 'TTS',
    settings: {
      isLockSelection: true,
      model: { provider: 'OPEN_ROUTER_TTS' },
      options: { voice: 'second-voice', format: 'flac' },
    },
  });
  expect(state.creates[0].options.tools[0].settings.options).not.toHaveProperty('model');
  expect(state.sends[0].settings.tools[0].settings.options).not.toHaveProperty('model');
  expect(state.sends[0].text).toContain('Точный текст для озвучки.');
  await expect(page).toHaveURL(/audio\?mode=tts&conversation=101/);
  await page.reload();
  await expect(page.getByLabel('Голос', { exact: true })).toHaveValue('"second-voice"');
  await expect(page.getByLabel('Формат файла', { exact: true })).toHaveValue('"flac"');
  expect(state.forbidden).toEqual([]);
});

test('audio STT takes the exact video from the library and saves transcription in the same conversation', async ({
  page,
}) => {
  const state = await mockAudio(page);
  const video = { ...file, type: 'VIDEO', mime: 'video/mp4', path: '/test-video.mp4' };
  await page.route('**/api/file?**', (route) => route.fulfill({ json: pagination([video]) }));
  await page.route('**/api/file/12', (route) => route.fulfill({ json: video }));
  await page.goto('/library');
  await page.locator('.library-card').filter({ hasText: 'Test result' }).first().click();
  await openViewerActions(page);
  await expect(page.getByRole('button', { name: 'Расшифровать', exact: true })).toHaveCount(0);
  await page.goto('/audio?mode=stt');
  await page.getByRole('button', { name: 'Из библиотеки', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await page.getByLabel('Язык (код, например ru)').fill('ru');
  await page.getByRole('button', { name: 'Расшифровать файл' }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  await expect(page.locator('.reference-list .composer-attachment')).toHaveCount(0);
  expect(state.sends[0].references).toEqual([12].map((id) => ({ type: 'FILE', id })));
  expect(state.sends[0].text).toContain('fileId=12');
  expect(state.sends[0].text).toContain('isFile=true');
  expect(state.sends[0].settings.tools[0]).toMatchObject({
    uid: 'STT',
    settings: { isLockSelection: true, options: { language: 'ru' } },
  });
  await expect(page).toHaveURL(/audio\?mode=stt&conversation=101/);
  await page.getByRole('link', { name: 'Озвучить', exact: true }).click();
  await page.getByLabel('Текст для озвучки', { exact: true }).fill('Проверка второй операции.');
  await page.getByRole('button', { name: 'Озвучить текст', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(2);
  expect(state.creates).toHaveLength(1);
  expect(state.edits.at(-1).options.tools.map((t: any) => t.uid)).toEqual(['STT', 'TTS']);
});

test('audio editor fits mobile and hands text off without automatically spending', async ({ page }) => {
  const state = await mockAudio(page);
  state.conversations.push(savedConversation());
  state.messages.set(101, [
    { id: 5, role: 'ASSISTANT', text: 'Текст из ответа.', createdDate: file.createdDate },
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/agent?conversation=101&studio=advanced');
  await page.getByRole('button', { name: 'Озвучить', exact: true }).click();
  await expect(page.getByLabel('Текст для озвучки', { exact: true })).toHaveValue('Текст из ответа.');
  await expect(page.getByLabel('Голос', { exact: true })).toBeVisible();
  expect(state.sends).toHaveLength(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/audio-mobile.png', fullPage: true });
});

test('audio restores a running job and receives the result over the socket without resending', async ({
  page,
}) => {
  const state = await mockAudio(page);
  const audio = { ...file, type: 'AUDIO', mime: 'audio/wav', path: '/test-audio.wav', name: 'Озвучка.wav' };
  await page.route('**/api/file/' + audio.id, (route) => route.fulfill({ json: audio }));
  await page.route('**/test-audio.wav', (route) =>
    route.fulfill({
      contentType: 'audio/wav',
      body: readFileSync(new URL('../fixtures/audio.wav', import.meta.url)),
    }),
  );
  state.conversations.push({
    ...savedConversation(),
    status: 'LOADING',
    tags: ['genfactory', 'audio', 'tts'],
    options: {
      model: agent.reference.model,
      tools: [
        {
          uid: 'TTS',
          settings: {
            model: { provider: 'TEST_TTS', model: 'test-tts' },
            options: { voice: 'catalog-voice' },
          },
        },
      ],
    },
  });
  await page.goto('/audio?mode=tts&conversation=101');
  await expect(page.getByRole('button', { name: 'Ассистент работает…', exact: true })).toBeDisabled();
  state.conversations[0].status = 'LOADED';
  state.messages.set(101, [
    {
      id: 1,
      role: 'ASSISTANT',
      text: 'Озвучка получена по сокету.',
      files: [audio],
      createdDate: file.createdDate,
    },
  ]);
  await expect.poll(() => state.joinedRooms.includes('conversation101')).toBe(true);
  state.socket!.send(
    '42/gnosisai,' +
      JSON.stringify([
        'transportSocketEvent',
        {
          uid: crypto.randomUUID(),
          name: 'ConversationChangedEvent',
          data: { id: 101, item: { status: 'LOADED' } },
        },
      ]),
  );
  await expect(page.getByText('Озвучка получена по сокету.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Открыть ' + audio.name }).click();
  await expect(page.getByRole('dialog').locator('audio')).toBeVisible();
  expect(state.sends).toHaveLength(0);
});

test('audio keeps an accepted failed request in history without an automatic paid retry', async ({
  page,
}) => {
  const state = await mockAudio(page);
  state.abortAfterAccept = true;
  await page.goto('/audio');
  await page.getByLabel('Текст для озвучки', { exact: true }).fill('Не повторять автоматически.');
  await page.getByRole('button', { name: 'Озвучить текст', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Проверьте историю');
  await page.reload();
  await expect(page.getByRole('article')).toHaveCount(2);
  expect(state.sends).toHaveLength(1);
});

test('audio transcript opens as plain text and transfers the full content without executing a tool', async ({
  page,
}) => {
  const state = await mockAudio(page);
  const transcript = 'Полная расшифровка.\n<script>Только текст</script>\nПоследняя строка.';
  const document = {
    ...file,
    type: 'DOCUMENT',
    mime: 'text/plain',
    name: 'Расшифровка.txt',
    path: '/transcript.txt',
  };
  await page.route('**/api/file/12/text', (route) => route.fulfill({ json: { text: transcript } }));
  await page.route('**/transcript.txt', (route) => route.abort());
  await page.route('**/api/file?**', (route) => route.fulfill({ json: pagination([document]) }));
  await page.route('**/api/file/12', (route) => route.fulfill({ json: document }));
  await page.goto('/library');
  await page.locator('.library-card').filter({ hasText: 'Расшифровка.txt' }).click();
  await expect(page.locator('.file-text-preview')).toHaveText(transcript);
  await expect(page.locator('.file-text-preview script')).toHaveCount(0);
  await openViewerActions(page);
  await openFileMenuGroup(page, 'Использовать в…');
  await page.getByRole('button', { name: 'Озвучить текст', exact: true }).click();
  await expect(page.getByLabel('Текст для озвучки', { exact: true })).toHaveValue(transcript);
  expect(state.sends).toHaveLength(0);
});

test('audio downloads original bytes through the authorized API when storage blocks browser reads', async ({
  page,
}) => {
  await mockAudio(page);
  const bytes = readFileSync(new URL('../fixtures/audio.wav', import.meta.url));
  const audio = {
    ...file,
    type: 'AUDIO',
    mime: 'audio/wav',
    name: 'Озвучка.wav',
    path: 'https://storage.example.test/audio.wav',
  };
  await page.route('https://storage.example.test/**', (route) => route.abort());
  await page.route('**/api/file?**', (route) => route.fulfill({ json: pagination([audio]) }));
  await page.route('**/api/file/12', (route) => route.fulfill({ json: audio }));
  await page.route('**/api/file/12/content', (route) => {
    expect(route.request().headers().authorization).toBe(`Bearer ${authToken()}`);
    return route.fulfill({ contentType: 'audio/wav', body: bytes });
  });
  await page.goto('/library');
  await page.locator('.library-card').filter({ hasText: audio.name }).click();
  await openViewerActions(page);
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Скачать файл', exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe(audio.name);
  expect(readFileSync((await download.path())!)).toEqual(bytes);
});

test('audio and documents have consistent placeholders', async ({ page }) => {
  await mockApi(page);

  const items = [
    { ...file, tags: [] },
    { ...file, id: 13, type: 'AUDIO', mime: 'audio/mpeg', name: 'Озвучка.mp3', tags: ['audio-check'] },
    { ...file, id: 14, type: 'DOCUMENT', mime: 'text/plain', name: 'Расшифровка.txt', tags: [] },
  ];
  await page.route('**/api/file?**', (route) => route.fulfill({ json: pagination(items) }));

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/library');
    await expect(page.locator('.file-placeholder-audio')).toHaveCount(1);
    await expect(page.locator('.file-placeholder-document')).toHaveCount(1);
    const media = await page.locator('.library-media').evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect();
        return { top: box.top, height: box.height };
      }),
    );
    expect(media[0].top).toBeCloseTo(media[1].top, 1);
    expect(media[0].height).toBe(media[1].height);

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('audio accepts recordings larger than the former upload limits and explains server size rejection', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const state = await mockAudio(page);
  let uploads = 0;
  let reject = false;
  await page.route('**/api/file', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    uploads++;
    if (reject)
      return route.fulfill({
        status: 413,
        contentType: 'text/html',
        body: '<h1>413 Request Entity Too Large</h1>',
      });
    return route.fulfill({
      json: {
        ...file,
        name: 'large-recording.wav',
        type: 'AUDIO',
        mime: 'audio/wav',
        size: 32 * 1024 * 1024,
      },
    });
  });
  await page.goto('/audio?mode=stt');
  await page.locator('input[type=file]').setInputFiles({
    name: 'large-recording.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.alloc(32 * 1024 * 1024),
  });
  await expect(page.getByRole('button', { name: 'Расшифровать файл', exact: true })).toBeEnabled({
    timeout: 20_000,
  });
  expect(uploads).toBe(1);
  expect(state.sends).toHaveLength(0);
  reject = true;
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'another.wav', mimeType: 'audio/wav', buffer: Buffer.from('fixture') });
  await expect(page.getByRole('alert')).toContainText('Сервер отклонил загрузку из-за размера файла');
  expect(uploads).toBe(2);
  expect(state.sends).toHaveLength(0);
});

for (const path of ['/audio?mode=stt', '/library', '/image', '/prompt']) {
  test(`upload button shows activity until the server responds: ${path}`, async ({ page }) => {
    await mockAudio(page);
    let finish!: () => void;
    const waiting = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const audio = path.startsWith('/audio');
    await page.route('**/api/file', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await waiting;
      await route.fulfill({ json: { ...file, ...(audio ? { type: 'AUDIO', mime: 'audio/wav' } : {}) } });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    if (path === '/image' || path === '/prompt') {
      await expect(page.getByLabel('Модель', { exact: true })).toBeEnabled();
      await page
        .getByRole('button', {
          name: path === '/prompt' ? 'Добавить изображение или видео' : 'Добавить изображение',
          exact: true,
        })
        .click();
      await expect(page.getByRole('dialog', { name: 'Библиотека' })).toBeVisible();
    }
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles({
        name: audio ? 'test.wav' : 'test.png',
        mimeType: audio ? 'audio/wav' : 'image/png',
        buffer: readFileSync(
          new URL(audio ? '../fixtures/audio.wav' : '../../public/media/gallery-1.jpg', import.meta.url),
        ),
      });
    const button = page.locator('button[aria-busy="true"]');
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
    await expect(button.locator('.upload-button-spinner')).toBeVisible();
    await expect(button).toContainText(/Загрузка|Сохранение|Подготовка/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    finish();
    await expect(page.locator('button[aria-busy="true"]')).toHaveCount(0);
  });
}

for (const invalid of [
  'missing-state',
  'missing-date',
  'future-date',
  'foreign-redirect',
  'malformed-json',
]) {
  test(`OAuth callback rejects ${invalid} and consumes the attempt`, async ({ page }) => {
    await mockApi(page, false);
    let exchanges = 0;
    await page.route('**/api/login', async (route) => {
      exchanges++;
      await route.fulfill({ json: { token: authTokens('must-not-login') } });
    });
    await page.goto('/');
    await page.evaluate((invalid) => {
      const attempt: Record<string, unknown> = {
        state: 'expected',
        createdAt: Date.now(),
        redirectUri: `${location.origin}/auth/callback`,
      };
      if (invalid === 'missing-state') delete attempt.state;
      if (invalid === 'missing-date') delete attempt.createdAt;
      if (invalid === 'future-date') attempt.createdAt = Date.now() + 60_000;
      if (invalid === 'foreign-redirect') attempt.redirectUri = 'https://other.example/auth/callback';
      sessionStorage.setItem(
        'genfactory.oauth',
        invalid === 'malformed-json' ? '{broken' : JSON.stringify(attempt),
      );
    }, invalid);
    await page.goto('/auth/callback?state=expected&code=must-not-exchange');
    await expect(page.getByRole('heading', { name: 'Не удалось войти' })).toBeVisible();
    expect(exchanges).toBe(0);
    expect(await page.evaluate(() => sessionStorage.getItem('genfactory.oauth'))).toBeNull();
    await expect(page).toHaveURL(/\/auth\/callback$/);
  });
}

test(
  'OAuth email confirmation in a new tab consumes the attempt once',
  { tag: '@smoke' },
  async ({ page, context }) => {
    await mockApi(page, false);
    await page.goto('/account');
    await page.getByRole('button', { name: 'Войти в аккаунт', exact: true }).click();
    await expect(page).toHaveURL(/sso\.example\.test.*openid-connect\/auth/);
    const state = new URL(page.url()).searchParams.get('state');
    const callback = `/auth/callback?state=${state}&code=confirmed`;
    const tab = await context.newPage();
    await mockApi(tab, false);
    let exchanges = 0;
    await tab.route('**/api/login', (route) => {
      exchanges++;
      return route.fulfill({ json: { token: authTokens('confirmed') } });
    });
    await tab.goto(callback);
    await expect(tab).toHaveURL(/\/account$/);
    await tab.goto(callback);
    await expect(tab.getByRole('heading', { name: 'Не удалось войти' })).toBeVisible();
    expect(exchanges).toBe(1);
  },
);

test('OAuth redirect login does not use popup windows', { tag: '@smoke' }, async ({ page }) => {
  await mockApi(page, false);
  await page.goto('/account');
  await page.evaluate(() => {
    window.open = () => {
      throw new Error('Popup prohibited');
    };
  });
  await page.getByRole('button', { name: 'Войти в аккаунт', exact: true }).click();
  await expect(page).toHaveURL(/sso\.example\.test.*openid-connect\/auth/);
  const url = new URL(page.url());
  expect(url.searchParams.get('theme')).toBe('genfactory');
  expect(url.searchParams.get('client_id')).toBe('gnosis');
  expect(url.searchParams.get('state')).toBeTruthy();
  expect(url.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:5173/auth/callback');
});

test(
  'direct login prevents duplicate requests and lets the user retry a failed connection',
  { tag: '@smoke' },
  async ({ page }) => {
    await mockApi(page, false);
    let requests = 0;
    let release: (() => void) | undefined;
    await page.route('/api/config', async (route) => {
      requests++;
      if (requests === 1) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        await route.fulfill({ status: 503, json: { message: 'Unavailable' } });
      } else await route.fallback();
    });
    await page.addInitScript(() =>
      sessionStorage.setItem('genfactory.oauth', JSON.stringify({ state: 'stale' })),
    );
    await page.goto('/account');
    const sidebar = page.getByRole('button', { name: 'Войти, чтобы посмотреть работы', exact: true });
    const account = page.getByRole('main').getByRole('button', { name: 'Войти в аккаунт', exact: true });
    await sidebar.click();
    await expect.poll(() => requests).toBe(1);
    await expect(sidebar).toBeDisabled();
    await expect(account).toBeDisabled();
    expect(requests).toBe(1);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    release!();
    await expect(page.getByRole('alert')).toContainText('Не удалось открыть вход');
    await expect(sidebar).toBeEnabled();
    expect(await page.evaluate(() => sessionStorage.getItem('genfactory.oauth'))).toBeNull();
    await expect(page).toHaveURL(/\/account$/);
    await page.getByRole('button', { name: 'Повторить вход', exact: true }).click();
    await expect(page).toHaveURL(/sso\.example\.test.*openid-connect\/auth/);
    expect(requests).toBe(2);
  },
);

test('OAuth callback cannot exchange the same attempt twice', async ({ page }) => {
  await mockApi(page, false);
  let exchanges = 0;
  await page.route('**/api/login', async (route) => {
    exchanges++;
    await route.fulfill({ json: { token: authTokens('new-session') } });
  });
  await page.goto('/');
  await page.evaluate(() =>
    sessionStorage.setItem(
      'genfactory.oauth',
      JSON.stringify({
        state: 'single-use',
        createdAt: Date.now(),
        redirectUri: `${location.origin}/auth/callback`,
      }),
    ),
  );
  await page.goto('/auth/callback?state=single-use&code=test-code');
  await expect(page).toHaveURL(/\/image(?:\?studio=advanced)?$/);
  await page.goto('/auth/callback?state=single-use&code=test-code');
  await expect(page.getByRole('heading', { name: 'Не удалось войти' })).toBeVisible();
  expect(exchanges).toBe(1);
});

test('home fits the mobile matrix and menu restores keyboard focus', async ({ page }, testInfo) => {
  await mockApi(page);
  await page.goto('/');
  for (const [width, height] of [
    [390, 844],
    [1440, 1000],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(
      page.getByRole('heading', { level: 1, name: 'Главная GenFactory', exact: true }),
    ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
    await page.screenshot({
      path: testInfo.outputPath(`home-prototype-${width}.png`),
      fullPage: true,
      animations: 'disabled',
    });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Открыть меню', exact: true }).click();
  await expect(page.getByRole('complementary', { name: 'Основное меню', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('complementary', { name: 'Основное меню', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Открыть меню', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Открыть меню', exact: true }).click();
  await page.getByRole('complementary').getByRole('link', { name: 'История', exact: true }).click();
  await expect(page).toHaveURL(/\/artifacts$/);
  await expect(page.getByRole('complementary', { name: 'Основное меню', exact: true })).toHaveCount(0);
});

test('account falls back to Gnosis initialization once when session is unavailable', async ({ page }) => {
  await mockApi(page);
  let fallbackReads = 0;
  await page.route('**/genfactory/api/session', (route) =>
    route.fulfill({ status: 503, json: { message: 'Unavailable' } }),
  );
  await page.route('**/api/init', (route) => {
    fallbackReads++;
    return route.fulfill({ json: { user: { id: 7 }, balances: { RUB: '1250' } } });
  });
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Мой аккаунт' })).toContainText('12,50 GF');
  expect(fallbackReads).toBe(1);
  await expect(page.getByRole('button', { name: 'Войти, чтобы посмотреть работы' })).toHaveCount(0);
});

test('content studio prototype controls, templates and guest favorites work without generating', async ({
  page,
}) => {
  const state = await mockApi(page, false);
  await page.goto('/chat');
  await expect(page.getByRole('button', { name: 'Изображение', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Видео', exact: true }).click();
  await page.getByRole('button', { name: 'Развернуть панель' }).click();
  const first = page.locator('.cw-card').first();
  const favorite = first.getByRole('button', { name: /^В избранное:/ });
  await favorite.click();
  await expect(favorite).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Избранные шаблоны', exact: true }).click();
  await expect(page.locator('.cw-card')).toHaveCount(1);
  expect(state.creates).toHaveLength(0);
  expect(state.sends).toHaveLength(0);
});
test(
  'content studio sends image in a persistent conversation and restores its result',
  { tag: '@smoke' },
  async ({ page }) => {
    const state = await mockApi(page);
    await page.goto('/chat');
    await page.getByRole('button', { name: 'Изображение', exact: true }).click();
    await page.getByRole('button', { name: 'Развернуть панель', exact: true }).click();
    await page.getByRole('tab', { name: 'Настройки', exact: true }).click();

    await page.getByRole('button', { name: 'Настройки', exact: true }).click();
    await page.getByRole('radio', { name: '1:1', exact: true }).locator('..').click();
    await page.locator('#cw-draft').fill('Чашка на белом фоне');
    await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
    await expect.poll(() => state.sends.length).toBe(1);
    expect(state.creates[0].options.tools).toHaveLength(1);
    expect(state.sends[0].settings.tools[0].uid).toBe('IMAGE');
    await expect(page).toHaveURL(/chat\?conversation=101/);
    await expect(page.locator('.cw-thread')).toContainText('Чашка на белом фоне');
    await page.reload();
    await expect(page.locator('.cw-thread')).toContainText('Чашка на белом фоне');
    expect(state.sends).toHaveLength(1);
    await expect.poll(() => state.joinedRooms.some((room) => room.includes('101'))).toBe(true);
    await page.screenshot({ path: '/tmp/content-studio-connected.png' });
  },
);

async function openStudioVideoSettings(page: Page) {
  const state = await mockApi(page);
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Видео', exact: true }).click();
  await page.getByRole('button', { name: 'Развернуть панель', exact: true }).click();
  await page.getByRole('tab', { name: 'Настройки', exact: true }).click();
  return state;
}

test('content studio blocks an end frame without a start frame before uploading', async ({ page }) => {
  const state = await openStudioVideoSettings(page);
  await page.getByRole('button', { name: 'Конечный кадр Не задан', exact: true }).click();
  await page.getByRole('button', { name: 'Выбрать конечный кадр', exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Загрузить', exact: true }).click();
  await (await chooser).setFiles({ name: 'cup.png', mimeType: 'image/png', buffer: Buffer.from('fake') });
  await page.locator('#cw-draft').fill('Оживи чашку');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('добавьте начальный');
  expect(state.uploads).toBe(0);
  expect(state.sends).toHaveLength(0);
});

test('content studio uploads a reference and sends video with its file id', async ({ page }) => {
  const state = await openStudioVideoSettings(page);

  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'cup.png', mimeType: 'image/png', buffer: Buffer.from('fake') });
  await page.locator('#cw-draft').fill('Поверни чашку');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.uploads).toBe(1);
  expect(state.sends[0].references).toEqual([{ type: 'FILE', id: 12 }]);
  expect(state.sends[0].settings.tools[0]).toMatchObject({
    uid: 'VIDEO',
    settings: { options: { aspectRatio: '9:16' } },
  });
  await expect(page.locator('.cw-thread video')).toBeVisible();
});

test('studio prepends older messages at the top and keeps the reading position', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  const requests: number[] = [];
  await page.route('**/api/conversation/101/message?*', (route) => {
    const index = Number(new URL(route.request().url()).searchParams.get('pageIndex'));
    requests.push(index);
    const items = Array.from({ length: 20 }, (_, i) => {
      const id = 40 - index * 20 - i;
      return { id, role: 'USER', text: `Сообщение ${id}`, createdDate: file.createdDate };
    });
    return route.fulfill({ json: { ...pagination(items, 20), total: 40, pages: 2 } });
  });
  await page.goto('/chat?conversation=101');
  const thread = page.locator('.cw-thread');
  await expect(thread.getByText('Сообщение 40', { exact: true })).toBeInViewport();
  expect(requests).not.toContain(1);
  const anchor = thread.getByText('Сообщение 21', { exact: true });
  const before = await anchor.evaluate((node) => {
    node.closest('.cw-thread')!.scrollTop = 0;
    return node.getBoundingClientRect().top;
  });
  await expect(thread.getByText('Сообщение 1', { exact: true })).toHaveCount(1);
  await expect.poll(async () => Math.abs((await anchor.boundingBox())!.y - before)).toBeLessThanOrEqual(2);
  await expect(thread.locator('.as-ask')).toHaveCount(40);
  expect(requests.filter((index) => index === 1)).toHaveLength(1);
  await expect(thread.getByRole('navigation', { name: 'Страницы сообщений' })).toHaveCount(0);
});

test('studio only announces the other conversation and keeps both completions in Works', async ({ page }) => {
  const state = await mockApi(page);
  const jobs = [101, 102].map((id) => ({
    ...savedConversation(id),
    status: 'LOADING' as IConversation['status'],
  }));
  state.conversations.push(...jobs);
  await page.goto('/chat?conversation=101');
  await expect(page.getByRole('button', { name: 'Активные работы: 2', exact: true })).toBeVisible();
  await expect.poll(() => state.joinedRooms.includes('conversation101')).toBe(true);
  for (const job of jobs) {
    job.status = 'LOADED';
    state.socket!.send(
      '42/gnosisai,' +
        JSON.stringify([
          'transportSocketEvent',
          {
            uid: crypto.randomUUID(),
            name: 'ConversationChangedEvent',
            data: { id: job.id, item: { status: 'LOADED' } },
          },
        ]),
    );
  }
  const popup = page.locator('.app-toast');
  await expect(popup).toHaveText(/Диалог №102/, { timeout: 15000 });
  await page.locator('a[href="/library"]:visible').first().click();
  await expect(popup.filter({ hasText: 'Диалог №101' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Активные работы: 0', exact: true }).first().click();
  await expect(page.getByRole('dialog').locator('.completed-job')).toHaveCount(2);
});

test('content studio restores a running job and receives socket completion without resending', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push({ ...savedConversation(), status: 'LOADING' });
  await page.goto('/chat?conversation=101');
  await expect(page.getByRole('button', { name: 'Отправить запрос', exact: true })).toBeDisabled();
  await expect.poll(() => state.joinedRooms.includes('conversation101')).toBe(true);
  state.conversations[0].status = 'LOADED';
  state.messages.set(101, [
    {
      id: 1,
      role: 'ASSISTANT',
      text: 'Результат пришёл по сокету.',
      files: [file],
      createdDate: file.createdDate,
    },
  ]);
  state.socket!.send(
    '42/gnosisai,' +
      JSON.stringify([
        'transportSocketEvent',
        {
          uid: crypto.randomUUID(),
          name: 'ConversationChangedEvent',
          data: { id: 101, item: { status: 'LOADED' } },
        },
      ]),
  );
  await expect(page.getByText('Результат пришёл по сокету.', { exact: true })).toBeVisible();
  expect(state.sends).toHaveLength(0);
});

for (const width of [390, 1440]) {
  test(
    `Studio reconciles a lost response with server history at ${width}px`,
    { tag: '@smoke' },
    async ({ page }) => {
      const state = await mockApi(page);
      state.abortAfterAccept = true;
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/chat');
      await page.locator('#cw-draft').fill('Подготовь сценарий');
      await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
      await expect(page.locator('.cw-thread')).toContainText('Подготовь сценарий');
      await expect(page.locator('#cw-draft')).toHaveValue('');
      await expect(page.locator('.content-feedback[role="alert"]')).toHaveCount(0);
      expect(state.sends).toHaveLength(1);
    },
  );
}

for (const path of ['/chat', '/chat?conversation=101']) {
  test(`studio shows one outgoing bubble before and after confirmation on ${path}`, async ({ page }) => {
    test.slow();
    const state = await mockApi(page);
    const text = 'Покажи сообщение сразу';
    const existing = path.includes('?');
    let loadHistory!: () => void;
    const historyGate = new Promise<void>((resolve) => {
      loadHistory = resolve;
    });
    if (existing) {
      state.conversations.push(savedConversation());
      state.messages.set(101, [{ id: 1, role: 'USER', text, createdDate: file.createdDate }]);
      await page.route('**/api/conversation/101/message?*', async (route) => {
        await historyGate;
        await route.fallback();
      });
    }
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/conversation/*/message', async (route) => {
      if (route.request().method() === 'POST') await gate;
      await route.fallback();
    });
    await page.goto(path);
    const bubble = page.locator('.cw-thread .as-ask').filter({ hasText: text });
    await page.getByRole('button', { name: 'Видео', exact: true }).click();
    const draft = page.locator('#cw-draft');
    await draft.fill(text);
    await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
    try {
      await expect(bubble).toBeVisible();
      await expect(page.locator('.cw-thread')).toContainText('Отправляется…');
      loadHistory();
      await expect(bubble).toHaveCount(existing ? 2 : 1);
      await expect(page.locator('.cw-thread')).toContainText('Отправляется…');
      await expect(draft).toHaveValue('');
      await draft.fill('Черновик второго запроса');
      await expect(page.getByRole('button', { name: /^Модель:/ })).toBeEnabled();
      await page.locator('.image-aspect-trigger').click();
      await expect(page.getByRole('dialog', { name: 'Настройки', exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: 'Отправить запрос', exact: true })).toBeDisabled();
      expect(state.sends).toHaveLength(0);
    } finally {
      loadHistory();
      release();
    }
    await expect(page.locator('.cw-thread .as-bot').last()).toContainText('Готово', { timeout: 30000 });
    await expect(bubble).toHaveCount(existing ? 2 : 1);
    await expect(page.locator('.cw-thread')).not.toContainText('Отправляется…');
    await expect(draft).toHaveValue('Черновик второго запроса');
    expect(state.sends).toHaveLength(1);
  });
}

test('Studio keeps the draft if the server has not confirmed acceptance', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  let attempts = 0;
  await page.route('**/api/conversation/*/message', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    attempts++;
    await route.abort('failed');
  });
  await page.goto('/chat?conversation=101');
  await page.locator('#cw-draft').fill('Подготовь сценарий');
  const button = page.getByRole('button', { name: 'Отправить запрос', exact: true });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page.getByRole('alert')).toContainText('Проверьте историю перед повторной отправкой.');
  await expect(page.locator('#cw-draft')).toHaveValue('Подготовь сценарий');
  expect(attempts).toBe(1);
  expect(state.sends).toHaveLength(0);
});

test('content studio controls keep chevrons clear of labels and match conversation structure', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  state.messages.set(101, [
    { id: 1, role: 'USER', text: 'Красная чашка на столе', createdDate: file.createdDate },
    {
      id: 2,
      role: 'ASSISTANT',
      text: 'Изображение готово. [Смотреть видео](https://example.test/result.mp4)',
      files: [file],
      createdDate: file.createdDate,
    },
  ]);
  await page.goto('/chat?conversation=101');
  await expect(page.locator('.as-turn')).toHaveCount(1);
  await expect(page.locator('.as-face')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Смотреть видео', exact: true })).toHaveAttribute(
    'href',
    'https://example.test/result.mp4',
  );
  await expect(page.getByRole('button', { name: 'Повторить запрос', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Повторить запрос', exact: true }).click();
  await expect(page.locator('#cw-draft')).toHaveValue('Красная чашка на столе');
  await expect(page.locator('#cw-draft')).toBeFocused();
  expect(state.sends).toHaveLength(0);
  await page.getByRole('button', { name: 'Видео', exact: true }).click();

  await page.locator('.cw-model').click();
  await expect(page.locator('.cw-model')).toHaveAttribute('aria-expanded', 'true');
  const box = await page.locator('.cw-model-menu').boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(1440);
  await page.screenshot({ path: '/tmp/content-controls-checked.png' });
});

test('content studio gallery creates explicit first and last image frames and sends their ids', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.route(/\.mp4(\?|$)/, (route) =>
    route.fulfill({
      contentType: 'video/mp4',
      path: new URL('../fixtures/preview.mp4', import.meta.url).pathname,
    }),
  );
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Видео', exact: true }).click();
  await page.getByRole('button', { name: 'Развернуть панель' }).click();
  for (const label of ['Начальный', 'Конечный']) {
    await page.getByRole('tab', { name: /^Настройки/ }).click();
    await page.getByRole('button', { name: `${label} кадр Не задан`, exact: true }).click();
    await page.getByRole('button', { name: `Выбрать ${label.toLowerCase()} кадр`, exact: true }).click();
    await page.getByRole('button', { name: 'Выбрать шаблон', exact: true }).click();
    await page.locator('.cw-template-open').first().click();
    await expect(page.locator('.composer-attachment').filter({ hasText: `${label} кадр` })).toBeVisible({
      timeout: 20000,
    });
  }
  expect(state.uploads).toBe(0);
  await page.getByRole('tab', { name: /^Настройки/ }).click();

  await page.locator('#cw-draft').fill('Плавно перейди от первого кадра к последнему');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.uploads).toBe(2);
  expect(state.sends[0].references).toEqual([12, 13].map((id) => ({ type: 'FILE', id })));
  expect(state.sends[0].settings.tools[0].uid).toBe('VIDEO');
  expect(state.sends[0].settings.tools[0].settings.isLockSelection).toBe(true);
});

test('content studio template is a recipe and selected format stays in structured settings', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Изображение', exact: true }).click();
  await page.getByRole('button', { name: 'Развернуть панель' }).click();
  const template = page.getByRole('button', {
    name: 'Открыть шаблон: Главное фото на белом фоне (маркетплейс)',
    exact: true,
  });
  await template.click();
  await page.getByLabel('Название вашего продукта', { exact: true }).fill('Красная чашка');
  await page.getByRole('button', { name: 'Добавить фото 1', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.getByRole('radio', { name: '2:3', exact: true }).locator('..').click();
  await expect(page.locator('#cw-draft')).toHaveValue(/Красная чашка/);
  expect(state.sends).toHaveLength(0);
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].text).toContain('Professional e-commerce main product photo');
  expect(state.sends[0].text).not.toContain('{PRODUCT}');
  expect(state.sends[0].settings.tools[0].settings.options.aspectRatio).toBe('2:3');
  expect(state.sends[0].text).not.toContain('Параметры текущего запуска');
  expect(state.sends[0].settings.tools[0].settings.isLockSelection).toBe(true);
  expect(state.sends[0].references).toEqual([12].map((id) => ({ type: 'FILE', id })));
  expect(state.uploads).toBe(0);
});

test('content studio forwards creative controls through request instructions', async ({ page }) => {
  const state = await openStudioVideoSettings(page);
  const settings = [
    ['Камера', 'Сверху'],
    ['Движение', 'Наезд'],
  ];
  for (const [label, value] of settings) {
    await page.getByRole('button', { name: new RegExp(`^${label} `) }).click();
    await page.getByRole('button', { name: value, exact: true }).click();
  }
  await page.locator('#cw-draft').fill('Сценарий рекламы чашки');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  for (const [label, value] of settings)
    expect(state.sends[0].settings.instructions).toContain(`${label}: ${value}`);
  expect(state.sends[0].text).toBe('Сценарий рекламы чашки');
  await expect(page.locator('.as-ask').first()).toHaveText('Сценарий рекламы чашки');
  await page.reload();
  await expect(page.locator('.as-ask').first()).toHaveText('Сценарий рекламы чашки');
  expect(state.sends[0].settings.tools[0]).toMatchObject({ uid: 'VIDEO' });
});

test('content studio restores video technical options on reload', async ({ page }) => {
  const state = await openStudioVideoSettings(page);

  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  await page.getByRole('button', { name: 'Уменьшить длительность' }).click();
  await page.keyboard.press('Escape');
  await page.locator('#cw-draft').fill('Простой ролик');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  const options = state.sends[0].settings.tools[0].settings.options;
  await page.reload();
  await page.locator('#cw-draft').fill('Повтори с теми же параметрами');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(2);
  expect(state.sends[1].settings.tools[0].settings.options).toEqual(options);
});

test('content studio rejects unsupported attachments before upload', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto('/chat');
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'document.pdf', mimeType: 'application/pdf', buffer: Buffer.from('fake') });
  await expect(page.getByRole('alert')).toContainText('JPEG, PNG, WebP');
  expect(state.uploads).toBe(0);
  expect(state.sends).toHaveLength(0);
});

test(
  'mobile Studio video settings keep the tile groups apart',
  { tag: '@mobile-layout' },
  async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockApi(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/chat');
    await page.getByRole('button', { name: 'Видео', exact: true }).click();
    await page.getByRole('button', { name: 'Настройки', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Настройки', exact: true });
    const duration = sheet.getByRole('group', { name: 'Длительность', exact: true });
    const scenes = sheet.getByRole('group', { name: 'Структура ролика', exact: true });
    await expect(scenes).toBeVisible();

    const durationBox = (await duration.boundingBox())!;
    const scenesBox = (await scenes.boundingBox())!;
    expect(scenesBox.y - durationBox.y - durationBox.height).toBeGreaterThanOrEqual(8);
    for (const box of [durationBox, scenesBox]) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
    }
    await duration.getByRole('button', { name: 'Увеличить длительность' }).click();
    const sequence = scenes.getByRole('radio', { name: 'Набор сцен', exact: true });
    await sequence.locator('..').click();
    await expect(sequence).toBeChecked();
  },
);

test('desktop Studio sends sound, duration, scene structure and aspect ratio independently', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Видео', exact: true }).click();
  await page.locator('.image-aspect-trigger').click();
  const options = page.getByRole('dialog', { name: 'Настройки', exact: true });
  await options.getByRole('radio', { name: 'Набор сцен', exact: true }).locator('..').click();
  const sound = options.getByRole('radio', { name: 'Со звуком', exact: true });
  if (await sound.isVisible()) await sound.locator('..').click();
  await options.getByRole('button', { name: 'Увеличить длительность' }).click();
  await page.getByRole('radio', { name: '16:9', exact: true }).locator('..').click();
  await page.locator('#cw-draft').fill('Ролик с несколькими сценами');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].settings.instructions).toContain('Структура: Набор сцен');
  expect(state.sends[0].settings.instructions).toContain('Общая длительность всех сцен вместе');
  expect(state.sends[0].settings.instructions).not.toContain('Адаптируй сюжет в один непрерывный план');
  expect(state.sends[0].settings.tools[0].settings.options).toMatchObject({
    generateAudio: true,
    duration: 10,
    resolution: '480p',
    aspectRatio: '16:9',
  });
});

test('content studio adapts a multi-shot template to the selected continuous take', async ({ page }) => {
  const state = await mockApi(page);
  const conversation = savedConversation();
  conversation.options.tools = [{ uid: 'VIDEO' }];
  state.conversations.push(conversation);
  await page.goto('/chat?conversation=101');
  await page.getByRole('button', { name: 'Развернуть панель' }).click();
  const card = page
    .locator('.cw-card')
    .filter({ has: page.locator('.studio-template-caption', { hasText: 'Macro: detail and texture' }) });
  await card.locator('.cw-template-open').click();
  await page.locator('.image-aspect-trigger').click();
  await page.getByRole('radio', { name: 'Один кадр', exact: true }).locator('..').click();
  await page.keyboard.press('Escape');
  const fields = page.getByRole('group', { name: 'Параметры шаблона' });
  await fields.getByLabel('Название вашего продукта').fill('Синяя чашка');
  await fields.getByLabel('KEY_DETAILS').fill('Матовая глазурь');
  await page.getByRole('button', { name: 'Добавить фото 1' }).click();
  await selectLibraryFile(page, 'Test result');
  await expect(page.locator('#cw-draft')).toHaveValue(/Shot 2/);
  expect(state.sends).toHaveLength(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Убрать Test result' })).toBeVisible();
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].settings.instructions).toContain('Структура: Один кадр');
  expect(state.sends[0].settings.instructions).toContain(
    'она важнее структуры шаблона, готового сценария и предыдущих сообщений',
  );
  expect(state.sends[0].settings.instructions).toContain('один непрерывный план без склеек');
  expect(state.sends[0].settings.instructions).toContain(
    'не переноси это разбиение в сценарий и промпт инструмента VIDEO',
  );
  expect(state.sends[0].references).toEqual([12].map((id) => ({ type: 'FILE', id })));
  expect(state.sends[0].settings.tools[0]).toMatchObject({
    uid: 'VIDEO',
    settings: { isLockSelection: true },
  });
});

test('content studio keeps unavailable draft references and blocks generation until removed', async ({
  page,
}) => {
  const state = await mockApi(page);
  const conversation = savedConversation();
  conversation.options.tools = [{ uid: 'VIDEO' }];
  state.conversations.push(conversation);
  await page.goto('/chat?conversation=101');
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await page.locator('#cw-draft').fill('Поверни чашку');
  await page.route('**/api/file/12', (route) =>
    route.fulfill({ status: 404, json: { message: 'Not found' } }),
  );
  await page.reload();
  await expect(page.locator('.cw-files')).toContainText('Test result · Недоступен');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Референс недоступен');
  expect(state.sends).toHaveLength(0);
  expect(state.creates).toHaveLength(0);
  await page.getByRole('button', { name: 'Убрать Test result', exact: true }).click();
  await page.reload();
  await expect(page.locator('.cw-files')).toHaveCount(0);
});

test('content studio does not leak a delayed draft reference into another conversation', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation(101), savedConversation(102));
  await page.goto('/chat?conversation=101');
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('genfactory.draft.v1.7.content-studio.101')))
    .toContain('Test result');
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/file/12', async (route) => {
    await gate;
    await route.fulfill({ json: file });
  });
  const requested = page.waitForRequest('**/api/file/12');
  await page.reload();
  await requested;
  await page.evaluate(() => {
    history.pushState(null, '', '/chat?conversation=102');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('button', { name: 'Добавить файл', exact: true })).toBeEnabled();
  release();
  await expect(page.locator('.cw-files')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.cw-files')).toHaveCount(0);
  expect(state.sends).toHaveLength(0);
});

test('content studio downloads the original without leaving the conversation', async ({ page, context }) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  const original = { ...file, name: 'result.png' };
  state.messages.set(101, [
    { id: 2, role: 'ASSISTANT', text: 'Готово', createdDate: file.createdDate, files: [original] },
  ]);
  const bytes = Buffer.from('original file bytes');
  await page.route(`**/api/file/${file.id}/content`, (route) =>
    route.fulfill({ contentType: 'image/png', body: bytes }),
  );
  await page.goto('/chat?conversation=101');
  const saving = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Скачать', exact: true }).click();
  const result = await saving;
  expect(result.suggestedFilename()).toBe(original.name);
  expect(readFileSync((await result.path())!)).toEqual(bytes);
  await expect(page).toHaveURL(/chat\?conversation=101$/);
  expect(context.pages()).toHaveLength(1);
});

test('content studio sends the visible structure after restoring video parameters and reloading', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  const generation = {
    model: { provider: 'OPEN_ROUTER_VIDEO', model: 'x-ai/grok-imagine-video-1.5-lite' },
    prompt: 'Shot 1: blue cup. Shot 2: close-up of its handle.',
    options: { duration: 8, resolution: '720p', aspectRatio: '9:16', generateAudio: false },
  };
  state.messages.set(101, [
    {
      id: 2,
      role: 'ASSISTANT',
      text: 'Готово',
      createdDate: file.createdDate,
      files: [
        {
          ...file,
          id: 13,
          type: 'VIDEO',
          mime: 'video/mp4',
          path: '/test-video.mp4',
          origin: { kind: 'GENERATION', sourceFileIds: [], generation },
        },
      ],
    },
  ]);
  await page.goto('/chat?conversation=101');
  await page.getByRole('button', { name: 'Использовать параметры', exact: true }).click();
  await expect(page.locator('#cw-draft')).toHaveValue(generation.prompt);
  await page.reload();
  await expect(page.locator('#cw-draft')).toHaveValue(generation.prompt);
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].settings.instructions).toContain('Структура: Один кадр');
  expect(state.sends[0].settings.instructions).toContain('один непрерывный план без склеек');
  expect(state.sends[0].settings.tools[0].settings.options).toEqual(generation.options);
});

test('content studio restores creative settings without leaking into another project', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation(101), savedConversation(102));
  await page.goto('/chat?conversation=101');
  await page.getByRole('button', { name: 'Развернуть панель' }).click();
  await page.getByRole('tab', { name: 'Настройки', exact: true }).click();
  await page.getByRole('button', { name: 'Обстановка Не задано', exact: true }).click();
  await page.getByRole('button', { name: 'Дома', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('genfactory.draft.v1.7.content-studio.101')))
    .toContain('Дома');
  await page.reload();
  await page.getByRole('tab', { name: 'Настройки, есть изменения', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Обстановка Дома', exact: true })).toBeVisible();
  await page.evaluate(() => {
    history.pushState(null, '', '/chat?conversation=102');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('button', { name: 'Обстановка Не задано', exact: true })).toBeVisible();
  expect(state.sends).toHaveLength(0);
});

for (const path of ['/chat', '/image', '/video']) {
  test(`model picker aligns with the full composer on ${path}`, async ({ page }) => {
    await mockApi(page);
    await page.goto(path);
    const form = page.locator(path === '/chat' ? '#cw-compose' : '.img-dock');
    const trigger = form.getByRole('button', { name: /^Модель($|:)/ }).first();
    await trigger.click();
    const menu = form.locator('.media-model-popup');
    for (const width of [1440, 768, 390, 360]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(menu.getByRole('option').first()).toBeVisible();
      await expect
        .poll(async () => {
          const [box, popup] = await Promise.all([form.boundingBox(), menu.boundingBox()]);
          return (
            box &&
            popup &&
            Math.max(Math.abs(box.x - popup.x), Math.abs(box.x + box.width - popup.x - popup.width))
          );
        })
        .toBeLessThan(1);
      const label = await trigger.locator('.gf-model-trigger-name').boundingBox();
      const settings = await form.locator('.model-settings-control > .image-aspect-trigger').boundingBox();
      if (settings && label) {
        expect(Math.abs(label.y + label.height / 2 - settings.y - settings.height / 2)).toBeLessThan(1);
      }
      const insets = await menu.locator('.gf-model-results').evaluate((list) => {
        const row = list.querySelector('.gf-model-row')!.getBoundingClientRect();
        const panel = list.closest('.media-model-popup')!.getBoundingClientRect();
        return [row.left - panel.left - 1, list.clientWidth + list.getBoundingClientRect().left - row.right];
      });
      expect(insets[0]).toBeGreaterThan(0);
      expect(Math.abs(insets[0] - insets[1])).toBeLessThan(1);
      const copy = menu.locator('.gf-model-copy').first();
      await expect(copy).toHaveCSS('display', 'grid');
      await expect(copy.locator('.gf-model-name')).toHaveCSS('white-space', 'nowrap');
      expect(await menu.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await menu.getByRole('option').first().click();
    await expect(menu).toHaveCount(0);
  });
}

test('keyboard focus uses one accent outline in the model picker', async ({ page }) => {
  await mockApi(page);
  await page.goto('/chat');
  const trigger = page.locator('#cw-compose .cw-model');
  await expect(trigger).toHaveAccessibleName(/Модель: Riverflow/);
  await trigger.press('ArrowDown');
  const option = page.getByRole('option').first();
  await expect(option).toBeFocused();
  for (const element of [option, trigger]) {
    await expect(element).toBeFocused();
    await expect(element).toHaveCSS('outline-style', 'solid');
    await expect(element).toHaveCSS('outline-width', '1px');
    await expect(element).toHaveCSS('box-shadow', 'none');
    if (element === option) await page.keyboard.press('Escape');
  }
});

test('content studio model search and favorites preserve actual selection across reload', async ({
  page,
}) => {
  const state = await mockApi(page);
  const selected = catalog.find((item) => item.reference.model === 'qwen/qwen-image-2.1-pro')!;
  const title = modelTitle(selected);
  const provider = selected.reference.provider;
  const models = catalog.filter((model) => model.reference.provider === provider);
  for (const slug of ['fixture/additional-a', 'fixture/additional-b']) {
    models.push({ ...selected, name: slug, reference: { provider, model: slug } });
  }
  await page.route(
    (url) => url.pathname === '/api/aimodels' && catalogProvider(url) === provider,
    (route) => route.fulfill({ json: catalogPage(models) }),
  );
  state.conversations.push(savedConversation());
  await page.goto('/chat?conversation=101');
  await page.getByRole('button', { name: 'Изображение', exact: true }).click();
  await page.locator('.cw-model').click();
  await expect(page.locator('.cw-model')).toBeFocused();
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 360, height: 720 });
  const results = page.locator('.media-model-popup .gf-model-results');
  const search = page.getByRole('searchbox', { name: 'Поиск моделей' });
  await expect(search).toBeVisible();
  const beforeScroll = await search.boundingBox();
  expect(
    await results.evaluate((list) => {
      list.scrollTop = list.scrollHeight;
      return list.scrollTop;
    }),
  ).toBeGreaterThan(0);
  const afterScroll = await search.boundingBox();
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(afterScroll![key] - beforeScroll![key])).toBeLessThan(1);
  }
  await page.setViewportSize(viewport);
  await page.getByRole('searchbox', { name: 'Поиск моделей' }).fill(selected.reference.model);
  await expect(page.getByRole('option', { name: title, exact: true })).toBeVisible();
  await expect(page.getByRole('option')).toHaveCount(1);
  await page.getByRole('button', { name: `О модели ${title}`, exact: true }).click();
  const info = page.getByRole('dialog', { name: title, exact: true });
  await expect(info).toContainText('Когда брать');
  await expect(info).toContainText('Когда не брать');
  expect(state.sends).toHaveLength(0);
  await info.getByRole('button', { name: 'Назад', exact: true }).click();
  await page.getByRole('button', { name: `В избранные: ${title}`, exact: true }).click();
  await expect(page.locator('.cw-model')).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('searchbox', { name: 'Поиск моделей' }).fill('');
  await expect(page.getByRole('option').first()).toHaveAttribute('aria-label', title);
  await page.getByRole('option', { name: title, exact: true }).click();
  await expect(page.locator('.cw-model')).toContainText(title);
  await page.reload();
  await expect(page.locator('.cw-model')).toContainText(title);
  await page.locator('.cw-model').click();
  await expect(page.getByRole('option', { name: title, exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.getByRole('button', { name: `Убрать из избранных: ${title}`, exact: true }).click();
  await expect(page.getByRole('button', { name: `В избранные: ${title}`, exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.keyboard.press('Escape');
  await expect(page.locator('.cw-model')).toBeFocused();
  await page.locator('.studio-strip').getByRole('button', { name: 'Настройки' }).click();
  await page.locator('#cw-draft').fill('Чашка на белом фоне');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].settings.tools[0].settings.model).toEqual(selected.reference);
});

for (const direct of [false, true])
  test(`content studio restores actual result settings and sources, direct provider: ${direct}`, async ({
    page,
  }) => {
    const state = await mockApi(page);
    state.conversations.push(savedConversation());
    const routerModel = catalog.find((item) => item.reference.model === 'sourceful/riverflow-v2.6-pro')!;
    const historicalModel = direct
      ? catalog.find(
          (item) => item.reference.provider === 'OPEN_AI_IMAGE_GPT' && item.reference.model === 'gpt-image-2',
        )!
      : routerModel;
    if (direct)
      await page.route('**/api/aimodels/details?*', (route) => route.fulfill({ json: historicalModel }));
    const generation = {
      model: historicalModel.reference,
      prompt: 'Исторический промпт чашки',
      options: { size: '1024x1536', background: 'opaque', ...(direct ? { quality: 'high' } : {}) },
    };
    state.messages.set(101, [
      { id: 1, role: 'USER', text: 'Исходный бриф', files: [file], createdDate: file.createdDate },
      {
        id: 2,
        role: 'ASSISTANT',
        text: 'Готово',
        files: [{ ...file, id: 13, origin: { kind: 'GENERATION', sourceFileIds: [12], generation } }],
        createdDate: file.createdDate,
      },
    ]);
    await page.goto('/chat?conversation=101');
    await expect(page.getByText('1024x1536', { exact: true })).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Использовать параметры', exact: true }).click();
    await expect(page.locator('#cw-draft')).toHaveValue(generation.prompt);
    await expect(page.locator('#cw-draft')).toBeFocused();
    await expect(page.locator('.cw-model')).toContainText(modelTitle(historicalModel));
    expect(state.sends).toHaveLength(0);
    await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
    await expect.poll(() => state.sends.length).toBe(1);
    expect(state.sends[0].settings.tools[0].settings).toMatchObject({
      isLockSelection: true,
      model: generation.model,
      options: generation.options,
    });
    expect(state.sends[0].references).toEqual([12].map((id) => ({ type: 'FILE', id })));
    expect(state.uploads).toBe(0);
  });

for (const width of [390, 1440]) {
  test(
    'content studio restores ordered templates from a result without browser history ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 880 });
      const state = await mockApi(page);
      state.conversations.push(savedConversation());
      const model = catalog.find(
        (item) => item.reference.model === 'sourceful/riverflow-v2.6-pro',
      )!.reference;
      const cards = ['Свет', 'Ракурс'].map((title, i) => ({
        title,
        kind: 'image',
        src: file.path,
        id: String(i + 1),
        version: i + 1,
        prompt: 'Описание ' + title,
      }));
      const data = {
        originalPrompt: 'Моя чашка',
        templates: [
          { id: '2', version: 2 },
          { id: '1', version: 1 },
        ],
      };
      const result = {
        ...file,
        id: 13,
        origin: {
          kind: 'GENERATION' as const,
          application: { id: 'genfactory', data },
          generation: { model, prompt: 'Готовый промпт', options: { size: '1024x1536' } },
        },
      };
      state.messages.set(101, [
        { id: 1, role: 'USER', text: 'Текст сообщения', createdDate: file.createdDate },
        { id: 2, role: 'ASSISTANT', text: 'Готово', files: [result], createdDate: file.createdDate },
      ]);
      await page.route('**/api/file/13', (route) => route.fulfill({ json: result }));
      await page.route('**/genfactory/api/template?*', (route) =>
        route.fulfill({ json: pagination(cards.map(({ prompt, ...card }) => card)) }),
      );
      for (const card of cards)
        await page.route('**/genfactory/api/template/' + card.id, (route) => route.fulfill({ json: card }));
      await page.goto('/chat?conversation=101');
      const use = page.getByRole('button', { name: 'Использовать параметры', exact: true });
      const draft = page.locator('#cw-draft');
      await use.click();
      await expect(draft).toHaveValue(data.originalPrompt);
      await expect(page.locator('.composer-attachment-caption')).toHaveText([
        'Шаблон: Ракурс',
        'Шаблон: Свет',
      ]);
      expect(state.sends).toHaveLength(0);
      if (width === 390) {
        await page.getByRole('button', { name: 'Убрать Ракурс' }).click();
        await expect(page.locator('.composer-attachment-caption')).toHaveText(['Шаблон: Свет']);
        data.templates[0].version = 1;
        await use.click();
        await expect(draft).toHaveValue(result.origin.generation.prompt);
        await expect(page.locator('.composer-attachment-caption')).toHaveCount(0);
        await page.route('**/api/file/13', (route) => route.fulfill({ status: 404, json: { code: 404 } }));
        await draft.fill('Сохранить этот черновик');
        await use.click();
        await expect(page.getByRole('alert')).toBeVisible();
        await expect(draft).toHaveValue('Сохранить этот черновик');
        expect(state.sends).toHaveLength(0);
        return;
      }
      await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
      await expect.poll(() => state.sends.length).toBe(1);
      expect(state.sends[0].application).toEqual({ id: 'genfactory', data });
      expect(state.sends[0].settings.instructions).toMatch(/Описание Ракурс[\s\S]+Описание Свет/);
    },
  );
}

test('content studio refuses missing historical references without replacing the draft or generating', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  state.messages.set(101, [
    {
      id: 2,
      role: 'ASSISTANT',
      files: [
        {
          ...file,
          origin: {
            kind: 'GENERATION',
            sourceFileIds: [12],
            generation: {
              model: catalog[0].reference,
              prompt: 'Старый промпт',
              options: { size: '1024x1024', quality: 'low' },
            },
          },
        },
      ],
      createdDate: file.createdDate,
    },
  ]);
  await page.route('**/api/file/12', (route) =>
    route.fulfill({ status: 404, json: { message: 'Исходный файл удалён' } }),
  );
  await page.goto('/chat?conversation=101');
  await page.locator('#cw-draft').fill('Мой текущий черновик');
  await page.getByRole('button', { name: 'Использовать параметры', exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.locator('#cw-draft')).toHaveValue('Мой текущий черновик');
  expect(state.sends).toHaveLength(0);
});

test('content studio preserves custom generation dimensions when restoring the same aspect ratio', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  const model = catalog.find((item) => item.reference.model === 'sourceful/riverflow-v2.6-pro')!;
  const generation = {
    model: model.reference,
    prompt: 'Квадратная чашка',
    options: { size: '1536x1536', background: 'opaque' },
  };
  state.messages.set(101, [
    {
      id: 2,
      role: 'ASSISTANT',
      files: [{ ...file, origin: { kind: 'GENERATION', sourceFileIds: [], generation } }],
      createdDate: file.createdDate,
    },
  ]);
  await page.goto('/chat?conversation=101');
  await page.getByRole('button', { name: 'Использовать параметры', exact: true }).click();
  await expect(page.locator('#cw-draft')).toHaveValue(generation.prompt);
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].settings.tools[0].settings.options.size).toBe('1536x1536');
  expect(state.sends[0].text).not.toContain('[Genfactory:studio-context');
  expect(state.sends[0].references).toEqual([].map((id) => ({ type: 'FILE', id })));
});

test('content studio library reuses saved references without uploading or sending on selection', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Изображение', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Библиотека' });
  await selectLibraryFile(page, 'Test result');
  await expect(picker).not.toBeVisible();
  await expect(page.locator('.cw-files')).toContainText('Test result');
  expect(state.uploads).toBe(0);
  expect(state.sends).toHaveLength(0);

  await page.getByRole('button', { name: 'Развернуть панель', exact: true }).click();
  await page.getByRole('tab', { name: 'Настройки', exact: true }).click();
  await page.locator('#cw-draft').fill('Use this saved image');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].references).toEqual([12].map((id) => ({ type: 'FILE', id })));
  expect(state.uploads).toBe(0);
});

test('content studio library selects and replaces frame slots on mobile', async ({ page }) => {
  const state = await mockApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Видео', exact: true }).click();
  await page.getByRole('button', { name: 'Шаблоны и настройки', exact: true }).click();
  await page.getByRole('tab', { name: 'Настройки', exact: true }).click();
  await page.getByRole('button', { name: /Начальный кадр/ }).click();
  await page.getByRole('button', { name: 'Выбрать начальный кадр', exact: true }).click();
  await page.getByRole('button', { name: 'Из библиотеки', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Библиотека' })).toBeVisible();
  await page.screenshot({ path: '/tmp/content-library-mobile.png' });
  await page
    .getByRole('dialog', { name: 'Библиотека' })
    .getByRole('heading', { name: 'Test result', exact: true })
    .click();
  await expect(page.getByRole('button', { name: /Начальный кадр Test result/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Добавить файл', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: /Начальный кадр Test result/ }).click();
  await page.getByRole('button', { name: 'Выбрать начальный кадр', exact: true }).click();
  await page.getByRole('button', { name: 'Из библиотеки', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Библиотека' })
    .getByRole('heading', { name: 'Test result', exact: true })
    .click();
  await expect(page.locator('.cw-files .composer-attachment')).toHaveCount(1);
  expect(state.uploads).toBe(0);
  expect(state.sends).toHaveLength(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('library shows stored generation details and handles unavailable sources without generating', async ({
  page,
}) => {
  const state = await mockApi(page);
  const generated = {
    ...file,
    origin: {
      kind: 'GENERATION',
      sourceFileIds: [999],
      generation: {
        model: { provider: 'OPEN_ROUTER_VIDEO', model: 'x-ai/grok-imagine-video-1.5-lite' },
        prompt: 'Historical prompt with roses',
        options: { duration: 4, resolution: '480p', aspectRatio: '9:16', generateAudio: true },
      },
    },
  };
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([generated]) }));
  await page.route('**/api/file/12', (route) => route.fulfill({ json: generated }));
  await page.route('**/api/file/999', (route) =>
    route.fulfill({ status: 404, json: { message: 'Unavailable' } }),
  );
  await page.goto('/library');
  await expect(page.locator('.file-generation-summary')).toContainText('4 с · 480p');
  await page.getByRole('button', { name: /Test result/ }).click();
  await openViewerActions(page);
  await openFileMenuGroup(page);
  await page.getByRole('button', { name: 'Параметры генерации', exact: true }).click();
  await expect(page.getByText('Historical prompt with roses', { exact: true })).toBeVisible();
  await expect(page.getByText('Исходник №999 недоступен')).toBeVisible();
  await expect(
    page.locator('.modal-footer').getByRole('button', { name: 'Копировать промпт' }),
  ).toBeVisible();
  const dialog = page.getByRole('dialog', { name: 'Параметры генерации' });
  const details = dialog.locator('.file-generation');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(details).toHaveCSS('border-left-width', '0px');
    await expect(details).toHaveCSS('padding-left', '0px');
    const modelLabel = await details.getByText('Модель', { exact: true }).boundingBox();
    const heading = await dialog.getByRole('heading', { name: 'Параметры генерации' }).boundingBox();
    expect(modelLabel!.x).toBeCloseTo(heading!.x, 0);
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await dialog.screenshot({ path: `/tmp/library-generation-${width}.png` });
  }
  expect(state.sends).toHaveLength(0);
  expect(state.uploads).toBe(0);
});

test('library does not invent generation details for uploaded files', async ({ page }) => {
  await mockApi(page);
  await page.goto('/library');
  await expect(page.getByRole('button', { name: /Test result/ })).toBeVisible();
  await expect(page.locator('.file-generation-summary')).toHaveCount(0);
  await page.getByRole('button', { name: /Test result/ }).click();
  await openViewerActions(page);
  await expect(page.getByRole('button', { name: 'Параметры генерации', exact: true })).toHaveCount(0);
});

test('studio fills an inline image template and attaches a library photo without sending', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Изображение', exact: true }).click();
  await page.getByRole('button', { name: 'Шаблоны', exact: true }).click();
  await page
    .getByRole('button', { name: 'Открыть шаблон: Главное фото на белом фоне (маркетплейс)', exact: true })
    .click();
  const fields = page.getByRole('group', { name: 'Параметры шаблона' });
  await fields.getByLabel('Название вашего продукта', { exact: true }).fill('Красная чашка');
  await expect(page.locator('#cw-draft')).toHaveValue(/Красная чашка/);
  await page.getByRole('button', { name: 'Добавить фото 1', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await expect(page.locator('.composer-attachment')).toContainText('Test result');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(state.sends).toHaveLength(0);
  expect(state.tasks).toHaveLength(0);
  expect(state.uploads).toBe(0);
});

test('optional template respects removal of previous references and sends explicitly from scratch', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  const template = { id: '101', kind: 'image', title: 'Парк', src: file.path, references: { min: 0 } };
  await page.route('**/genfactory/api/template?*', (route) =>
    route.fulfill({ json: pagination([template]) }),
  );
  await page.route('**/genfactory/api/template/101', (route) =>
    route.fulfill({ json: { ...template, prompt: 'Спокойный парк' } }),
  );
  await page.goto('/chat?conversation=101');
  await page.getByRole('button', { name: 'Изображение', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await page.getByRole('button', { name: 'Убрать Test result' }).click();
  await page.getByRole('button', { name: 'Развернуть панель' }).click();
  await page.getByRole('button', { name: 'Открыть шаблон: Парк' }).click();
  await expect(page.locator('#cw-draft')).toHaveValue('Спокойный парк');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('genfactory.draft.v1.7.content-studio.101')))
    .toContain('Спокойный парк');
  await page.reload();
  await expect(page.locator('#cw-draft')).toHaveValue(/Спокойный парк/);
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].references).toEqual([]);
  expect(state.sends[0].settings.instructions).toContain('Создай с нуля');
  expect(state.uploads).toBe(0);
  await expect(page.locator('#cw-draft')).toHaveValue('');
  await page.locator('#cw-draft').fill('Сделай свет мягче на предыдущем результате');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(2);
  expect(state.sends[1].references).toEqual([]);
  expect(state.sends[1].text).toContain('предыдущем результате');
});

test('content studio does not offer clarification or refusal as a script', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  const text = 'Какая нужна длительность?';
  state.messages.set(101, [
    {
      id: 1,
      role: 'USER',
      text: '[Genfactory:script]\nЗапрос пользователя:\nПридумай сценарий',
      createdDate: file.createdDate,
    },
    { id: 2, role: 'ASSISTANT', text, createdDate: file.createdDate },
  ]);
  await page.goto('/chat?conversation=101');
  await expect(page.locator('.cw-thread')).toContainText(text);
  await expect(page.getByRole('button', { name: 'Использовать сценарий' })).toHaveCount(0);
  expect(state.sends).toHaveLength(0);
});

for (const width of [390, 1440]) {
  test(`history filters stay in place while loading and empty at ${width}`, async ({ page }) => {
    const state = await mockApi(page);
    state.conversations.push(savedConversation());
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/conversation?**', async (route) => {
      const conditions = JSON.parse(new URL(route.request().url()).searchParams.get('conditions') || '{}');
      if (conditions.status !== 'LOADING') return route.fallback();
      await pending;
      await route.fulfill({ json: pagination([]) });
    });
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/history');
    await expect(page.locator('.history-card')).toHaveCount(1);
    const toolbar = page.locator('.library-toolbar');
    const before = await toolbar.boundingBox();
    await page.getByRole('button', { name: 'В работе', exact: true }).click();
    await expect(page.getByText('Загружаем беседы')).toBeVisible();
    expect(await toolbar.boundingBox()).toEqual(before);
    release();
    await expect(page.getByRole('heading', { name: 'Нет бесед в работе' })).toBeVisible();
    expect(await toolbar.boundingBox()).toEqual(before);
    await page.getByRole('button', { name: 'Избранное', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Нет избранных бесед' })).toBeVisible();
    expect(await toolbar.boundingBox()).toEqual(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test(
  'history card opens its result from cover title date and free space',
  { tag: '@smoke' },
  async ({ page }) => {
    const state = await mockApi(page);
    state.conversations.push({ ...savedConversation(), previewMode: 'MANUAL', previewFileId: 12 });
    for (const selector of ['.history-cover', 'h2', 'time', '.history-card']) {
      await page.goto('/history');
      const target = page.locator('.history-card').first();
      await expect(target).toBeVisible();
      const box = await (selector === '.history-card' ? target : target.locator(selector)).boundingBox();
      if (!box) throw new Error('Card target is missing');
      await page.mouse.click(
        box.x + box.width / 2,
        box.y + (selector === '.history-card' ? box.height - 5 : box.height / 2),
      );
      await expect(page, selector).toHaveURL(/\/history$/);
      await expect(page.getByRole('dialog')).toBeVisible();
    }
    expect(state.sends).toHaveLength(0);
    expect(state.edits).toHaveLength(0);
  },
);

test('history conversation link supports keyboard without a generated file', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push({ ...savedConversation(), tags: ['genfactory', 'content-studio'] });
  await page.goto('/history');
  await page.getByLabel('Действия работы Saved creative work', { exact: true }).click();
  const link = page.getByRole('link', { name: 'Обсудить работу', exact: true });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/chat\?conversation=101$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(state.sends).toHaveLength(0);
});

test(
  'library batch upload keeps destination, continues after failure and navigates back',
  { tag: '@smoke' },
  async ({ page }) => {
    await mockApi(page);
    const folder = { ...file, id: 80, uid: 'folder-80', name: 'ДТП', type: 'DIRECTORY' };
    await page.route('**/api/file?*', (route) => {
      const conditions = JSON.parse(new URL(route.request().url()).searchParams.get('conditions')!);
      return route.fulfill({ json: pagination(typeof conditions.directory === 'string' ? [] : [folder]) });
    });
    await mockTeams(page, [{ id: 17, name: 'Редакция' }]);
    const requests: string[] = [];
    await page.route('**/api/file', async (route) => {
      requests.push(route.request().postDataBuffer()!.toString());
      await route.fulfill(
        requests.length === 2
          ? { status: 400, json: { message: 'Файл повреждён' } }
          : { json: { ...file, id: 100 + requests.length } },
      );
    });
    await page.goto('/image');
    const navigation = page.getByRole('navigation', { name: 'Основное меню' });
    await expect(navigation.getByRole('link', { name: 'История', exact: true })).toBeVisible();
    const labels = await navigation.getByRole('link').allTextContents();
    expect(labels).not.toContain('Беседы');
    await navigation.getByRole('link', { name: 'Библиотека', exact: true }).click();
    await expect(page).toHaveURL(/\/library$/);
    await expect(page.getByRole('button', { name: 'Все файлы', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: /^ДТП Папка(?:\s|$)/ }).click();
    await expect(page.getByRole('combobox', { name: 'Группа для загрузки' })).toHaveCount(0);
    await page.locator('input[type=file]').setInputFiles([
      {
        name: 'one.png',
        mimeType: 'image/png',
        buffer: readFileSync(new URL('../fixtures/legacy-templates/upload.png', import.meta.url)),
      },
      { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('pdf') },
      { name: 'three.mp4', mimeType: 'video/mp4', buffer: Buffer.from('video') },
    ]);
    await expect(page.getByRole('status')).toHaveText('Загружено: 2 из 3');
    await expect(page.getByRole('alert')).toContainText('broken.pdf');
    expect(requests).toHaveLength(3);
    for (const request of requests) expect(request).toContain('folder-80');
    for (const request of requests) expect(request).not.toContain('name="groupId"');
    await page.getByRole('button', { name: 'Повторить', exact: true }).click();
    await expect.poll(() => requests.length).toBe(4);
    expect(requests[3]).not.toContain('name="groupId"');
    const up = page
      .locator('.library-grid .file-entry')
      .first()
      .getByRole('button', { name: 'На уровень выше' });
    await expect(up).toBeVisible();
    await up.click();
    await expect(page.getByRole('button', { name: 'На уровень выше' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^ДТП Папка(?:\s|$)/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Назад в родительскую папку' })).toHaveCount(0);
  },
);

test(
  'library picker keeps batch upload status inside its button and explains the file limit',
  { tag: '@smoke' },
  async ({ page }, testInfo) => {
    await mockApi(page);
    await page.route('**/api/file?*', (route) =>
      route.fulfill({
        json: pagination([
          { ...file, preview: { image: { status: 'READY', width: 450, height: 1000, url: file.path } } },
        ]),
      }),
    );
    let uploads = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/file', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      if (++uploads === 4) await gate;
      await route.fulfill({
        status: 403,
        json: { code: 'FILE_AMOUNT_EXCEED', message: 'FileAmountExceedError' },
      });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/chat');
    await page.getByRole('button', { name: 'Изображение', exact: true }).click();
    await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
    const picker = page.getByRole('dialog', { name: 'Библиотека' });
    await picker.locator('input[type=file]').setInputFiles(
      Array.from({ length: 4 }, (_, index) => ({
        name: `image-${index}.png`,
        mimeType: 'image/png',
        buffer: readFileSync(new URL('../fixtures/legacy-templates/upload.png', import.meta.url)),
      })),
    );
    await expect.poll(() => uploads).toBe(4);
    const button = picker.getByRole('button', { name: 'Загрузить файл', exact: true });
    try {
      for (const width of [390, 768, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        await expect(button).toHaveAttribute('aria-busy', 'true');
        await expect(button.locator('.file-upload-count')).toHaveText('4/4');
        const header = (await picker.locator('.modal-head').boundingBox())!;
        const searchField = (await picker.locator('.library-search').boundingBox())!;
        const controls = (await picker.locator('.file-controls').boundingBox())!;
        const toolbar = (await picker.locator('.file-toolbar').boundingBox())!;
        const inset = await picker.evaluate((el) =>
          parseFloat(getComputedStyle(el).getPropertyValue('--modal-gutter')),
        );
        const filters = (await picker.locator('.file-filters').boundingBox())!;
        expect(Math.min(toolbar.y, filters.y) - header.y - header.height).toBeCloseTo(inset, 0);
        expect(controls.x - header.x).toBeCloseTo(inset, 0);
        const divider = await picker
          .locator('.modal-head')
          .evaluate((el) => getComputedStyle(el).borderBottom);
        await expectFooterSpacing(picker.locator('.modal-footer'));
        await expect(picker.locator('.modal-footer')).toHaveCSS('border-top', divider);
        const line = await picker
          .locator('.modal-head')
          .evaluate((el) => getComputedStyle(el).borderImageSource);
        expect(line).toContain('10px');
        await expect(picker.locator('.modal-footer')).toHaveCSS('border-image-source', line);
        await expect(picker.locator('.modal-head')).toHaveCSS('border-image-slice', '1 0');
        expect(searchField.y).toBeGreaterThanOrEqual(toolbar.y);
        expect(searchField.y + searchField.height).toBeLessThanOrEqual(toolbar.y + toolbar.height + 1);
        const card = (await picker.locator('.file-entry').first().boundingBox())!;
        expect(card.width).toBeGreaterThanOrEqual(140);
        const bounds = await button.boundingBox();
        const status = await button.locator('.upload-button-status').boundingBox();
        const count = await button.locator('.file-upload-count').boundingBox();
        const search = await picker.getByRole('textbox', { name: 'Поиск по всем файлам' }).boundingBox();
        expect(status!.x).toBeGreaterThanOrEqual(bounds!.x);
        expect(status!.x + status!.width).toBeLessThanOrEqual(count!.x);
        expect(count!.x + count!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width);
        expect(search!.width).toBeGreaterThan(40);
        expect(await picker.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
        await page.screenshot({ path: testInfo.outputPath(`library-upload-${width}.png`) });
      }
    } finally {
      release();
    }
    await expect(picker.getByRole('alert')).toContainText('Достигнут лимит количества файлов');
    await expect(picker.getByRole('alert')).not.toContainText('FileAmountExceedError');
    await expect(page.locator('.app-toast [role=status]')).toHaveText('Загружено: 0 из 4');
    await expect(button).toHaveAttribute('aria-busy', 'false');
    await expect(button).toBeEnabled();
  },
);

test('mobile library search keeps focus and selection while results refresh', async ({ page }, testInfo) => {
  await mockApi(page);
  const searches: Array<string> = [];
  await page.route('**/api/file?*', async (route) => {
    const conditions = JSON.parse(new URL(route.request().url()).searchParams.get('conditions') || '{}');
    searches.push(conditions.name?.value || '');
    await route.fulfill({ json: pagination([]) });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Изображение', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Библиотека' });
  const search = picker.getByRole('textbox', { name: 'Поиск по всем файлам' });
  await expect(search).toHaveCSS('font-size', '16px');
  await search.click();
  for (const text of ['ли', 'са']) {
    await search.pressSequentially(text);
    const value = await search.inputValue();
    await expect.poll(() => searches.includes(`%${value}%`)).toBe(true);
    await expect(search).toBeFocused();
    expect(await search.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(value.length);
  }
  await expect(search).toHaveValue('лиса');
  await page.setViewportSize({ width: 390, height: 430 });
  await expect(search).toBeFocused();
  await expect(search).toBeInViewport();
  await expect(search).toHaveValue('лиса');
  await page.screenshot({ path: testInfo.outputPath('library-search-mobile.png') });
});

for (const pickerMode of [false, true]) {
  test(`library layout stays within the viewport across browsing and upload states, picker ${pickerMode}`, async ({
    page,
  }, testInfo) => {
    test.slow();
    await mockApi(page);
    const folderName = 'Папка с очень длинным названием проекта и вложенных материалов';
    const folder = { ...file, id: 80, uid: 'layout-folder', name: folderName, type: 'DIRECTORY' };
    const items = Array.from({ length: 12 }, (_, index) => ({
      ...file,
      id: index + 100,
      name: `${'ОченьДлинноеИмя'.repeat(8)}-${index}.png`,
    }));
    await page.route('**/api/file?*', (route) => {
      const conditions = JSON.parse(new URL(route.request().url()).searchParams.get('conditions') || '{}');
      return route.fulfill({
        json: pagination(
          conditions.name ? [] : conditions.directory === folder.uid ? items : [folder, ...items],
        ),
      });
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/file', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await gate;
      await route.fulfill({ status: 400, json: { message: 'Файл не поддерживается.' } });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(pickerMode ? '/chat' : '/library');
    if (pickerMode) {
      await page.getByRole('button', { name: 'Изображение', exact: true }).click();
      await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
    }
    const surface = pickerMode
      ? page.getByRole('dialog', { name: 'Библиотека' })
      : page.locator('.library-page');
    const search = surface.getByRole('textbox', { name: 'Поиск по всем файлам' });
    const checkBounds = async (): Promise<void> => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (pickerMode) await expectFooterSpacing(surface.locator('.library-selection-bar'));
      expect(await surface.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      const input = await search.boundingBox();
      expect(input!.width).toBeGreaterThan(40);
    };
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(surface.locator('.file-entry')).toHaveCount(13);
      await checkBounds();
      await page.screenshot({ path: testInfo.outputPath(`library-${pickerMode}-${width}.png`) });
    }
    if (pickerMode) {
      await surface.locator('.file-entry').last().scrollIntoViewIfNeeded();
      const last = await surface.locator('.file-entry').last().boundingBox();
      const footer = await surface.locator('.library-selection-bar').boundingBox();
      expect(last!.y + last!.height).toBeLessThanOrEqual(footer!.y);
    }
    await surface
      .locator('.library-card')
      .filter({ has: page.getByRole('heading', { name: folderName, exact: true }) })
      .click();
    await expect(surface.locator('.file-entry')).toHaveCount(13);
    await page.setViewportSize({ width: 320, height: 430 });
    await checkBounds();
    await search.fill('Нет такого файла');
    await expect(surface.getByText('По вашему запросу ничего не найдено', { exact: true })).toBeVisible();
    await expect(search).toBeFocused();
    await checkBounds();
    await search.fill('');
    await expect(surface.locator('.file-entry')).toHaveCount(13);
    await surface.locator('input[type=file]').setInputFiles({
      name: `${'LongName'.repeat(14)}.png`,
      mimeType: 'image/png',
      buffer: readFileSync(new URL('../fixtures/legacy-templates/upload.png', import.meta.url)),
    });
    const button = surface.getByRole('button', { name: 'Загрузить файл', exact: true });
    try {
      for (const width of [320, 390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        await expect(button).toHaveAttribute('aria-busy', 'true');
        await checkBounds();
        await expect
          .poll(() =>
            button.evaluate((element) => {
              const bounds = element.getBoundingClientRect();
              const status = element.querySelector('.upload-button-status')!.getBoundingClientRect();
              return status.left >= bounds.left - 1 && status.right <= bounds.right + 1;
            }),
          )
          .toBe(true);
        await page.screenshot({ path: testInfo.outputPath(`library-busy-${pickerMode}-${width}.png`) });
      }
    } finally {
      release();
    }
    await expect(surface.getByRole('alert')).toContainText('Файл не поддерживается.');
    await page.setViewportSize({ width: 320, height: 430 });
    await checkBounds();
    await surface.getByRole('alert').scrollIntoViewIfNeeded();
    await expect(surface.getByRole('alert')).toBeInViewport();
    if (pickerMode) {
      const alert = await surface.getByRole('alert').boundingBox();
      const footer = await surface.locator('.library-selection-bar').boundingBox();
      expect(alert!.y + alert!.height).toBeLessThanOrEqual(footer!.y);
    }
    await page.screenshot({ path: testInfo.outputPath(`library-error-${pickerMode}.png`) });
  });
}

test('library picker checks successful uploads and keeps the previous selection', async ({ page }) => {
  await mockApi(page);
  const items = [file];
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination(items) }));
  await page.route('**/api/file', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const item = { ...file, id: 100 + items.length, name: 'Загружено.png' };
    items.push(item);
    await route.fulfill({ json: item });
  });
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Изображение', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Библиотека' });
  await picker.locator('.library-card').filter({ hasText: file.name }).click();
  await picker.locator('input[type=file]').setInputFiles({
    name: 'Загружено.png',
    mimeType: 'image/png',
    buffer: readFileSync(new URL('../fixtures/legacy-templates/upload.png', import.meta.url)),
  });
  const uploaded = picker.locator('.library-card').filter({ hasText: 'Загружено.png' });
  await expect(uploaded).toHaveAttribute('aria-pressed', 'true');
  await expect(picker.locator('.library-card[aria-pressed=true]')).toHaveCount(2);
  await uploaded.click();
  await expect(uploaded).toHaveAttribute('aria-pressed', 'false');
  await picker.getByRole('button', { name: 'Добавить (1)' }).click();
  await expect(picker).toHaveCount(0);
});

test('library incompatible document is visibly marked and cannot be attached', async ({ page }) => {
  await mockApi(page);
  await page.route('**/api/file?*', (route) =>
    route.fulfill({
      json: pagination([
        file,
        { ...file, id: 81, name: 'Document.pdf', type: 'DOCUMENT', mime: 'application/pdf' },
        {
          ...file,
          id: 82,
          name: 'Movie.mp4',
          type: 'VIDEO',
          mime: 'video/mp4',
          preview: { video: { status: 'READY', url: '/test-video.mp4' } },
        },
      ]),
    }),
  );
  await page.goto('/image');
  await page.getByRole('button', { name: 'Добавить изображение', exact: true }).click();
  const card = page.locator('.file-entry').filter({ hasText: 'Document.pdf' });
  await expect(card).toHaveClass(/is-incompatible/);
  await expect(card.locator('.library-card')).toBeDisabled();
  await expect(card.locator('.file-incompatible')).toHaveCSS('color', 'rgb(255, 208, 138)');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.keyboard.press('Tab');
    await card.getByRole('button', { name: 'Почему файл не подходит' }).focus();
    await expect(card.getByRole('button', { name: 'Почему файл не подходит' })).toHaveAttribute(
      'title',
      'Не подходит для этой задачи',
    );
    const movie = page.locator('.file-entry').filter({ hasText: 'Movie.mp4' });
    await movie.hover();
    await expect(movie.locator('video')).toHaveCount(0);
    const good = page.locator('.file-entry').filter({ hasText: 'Test result' });
    const heights = await Promise.all([good, card].map(async (item) => (await item.boundingBox())!.height));
    expect(Math.abs(heights[0] - heights[1])).toBeLessThan(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/library-incompatible-${width}.png` });
  }
});

test('library move picker displays files below folders and still moves into a folder containing images', async ({
  page,
}) => {
  await mockApi(page);
  const folder = { ...file, id: 80, uid: 'folder-80', name: 'ДТП', type: 'DIRECTORY' };
  const writes: unknown[] = [];
  let showFolders!: () => void;
  const loading = new Promise<void>((resolve) => {
    showFolders = resolve;
  });
  await page.route('**/api/file?*', async (route) => {
    const conditions = JSON.parse(new URL(route.request().url()).searchParams.get('conditions')!);
    if (
      typeof conditions.directory === 'string' &&
      new URL(route.request().url()).searchParams.has('foldersFirst')
    )
      await loading;
    const existing = { ...file, id: 81, name: 'Уже в папке', directory: folder.uid };
    const items =
      typeof conditions.directory === 'string'
        ? conditions.type
          ? []
          : [existing, ...(writes.length ? [{ ...file, directory: folder.uid }] : [])]
        : conditions.type || writes.length
          ? [folder]
          : [folder, file];
    if (
      typeof conditions.directory !== 'string' &&
      !new URL(route.request().url()).searchParams.has('includeGroupFiles')
    )
      items.push(
        ...Array.from({ length: 18 }, (_, i) => ({
          ...folder,
          id: 100 + i,
          uid: 'folder-' + i,
          name: 'Папка ' + i,
        })),
      );
    return route.fulfill({ json: pagination(items) });
  });
  await page.route('**/api/file/12', (route) => {
    if (route.request().method() === 'PUT') writes.push(route.request().postDataJSON());
    return route.fulfill({ json: file });
  });
  await page.goto('/library');
  await page
    .locator('.file-entry')
    .filter({ hasText: 'Test result' })
    .locator('.file-actions > summary')
    .click();
  await openFileMenuGroup(page);
  await page.getByRole('button', { name: 'Переместить', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const footer = dialog.getByRole('button', { name: 'Переместить', exact: true });
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(dialog).toHaveCSS('width', (width <= 600 ? width : Math.min(760, width - 32)) + 'px');
    const browser = dialog.locator('.file-browser');
    await expect.poll(() => browser.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    const scrolled = await browser.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      const bottom = el.scrollTop;
      el.scrollTop = 0;
      return bottom;
    });
    expect(scrolled).toBeGreaterThan(0);
    const edge = await browser.evaluate((el) => {
      const modal = el.closest('dialog')!;
      return (
        modal.getBoundingClientRect().right -
        parseFloat(getComputedStyle(modal).borderRightWidth) -
        el.getBoundingClientRect().right
      );
    });
    expect(Math.abs(edge)).toBeLessThan(1);

    const first = browser.locator('.file-entry').first();
    await expect(first).toBeVisible();
    const row = await first.boundingBox();
    const area = await browser.boundingBox();
    const header = (await dialog.locator('.modal-head').boundingBox())!;
    await expectFooterSpacing(dialog.locator('.modal-footer'));
    const actions = (await dialog.locator('.modal-footer').boundingBox())!;
    const inset = await dialog.evaluate((el) =>
      parseFloat(getComputedStyle(el).getPropertyValue('--modal-gutter')),
    );
    expect(row!.y - header.y - header.height).toBeCloseTo(inset, 0);
    expect(row!.y).toBeCloseTo(area!.y, 0);
    await expect(browser).toHaveCSS('overscroll-behavior-y', 'contain');
    await browser.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const last = (await browser.locator('.file-entry').last().boundingBox())!;
    expect(actions.y - last.y - last.height).toBeCloseTo(inset, 0);
    await browser.evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect(dialog.getByText(/Элементов в папке|Откройте папку назначения/)).toHaveCount(0);
    await dialog.screenshot({ path: `/tmp/library-move-${width}.png` });
  }
  const bounds = await dialog.boundingBox();
  const buttonBounds = await footer.boundingBox();
  await dialog.getByRole('button', { name: /^ДТП Папка(?:\s|$)/ }).click();
  try {
    await expect(dialog.getByRole('button', { name: 'Корень библиотеки' })).toBeVisible();
    expect(await dialog.boundingBox()).toEqual(bounds);
    expect(await footer.boundingBox()).toEqual(buttonBounds);
  } finally {
    showFolders();
  }
  await expect(dialog.getByText('Уже в папке')).toBeVisible();
  const preview = dialog.locator('.file-entry').filter({ hasText: 'Уже в папке' }).locator('.library-media');
  await expect(preview).toHaveCSS('width', '64px');
  await expect(preview).toHaveCSS('height', '64px');
  expect(await dialog.boundingBox()).toEqual(bounds);
  expect(await footer.boundingBox()).toEqual(buttonBounds);
  await footer.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Назад в родительскую папку' })).toBeVisible();
  await expect(page.locator('.library-card').filter({ hasText: 'Уже в папке' })).toBeVisible();
  await expect(page.locator('.library-card').filter({ hasText: 'Test result' })).toBeVisible();
  expect(writes).toEqual([{ directory: 'folder-80' }]);
});

test('prompt result dialog contains long blocked responses on desktop and mobile', async ({ page }) => {
  const state = await mockApi(page);
  const conversation = {
    ...savedConversation(93),
    tags: ['genfactory', 'prompt'],
    options: { model: agent.reference.model, tools: [] },
  };
  state.conversations.push(conversation);
  const source = { ...file, name: 'photo_2026-11-05_17-02-29_1793890509948.jpg' };
  state.messages.set(93, [
    {
      id: 303,
      role: 'USER',
      text:
        '[Genfactory:prompt-input] ' +
        JSON.stringify({
          task: 'video',
          target: 'universal',
          language: 'English',
          aspects: ['Общая идея'],
          note: 'Запрос видеопромпта',
        }),
      files: [source],
      createdDate: file.createdDate,
    },
    {
      id: 304,
      role: 'ASSISTANT',
      text: JSON.stringify({
        status: 'blocked',
        title: 'Не удалось подготовить промпт по этому запросу',
        prompt: null,
        observations: Array.from({ length: 5 }, () => ({
          fileId: file.id,
          text: 'На изображении виден персонаж в пиратской шляпе, расположенный по центру кадра в домашней обстановке.',
        })),
        clarifications: [],
        limitations: Array.from(
          { length: 3 },
          () =>
            'Модель не подготовила промпт по текущему запросу. Измените описание сцены и отправьте новый запрос, сохранив необходимые детали исходного изображения.',
        ),
      }),
      files: [],
      createdDate: file.createdDate,
    },
  ]);
  await page.goto('/prompt?conversation=93');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.locator('.prompt-card').first().hover();
    await page.getByRole('button', { name: 'Открыть промпт', exact: true }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toHaveClass(/prompt-result-modal/);
    await expect(dialog).toBeVisible();
    const geometry = await dialog.evaluate((d) => {
      const view = d.querySelector('.prompt-view')!;
      const rect = d.getBoundingClientRect();
      const close = d.querySelector('[aria-label="Закрыть"]')!.getBoundingClientRect();
      return {
        fits: rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight,
        overflow: d.scrollWidth > d.clientWidth || view.scrollWidth > view.clientWidth,
        closeVisible: close.top >= 0 && close.bottom <= innerHeight,
        background: getComputedStyle(d).backgroundColor,
      };
    });
    expect(geometry.fits).toBe(true);
    expect(geometry.overflow).toBe(false);
    expect(geometry.closeVisible).toBe(true);
    expect(geometry.background).not.toBe('rgba(0, 0, 0, 0)');
    await page.screenshot({ path: `/tmp/prompt-panel-mock-${width}.png` });
    if (width === 390) {
      const scrollTop = await dialog.locator('.prompt-view').evaluate((element) => {
        element.scrollTop = element.scrollHeight;
        return element.scrollTop;
      });
      expect(scrollTop).toBeGreaterThan(0);
      await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeInViewport();
    }
    await page.getByRole('button', { name: 'Закрыть', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  }
  expect(state.sends).toHaveLength(0);
});

test('image submission clears its reference after a response but keeps it on uncertain transport failure', async ({
  page,
}) => {
  const state = await mockApi(page);
  await page.goto('/image');
  await page.getByRole('button', { name: 'Добавить изображение', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await submit(page, 'Preserve the reference cup');
  await expectCompleted(page);
  expect(state.tasks[0].task.references).toEqual([12].map((id) => ({ type: 'FILE', id })));
  expect(state.tasks[0].task.fileIds).toBeUndefined();
  await expect(page.getByRole('button', { name: 'Убрать Test result', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Добавить изображение', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  state.abortAfterAccept = true;
  await submit(page, 'Try another angle');
  await expect(page.getByRole('alert')).toContainText('Проверьте');
  await expect(page.getByRole('button', { name: 'Убрать Test result', exact: true })).toBeVisible();
  expect(state.tasks).toHaveLength(2);
});

test('prompt cards keep their geometry with multiple long responses and a portrait reference', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push({
    ...savedConversation(93),
    tags: ['genfactory', 'prompt'],
    options: { model: agent.reference.model, tools: [] },
  });
  const source = { ...file, path: '/portrait-test.svg' };
  await page.route('**/portrait-test.svg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="1200"><rect width="300" height="1200" fill="steelblue"/></svg>',
    }),
  );
  state.messages.set(
    93,
    Array.from({ length: 8 }, (_, index) => [
      {
        id: 400 + index * 2,
        role: 'USER',
        text:
          '[Genfactory:prompt-input] ' +
          JSON.stringify({
            task: 'video',
            target: 'universal',
            language: 'English',
            aspects: ['Общая идея'],
            note: 'Идея',
          }),
        files: [source],
        createdDate: file.createdDate,
      },
      {
        id: 401 + index * 2,
        role: 'ASSISTANT',
        text: JSON.stringify({
          status: 'blocked',
          title: 'Длинное название ответа модели для видеопромпта',
          prompt: null,
          observations: [],
          clarifications: [],
          limitations: ['Длинный ответ модели. '.repeat(25)],
        }),
        files: [],
        createdDate: file.createdDate,
      },
    ]).flat() as IConversationMessage[],
  );
  await page.goto('/prompt?conversation=93');
  await expect(page.locator('.prompt-card')).toHaveCount(8);
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `/tmp/prompt-cards-${width}.png` });
    const geometry = await page
      .locator('.prompt-card-shot')
      .first()
      .evaluate((el) => {
        const r = el.getBoundingClientRect();
        const image = el.querySelector('img')!.getBoundingClientRect();
        return { ratio: r.width / r.height, imageHeight: image.height, height: r.height };
      });
    const cards = await page.locator('.prompt-card').evaluateAll((elements) =>
      elements.map((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left };
      }),
    );
    for (let i = 1; i < cards.length; i++) {
      const previous = cards
        .slice(0, i)
        .filter((c) => Math.abs(c.left - cards[i].left) < 1)
        .at(-1);
      if (previous) expect(cards[i].top - previous.bottom).toBeGreaterThanOrEqual(10);
    }
    expect(geometry.ratio).toBeCloseTo(16 / 9, 1);
    expect(geometry.imageHeight).toBeLessThanOrEqual(geometry.height + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('running generation restores elapsed time after reload and clears its previous completion notice', async ({
  page,
}) => {
  const state = await mockApi(page);
  const conversation: IConversation = { ...savedConversation(101), status: 'LOADING' };
  state.conversations.push(conversation);
  state.messages.set(101, [
    { id: 20, role: 'USER', text: 'Generate a cup', createdDate: new Date(Date.now() - 65000).toISOString() },
  ]);
  await page.goto('/image?conversation=101');
  await expect(page.locator('.generation-elapsed')).toBeVisible();
  expect(parseInt(await page.locator('.generation-elapsed').innerText())).toBeGreaterThanOrEqual(65);
  await page.reload();
  await expect(page.locator('.generation-elapsed')).toBeVisible();
  expect(parseInt(await page.locator('.generation-elapsed').innerText())).toBeGreaterThanOrEqual(65);
  await expect.poll(() => !!state.socket).toBeTruthy();
  const refresh = () =>
    state.socket!.send(
      '42/gnosisai,' +
        JSON.stringify([
          'transportSocketEvent',
          {
            uid: crypto.randomUUID(),
            name: 'ConversationChangedEvent',
            data: { id: 101, item: { status: conversation.status } },
          },
        ]),
    );
  conversation.status = 'LOADED';
  refresh();
  await expect(page.locator('.app-toast')).toContainText('Диалог №101');
  conversation.status = 'LOADING';
  refresh();
  await expect(page.getByRole('button', { name: 'Активные работы: 1' })).toBeVisible();
  await expect(page.locator('.app-toast')).toHaveCount(0);
  expect(state.sends).toHaveLength(0);
});

test('library model label uses exact saved model from catalog', async ({ page }) => {
  await mockApi(page);
  const model = catalog[0];
  await page.route('**/api/file?*', (route) =>
    route.fulfill({
      json: pagination([
        {
          ...file,
          origin: { kind: 'GENERATION', generation: { model: model.reference, prompt: 'cup', options: {} } },
        },
      ]),
    }),
  );
  await page.goto('/library');
  await expect(page.locator('.file-generation-summary')).toHaveText(modelTitle(model));
});

test('returning to the tab reconciles active work after a missed socket event', async ({ page }) => {
  const state = await mockApi(page);
  const conversation: IConversation = { ...savedConversation(101), status: 'LOADING' };
  state.conversations.push(conversation);
  await page.goto('/library');
  await expect(page.getByRole('button', { name: 'Активные работы: 1' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Активные работы: 1' })).toBeVisible();
  await page.clock.install();
  conversation.status = 'LOADED';
  // A connected tab reconciles after at least a minute hidden.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.fastForward(60_000);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.fastForward(5500);
  await expect(page.getByRole('button', { name: 'Активные работы: 0' })).toBeVisible({ timeout: 15000 });
  await page.getByRole('button', { name: 'Активные работы: 0' }).click();
  await expect(page.locator('.completed-jobs')).toContainText('Готово');
  expect(state.sends).toHaveLength(0);
});

for (const kind of ['image', 'video'] as const) {
  test(`${kind} shows a response without a file as a neutral card and opens the full answer`, async ({
    page,
  }) => {
    const state = await mockApi(page);
    const conversation = savedConversation(95);
    conversation.tags = ['genfactory', kind];
    state.conversations.push(conversation);
    const answer =
      kind === 'video'
        ? 'Не удалось получить ролик: генератор завершил задачу без выходного файла, вероятно из-за фильтра контента. Повторно запускать генерацию без вашего указания не буду.'
        : 'Уточните, какой предмет должен быть на изображении.';
    state.messages.set(95, [
      {
        id: 316,
        role: 'ASSISTANT',
        text: answer + '\n' + 'Подробности ответа. '.repeat(100),
        files: [],
        createdDate: file.createdDate,
      },
    ]);
    await page.goto(`/${kind}?conversation=95`);
    const card = page.locator('.media-answer-card');
    await expect(card).toContainText(answer);
    await expect(card).toContainText('Ответ по запросу');
    await expect(page.locator('.video-result-failed')).toHaveCount(0);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await card.getByRole('button', { name: 'Открыть ответ по запросу' }).click();
      const dialog = page.getByRole('dialog', { name: 'Ответ по запросу' });
      await expect(dialog).toContainText(answer);
      expect(await dialog.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(
        'rgba(0, 0, 0, 0)',
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `/tmp/${kind}-answer-${width}.png` });
      await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
      await expect(dialog).toHaveCount(0);
    }
    expect(state.sends).toHaveLength(0);
    expect(state.creates).toHaveLength(0);
  });
}

test('video with an output file does not also display a no-result answer card', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation(95));
  state.messages.set(95, [
    {
      id: 316,
      role: 'ASSISTANT',
      text: 'Ролик готов',
      files: [{ ...file, type: 'VIDEO', mime: 'video/mp4', path: '/test-video.mp4' }],
      createdDate: file.createdDate,
    },
  ]);
  await page.goto('/video?conversation=95');
  await expect(page.locator('.video-result')).toHaveCount(1);
  await expect(page.locator('.media-answer-card')).toHaveCount(0);
  expect(state.sends).toHaveLength(0);
});

test(
  'socket reconnect restores the room and shows the completed image without resending',
  { tag: '@smoke' },
  async ({ page }) => {
    const state = await mockApi(page);
    const conversation: IConversation = { ...savedConversation(101), status: 'LOADING' };
    state.conversations.push(conversation);
    state.messages.set(101, [
      { id: 20, role: 'USER', text: 'Generate a cup', createdDate: new Date().toISOString() },
    ]);
    await page.goto('/image?conversation=101');
    const joins = () => state.joinedRooms.filter((room) => room === 'conversation101').length;
    await expect.poll(joins).toBeGreaterThan(0);
    await expect(page.getByRole('button', { name: 'Активные работы: 1' })).toBeVisible();
    const before = joins();
    const previous = state.socket!;
    await previous.close();
    conversation.status = 'LOADED';
    state.messages.get(101)!.push({
      id: 21,
      role: 'ASSISTANT',
      text: 'Готово',
      files: [file],
      createdDate: new Date().toISOString(),
    });
    await expect.poll(() => state.socket !== previous && joins() > before, { timeout: 15000 }).toBe(true);
    await expect(page.getByRole('button', { name: 'Открыть Test result', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Активные работы: 0' })).toBeVisible();
    expect(state.sends).toHaveLength(0);
  },
);

test('history menus close outside and on Escape without blocking actions', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation(), { ...savedConversation(), id: 102, name: 'Second work' });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/history');
    const menus = page.locator('.history-actions');
    await menus.first().locator('summary').click();
    await expect(menus.first()).toHaveAttribute('open', '');
    await page.getByRole('textbox', { name: 'Поиск по названию и запросу' }).click();
    await expect(page.locator('.history-actions[open]')).toHaveCount(0);
    await menus.first().locator('summary').click();
    await menus.last().locator('summary').click();
    await expect(menus.first()).not.toHaveAttribute('open');
    await expect(menus.last()).toHaveAttribute('open', '');
    await page.keyboard.press('Escape');
    await expect(page.locator('.history-actions[open]')).toHaveCount(0);
    await expect(menus.last().locator('summary')).toBeFocused();
    await menus.first().locator('summary').click();
    await menus.first().getByRole('button', { name: 'Переименовать', exact: true }).click();
    await expect(page.getByLabel('Новое название')).toBeVisible();
    await expect(page.locator('.history-actions[open]')).toHaveCount(0);
  }
});

test('history searches all server pages by title or prompt and resets pagination for a new query', async ({
  page,
}) => {
  await mockApi(page);
  const requests: Array<{ page: number; conditions: any; search: string | null }> = [];
  await page.route('**/api/conversation?**', async (route) => {
    const url = new URL(route.request().url());
    const conditions = JSON.parse(url.searchParams.get('conditions') || '{}');
    const index = Number(url.searchParams.get('pageIndex'));
    requests.push({ page: index, conditions, search: url.searchParams.get('search') });
    const pattern = url.searchParams.get('search');
    const match = pattern === 'РЕДКАЯ';
    const items = pattern
      ? match
        ? [{ ...savedConversation(), id: 200, name: 'Работа, найденная по промпту' }]
        : []
      : [{ ...savedConversation(), name: `Работа страницы ${index}` }];
    await route.fulfill({
      json: {
        ...pagination(items),
        pages: pattern ? (match ? 1 : 0) : 3,
        pageIndex: index,
        total: pattern ? items.length : 60,
      },
    });
  });
  await page.goto('/history');
  await page.getByRole('button', { name: 'Следующая страница', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Работа страницы 1' })).toBeVisible();
  const search = page.getByRole('textbox', { name: 'Поиск по названию и запросу' });
  await search.fill('  РЕДКАЯ  ');
  await expect(page.getByRole('heading', { name: 'Работа, найденная по промпту' })).toBeVisible();
  expect(requests.at(-1)).toMatchObject({
    page: 0,
    conditions: { userId: 7 },
    search: 'РЕДКАЯ',
  });
  await page.getByRole('button', { name: 'В работе', exact: true }).click();
  await expect.poll(() => requests.at(-1)?.conditions.status).toBe('LOADING');
  expect(requests.at(-1)?.search).toBe('РЕДКАЯ');
  await search.fill('100%_test');
  await expect(page.getByRole('heading', { name: 'Ничего не найдено' })).toBeVisible();
  expect(requests.at(-1)?.search).toBe('100%_test');
  await page.getByRole('button', { name: 'Сбросить поиск' }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('heading', { name: 'Работа страницы 0' })).toBeVisible();
  expect(requests.at(-1)?.search).toBeNull();
});

test(
  'history ignores browser flags, persists archive and rolls back failed patches',
  { tag: '@smoke' },
  async ({ page }) => {
    const state = await mockApi(page);
    state.conversations.push(savedConversation());
    await page.addInitScript(() =>
      localStorage.setItem(
        'genfactory.preferences.v1.7',
        JSON.stringify({ favorites: [101], archive: [101] }),
      ),
    );
    await page.goto('/history');
    const card = page.locator('article.history-card');
    await expect(card).toBeVisible();
    await expect(card.locator('.history-favorite-mark')).toHaveCount(0);
    await card.locator('summary').click();
    await expect(card.getByRole('button', { name: 'В избранное', exact: true })).toHaveCount(0);
    await card.getByRole('button', { name: 'В архив', exact: true }).click();
    await expect.poll(() => state.patches).toEqual([{ isArchived: true }]);
    await page.getByRole('button', { name: 'Архив', exact: true }).click();
    await expect(card).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Архив', exact: true }).click();
    await expect(card).toBeVisible();
    await page.route('**/api/conversation/101', async (route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      await route.fulfill({ status: 500, json: { message: 'Save failed' } });
    });
    await card.locator('summary').click();
    await card.getByRole('button', { name: 'Вернуть из архива', exact: true }).click();
    await expect(page.locator('.work-history > [role="alert"]')).toBeVisible();
    await expect(card).toBeVisible();
    expect(state.conversations[0].isArchived).toBe(true);
  },
);

test(
  'late video remains pending across reload and appears after the conversation event without resubmitting',
  { tag: '@smoke' },
  async ({ page }) => {
    const state = await mockApi(page);
    const conversation: IConversation = { ...savedConversation(101), status: 'LOADING' };
    state.conversations.push(conversation);
    const request: IConversationMessage = {
      id: 20,
      role: 'USER',
      text: 'Animate the cup',
      createdDate: new Date(Date.now() - 16 * 60000).toISOString(),
    };
    state.messages.set(101, [request]);
    await page.goto('/video?conversation=101');
    await expect(page.locator('.image-result-pending')).toContainText('Видео ещё создаётся…');
    await expect(page.getByRole('textbox', { name: 'Идея ролика', exact: true })).toBeEnabled();
    await expect.poll(() => state.joinedRooms).toContain('conversation101');
    state.joinedRooms.length = 0;
    await page.reload();
    await expect(page.locator('.image-result-pending')).toContainText('Видео ещё создаётся…');
    await expect.poll(() => state.joinedRooms).toContain('conversation101');
    conversation.status = 'LOADED';
    state.messages.set(101, [
      request,
      {
        id: 21,
        role: 'ASSISTANT',
        text: 'Видео готово.',
        files: [{ ...file, type: 'VIDEO', mime: 'video/mp4', path: '/test-video.mp4' }],
        createdDate: new Date().toISOString(),
      },
    ]);
    state.socket!.send(
      '42/gnosisai,' +
        JSON.stringify([
          'transportSocketEvent',
          { uid: crypto.randomUUID(), name: 'ConversationChangedEvent', data: { id: 101, item: {} } },
        ]),
    );
    await expect(page.locator('.image-result-pending')).toHaveCount(0, { timeout: 12000 });
    await expect(page.locator('.image-result')).toHaveCount(1);
    await expect(page.getByRole('textbox', { name: 'Идея ролика', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Активные работы: 0' })).toBeVisible();
    expect(state.sends).toHaveLength(0);
    expect(state.creates).toHaveLength(0);
  },
);

for (const hasCurrent of [false, true]) {
  test(`content studio applies script with earlier references and preserves current selection: ${hasCurrent}`, async ({
    page,
  }) => {
    const state = await mockApi(page);
    const conversation = savedConversation();
    conversation.options.tools = [];
    state.conversations.push(conversation);
    state.messages.set(101, [
      {
        id: 1,
        role: 'USER',
        text: '[Genfactory:script]\nЗапрос пользователя:\nОживи чашку',
        files: [file],
        createdDate: file.createdDate,
      },
      { id: 2, role: 'ASSISTANT', text: 'Какое движение?', createdDate: file.createdDate },
      {
        id: 3,
        role: 'USER',
        text: '[Genfactory:script]\nЗапрос пользователя:\nМедленное вращение',
        createdDate: file.createdDate,
      },
      {
        id: 4,
        role: 'ASSISTANT',
        text: 'Длительность: 8 с. Действие: чашка вращается. Камера: статичная.',
        createdDate: file.createdDate,
      },
    ]);
    await page.route('**/api/conversation/101/message?*', async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const pageIndex = Number(new URL(route.request().url()).searchParams.get('pageIndex') || 0);
      const items = state.messages
        .get(101)!
        .filter((item) => (pageIndex === 0 ? item.id > 2 : item.id <= 2))
        .reverse();
      await route.fulfill({ json: { ...pagination(items), pages: 2, total: 4, pageIndex } });
    });
    await page.goto('/chat?conversation=101');
    if (hasCurrent)
      await page
        .locator('input[type=file]')
        .setInputFiles({ name: 'current.png', mimeType: 'image/png', buffer: Buffer.from('fake') });
    await page.getByRole('button', { name: 'Использовать сценарий', exact: true }).click();
    await expect(page.locator('.cw-action-mode')).toHaveCount(0);
    await expect(page.locator('.cw-send')).toHaveText('');
    await expect(page.locator('.cw-files')).toContainText(hasCurrent ? 'current.png' : file.name);
    expect(state.sends).toHaveLength(0);
  });
}

for (const kind of ['image', 'video'] as const) {
  test(`${kind} keeps compatible quality on model switch and sends the fallback for incompatible quality`, async ({
    page,
  }) => {
    const state = await mockApi(page);
    const provider = kind === 'image' ? 'OPEN_ROUTER_IMAGE' : 'OPEN_ROUTER_VIDEO';
    const [source, target] = catalog
      .filter((item) => item.reference.provider === provider)
      .slice(0, 2)
      .map((item) => structuredClone(item));
    const [common, exclusive, fallback] = kind === 'image' ? ['2K', '4K', '1K'] : ['720p', '1080p', '480p'];
    for (const [model, values] of [
      [source, [common, exclusive]],
      [target, [fallback, common]],
    ] as const) {
      model.schema.properties!.options!.properties!.resolution = {
        type: 'string',
        enum: [...values],
        default: values[0],
      };
    }
    await page.route('**/api/aimodels?*', (route) =>
      catalogProvider(route.request().url()) === provider
        ? route.fulfill({ json: catalogPage([source, target]) })
        : route.fallback(),
    );
    await page.goto('/' + kind);
    const settings = page.getByRole('button', { name: 'Настройки', exact: true });
    const resolution = page
      .getByRole('dialog', { name: 'Настройки' })
      .getByRole('group', { name: 'Разрешение', exact: true });
    const choose = (item: IModelDescription) => chooseModel(page, provider + ':' + item.reference.model);
    await choose(source);
    await settings.click();
    await resolution.getByRole('radio', { name: common, exact: true }).locator('..').click();
    await page.keyboard.press('Escape');
    await choose(target);
    await settings.click();
    await expect(resolution.getByRole('radio', { name: common, exact: true })).toBeChecked();
    await page.keyboard.press('Escape');
    await choose(source);
    await settings.click();
    await resolution.getByRole('radio', { name: exclusive, exact: true }).locator('..').click();
    await page.keyboard.press('Escape');
    await choose(target);
    await settings.click();
    await expect(resolution.getByRole('radio', { name: fallback, exact: true })).toBeChecked();
    await page.keyboard.press('Escape');
    await submit(page, 'Тихий вечер на берегу', kind);
    await expect.poll(() => state.tasks.length).toBe(1);
    expect(state.tasks[0].options).toMatchObject({ model: target.reference.model, resolution: fallback });
  });
}

for (const path of ['/image', '/video', '/chat']) {
  test(`composer shows only available generation estimates on ${path}`, async ({ page }) => {
    const state = await mockApi(page);
    let status = 'FIXED';
    let amount = '2.75';
    await page.route('**/api/task/estimate', (route) =>
      route.fulfill({
        json: status === 'UNAVAILABLE' ? { status } : { status, total: { amount, coinId: 'RUB' } },
      }),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await Promise.all([page.waitForResponse('**/api/task/estimate'), page.goto(path)]);
    const price = page.locator('.generation-estimate');
    await expect(price).toHaveText('3 GF');
    await expect(price).toBeInViewport();
    await expect(price.locator('+ button.generation-settings-trigger')).toBeInViewport();
    status = 'ESTIMATED';
    await Promise.all([page.waitForResponse('**/api/task/estimate'), page.reload()]);
    await expect(price).toHaveText('≈ 3 GF');
    for (const [value, expected] of [
      ['0.40', '≈ 0,4 GF'],
      ['0.25', '≈ 0,3 GF'],
      ['0.01', '< 0,1 GF'],
    ]) {
      amount = value;
      await Promise.all([page.waitForResponse('**/api/task/estimate'), page.reload()]);
      await expect(price).toHaveText(expected);
      await expect(price).toBeInViewport();
      await expect(price.locator('+ button.generation-settings-trigger')).toBeInViewport();
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    status = 'FIXED';
    amount = '0.40';
    await Promise.all([page.waitForResponse('**/api/task/estimate'), page.reload()]);
    await expect(price).toHaveText('0,4 GF');
    await expect(price).toBeInViewport();
    status = 'UNAVAILABLE';
    const unavailable = page.waitForResponse('**/api/task/estimate');
    await page.reload();
    await unavailable;
    await expect(price).toHaveCount(0);
    expect(state.tasks).toHaveLength(0);
    expect(state.sends).toHaveLength(0);
  });
}

test('studio switches from image resolution to the new model quality default', async ({ page }) => {
  const state = await mockApi(page);
  const source = catalog.find((item) => item.reference.model === 'sourceful/riverflow-v2.6-pro')!;
  const target = structuredClone(source);
  target.reference.model = 'openai/gpt-image-2';
  target.name = 'GPT Image 2';
  const properties = target.schema.properties!.options!.properties!;
  properties.model = { type: 'string', enum: [target.reference.model], default: target.reference.model };
  delete properties.resolution;
  properties.quality = { type: 'string', enum: ['auto', 'low', 'medium', 'high'] };
  const conversation = savedConversation();
  conversation.options.tools = [
    { uid: 'IMAGE', settings: { model: source.reference, options: { resolution: '2K' } } },
  ];
  state.conversations.push(conversation);
  await page.route('**/api/aimodels?*', (route) =>
    catalogProvider(route.request().url()) === source.reference.provider
      ? route.fulfill({ json: catalogPage([source, target]) })
      : route.fallback(),
  );
  await page.goto('/chat?conversation=101');
  await page.getByRole('button', { name: `Модель: ${modelTitle(source)}`, exact: true }).click();
  await page.getByRole('option', { name: modelTitle(target), exact: true }).click();
  await page.locator('#cw-draft').fill('Нарисуй чашку');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  const tool = state.sends[0].settings.tools[0];
  expect(tool.settings.model).toEqual(target.reference);
  expect(tool.settings.options.quality).toBe('auto');
  expect(tool.settings.options).not.toHaveProperty('resolution');
});

for (const status of ['HIDDEN', 'DISABLED'] as const) {
  test(`saved ${status} model remains visible after reload without replacement`, async ({ page }) => {
    const state = await mockApi(page);
    const retained = { ...catalog.find((item) => item.reference.provider === 'OPEN_ROUTER_IMAGE')!, status };
    state.conversations.push(savedConversation());
    await page.route('**/api/aimodels?*', (route) => {
      if (catalogProvider(route.request().url()) !== retained.reference.provider) return route.fallback();
      return route.fulfill({
        json: catalogPage(
          catalog.filter(
            (m) =>
              m.reference.provider === retained.reference.provider &&
              m.reference.model !== retained.reference.model,
          ),
        ),
      });
    });
    await page.route('**/api/aimodels/details?*', (route) => route.fulfill({ json: retained }));
    await page.goto('/image?conversation=101&studio=advanced');
    await expect(page.getByLabel('Модель', { exact: true })).toHaveValue(
      retained.reference.provider + ':' + retained.reference.model,
    );
    await page.reload();
    await expect(page.getByLabel('Модель', { exact: true })).toHaveValue(
      retained.reference.provider + ':' + retained.reference.model,
    );
    await page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ }).fill('Keep this saved model');
    await page
      .getByRole('button', { name: /^(Создать изображение|Собрать изображение)$/, exact: true })
      .click();
    if (status === 'DISABLED') {
      await expect(page.getByRole('alert')).toContainText('Модель отключена администратором');
      expect(state.sends).toHaveLength(0);
      expect(state.creates).toHaveLength(0);
    } else {
      const choice = page
        .getByRole('dialog', { name: 'Предыдущий результат' })
        .getByRole('button', { name: 'Создать с нуля', exact: true });
      if (await choice.isVisible()) {
        await choice.click();
        await page
          .getByRole('button', { name: /^(Создать изображение|Собрать изображение)$/, exact: true })
          .click();
      }
      await expect.poll(() => state.sends.length).toBe(1);
      expect(state.sends[0].settings.tools[0].settings.model).toEqual(retained.reference);
      expect(state.sends[0].settings.tools[0].settings.options.resolution).toBe('1K');
    }
    await page.screenshot({ path: `test-results/model-status-${status}.png`, fullPage: true });
  });
}

test('model status events refresh the catalogue without replacing a saved selection or sending', async ({
  page,
}) => {
  const state = await mockApi(page);
  const retained = {
    ...catalog.find((model) => model.reference.provider === 'OPEN_ROUTER_IMAGE')!,
    status: 'DISABLED' as const,
  };
  state.conversations.push(savedConversation());
  let disabled = false;
  await page.route('**/api/aimodels?*', (route) => {
    if (catalogProvider(route.request().url()) !== retained.reference.provider) return route.fallback();
    return route.fulfill({
      json: catalogPage(
        catalog.filter(
          (m) =>
            m.reference.provider === retained.reference.provider &&
            (!disabled || m.reference.model !== retained.reference.model),
        ),
      ),
    });
  });
  await page.route('**/api/aimodels/details?*', (route) => route.fulfill({ json: retained }));
  await page.goto('/image?conversation=101&studio=advanced');
  await expect(page.getByLabel('Модель', { exact: true })).toContainText(modelTitle(retained));
  await expect.poll(() => !!state.socket).toBe(true);
  disabled = true;
  state.socket!.send(
    '42/gnosisai,' +
      JSON.stringify([
        'transportSocketEvent',
        {
          uid: 'model-status',
          name: 'AiModelChangedEvent',
          data: { reference: retained.reference, status: 'DISABLED' },
        },
      ]),
  );
  await expect(
    page.getByRole('option', { name: modelTitle(retained), exact: true, includeHidden: true }),
  ).toBeDisabled();
  await page
    .getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ })
    .fill('Do not submit this disabled model');
  await page
    .getByRole('button', { name: /^(Создать изображение|Собрать изображение)$/, exact: true })
    .click();
  await expect(page.getByRole('alert')).toContainText('Модель отключена администратором');
  expect(state.sends).toHaveLength(0);
  expect(state.creates).toHaveLength(0);
});

for (const status of ['HIDDEN', 'DISABLED'] as const) {
  test(`content studio restores saved ${status} model and its options`, async ({ page }) => {
    const state = await mockApi(page);
    const retained = { ...catalog[0], name: 'Saved image model', status };
    const saved = savedConversation();
    saved.options.tools = [
      { uid: 'IMAGE', settings: { model: retained.reference, options: { quality: 'high' } } },
    ];
    state.conversations.push(saved);
    await page.route('**/api/aimodels?*', (route) => {
      if (catalogProvider(route.request().url()) !== retained.reference.provider) return route.fallback();
      return route.fulfill({
        json: catalogPage(
          catalog.filter(
            (m) =>
              m.reference.provider === retained.reference.provider &&
              m.reference.model !== retained.reference.model,
          ),
        ),
      });
    });
    await page.route('**/api/aimodels/details?*', (route) => route.fulfill({ json: retained }));
    await page.goto('/chat?conversation=101');
    await expect(page.getByRole('button', { name: `Модель: ${retained.name}`, exact: true })).toBeVisible();
    await page.locator('#cw-draft').fill('Continue with this saved model');
    await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
    if (status === 'DISABLED') {
      await expect(page.getByRole('alert')).toContainText('Модель отключена администратором');
      expect(state.sends).toHaveLength(0);
    } else {
      await expect.poll(() => state.sends.length).toBe(1);
      expect(state.sends[0].settings.tools[0].settings.model).toEqual(retained.reference);
      expect(state.sends[0].settings.tools[0].settings.options.quality).toBe('high');
    }
  });
}

for (const sameUrl of [false, true]) {
  test(`content studio does not send after leaving a pending creation, same URL: ${sameUrl}`, async ({
    page,
  }) => {
    const state = await mockApi(page);
    state.conversations.push(savedConversation(102));
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = false;
    await page.route('**/api/conversation', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      entered = true;
      await gate;
      return route.fallback();
    });
    await page.goto('/chat');
    await page.getByRole('button', { name: 'Изображение', exact: true }).click();
    await page.locator('#cw-draft').fill('A draft that must not be sent after navigation');
    await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
    await expect.poll(() => entered).toBe(true);
    const oldKey = await page.evaluate(() => history.state.key);
    if (sameUrl) {
      await page.getByRole('link', { name: 'Студия контента', exact: true }).click();
      await expect.poll(() => page.evaluate(() => history.state.key)).not.toBe(oldKey);
    } else {
      await page.evaluate(() => {
        history.pushState({ key: 'another-project' }, '', '/chat?conversation=102');
        dispatchEvent(new PopStateEvent('popstate'));
      });
      await expect(page).toHaveURL(/conversation=102/);
    }
    const completed = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/conversation' && response.request().method() === 'POST',
    );
    release();
    await completed;
    await expect(page.locator('#cw-draft')).toBeEnabled();
    expect(state.sends).toHaveLength(0);
    await expect(page).toHaveURL(sameUrl ? /\/chat$/ : /conversation=102/);
  });
}

for (const existing of [false, true]) {
  test(`content studio ${existing ? 'keeps the model of an existing conversation' : 'creates new conversations with Claude Opus through OpenRouter'}`, async ({
    page,
  }) => {
    const state = await mockApi(page);
    const opus = structuredClone(agent);
    opus.reference = { provider: 'OPEN_ROUTER_CONVERSATION', model: 'anthropic/claude-opus-5.5' };
    opus.name = 'Claude Opus 5.5';
    opus.status = 'ACTIVE';
    opus.schema.properties!.model = { type: 'string', const: opus.reference.provider };
    opus.schema.properties!.options.properties!.model = {
      type: 'string',
      enum: [opus.reference.model],
      default: opus.reference.model,
    };
    await page.route('**/api/aimodels?*', (route) => {
      if (catalogProvider(new URL(route.request().url())) === 'OPEN_ROUTER_CONVERSATION')
        return route.fulfill({ json: catalogPage([opus]) });
      return route.fallback();
    });
    if (existing)
      state.conversations.push({
        ...savedConversation(),
        options: { model: 'deepseek/deepseek-chat', tools: [] },
      });
    await page.goto(existing ? '/chat?conversation=101' : '/chat');
    await page.locator('#cw-draft').fill('Предложи короткую идею для рекламы чашки');
    await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
    await expect.poll(() => state.sends.length).toBe(1);
    if (existing) {
      expect(state.creates).toHaveLength(0);
      expect(state.conversations[0].model).toBe(agent.reference.provider);
      expect(state.conversations[0].options.model).toBe('deepseek/deepseek-chat');
    } else {
      expect(state.creates).toHaveLength(1);
      expect(state.creates[0]).toMatchObject({
        model: opus.reference.provider,
        options: { model: opus.reference.model },
      });
    }
  });
}

for (const savedError of [true, false]) {
  test(`content studio shows a failed request once, saved error: ${savedError}`, async ({ page }) => {
    const state = await mockApi(page);
    const conversation = savedConversation();
    conversation.options.tools = [];
    state.conversations.push(conversation);
    let posts = 0;
    await page.route('**/api/conversation/101/message', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      posts++;
      conversation.status = 'ERROR';
      if (savedError) conversation.error = { code: 'AI_VENDOR_ERROR', message: 'Provider returned error' };
      await route.fulfill({ status: 502, json: { message: 'Service unavailable' } });
    });
    await page.goto('/chat?conversation=101');
    await page.locator('#cw-draft').fill('Проверка единственного сообщения об ошибке');
    await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
    await expect(page.locator('.content-error')).toBeVisible();
    await expect(page.locator('.content-feedback.error')).toHaveCount(0);
    await expect(page.locator('#cw-draft')).toHaveValue('Проверка единственного сообщения об ошибке');
    expect(posts).toBe(1);
    await page.reload();
    await expect(page.locator('.content-error')).toBeVisible();
    await expect(page.locator('.content-feedback.error')).toHaveCount(0);
    expect(posts).toBe(1);
  });
}

test('content studio keeps an unconfirmed transport error beside the draft', async ({ page }) => {
  const state = await mockApi(page);
  const conversation = savedConversation();
  conversation.options.tools = [];
  state.conversations.push(conversation);
  let posts = 0;
  await page.route('**/api/conversation/101/message', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    posts++;
    await route.abort('failed');
  });
  await page.goto('/chat?conversation=101');
  await page.locator('#cw-draft').fill('Сохранить черновик при обрыве связи');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect(page.locator('.content-feedback.error')).toBeVisible();
  await expect(page.locator('.content-error')).toHaveCount(0);
  await expect(page.locator('#cw-draft')).toHaveValue('Сохранить черновик при обрыве связи');
  expect(posts).toBe(1);
});

test('content studio shows progress on the send button and restores the arrow after completion', async ({
  page,
}) => {
  const state = await mockApi(page);
  const conversation = { ...savedConversation(), status: 'LOADING' as IConversation['status'] };
  conversation.options.tools = [];
  state.conversations.push(conversation);
  state.messages.set(101, [
    { id: 1, role: 'USER', text: 'Подготовь идею', files: [], createdDate: file.createdDate },
  ]);
  await page.goto('/chat?conversation=101');
  const send = page.getByRole('button', { name: 'Отправить запрос', exact: true });
  await expect(send).toHaveAttribute('aria-busy', 'true');
  await expect(send.locator('.spinner')).toBeVisible();
  await expect(send).toBeDisabled();
  await expect(page.getByText('Ассистент работает…', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(send.locator('.spinner')).toBeVisible();
  await expect.poll(() => state.joinedRooms.includes('conversation101') && !!state.socket).toBe(true);
  conversation.status = 'LOADED';
  state.socket!.send(
    '42/gnosisai,' +
      JSON.stringify([
        'transportSocketEvent',
        {
          uid: crypto.randomUUID(),
          name: 'ConversationChangedEvent',
          data: { id: 101, item: { status: 'LOADED' } },
        },
      ]),
  );
  await expect(send).toHaveAttribute('aria-busy', 'false');
  await expect(send.locator('.spinner')).toHaveCount(0);
  await page.locator('#cw-draft').fill('Следующий запрос');
  await expect(send).toBeEnabled();
  expect(state.sends).toHaveLength(0);
});

for (const width of [1440, 390])
  test(`content studio attachment preview and removal ${width}`, async ({ page }, testInfo) => {
    const state = await mockApi(page);
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/chat');
    await page.getByRole('button', { name: 'Изображение', exact: true }).click();
    await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
    await selectLibraryFile(page, 'Test result');
    const tile = page.locator('.cw-files .composer-attachment');
    await expect(tile.locator('img')).toBeVisible();
    await tile.getByRole('button', { name: 'Открыть Test result', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Test result', exact: true }).locator('img')).toBeVisible();
    await page
      .getByRole('dialog', { name: 'Test result', exact: true })
      .getByRole('button', { name: 'Закрыть', exact: true })
      .click();

    await page.locator('#cw-draft').fill('Новый запрос');
    await page.screenshot({ path: testInfo.outputPath(`attachments-${width}.png`) });
    await tile.getByRole('button', { name: 'Убрать Test result', exact: true }).click();
    await expect(tile).toHaveCount(0);
    expect(state.sends).toHaveLength(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

for (const [width, id] of [
  [390, 'alibaba/wan-3.0'],
  [1440, 'bytedance/seedance-2.5'],
] as const) {
  test('shared video settings in chat ' + id, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await mockApi(page);
    const model = editingModel(catalog.find((m) => m.reference.model === id));
    const clip = {
      ...file,
      id: 41,
      name: 'Исходник',
      mime: 'video/mp4',
      type: 'VIDEO',
      path: '/original.mp4',
      size: 2000,
    };
    await page.route('**/api/aimodels?*', (route) => {
      const provider = catalogProvider(route.request().url());
      return route.fulfill({
        json: catalogResponse(
          route.request().url(),
          provider === 'OPEN_ROUTER_VIDEO'
            ? [model]
            : provider === 'OPEN_ROUTER_CONVERSATION'
              ? [agent]
              : catalog.filter((m) => m.reference.provider === provider),
        ),
      });
    });
    await page.route('**/original.mp4', (route) =>
      route.fulfill({
        contentType: 'video/mp4',
        body: readFileSync(new URL('../fixtures/video-edit-source.mp4', import.meta.url)),
      }),
    );
    await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([clip]) }));
    await page.route('**/api/file/41', (route) => route.fulfill({ json: clip }));
    await page.goto('/chat');
    await page.getByRole('button', { name: 'Видео', exact: true }).click();
    await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
    const library = page.getByRole('dialog', { name: 'Библиотека' });
    await library.getByText('Исходник', { exact: true }).click();
    await library.getByRole('button', { name: /Добавить/ }).click();
    await expect(page.locator('.cw-files .composer-attachment')).toHaveCount(1);
    await page.locator('#cw-draft').fill('Измени фон исходного видео');
    const trigger = page.locator('.model-settings-control .image-aspect-trigger').first();
    await trigger.click();
    const panel = page.getByRole('dialog', { name: 'Настройки', exact: true });
    await expect(panel.getByRole('radio', { name: 'Референс', exact: true })).toBeChecked();
    await panel.getByText('Редактировать', { exact: true }).click();
    await expect(panel.getByText('Исходное видео · 4 с · 16:9')).toBeVisible();
    await expect(panel.getByText('Пропорции кадра', { exact: true })).toHaveCount(0);
    await expect(panel.getByText('Длительность', { exact: true })).toHaveCount(0);
    await panel.getByText('Референс', { exact: true }).click();
    await expect(panel.getByText('Длительность', { exact: true })).toBeVisible();
    await panel.getByText('Редактировать', { exact: true }).click();
    await expect(panel.getByText('Исходное видео · 4 с · 16:9')).toBeVisible();
    if (width === 390) {
      await page.keyboard.press('Escape');
      await page.reload();
      await expect(page.locator('#cw-draft')).toHaveValue('Измени фон исходного видео');
      await expect(page.locator('.cw-files .composer-attachment')).toHaveCount(1);
      await trigger.click();
      await expect(panel.getByRole('radio', { name: 'Редактировать', exact: true })).toBeChecked();
      await expect(panel.getByText('Исходное видео · 4 с · 16:9')).toBeVisible();
    }
    await page.screenshot({ path: testInfo.outputPath('editing.png') });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
    await expect.poll(() => state.sends.length).toBe(1);
    expect(state.sends[0].settings.tools[0]).toMatchObject({
      uid: 'VIDEO',
      isRequired: true,
      input: { references: [{ type: 'FILE', id: 41 }], referenceMode: 'references' },
      settings: { options: { isEditing: true, duration: 4, aspectRatio: '16:9' } },
    });
  });

  test('shared image settings in chat and image ' + width, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await mockApi(page);
    const model = catalog.find((m) => m.reference.model === 'sourceful/riverflow-v2.6-pro')!;
    await page.route('**/api/aimodels?*', (route) => {
      const provider = catalogProvider(route.request().url());
      return route.fulfill({
        json: catalogResponse(
          route.request().url(),
          provider === 'OPEN_ROUTER_IMAGE' ? [model] : provider === 'OPEN_ROUTER_CONVERSATION' ? [agent] : [],
        ),
      });
    });
    const panels = [];
    for (const path of ['/image', '/chat']) {
      await page.goto(path);
      if (path === '/chat') await page.getByRole('button', { name: 'Изображение', exact: true }).click();
      await page.locator('.model-settings-control .image-aspect-trigger').first().click();
      const panel = page.getByRole('dialog', { name: 'Настройки', exact: true });
      await expect(panel).toBeVisible();
      panels.push({
        text: await panel.innerText(),
        checked: await panel.locator('[aria-checked="true"]').allTextContents(),
      });
      await panel.getByText('16:9', { exact: true }).click();
      await panel.getByText('2K', { exact: true }).click();
      await page.screenshot({ path: testInfo.outputPath(path.slice(1) + '.png') });
      await page.keyboard.press('Escape');
      if (path === '/image') {
        await submit(page);
        await expect.poll(() => state.tasks.length).toBe(1);
      } else {
        await page.locator('#cw-draft').fill('Лес у реки');
        await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
        await expect.poll(() => state.sends.length).toBe(1);
      }
    }
    expect(panels[0]).toEqual(panels[1]);
    const options = { aspectRatio: '16:9', resolution: '2K' };
    expect(state.tasks[0].options).toMatchObject(options);
    expect(state.sends[0].settings.tools[0].settings.options).toMatchObject(options);
  });
}
test('content studio binds all four Seedance references to the required VIDEO call', async ({ page }) => {
  const state = await mockApi(page);
  const seedance = structuredClone(catalog.find((m) => m.reference.model === 'bytedance/seedance-2.5')!);
  seedance.schema.properties!.task!.properties!.fileIds = {
    type: 'array',
    maxItems: 30,
    items: { type: 'integer' },
  };
  seedance.schema.properties!.task!.properties!.referenceMode = {
    type: 'string',
    enum: ['frames', 'references'],
  };
  seedance.schema.properties!.options!.properties!.inputReferences = {
    type: 'array',
    maxItems: 30,
    items: {
      type: 'object',
      properties: { url: { type: 'string' }, type: { const: 'image' } },
      required: ['url', 'type'],
    },
  };
  const files = [14, 8, 23, 6].map((id) => ({ ...file, id, name: `Фото ${id}` }));
  await page.route('**/api/aimodels?*', (route) => {
    const provider = catalogProvider(new URL(route.request().url()));
    const items =
      provider === 'OPEN_ROUTER_VIDEO'
        ? [seedance]
        : provider === 'OPEN_ROUTER_CONVERSATION'
          ? [agent]
          : catalog.filter((m) => m.reference.provider === provider);
    return route.fulfill({ json: catalogResponse(route.request().url(), items) });
  });
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination(files) }));
  await page.route(/\/api\/file\/\d+$/, (route) =>
    route.fulfill({ json: files.find((file) => file.id === Number(route.request().url().split('/').pop())) }),
  );
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Видео', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Библиотека' });
  for (const id of [14, 8, 23, 6]) {
    await picker.getByText(`Фото ${id}`, { exact: true }).click();
  }
  await expect(picker.getByRole('status')).toContainText('Выбрано: 4');
  await expect(page.locator('.cw-files .composer-attachment')).toHaveCount(0);
  await picker.getByRole('button', { name: 'Добавить (4)', exact: true }).click();
  await expect(page.locator('.cw-files .composer-attachment img')).toHaveCount(4);

  await page.locator('#cw-draft').fill('Все предметы в одной сцене');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].references).toEqual([14, 8, 23, 6].map((id) => ({ type: 'FILE', id })));
  expect(state.sends[0].settings.instructions).toContain('Режим видеореференсов: references');
  expect(state.sends[0].settings.tools[0].isRequired).not.toBe(true);
  expect(state.creates[0].options.tools[0]).not.toHaveProperty('input');
});

for (const referenceMode of ['references', 'frames'] as const)
  test(`content studio restores video ${referenceMode} without changing conditioning`, async ({ page }) => {
    const state = await mockApi(page);
    const seedance = structuredClone(catalog.find((m) => m.reference.model === 'bytedance/seedance-2.5')!);
    seedance.schema.properties!.task!.properties!.fileIds = {
      type: 'array',
      maxItems: 30,
      items: { type: 'integer' },
    };
    seedance.schema.properties!.options!.properties!.inputReferences = {
      type: 'array',
      maxItems: 30,
      items: {
        type: 'object',
        properties: { url: { type: 'string' }, type: { const: 'image' } },
        required: ['url', 'type'],
      },
    };
    const files = (referenceMode === 'references' ? [14, 8, 23, 6] : [14, 8]).map((id) => ({
      ...file,
      id,
      path: `/media/gallery-${id === 14 ? 1 : 2}.jpg`,
      name: `Source ${id}`,
    }));
    const conditioning =
      referenceMode === 'references'
        ? { inputReferences: files.map((f) => ({ url: f.path, type: 'image' })) }
        : {
            frameImages: files.map((f, i) => ({ url: f.path, type: i === 0 ? 'first_frame' : 'last_frame' })),
          };
    const generation = {
      model: seedance.reference,
      prompt: 'Historical video scene',
      options: { duration: 4, resolution: '480p', ...conditioning },
    };
    state.conversations.push(savedConversation());
    state.messages.set(101, [
      { id: 1, role: 'USER', text: 'Бриф', files, createdDate: file.createdDate },
      {
        id: 2,
        role: 'ASSISTANT',
        text: 'Готово',
        files: [
          {
            ...file,
            id: 99,
            name: 'Historical.mp4',
            type: 'VIDEO',
            mime: 'video/mp4',
            path: '/test-video.mp4',
            origin: { kind: 'GENERATION', sourceFileIds: files.map((f) => f.id), generation },
          },
        ],
        createdDate: file.createdDate,
      },
    ]);
    await page.route('**/api/aimodels?*', (route) => {
      const provider = catalogProvider(new URL(route.request().url()));
      return route.fulfill({
        json: catalogResponse(
          route.request().url(),
          provider === 'OPEN_ROUTER_VIDEO'
            ? [seedance]
            : provider === 'OPEN_ROUTER_CONVERSATION'
              ? [agent]
              : catalog.filter((m) => m.reference.provider === provider),
        ),
      });
    });
    await page.route(/\/api\/file\/\d+$/, (route) =>
      route.fulfill({ json: files.find((f) => f.id === Number(route.request().url().split('/').pop())) }),
    );
    await page.goto('/chat?conversation=101');
    await page.getByRole('button', { name: 'Использовать параметры', exact: true }).click();
    await expect(page.locator('#cw-draft')).toHaveValue(generation.prompt);
    await expect(page.locator('.cw-files .composer-attachment')).toHaveCount(files.length);
    await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
    await expect.poll(() => state.sends.length).toBe(1);
    expect(state.sends[0].references).toEqual(files.map((f) => ({ type: 'FILE', id: f.id })));
    expect(state.sends[0].settings.instructions).toContain(`Режим видеореференсов: ${referenceMode}`);
  });

for (const restored of [false, true])
  test(`content studio keeps writer disabled and hidden, restored draft: ${restored}`, async ({ page }) => {
    const state = await mockApi(page);
    if (restored)
      await page.addInitScript(() =>
        localStorage.setItem(
          'genfactory.draft.v1.7.content-studio.new',
          JSON.stringify({
            version: 1,
            at: new Date().toISOString(),
            value: { mode: 'video', writer: true, draft: 'Старый черновик' },
          }),
        ),
      );
    await page.goto('/chat');
    if (restored) await expect(page.locator('#cw-draft')).toHaveValue('');
    await page.getByRole('button', { name: 'Видео', exact: true }).click();
    await expect(page.getByRole('switch', { name: 'Сценарист', exact: true })).toHaveCount(0);
    await page.locator('#cw-draft').fill('Чашка вращается');
    await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
    await expect.poll(() => state.sends.length).toBe(1);
    expect(state.sends[0].settings.tools[0]).toMatchObject({ uid: 'VIDEO' });
    expect(state.sends[0].settings.isToolsDisabled).not.toBe(true);
    expect(state.sends[0].text).not.toContain('[Genfactory:script]');
    await page.reload();
  });

for (const width of [1440, 390])
  test(`studio agent question choices survive reload and preserve the request ${width}`, async ({
    page,
  }, testInfo) => {
    const state = await mockApi(page);
    await page.setViewportSize({ width, height: 1000 });
    const context = {
      uid: 'VIDEO',
      settings: {
        model: catalog.find((m) => m.reference.model === 'bytedance/seedance-2.5')!.reference,
        options: { duration: 4, resolution: '480p' },
        isLockSelection: true,
      },
      input: { fileIds: [12], referenceMode: 'references' },
    };
    const question = {
      kind: 'question',
      question: 'На чём сделать акцент?',
      choices: ['На товаре', 'На атмосфере', 'На подарке'],
      allowAuto: true,
      context,
    };
    state.conversations.push({
      ...savedConversation(),
      tags: ['genfactory', 'content-studio'],
      options: { model: agent.reference.model, tools: [{ uid: context.uid, settings: context.settings }] },
    });
    state.messages.set(101, [
      {
        id: 1,
        role: 'USER',
        text: withStudioContext('Сделай рекламу чашки', context as any),
        files: [file],
        createdDate: file.createdDate,
      },
      {
        id: 2,
        role: 'ASSISTANT',
        text: '[Genfactory:studio-question:v1]\n' + JSON.stringify({ ...question, context: undefined }),
        createdDate: file.createdDate,
      },
    ]);
    await page.goto('/chat?conversation=101');
    await page.reload();
    const card = page.getByRole('group', { name: question.question });
    await expect(card).toBeVisible();
    await expect(card.getByRole('radio', { name: 'Выбери сам', exact: true })).toBeVisible();
    await expect(page.locator('.cw-thread')).not.toContainText('[Genfactory:studio-question');
    await expect(card).toContainText('Seedance 2.5');
    const gaps = await card.evaluate((element) => {
      const heading = element.querySelector('.studio-question-heading')!.getBoundingClientRect();
      const [first, second] = Array.from(element.querySelectorAll('.msg-choice'), (row) =>
        row.getBoundingClientRect(),
      );
      return [first.top - heading.bottom, second.top - first.bottom];
    });
    expect(gaps).toEqual([8, 8]);
    await page.screenshot({ path: testInfo.outputPath(`studio-question-${width}.png`) });
    await card.getByRole('radio', { name: 'На товаре', exact: true }).locator('..').click();
    expect(state.sends).toHaveLength(0);
    await card.getByRole('button', { name: 'Выбрать этот вариант' }).evaluate((button) => {
      (button as HTMLButtonElement).click();
      (button as HTMLButtonElement).click();
    });
    await expect.poll(() => state.sends.length).toBe(1);
    expect(state.sends[0].settings).not.toHaveProperty('studioAnswerTo');
    expect(state.sends[0].settings.tools[0]).toEqual({ uid: context.uid, settings: context.settings });
    expect(state.sends[0].text).not.toContain('[Genfactory:studio-context');
    expect(state.sends[0].references).toEqual([12].map((id) => ({ type: 'FILE', id })));
    await expect(card.getByRole('radio', { name: 'На товаре', exact: true })).toBeDisabled();
    expect(state.sends).toHaveLength(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

test('studio agent factual question allows a custom answer but no automatic decision', async ({ page }) => {
  const state = await mockApi(page);
  const context = {
    uid: 'IMAGE',
    settings: {
      model: catalog.find((m) => m.reference.provider === 'OPEN_ROUTER_IMAGE')!.reference,
      isLockSelection: true,
      options: {},
    },
    input: { request: { task: { fileIds: [] } }, isDrawNew: true },
  };
  const question = {
    kind: 'question',
    question: 'Какую цену указать?',
    choices: ['Без цены', 'Место для цены'],
    allowAuto: false,
    context,
  };
  state.conversations.push({
    ...savedConversation(),
    tags: ['content-studio'],
    options: { model: agent.reference.model, tools: [{ uid: 'IMAGE', settings: context.settings }] },
  });
  state.messages.set(101, [
    { id: 1, role: 'USER', text: 'Нужен баннер с ценой', createdDate: file.createdDate },
    {
      id: 2,
      role: 'ASSISTANT',
      text: '[Genfactory:studio-question:v1]\n' + JSON.stringify(question),
      createdDate: file.createdDate,
    },
  ]);
  await page.goto('/chat?conversation=101');
  const card = page.getByRole('group', { name: question.question });
  await expect(card).toBeVisible();
  await expect(card.getByRole('radio', { name: 'Выбери сам' })).toHaveCount(0);
  await card.getByText('Свой вариант', { exact: true }).click();
  const input = card.getByRole('textbox', { name: 'Свой ответ' });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await input.evaluate((el) => {
        const row = el.closest('.msg-choice')!.getBoundingClientRect();
        const bounds = el.getBoundingClientRect();
        return Math.abs(bounds.left - row.left - (row.right - bounds.right));
      }),
    ).toBeLessThan(1);
  }
  await input.fill('Цена 1500 рублей');
  await card.getByRole('button', { name: 'Выбрать этот вариант', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].text).toContain('Цена 1500 рублей');
  expect(state.sends[0].settings).not.toHaveProperty('studioAnswerTo');
});

test('studio agent historical question cannot trigger another generation', async ({ page }) => {
  const state = await mockApi(page);
  const context = {
    uid: 'VIDEO',
    settings: {
      model: catalog.find((m) => m.reference.provider === 'OPEN_ROUTER_VIDEO')!.reference,
      isLockSelection: true,
    },
    input: { fileIds: [] },
  };
  const question = {
    kind: 'question',
    question: 'Какой фон?',
    choices: ['Светлый', 'Тёмный'],
    allowAuto: true,
    context,
  };
  state.conversations.push({ ...savedConversation(), tags: ['content-studio'] });
  state.messages.set(101, [
    {
      id: 1,
      role: 'ASSISTANT',
      text: '[Genfactory:studio-question:v1]\n' + JSON.stringify(question),
      createdDate: file.createdDate,
    },
    { id: 2, role: 'USER', text: 'Светлый', createdDate: file.createdDate },
    { id: 3, role: 'ASSISTANT', text: 'Готово.', files: [file], createdDate: file.createdDate },
  ]);
  await page.goto('/chat?conversation=101');
  const card = page.getByRole('group', { name: question.question });
  await expect(card.getByRole('radio', { name: 'Светлый', exact: true })).toBeDisabled();
  await expect(card.getByRole('textbox', { name: 'Свой ответ' })).toBeDisabled();
  expect(state.sends).toHaveLength(0);
});

test('studio blocks attachment removal during a pending request and clears accepted references', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  await page.goto('/chat?conversation=101');
  await page.getByRole('button', { name: 'Изображение', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  let release!: () => void;
  const wait = new Promise<void>((r) => {
    release = r;
  });
  let sent = false;
  await page.route('**/api/conversation/101/message', async (route) => {
    if (route.request().method() === 'POST') {
      sent = true;
      await wait;
    }
    await route.fallback();
  });
  await page.locator('#cw-draft').fill('Измени фон');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => sent).toBe(true);
  await expect(page.locator('.cw-thread .as-bubble img[alt="Test result"]')).toBeVisible();
  const tile = page.locator('.cw-files .composer-attachment');
  const remove = tile.getByRole('button', { name: 'Убрать Test result', exact: true });
  await expect(remove).toBeDisabled();
  await expect(remove).toHaveCSS('opacity', '0.4');
  await expect(remove).toHaveCSS('cursor', 'default');
  await tile.getByRole('button', { name: 'Открыть Test result', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Test result', exact: true }).locator('img')).toBeVisible();
  await page
    .getByRole('dialog', { name: 'Test result', exact: true })
    .getByRole('button', { name: 'Закрыть', exact: true })
    .click();
  await expect(tile).toHaveCount(1);
  release();
  await expect.poll(() => state.sends.length).toBe(1);
  await expect(tile).toHaveCount(0);
  await expect(page.locator('#cw-draft')).toHaveValue('');
  expect(state.sends[0].references).toEqual([12].map((id) => ({ type: 'FILE', id })));
  await page.reload();
  await expect(page.locator('.cw-files')).toHaveCount(0);
});

test('studio clears new conversations and removes restored existing references permanently', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  await page.goto('/chat?conversation=101');
  // Wait for project/model restoration before testing edits to its saved draft.
  await expect(page.locator('.cw-model')).toContainText('Riverflow V2.6 Pro');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('genfactory.draft.v1.7.content-studio.101') || 'null')?.value
            .selectedModel,
      ),
    )
    .toBe('OPEN_ROUTER_IMAGE:sourceful/riverflow-v2.6-pro');
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await page.locator('#cw-draft').fill('Старый текст');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('genfactory.draft.v1.7.content-studio.101') || ''))
    .toContain('Test result');
  await page.reload();
  const remove = page.getByRole('button', { name: 'Убрать Test result', exact: true });
  await expect(remove).toBeEnabled();
  await remove.click();
  await expect(page.locator('.cw-files')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.cw-files')).toHaveCount(0);
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await page.locator('a.gf-nav-item[href="/chat"]').first().click();
  await expect(page.locator('#cw-draft')).toHaveValue('');
  await expect(page.locator('.cw-files')).toHaveCount(0);
  await page.locator('#cw-draft').fill('Еще один черновик');
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await page.locator('a.gf-nav-item[href="/chat"]').first().click();
  await expect(page.locator('#cw-draft')).toHaveValue('');
  await expect(page.locator('.cw-files')).toHaveCount(0);
  await page.locator('#cw-draft').fill(Array(20).fill('Длинная строка').join('\n'));
  const dimensions = await page.locator('#cw-draft').evaluate((el) => ({
    line: parseFloat(getComputedStyle(el).lineHeight),
    height:
      el.clientHeight -
      parseFloat(getComputedStyle(el).paddingTop) -
      parseFloat(getComputedStyle(el).paddingBottom),
    scroll: el.scrollHeight,
  }));
  expect(dimensions.height).toBeLessThanOrEqual(dimensions.line * 8 + 1);
  expect(dimensions.scroll).toBeGreaterThan(dimensions.height);
  await page.screenshot({ path: testInfo.outputPath('compact-composer.png') });
  expect(state.sends).toHaveLength(0);
});

test('studio can remove a restored reference while metadata is delayed without resurrecting it', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  await page.goto('/chat?conversation=101');
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('genfactory.draft.v1.7.content-studio.101')))
    .toContain('Test result');
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/file/12', async (route) => {
    await gate;
    await route.fulfill({ json: file });
  });
  const requested = page.waitForRequest('**/api/file/12');
  await page.reload();
  await requested;
  const remove = page.getByRole('button', { name: 'Убрать Test result', exact: true });
  await expect(remove).toBeEnabled();
  await remove.click();
  await expect(page.locator('.cw-files')).toHaveCount(0);
  release();
  await expect(page.getByRole('button', { name: 'Добавить файл', exact: true })).toBeEnabled();
  await page.reload();
  await expect(page.locator('.cw-files')).toHaveCount(0);
});

for (const mime of ['text/plain', 'text/markdown'])
  test(`history opens a generated ${mime} document as text`, async ({ page }) => {
    const state = await mockApi(page);
    const text = '# План\n<script>Только текст</script>\nПоследняя строка.';
    const document = {
      ...file,
      type: 'DOCUMENT',
      mime,
      name: mime === 'text/plain' ? 'План.txt' : 'План.md',
    };
    state.conversations.push(savedConversation());
    state.messages.set(101, [
      { id: 2, role: 'ASSISTANT', text: 'Готово', createdDate: file.createdDate, files: [document] },
    ]);
    await page.route('**/api/file/12', (route) => route.fulfill({ json: document }));
    await page.route('**/api/file/12/text', (route) => route.fulfill({ json: { text } }));
    await page.route('**/api/file/12/content', (route) => route.fulfill({ contentType: mime, body: text }));
    await page.goto('/history');
    await page.getByRole('button', { name: 'Открыть результат Saved creative work', exact: true }).click();
    await expect(page.getByRole('dialog', { name: document.name })).toBeVisible();
    await expect(page.locator('.file-text-preview')).toHaveText(text);
    await expect(page.locator('.file-text-preview script')).toHaveCount(0);
    await expect(
      page.getByText('В этой беседе пока нет готового изображения или видео.', { exact: true }),
    ).toHaveCount(0);
    expect(state.sends).toHaveLength(0);
    expect(state.edits).toHaveLength(0);
  });

for (const width of [1440, 390])
  test(`all attachment editors share compact previews at ${width}`, async ({ page }) => {
    test.setTimeout(180_000);
    const state = await mockAudio(page);
    await page.setViewportSize({ width, height: 1000 });
    let source = file;
    await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([source]) }));
    const routes = [
      ['/chat', 'Добавить файл'],
      ['/image', 'Добавить изображение'],
      ['/video', 'Добавить кадр'],
      ['/agent', 'Добавить изображение'],
      ['/prompt', 'Добавить изображение или видео'],
      ['/script', 'Из библиотеки'],
      ['/audio?mode=stt', 'Из библиотеки'],
      ['/image?studio=advanced', 'Из библиотеки'],
      ['/video?studio=advanced', 'Из библиотеки'],
    ];
    for (const [path, button] of routes) {
      source = path.startsWith('/audio') ? { ...file, type: 'AUDIO', mime: 'audio/wav' } : file;
      await page.goto(path);
      await page.getByRole('button', { name: button, exact: true }).first().click();
      await selectLibraryFile(page, 'Test result');
      const attachment = page.locator('.composer-attachment').first();
      await expect(attachment).toBeVisible();
      await expect(attachment).toBeInViewport();
      await expect(attachment.locator('.composer-attachment-caption')).toHaveCSS('white-space', 'nowrap');
      await expect(attachment.getByRole('button', { name: 'Убрать Test result', exact: true })).toBeEnabled();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

      await attachment.locator('.composer-attachment-caption').click();
      const viewer = page.getByRole('dialog', { name: 'Test result', exact: true });
      await expect(viewer).toBeVisible();
      await expect(attachment).toHaveCount(1);
      await viewer.getByRole('button', { name: 'Закрыть', exact: true }).click();
      await expect(viewer).toHaveCount(0);
      await attachment.getByRole('button', { name: 'Убрать Test result', exact: true }).click();
      await expect(page.locator('.composer-attachment')).toHaveCount(0);
    }
    expect(state.sends).toHaveLength(0);
  });

test('studio preserves attachments and text when sending fails', async ({ page }) => {
  await mockApi(page);
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Изображение', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await page.locator('#cw-draft').fill('Сохрани материалы при ошибке отправки');
  await page.route('**/api/conversation/*/message', async (route) => {
    if (route.request().method() === 'POST')
      return route.fulfill({ status: 500, json: { message: 'Сбой отправки' } });
    await route.fallback();
  });
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Сервис временно недоступен');
  await expect(page.locator('#cw-draft')).toHaveValue('Сохрани материалы при ошибке отправки');
  await expect(page.locator('.cw-files .composer-attachment')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Убрать Test result', exact: true })).toBeEnabled();
});

test('local attachments use the shared viewer without requesting an unsaved file from the API', async ({
  page,
}) => {
  const state = await mockApi(page);
  const reads: string[] = [];
  page.on('request', (request) => {
    if (/\/api\/file\//.test(new URL(request.url()).pathname)) reads.push(request.url());
  });
  await page.goto('/chat');
  await page.locator('input[type=file]').setInputFiles({
    name: 'local.jpg',
    mimeType: 'image/jpeg',
    buffer: readFileSync(new URL('../../public/media/gallery-1.jpg', import.meta.url)),
  });
  const tile = page.locator('.cw-files .composer-attachment');
  await expect(tile).toHaveCount(1);
  await tile.locator('.composer-attachment-caption').click();
  const viewer = page.getByRole('dialog', { name: 'local.jpg', exact: true });
  await expect(viewer.locator('.media-preview img')).toBeVisible();
  await openViewerActions(page);
  await expect(viewer.getByRole('button', { name: 'Создать превью', exact: true })).toHaveCount(0);
  await expect(viewer.getByRole('button', { name: 'Скачать файл', exact: true })).toBeVisible();
  await Promise.all([
    page.waitForEvent('download'),
    viewer.getByRole('button', { name: 'Скачать файл', exact: true }).click(),
  ]);
  await expect(tile).toHaveCount(1);
  expect(state.sends).toHaveLength(0);
  await viewer.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expect(tile).toHaveCount(1);
  await tile.getByRole('button', { name: 'Убрать local.jpg', exact: true }).click();
  await expect(tile).toHaveCount(0);
  expect(reads).toEqual([]);
  expect(state.uploads).toBe(0);
  expect(state.sends).toHaveLength(0);
});

test('studio continues an older chair brief with a historical photo while the composer stays empty', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push({ ...savedConversation(), history: 32, isConsiderHistory: true });
  state.messages.set(101, [
    {
      id: 1,
      role: 'USER',
      text: '[Genfactory:script]\nСделай постер этого кресла',
      files: [file],
      createdDate: file.createdDate,
    },
    {
      id: 2,
      role: 'ASSISTANT',
      text: 'Кресло чёрное, с деревянной отделкой.',
      createdDate: file.createdDate,
    },
  ]);
  await page.goto('/chat?conversation=101');
  await expect(page.locator('.cw-files')).toHaveCount(0);
  await page.locator('#cw-draft').fill('Сделай рекламный постер этого кресла по прежнему фото');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  const body = state.sends[0];
  expect(body.text).not.toContain('[Genfactory:studio-context');
  expect(body.references).toEqual([].map((id) => ({ type: 'FILE', id })));
  expect(body.settings.tools[0].isRequired).toBeUndefined();
  expect(body.settings.tools[0].input).toBeUndefined();
  expect(state.edits.some((edit) => edit.system?.includes('Каталог references'))).toBe(true);
  await expect(page.locator('.cw-files')).toHaveCount(0);
});

for (const legacy of [false, true])
  test(`studio only offers image and video, legacy presentation draft: ${legacy}`, async ({
    page,
  }, testInfo) => {
    const state = await mockApi(page);
    if (legacy) {
      state.conversations.push(savedConversation());
      await page.addInitScript(() =>
        localStorage.setItem(
          'genfactory.draft.v1.7.content-studio.101',
          JSON.stringify({
            version: 1,
            at: new Date().toISOString(),
            value: {
              mode: 'presentation',
              selectedModel: 'OPEN_ROUTER_CONVERSATION:old-text-model',
              draft: 'Сохранённый текст',
              templateIds: ['presentation:startup'],
              appliedTemplate: 'Startup',
            },
          }),
        ),
      );
    }
    await page.goto(legacy ? '/chat?conversation=101' : '/chat');
    const modes = page.getByRole('group', { name: 'Вид генерации', exact: true });
    await expect(modes.getByRole('button')).toHaveCount(2);
    await expect(modes.getByRole('button', { name: 'Презентация', exact: true })).toHaveCount(0);
    await expect(modes.getByRole('button', { name: 'Изображение', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('.cw-card[data-kind=slides]')).toHaveCount(0);
    if (legacy) {
      await expect(page.locator('#cw-draft')).toHaveValue('Сохранённый текст');
      await expect(page.locator('.cw-files')).toHaveCount(0);
    }
    await page.screenshot({ path: testInfo.outputPath(`two-modes-${legacy}.png`) });
    expect(state.sends).toHaveLength(0);
    expect(state.creates).toHaveLength(0);
  });

test('answering a legacy question recovers the older photo without changing the selected model', async ({
  page,
}) => {
  const state = await mockApi(page);
  const model = catalog.find((item) => item.reference.provider === 'OPEN_ROUTER_IMAGE')!;
  const context = {
    uid: 'IMAGE' as const,
    settings: { model: model.reference, options: {}, isLockSelection: true },
    input: { request: { task: { fileIds: [] } }, isDrawNew: true },
  };
  const question = {
    kind: 'question',
    question: 'Добавить надписи?',
    choices: ['Без надписей', 'Укажу текст'],
    allowAuto: false,
  };
  state.conversations.push({ ...savedConversation(), history: 32, isConsiderHistory: true });
  state.messages.set(101, [
    { id: 1, role: 'USER', text: 'Исходное кресло', files: [file], createdDate: file.createdDate },
    { id: 2, role: 'ASSISTANT', text: 'Принято', createdDate: file.createdDate },
    { id: 3, role: 'USER', text: withStudioContext('Сделай постер', context), createdDate: file.createdDate },
    {
      id: 4,
      role: 'ASSISTANT',
      text: '[Genfactory:studio-question:v1]\n' + JSON.stringify(question),
      createdDate: file.createdDate,
    },
  ]);
  await page.goto('/chat?conversation=101');
  await page
    .getByRole('group', { name: question.question })
    .getByRole('radio', { name: 'Без надписей', exact: true })
    .check();
  await page.getByRole('button', { name: 'Выбрать этот вариант' }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  const sent = state.sends[0];
  expect(sent.references).toEqual([].map((id) => ({ type: 'FILE', id })));
  expect(sent.settings.tools[0]).toEqual({ uid: 'IMAGE', settings: context.settings });
  expect(sent.text).not.toContain('[Genfactory:studio-context');
  expect(sent.settings.tools[0].input).toBeUndefined();
});

test('a socket event refreshes its conversation without refetching the other open thread', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation(), { ...savedConversation(102), name: 'Second work' });
  state.messages.set(101, [
    { id: 1, role: 'ASSISTANT', text: 'First thread', createdDate: file.createdDate },
  ]);
  state.messages.set(102, [
    { id: 2, role: 'ASSISTANT', text: 'Second thread', createdDate: file.createdDate },
  ]);
  const reads = new Map<number, number>();
  page.on('request', (request) => {
    const match = new URL(request.url()).pathname.match(/^\/api\/conversation\/(\d+)\/message$/);
    if (match && request.method() === 'GET')
      reads.set(Number(match[1]), (reads.get(Number(match[1])) || 0) + 1);
  });
  await page.goto('/chat?conversation=101');
  await expect(page.getByText('First thread', { exact: true })).toBeVisible();
  await expect.poll(() => state.joinedRooms.includes('conversation101')).toBe(true);
  await navigateLegacyRoute(page, '/chat?conversation=102');
  await expect(page.getByText('Second thread', { exact: true })).toBeVisible();
  await expect.poll(() => state.joinedRooms.includes('conversation102')).toBe(true);
  // Settle both connection and room-join reconciliation before measuring an isolated event.
  await page.waitForTimeout(5500);
  const baseline = reads.get(102);
  state.messages.set(101, [
    { id: 3, role: 'ASSISTANT', text: 'First updated', createdDate: file.createdDate },
  ]);
  const refreshed = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/conversation',
  );
  state.socket!.send(
    '42/gnosisai,' +
      JSON.stringify([
        'transportSocketEvent',
        {
          uid: crypto.randomUUID(),
          name: 'ConversationMessageAddedEvent',
          data: { id: 101 },
        },
      ]),
  );
  await refreshed;
  await page.waitForTimeout(200);
  expect(reads.get(102)).toBe(baseline);
  await navigateLegacyRoute(page, '/chat?conversation=101');
  await expect(page.getByText('First updated', { exact: true })).toBeVisible();
  expect(state.sends).toHaveLength(0);
});

test('home mode cards link to the three editors', async ({ page }) => {
  await mockApi(page, false);
  await page.goto('/');
  const modes = page.getByRole('region', { name: 'Режимы работы' });
  await expect(modes.getByRole('link')).toHaveCount(3);
  await expect(modes.getByRole('link', { name: 'Создать в студии' })).toHaveAttribute('href', '/chat');
  await expect(modes.getByRole('link', { name: 'Создать изображение' })).toHaveAttribute('href', '/image');
  await expect(modes.getByRole('link', { name: 'Создать видео' })).toHaveAttribute('href', '/video');
});

test('late studio request failure does not appear in another conversation', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation(101), savedConversation(102));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let entered = false;
  await page.route('**/api/conversation/101/message', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    entered = true;
    await gate;
    await route.fulfill({ status: 500, json: { message: 'Late provider failure' } });
  });
  await page.goto('/chat?conversation=101');
  await page.locator('#cw-draft').fill('First conversation request');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => entered).toBe(true);
  await page.evaluate(() => {
    history.pushState({ key: 'another-project' }, '', '/chat?conversation=102');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page).toHaveURL(/conversation=102/);
  const completed = page.waitForResponse(
    (response) =>
      response.url().endsWith('/conversation/101/message') && response.request().method() === 'POST',
  );
  release();
  await completed;
  await expect(page.locator('#cw-draft')).toBeEnabled();
  await expect(page.locator('.content-feedback.error')).toHaveCount(0);
  await expect(page.locator('.content-error')).toHaveCount(0);
  await expect(page.locator('#cw-draft')).toHaveValue('');
});

test('library multiselect preserves selection across folders and supports deselection and cancellation', async ({
  page,
}, testInfo) => {
  await mockApi(page);
  const folder = {
    ...file,
    id: 30,
    uid: 'folder',
    name: 'Папка',
    type: 'DIRECTORY',
    mime: 'application/x-directory',
  };
  const second = { ...file, id: 13, name: 'Второе фото', directory: 'folder' };
  const third = { ...file, id: 14, name: 'Третье фото' };
  await page.route('**/api/aimodels?*', (route) => {
    const provider = catalogProvider(new URL(route.request().url()));
    const items =
      provider === 'OPEN_ROUTER_CONVERSATION'
        ? [agent]
        : catalog
            .filter((item) => item.reference.provider === provider)
            .map((item) => {
              const copy = structuredClone(item);
              if (copy.schema.properties?.task?.properties?.fileIds)
                copy.schema.properties.task.properties.fileIds.maxItems = 2;
              return copy;
            });
    return route.fulfill({ json: catalogResponse(route.request().url(), items) });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  let listReads = 0;
  await page.route('**/api/file?*', (route) => {
    listReads++;
    const conditions = JSON.parse(new URL(route.request().url()).searchParams.get('conditions') || '{}');
    return route.fulfill({
      json: pagination(conditions.directory === 'folder' ? [second] : [file, folder, third]),
    });
  });
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Изображение', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Библиотека' });
  await expect(picker.getByRole('button', { name: 'Добавить (0)' })).toBeDisabled();
  const first = picker.locator('.library-card').filter({ hasText: 'Test result' });
  await expect(first).toBeVisible();
  const initialReads = listReads;
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await first.click();
  expect(listReads).toBe(initialReads);
  await picker.locator('.library-card').filter({ hasText: 'Папка' }).click();
  await picker.getByText('Второе фото', { exact: true }).click();
  await expect(picker.getByRole('status')).toContainText('Выбрано: 2');
  await picker.getByRole('button', { name: 'Корень библиотеки', exact: true }).click();
  await picker.getByText('Третье фото', { exact: true }).click();
  await expect(picker.getByRole('alert')).toContainText('Можно добавить ещё файлов: 2');
  await expect(picker.getByRole('status')).toContainText('Выбрано: 2');
  await page.screenshot({ path: testInfo.outputPath('library-multiselect.png') });
  await picker.getByRole('button', { name: 'Добавить (2)' }).click();
  await expect(page.locator('.cw-files .composer-attachment')).toHaveCount(2);
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  await expect(picker.locator('.library-card').filter({ hasText: 'Test result' })).toBeDisabled();
  await picker.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expect(page.locator('.cw-files .composer-attachment')).toHaveCount(2);
});

for (const limit of [1, 2]) {
  test(`library selects immediately when only one slot is available, limit ${limit}`, async ({ page }) => {
    await mockApi(page);
    const second = { ...file, id: 13, name: 'Второе фото' };
    await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([file, second]) }));
    await page.route('**/api/aimodels?*', (route) => {
      const provider = catalogProvider(new URL(route.request().url()));
      const items =
        provider === 'OPEN_ROUTER_CONVERSATION'
          ? [agent]
          : catalog
              .filter((item) => item.reference.provider === provider)
              .map((item) => {
                const model = structuredClone(item);
                if (model.schema.properties?.task?.properties?.fileIds)
                  model.schema.properties.task.properties.fileIds.maxItems = limit;
                return model;
              });
      return route.fulfill({ json: catalogResponse(route.request().url(), items) });
    });
    await page.goto('/chat');
    await page.getByRole('button', { name: 'Изображение', exact: true }).click();
    await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
    const picker = page.getByRole('dialog', { name: 'Библиотека' });
    if (limit === 2) {
      await selectLibraryFile(page, 'Test result');
      await expect(page.locator('.cw-files .composer-attachment')).toHaveCount(1);
      await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
    }
    await expect(picker.locator('.file-select-mark')).toHaveCount(0);
    await expect(picker.locator('.library-selection-bar')).toHaveCount(0);
    await picker.getByText('Второе фото', { exact: true }).click();
    await expect(picker).not.toBeVisible();
    await expect(page.locator('.cw-files .composer-attachment')).toHaveCount(limit);
  });
}

for (const width of [1440, 390]) {
  test(`history identifies content studio conversations without invented counts ${width}`, async ({
    page,
  }, testInfo) => {
    const state = await mockApi(page);
    const studio = {
      ...savedConversation(101),
      name: 'Проект студии',
      tags: ['genfactory', 'content-studio'],
      status: 'LOADING' as const,
    };
    state.conversations.push(studio, { ...savedConversation(102), name: 'Обычная беседа', tags: ['chat'] });
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/history');
    const card = page.locator('.history-card').filter({ hasText: 'Проект студии' });
    await expect(card.locator('.history-source')).toHaveText('Студия контента');
    await expect(card.locator('.history-status')).toContainText('В работе');
    await expect(card.locator('.history-card-link')).toHaveAccessibleDescription(/Модель генерации:/);
    await expect(
      page.locator('.history-card').filter({ hasText: 'Обычная беседа' }).locator('.history-source'),
    ).toHaveCount(0);
    const badge = await card.locator('.history-source').boundingBox();
    const status = await card.locator('.history-status').boundingBox();
    expect(status!.y).toBeGreaterThanOrEqual(badge!.y + badge!.height);
    await page.screenshot({ path: testInfo.outputPath(`history-source-${width}.png`) });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  });
}

for (const existing of [true, false]) {
  test(`studio clears submitted draft when the user message appears before reply and HTTP completion, existing ${existing}`, async ({
    page,
  }) => {
    const state = await mockApi(page);
    if (existing) {
      state.conversations.push(savedConversation());
      state.messages.set(101, [
        { id: 1, role: 'USER', text: 'Предыдущий запрос', createdDate: file.createdDate },
        { id: 2, role: 'ASSISTANT', text: 'Предыдущий ответ', createdDate: file.createdDate },
      ]);
    }
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let sent: any;
    let id = 0;
    await page.route(/\/api\/conversation\/\d+\/message(?:\?.*)?$/, async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      sent = route.request().postDataJSON();
      id = Number(new URL(route.request().url()).pathname.split('/')[3]);
      await gate;
      await route.fulfill({ json: state.messages.get(id)!.at(-1) });
    });
    await page.goto(existing ? '/chat?conversation=101' : '/chat');
    await page.getByRole('button', { name: 'Изображение', exact: true }).click();
    await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
    await selectLibraryFile(page, 'Test result');
    await page.locator('#cw-draft').fill('Измени фон');
    await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
    await expect.poll(() => !!sent && state.joinedRooms.includes(`conversation${id}`)).toBe(true);
    const emit = () =>
      state.socket!.send(
        '42/gnosisai,' +
          JSON.stringify([
            'transportSocketEvent',
            { uid: crypto.randomUUID(), name: 'ConversationMessageAddedEvent', data: { id } },
          ]),
      );
    if (existing) {
      state.messages.get(id)![0].text = sent.text;
      emit();
      await expect(page.getByText('Предыдущий ответ', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Отправить запрос', exact: true })).toBeDisabled();
      await expect(page.locator('.cw-files .composer-attachment')).toHaveCount(1);
    }
    state.messages.set(id, [
      ...(state.messages.get(id) || []),
      { id: 3, role: 'USER', text: sent.text, files: [file], createdDate: file.createdDate },
    ]);
    emit();
    await expect(page.locator('#cw-draft')).toHaveValue('');
    await expect(page.locator('.cw-files .composer-attachment')).toHaveCount(0);
    await expect(page.getByText('Новый результат готов', { exact: true })).toHaveCount(0);
    state.messages.get(id)!.push({
      id: 4,
      role: 'ASSISTANT',
      text: 'Новый результат готов',
      files: [{ ...file, id: 99 }],
      createdDate: file.createdDate,
    });
    emit();
    await expect(page.getByText('Новый результат готов', { exact: true })).toBeVisible();
    release();
    await expect(page.locator('#cw-draft')).toBeEnabled();
    await page.reload();
    await expect(page.locator('#cw-draft')).toHaveValue('');
    await expect(page.locator('.cw-files .composer-attachment')).toHaveCount(0);
  });
}

for (const isLink of [false, true]) {
  test(`library action downloads original file, link ${isLink}`, async ({ page }) => {
    await mockApi(page);
    const source = { ...file, name: 'original.png' };
    const item = isLink ? { ...source, id: 15, name: 'Alias', type: 'LINK', linkTo: 12 } : source;
    const folder = { ...file, id: 30, name: 'Folder', type: 'DIRECTORY' };
    await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([item, folder]) }));
    await page.route('**/api/file/12', (route) => route.fulfill({ json: source }));
    let downloads = 0;
    await page.route('**/api/file/12/content', (route) => {
      downloads++;
      return route.fulfill({ contentType: 'image/png', body: 'test-image' });
    });
    await page.goto('/library');
    await page.getByLabel(`Действия с «${item.name}»`, { exact: true }).click();
    const saved = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Скачать файл', exact: true }).click();
    expect((await saved).suggestedFilename()).toBe('original.png');
    expect(downloads).toBe(1);
    await page.getByLabel('Действия с «Folder»', { exact: true }).click();
    await expect(
      page.locator('details[open]').getByRole('button', { name: 'Скачать файл', exact: true }),
    ).toHaveCount(0);
  });
}

test('artifacts reuse file and conversation cards with colliding IDs and open existing viewers', async ({
  page,
}, testInfo) => {
  const state = await mockApi(page);
  const artifactFile = {
    ...file,
    name: 'Очень длинное название созданного изображения с лампой для карточки товара в интернет-магазине.png',
    origin: {
      kind: 'GENERATION',
      sourceFileIds: [],
      generation: {
        model: catalog.find((model) => model.reference.provider === 'OPEN_ROUTER_IMAGE')!.reference,
        prompt: 'Лампа в кабинете',
        options: {},
      },
    },
  };
  const conversation = {
    ...savedConversation(12),
    tags: ['content-studio'],
    name: 'Очень длинное название беседы о создании рекламы настольной лампы',
  };
  state.conversations.push(conversation);
  let fileReads = 0;
  let conversationReads = 0;
  await page.route('**/api/file/12', (route) => {
    fileReads++;
    return route.fulfill({ json: artifactFile });
  });
  await page.route('**/api/conversation/12', (route) => {
    conversationReads++;
    return route.fulfill({ json: conversation });
  });
  await page.route('**/api/artifact?*', (route) =>
    route.fulfill({
      json: pagination([
        {
          id: 12,
          type: 'FILE',
          fileType: 'IMAGE',
          userId: 7,
          name: artifactFile.name,
          generation: artifactFile.origin.generation,
          preview: { image: { status: 'READY', url: file.path } },
          mime: file.mime,
          size: 12,
          createdDate: file.createdDate,
          activityDate: file.createdDate,
        },
        {
          id: 12,
          type: 'CONVERSATION',
          messageCount: 12,
          userId: 7,
          name: conversation.name,
          status: 'LOADED',
          workspace: 'CONTENT_STUDIO',
          createdDate: file.createdDate,
          activityDate: file.createdDate,
          isArchived: false,
          isFavorite: false,
        },
      ]),
    }),
  );
  await page.goto('/artifacts');
  await expect(page.locator('.file-entry .library-card')).toHaveCount(1);
  await expect(page.locator('.history-card')).toHaveCount(1);
  await expect(page.getByText('Студия контента', { exact: true }).last()).toBeVisible();
  expect(fileReads).toBe(0);
  expect(conversationReads).toBe(0);

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const fileBox = await page.locator('.artifacts-page .file-entry').boundingBox();
    const conversationBox = await page.locator('.artifacts-page .history-card').boundingBox();
    expect(Math.abs(fileBox!.width - conversationBox!.width)).toBeLessThan(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`artifacts-equal-${width}.png`), fullPage: true });
  }
  await page.screenshot({ path: testInfo.outputPath('artifacts-desktop.png'), fullPage: true });
  await page.locator('.library-card').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(fileReads).toBe(1);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: `Открыть результат ${conversation.name}` }).click();
  await expect(page).toHaveURL(/\/chat\?conversation=12/);
  expect(conversationReads).toBeGreaterThan(0);
});

test('artifacts filter and paginate on the server, with compact mobile controls', async ({
  page,
}, testInfo) => {
  await mockApi(page);
  const requests: URL[] = [];
  await page.route('**/api/artifact?*', (route) => {
    const url = new URL(route.request().url());
    requests.push(url);
    const index = Number(url.searchParams.get('pageIndex'));
    return route.fulfill({
      json: {
        ...pagination([
          {
            id: index + 1,
            type: 'CONVERSATION',
            userId: 7,
            name: `Page ${index + 1}`,
            status: 'LOADED',
            createdDate: file.createdDate,
            activityDate: file.createdDate,
            isFavorite: false,
            isArchived: false,
          },
        ]),
        pageIndex: index,
        pageSize: 24,
        pages: 2,
        total: 25,
      },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/artifacts');
  await expect(page.getByRole('heading', { name: 'Page 1' })).toBeVisible();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const actions = (await page.locator('.library-toolbar .file-toolbar').boundingBox())!;
    const filters = (await page.getByLabel('Тип записей истории').boundingBox())!;
    if (width <= 780) expect(filters.y).toBeGreaterThanOrEqual(actions.y + actions.height);
    else expect(filters.x).toBeGreaterThanOrEqual(actions.x + actions.width);
    const gap = await page
      .locator('.artifacts-page .pagination')
      .evaluate(
        (el) =>
          el.querySelector('button')!.getBoundingClientRect().top -
          el.parentElement!.querySelector('.history-list')!.getBoundingClientRect().bottom,
      );
    expect(Math.abs(gap - 24)).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Следующая страница' }).click();
  await expect(page.getByRole('heading', { name: 'Page 2' })).toBeVisible();
  await page.getByRole('button', { name: 'Только беседы', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Page 1' })).toBeVisible();
  expect(JSON.parse(requests.at(-1)!.searchParams.get('conditions')!)).toEqual({ type: 'CONVERSATION' });
  await page.getByRole('textbox', { name: 'Поиск по истории' }).fill('chair');
  await expect.poll(() => requests.at(-1)?.searchParams.get('search')).toBe('chair');
  expect(requests.at(-1)!.searchParams.get('pageIndex')).toBe('0');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('artifacts-mobile.png'), fullPage: true });
});

test('empty lists use the same regular grey text as the library', async ({ page }) => {
  test.slow();
  await mockApi(page);
  for (const resource of ['file', 'artifact', 'conversation']) {
    await page.route(`**/api/${resource}?*`, (route) => route.fulfill({ json: pagination([]) }));
  }
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/library', '/artifacts', '/history', '/templates']) {
      await page.goto(path);
      if (path === '/templates') await page.getByRole('button', { name: 'Мои', exact: true }).click();
      const message = page.locator('p.empty-state, .work-history .empty-state h2');
      await expect(message).toBeVisible();
      await expect(message).toHaveCSS('color', 'rgb(154, 154, 160)');
      await expect(message).toHaveCSS('font-size', '14px');
      await expect(message).toHaveCSS('font-weight', '400');
      await expect(message).toHaveCSS('line-height', '20px');
      await expect(message).toHaveCSS('letter-spacing', 'normal');
    }
  }
});

test('artifacts show an error and recover to an empty list without inventing results', async ({ page }) => {
  await mockApi(page);
  let failed = true;
  await page.route('**/api/artifact?*', (route) =>
    failed
      ? route.fulfill({ status: 500, json: { message: 'Unavailable' } })
      : route.fulfill({ json: pagination([]) }),
  );
  await page.goto('/artifacts');
  await expect(page.getByRole('alert')).toContainText('Не удалось загрузить историю');
  failed = false;
  await page.getByRole('button', { name: 'Обновить', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'История пока пуста' })).toBeVisible();
});

test('studio preserves the next draft while an accepted message is generating', async ({ page }) => {
  const state = await mockApi(page);
  const conversation = savedConversation();
  state.conversations.push(conversation);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let requests = 0;
  const changeStatus = (status: IConversation['status']) => {
    conversation.status = status;
    state.socket!.send(
      '42/gnosisai,' +
        JSON.stringify([
          'transportSocketEvent',
          {
            uid: crypto.randomUUID(),
            name: 'ConversationChangedEvent',
            data: { id: conversation.id, item: { status } },
          },
        ]),
    );
  };
  await page.route('**/api/conversation/101/message', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    requests++;
    const message: IConversationMessage = {
      id: 42,
      role: 'USER',
      text: route.request().postDataJSON().text,
      createdDate: new Date().toISOString(),
    };
    state.messages.set(101, [message]);
    changeStatus('LOADING');
    await pending;
    await route.fulfill({ json: message });
  });
  try {
    await page.goto('/chat?conversation=101');
    await expect.poll(() => state.joinedRooms.includes('conversation101')).toBe(true);
    const draft = page.locator('#cw-draft');
    const send = page.getByRole('button', { name: 'Отправить запрос', exact: true });
    await draft.fill('Первый запрос');
    await send.click();
    await expect(page.locator('.as-ask')).toHaveText('Первый запрос');
    await expect(draft).toBeEnabled();
    await expect(draft).toHaveValue('');
    await draft.fill('Следующий запрос');
    await expect(send).toBeEnabled();
    await send.click();
    const queued = page.getByRole('button', { name: 'Убрать из очереди: Следующий запрос' });
    await expect(queued).toBeVisible();
    expect(requests).toBe(1);
    await queued.click();
    await draft.fill('Следующий запрос');
    changeStatus('LOADED');
    release();
    await expect(send).toBeEnabled();
    await expect(draft).toHaveValue('Следующий запрос');
    expect(requests).toBe(1);
  } finally {
    release();
  }
});

test('content studio runs separate conversations concurrently and protects pending sends', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation(101), savedConversation(102));
  const send = page.getByRole('button', { name: 'Отправить запрос', exact: true });
  const entered = new Set<number>();
  const releases = new Map<number, () => void>();
  await page.route(/\/api\/conversation\/\d+\/message(?:\?.*)?$/, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const id = Number(new URL(route.request().url()).pathname.split('/')[3]);
    entered.add(id);
    await new Promise<void>((resolve) => releases.set(id, resolve));
    await route.fulfill({ status: 500, json: { message: `Delayed error ${id}` } });
  });
  async function go(path: string): Promise<void> {
    await page.evaluate((path) => {
      history.pushState({ key: crypto.randomUUID() }, '', path);
      dispatchEvent(new PopStateEvent('popstate'));
    }, path);
  }
  try {
    await page.goto('/chat?conversation=101');
    await page.locator('#cw-draft').fill('First pending request');
    await send.click();
    await expect.poll(() => entered.has(101)).toBe(true);
    const messages = page.waitForResponse('**/api/conversation/102/message?*');
    await go('/chat?conversation=102');
    await messages;
    await expect(page.locator('#cw-draft')).toBeEnabled();
    await page.locator('#cw-draft').fill('Second pending request');
    await send.click();
    await expect.poll(() => entered.has(102)).toBe(true);
    const completed = page.waitForResponse(
      (response) =>
        response.url().endsWith('/conversation/101/message') && response.request().method() === 'POST',
    );
    releases.get(101)!();
    await completed;
    await expect(page.locator('#cw-draft')).toBeEnabled();
    await expect(page.locator('.content-feedback.error')).toHaveCount(0);
    await go('/chat');
    await expect(send).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('#cw-draft')).toBeEnabled();
    await page.locator('#cw-draft').fill('Third independent request');
    await send.click();
    await expect.poll(() => entered.has(103)).toBe(true);
    await go('/chat?conversation=102');
    await expect(page.locator('#cw-draft')).toBeEnabled();
    await page.locator('#cw-draft').fill('Next draft in the pending conversation');
    await expect(send).toBeEnabled();
    expect([...entered]).toEqual([101, 102, 103]);
  } finally {
    releases.forEach((release) => release());
  }
});

test('artifacts expose shared file and conversation actions and refresh after edits', async ({ page }) => {
  await mockApi(page);
  let material = { ...file, name: 'Artifact image', tags: ['original'] };
  let removed = false;
  let conversation = {
    ...savedConversation(12),
    name: 'Artifact discussion',
    tags: ['content-studio'],
    isArchived: false,
  };
  await page.route('**/api/artifact?*', (route) =>
    route.fulfill({
      json: pagination([
        ...(!removed
          ? [
              {
                id: 12,
                userId: 7,
                type: 'FILE',
                fileType: 'IMAGE',
                mime: file.mime,
                name: material.name,
                createdDate: file.createdDate,
                activityDate: file.createdDate,
                size: 1,
                workspace: 'CONTENT_STUDIO',
              },
            ]
          : []),
        {
          id: 12,
          userId: 7,
          type: 'CONVERSATION',
          name: conversation.name,
          status: 'LOADED',
          isArchived: conversation.isArchived,
          isFavorite: false,
          workspace: 'CONTENT_STUDIO',
          createdDate: file.createdDate,
          activityDate: file.createdDate,
        },
      ]),
    }),
  );
  await page.route('**/api/file/12', (route) => {
    if (route.request().method() === 'PUT') material = { ...material, ...route.request().postDataJSON() };
    if (route.request().method() === 'DELETE') {
      removed = true;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: material });
  });
  await page.route('**/api/conversation/12', (route) => {
    if (['PUT', 'PATCH'].includes(route.request().method()))
      conversation = { ...conversation, ...route.request().postDataJSON() };
    return route.fulfill({ json: conversation });
  });
  await page.goto('/artifacts');
  await expect(page.locator('.artifacts-page .artifact-source')).toHaveCount(2);
  await expect(page.locator('.artifacts-page .artifact-source svg')).toHaveCount(0);
  await page.getByLabel('Действия с «Artifact image»', { exact: true }).click();
  await openFileMenuGroup(page);
  for (const label of ['Скачать файл', 'Название и теги', 'Переместить', 'Удалить'])
    await expect(
      page.locator('.file-actions').getByRole('button', { name: label, exact: true }),
    ).toBeVisible();
  await openFileMenuGroup(page);
  await page.getByRole('button', { name: 'Название и теги', exact: true }).click();
  await page.getByLabel('Название', { exact: true }).fill('Renamed image');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.locator('.library-card .artifact-title')).toHaveText('Renamed image');
  expect(material.tags).toEqual(['original']);
  await page.getByLabel('Действия работы Artifact discussion', { exact: true }).click();
  await page.getByRole('button', { name: 'Переименовать', exact: true }).click();
  await page.getByLabel('Новое название').fill('Renamed discussion');
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Renamed discussion', exact: true })).toBeVisible();
  await page.getByLabel('Действия работы Renamed discussion', { exact: true }).click();
  await page.getByRole('button', { name: 'В архив', exact: true }).click();
  await expect.poll(() => conversation.isArchived).toBe(true);
  await page.getByLabel('Действия работы Renamed discussion', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Вернуть из архива', exact: true })).toBeVisible();
  await page.getByLabel('Действия с «Renamed image»', { exact: true }).click();
  await page.locator('.file-actions').getByRole('button', { name: 'Удалить', exact: true }).click();
  expect(removed).toBe(false);
  await page.getByRole('dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect(page.locator('.artifacts-page .file-entry')).toHaveCount(0);
});

test('media draft waits for the complete catalog and restores after a failed page is retried', async ({
  page,
}) => {
  const state = await mockApi(page);
  const first = { ...catalog[0], reference: { ...catalog[0].reference, provider: 'OPEN_ROUTER_IMAGE' } };
  const second = { ...catalog[1], reference: { ...catalog[1].reference, provider: 'OPEN_ROUTER_IMAGE' } };
  const selected = `${second.reference.provider}:${second.reference.model}`;
  await page.addInitScript(
    ({ selected }) => {
      localStorage.setItem(
        'genfactory.draft.v1.7.image:new:all',
        JSON.stringify({
          version: 1,
          at: '2026-11-12T10:00:00Z',
          value: { prompt: 'Не потерять черновик', selected, options: {}, references: [], shot: {} },
        }),
      );
    },
    { selected },
  );
  let failing = true;
  await page.route('**/api/aimodels?*', (route) => {
    const index = Number(new URL(route.request().url()).searchParams.get('pageIndex'));
    if (index === 1 && failing) return route.fulfill({ status: 503, json: { message: 'Unavailable' } });
    return route.fulfill({
      json: {
        ...pagination(index === 0 ? [first] : [second]),
        pageIndex: index,
        pages: 2,
        total: 2,
      },
    });
  });
  await page.goto('/image');
  await expect(page.getByRole('button', { name: 'Загрузить снова' })).toBeVisible();
  await expect(page.getByText(/Модель черновика/)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('genfactory.draft.v1.7.image:new:all'))).toContain(
    'Не потерять черновик',
  );
  failing = false;
  await page.getByRole('button', { name: 'Загрузить снова' }).click();
  await expect(page.getByRole('textbox', { name: /^(Ваша идея|Идея|Идея ролика)$/ })).toHaveValue(
    'Не потерять черновик',
  );
  await expect(page.getByText(/Модель черновика/)).toHaveCount(0);
  expect(state.tasks).toHaveLength(0);
});

test('image downloads start independently and use storage attachments without buffering in the API', async ({
  page,
}) => {
  test.setTimeout(30_000);
  const state = await mockApi(page);
  state.generated.push(
    { ...file, id: 21, name: 'first.png', origin: { kind: 'GENERATION' } },
    { ...file, id: 22, name: 'second.png', origin: { kind: 'GENERATION' } },
  );
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let firstStarted = false;
  let contentReads = 0;
  await page.route('**/api/file/*/content', (route) => {
    contentReads++;
    return route.fulfill({ body: 'unexpected' });
  });
  await page.route('**/api/file/*/download', async (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/')[3]);
    if (id === 21) {
      firstStarted = true;
      await gate;
    }
    await route.fulfill({ json: { url: `${new URL(page.url()).origin}/original-${id}.png` } });
  });
  await page.route('**/original-*.png', (route) =>
    route.fulfill({
      contentType: 'image/png',
      headers: {
        'Content-Disposition': `attachment; filename="${route.request().url().includes('21') ? 'first' : 'second'}.png"`,
      },
      body: 'original image bytes',
    }),
  );
  await page.goto('/image');
  await page.getByRole('tab', { name: 'Генерации' }).click();
  try {
    const download = async (name: string) => {
      const result = page
        .locator('.image-result')
        .filter({ has: page.getByRole('button', { name: 'Открыть ' + name }) });
      await result.hover();
      await result.getByLabel('Действия с «' + name + '»', { exact: true }).click();
      await result.getByRole('button', { name: 'Скачать файл', exact: true }).click();
    };
    await download('first.png');
    await expect.poll(() => firstStarted).toBe(true);
    const second = page.waitForEvent('download');
    await download('second.png');
    expect((await second).suggestedFilename()).toBe('second.png');
    expect(contentReads).toBe(0);
    const first = page.waitForEvent('download');
    release();
    expect((await first).suggestedFilename()).toBe('first.png');
  } finally {
    release();
  }
});

test('studio applies an image template inline and preserves edits while filling fields', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Изображение', exact: true }).click();
  await page.getByRole('button', { name: 'Развернуть панель' }).click();
  await page
    .getByRole('button', { name: 'Открыть шаблон: Главное фото на белом фоне (маркетплейс)', exact: true })
    .click();
  const draft = page.locator('#cw-draft');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Отправить запрос' })).toBeDisabled();
  await draft.fill((await draft.inputValue()) + ' Мягкий свет.');
  await page.getByLabel('Название вашего продукта', { exact: true }).fill('Красная чашка');
  await expect(draft).toHaveValue(/Мягкий свет\.$/);
  await expect(page.locator('#cw-draft')).toHaveValue(/Красная чашка/);
  await expect(page.locator('#cw-draft')).not.toHaveValue(/\[PRODUCT\]/);
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await expect(page.getByRole('button', { name: 'Убрать Test result', exact: true })).toBeVisible();
  expect(state.tasks).toHaveLength(0);
  expect(state.sends).toHaveLength(0);
});

for (const kind of ['image', 'video'] as const)
  for (const existing of [false, true]) {
    test(`${kind} composer accepts concurrent tasks ${existing ? 'while its conversation is running' : 'in a new workspace'} and late results preserve the next draft`, async ({
      page,
    }) => {
      const state = await mockApi(page);
      if (existing) state.conversations.push({ ...savedConversation(101), status: 'LOADING' });
      const requests: { task: { prompt: string; session: string } }[] = [];
      const releases = new Map<string, () => void>();
      await page.route('**/api/task', async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        const body = route.request().postDataJSON();
        requests.push(body);
        await new Promise<void>((resolve) => releases.set(body.task.prompt, resolve));
        if (body.task.prompt.startsWith('Первое изображение'))
          return route.fulfill({ status: 503, json: { message: 'Unavailable' } });
        const output = {
          ...file,
          id: 22,
          name: 'Second result',
          ...(kind === 'video' ? { type: 'VIDEO', mime: 'video/mp4', path: '/test-video.mp4' } : {}),
          origin: { kind: 'GENERATION' },
        };
        state.generated = [output];
        return route.fulfill({
          status: 201,
          json: { result: [], cost: { status: 'FINAL', amounts: [] }, files: [output] },
        });
      });
      try {
        await page.goto(existing ? `/${kind}?conversation=101` : `/${kind}`);
        const input = page.locator(kind === 'video' ? '#vd-draft' : '#img-draft');
        await expect(input).toBeEnabled();
        if (existing) await expect(page.locator('.image-result-pending')).toHaveCount(1);
        await submit(page, 'Первое изображение', kind);
        await expect.poll(() => requests.length).toBe(1);
        await expect(input).toBeEnabled();
        await expect(input).toHaveValue('');
        await submit(page, 'Второе изображение', kind);
        await expect.poll(() => requests.length).toBe(2);
        expect(new Set(requests.map((request) => request.task.session)).size).toBe(2);
        await expect(input).toBeEnabled();
        await expect(input).toHaveValue('');
        await input.fill('Следующий черновик');
        releases.get(requests[0].task.prompt)!();
        releases.get(requests[1].task.prompt)!();
        await expect(
          page.getByRole('button', { name: 'Открыть Second result', exact: true }).first(),
        ).toBeVisible();
        await expect(input).toHaveValue('Следующий черновик');
        await expect(input).toBeEnabled();
        expect(requests).toHaveLength(2);
        expect(state.sends).toHaveLength(0);
      } finally {
        for (const release of releases.values()) release();
      }
    });
  }

for (const kind of ['image', 'video'] as const) {
  for (const denied of [false, true]) {
    test(`${kind} task ignores ${denied ? 'inaccessible' : 'failed incompatible'} conversation settings and output folders`, async ({
      page,
    }) => {
      const state = await mockApi(page);
      state.conversations.push({
        ...savedConversation(101),
        status: 'ERROR',
        fileOutput: { directory: 'old-directory', tags: ['old-conversation'] },
        options: { model: agent.reference.model, tools: [] },
      });
      if (denied)
        await page.route('**/api/conversation/101', (route) =>
          route.fulfill({ status: 403, json: { message: 'ConversationForbiddenError' } }),
        );
      await page.goto(`/${kind}?conversation=101`);
      const input = page.getByRole('textbox', {
        name: kind === 'image' ? 'Идея' : 'Идея ролика',
        exact: true,
      });
      await expect(input).toBeEnabled();
      if (denied)
        await expect(page.locator('.image-conversation-note')).toContainText('ConversationForbiddenError');
      await submit(page, 'Независимая генерация', kind);
      await expect.poll(() => state.tasks.length).toBe(1);
      expect(state.tasks[0].model).toBe(kind === 'image' ? 'OPEN_ROUTER_IMAGE' : 'OPEN_ROUTER_VIDEO');
      expect(state.tasks[0].task.prompt).toContain('Независимая генерация');
      expect(state.tasks[0].fileOutput).toEqual({});
      expect(state.sends).toHaveLength(0);
      expect(state.edits).toHaveLength(0);
      expect(state.creates).toHaveLength(0);
    });
  }
}

test('unified history groups files and conversations by activity day and navigation uses new labels', async ({
  page,
}, testInfo) => {
  await page.clock.setFixedTime(new Date('2026-11-12T12:00:00Z'));
  await mockApi(page);
  const fileItem = {
    id: 12,
    userId: 7,
    type: 'FILE',
    fileType: 'IMAGE',
    mime: 'image/png',
    size: 42,
    name: 'Today file',
    createdDate: file.createdDate,
    activityDate: '2026-11-12T10:00:00Z',
  };
  const conversation = {
    id: 20,
    userId: 7,
    type: 'CONVERSATION',
    status: 'LOADED',
    name: 'Today conversation',
    messageCount: 2,
    isArchived: false,
    isFavorite: false,
    createdDate: file.createdDate,
    activityDate: '2026-11-12T09:00:00Z',
  };
  await page.route('**/api/artifact?*', (route) =>
    route.fulfill({
      json: pagination([
        fileItem,
        conversation,
        { ...fileItem, id: 13, name: 'Yesterday file', activityDate: '2026-11-11T10:00:00Z' },
        { ...conversation, id: 21, name: 'Yesterday conversation', activityDate: '2026-11-11T09:00:00Z' },
        { ...fileItem, id: 14, name: 'Older file', activityDate: '2026-11-09T10:00:00Z' },
      ]),
    }),
  );
  await page.goto('/artifacts');
  const navigation = page.getByRole('navigation', { name: 'Основное меню' });
  await expect(navigation.getByRole('link', { name: 'История', exact: true })).toHaveAttribute(
    'href',
    '/artifacts',
  );
  await expect(navigation.getByRole('link', { name: 'Беседы', exact: true })).toHaveCount(0);

  await expect(page.locator('.history-day')).toHaveText(['Сегодня', 'Вчера', /9 ноября 2026/]);
  await expect(page.locator('.history-list article')).toHaveCount(5);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`unified-history-${width}.png`), fullPage: true });
  }
});

for (const { width, mediaType } of [
  { width: 1440, mediaType: 'IMAGE' },
  { width: 390, mediaType: 'IMAGE' },
  { width: 390, mediaType: 'VIDEO' },
]) {
  test(`file preview keeps its size while loading and opens generation settings in the header at ${width}px for ${mediaType}`, async ({
    page,
  }, testInfo) => {
    const state = await mockApi(page);
    await page.setViewportSize({ width, height: 900 });
    const name =
      'Очень длинное название сгенерированного файла, которое должно оставаться в одной строке и обрезаться многоточием.png';
    const generated = {
      ...file,
      name,
      path: '/test-stable-preview',
      type: mediaType,
      mime: mediaType === 'VIDEO' ? 'video/mp4' : 'image/png',
      origin: {
        kind: 'GENERATION',
        sourceFileIds: [],
        generation: {
          model: {
            provider: mediaType === 'VIDEO' ? 'OPEN_ROUTER_VIDEO' : 'OPEN_ROUTER_IMAGE',
            model:
              mediaType === 'VIDEO'
                ? 'x-ai/grok-imagine-video-1.5-lite'
                : 'google/gemini-3.1-flash-image-preview',
          },
          prompt: 'A calm forest',
          options: { aspectRatio: '3:2' },
        },
      },
    };
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/test-stable-preview', async (route) => {
      await gate;
      await route.fulfill({
        contentType: generated.mime,
        body:
          mediaType === 'VIDEO'
            ? readFileSync(new URL('../fixtures/preview.mp4', import.meta.url))
            : Buffer.from(
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9O8AAAAASUVORK5CYII=',
                'base64',
              ),
      });
    });
    await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([generated]) }));
    await page.route('**/api/file/12', (route) => route.fulfill({ json: generated }));
    state.generated = [generated];
    await page.goto(mediaType === 'VIDEO' ? '/video' : '/library', { waitUntil: 'domcontentloaded' });
    if (mediaType === 'VIDEO') {
      await page.getByRole('tab', { name: 'Генерации', exact: true }).click();
      await page
        .getByRole('button', { name: `Открыть ${name}`, exact: true })
        .first()
        .press('Enter');
    } else
      await page
        .locator('.library-card')
        .filter({ has: page.getByRole('heading', { name, exact: true }) })
        .click();
    const dialog = page.getByRole('dialog', { name, exact: true });
    const loader = dialog.getByRole('status', { name: 'Загрузка файла' });
    await expect(loader).toBeVisible();
    await expect(dialog.locator('time')).toHaveCount(0);
    const before = await dialog.boundingBox();
    const heading = dialog.getByRole('heading', { name, exact: true });
    await expect(heading).toHaveCSS('white-space', 'nowrap');
    await expect(heading).toHaveCSS('text-overflow', 'ellipsis');
    const settings = dialog.getByRole('button', { name: 'Параметры генерации', exact: true });
    await openViewerActions(page);
    await openFileMenuGroup(page);
    await expect(settings).toBeVisible();
    await expect(dialog.getByText('A calm forest', { exact: true })).not.toBeVisible();
    release();
    await expect(loader).toHaveCount(0);
    await expect(dialog.locator('.media-preview img, .media-preview video')).toBeVisible();
    expect(await dialog.boundingBox()).toEqual(before);
    await settings.click();
    const settingsDialog = page.getByRole('dialog', { name: 'Параметры генерации', exact: true });
    await expect(settingsDialog.getByText('A calm forest', { exact: true })).toBeVisible();
    expect(await dialog.boundingBox()).toEqual(before);
    await page.screenshot({ path: testInfo.outputPath(`file-preview-settings-${width}.png`) });
    await page.keyboard.press('Escape');
    await expect(settingsDialog).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await openViewerActions(page);
    await openFileMenuGroup(page);
    await settings.click();
    await settingsDialog.getByRole('button', { name: 'Закрыть' }).click();
    await expect(settingsDialog).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('file preview stops its loader when the original is unavailable', async ({ page }) => {
  await mockApi(page);
  const missing = { ...file, path: '/test-missing-preview.png' };
  await page.route('**/test-missing-preview.png', (route) => route.fulfill({ status: 404, body: '' }));
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([missing]) }));
  await page.route('**/api/file/12', (route) => route.fulfill({ json: missing }));
  await page.goto('/library', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /Test result/ }).click();
  const dialog = page.getByRole('dialog', { name: file.name, exact: true });
  await expect(dialog.locator('.file-placeholder')).toBeVisible();
  await expect(dialog.getByRole('status', { name: 'Загрузка файла' })).toHaveCount(0);
});

for (const kind of ['image', 'video'] as const)
  for (const width of [1440, 390]) {
    test(`${kind} submission scrolls the gallery to the pending result and keeps detailed provider errors at ${width}px`, async ({
      page,
    }, testInfo) => {
      await mockApi(page);
      await page.setViewportSize({ width, height: 900 });
      let sends = 0;
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route('**/api/task', async (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        sends++;
        await gate;
        await route.fulfill({
          status: 400,
          json: {
            code: 'AI_VENDOR_ERROR',
            message: 'AiVendorError',
            details:
              'Provider rejected quality=auto for the requested size. api_key="private-key"\nRequest ID: req-browser-123',
          },
        });
      });
      try {
        await page.goto(`/${kind}`);
        const wall = page.locator('.img-wall');
        await expect(page.locator(kind === 'video' ? '#vd-draft' : '#img-draft')).toBeEnabled();
        await wall.evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
        await expect.poll(() => wall.evaluate((element) => element.scrollTop)).toBeGreaterThan(150);
        await submit(page, 'Проверка причины отказа', kind);
        await expect.poll(() => sends).toBe(1);
        await expect.poll(() => wall.evaluate((element) => element.scrollTop)).toBe(0);
        await expect(page.locator('.image-result-pending').first()).toBeInViewport();
        release();
        const alert = page.getByRole('alert');
        await expect(alert).toContainText('HTTP 400');
        await expect(alert).toContainText('Provider rejected quality=auto');
        await expect(alert).toContainText('req-browser-123');
        await expect(alert).not.toContainText('private-key');
        await expect(page.locator(kind === 'video' ? '#vd-draft' : '#img-draft')).toHaveValue(
          'Проверка причины отказа',
        );
        if (width <= 780) await page.getByRole('button', { name: 'Открыть меню' }).click();
        await page.getByRole('button', { name: /Активные работы:/ }).click();
        const jobs = page.getByRole('dialog');
        await jobs.getByText('Причина ошибки', { exact: true }).click();
        await expect(jobs).toContainText('Provider rejected quality=auto');
        await expect(jobs).toContainText('req-browser-123');
        await expect(jobs).not.toContainText('private-key');
        await page.screenshot({ path: testInfo.outputPath(`provider-error-${width}.png`) });
        expect(sends).toBe(1);
      } finally {
        release();
      }
    });
  }

test(
  'image provider 401 preserves the session and draft without resubmitting',
  { tag: '@smoke' },
  async ({ page }) => {
    await mockApi(page);
    let sends = 0;
    await page.route('**/api/task', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      sends++;
      await route.fulfill({
        status: 401,
        json: { code: 'AI_VENDOR_ERROR', details: { code: 'PROVIDER_ACCESS_DENIED', status: 401 } },
      });
    });
    await page.goto('/image');
    const account = page.getByRole('button', { name: /Активные работы:/ });
    await expect(account).toBeVisible();
    await submit(page, 'Проверка доступа к модели', 'image');
    await expect(page.getByRole('alert')).toContainText('Сервису временно недоступна эта модель');
    await expect(account).toBeVisible();
    await expect(page.locator('#img-draft')).toHaveValue('Проверка доступа к модели');
    expect(sends).toBe(1);
  },
);

test('studio preserves the provider status and reason after reloading a saved conversation', async ({
  page,
}) => {
  const state = await mockApi(page);
  const conversation: IConversation = {
    ...savedConversation(),
    status: 'ERROR',
    error: {
      code: 'AI_VENDOR_ERROR',
      message: 'HTTP 429: Provider rate limit exceeded. Request ID: req-saved-123',
    },
  };
  state.conversations.push(conversation);
  state.messages.set(101, [{ id: 1, role: 'USER', text: 'Мой запрос', createdDate: file.createdDate }]);
  await page.goto('/chat?conversation=101');
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await expect(page.getByRole('alert')).toContainText('HTTP 429');
    await expect(page.getByRole('alert')).toContainText('Provider rate limit exceeded');
    await expect(page.getByRole('alert')).toContainText('req-saved-123');
  }
  expect(state.sends).toHaveLength(0);
});

test('background task notification keeps the provider reason in Works', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto('/image');
  await expect.poll(() => !!state.socket).toBe(true);
  const item = { id: 'task:background', model: 'OPEN_ROUTER_IMAGE', createdDate: file.createdDate };
  state.socket!.send(
    '42/gnosisai,' +
      JSON.stringify([
        'transportSocketEvent',
        {
          uid: crypto.randomUUID(),
          name: 'TaskFinishedEvent',
          data: {
            id: item.id,
            item,
            result: 'FAILED',
            error: {
              code: 'AI_VENDOR_ERROR',
              message: 'HTTP 422: Unsupported output size. Request ID: req-background-123',
            },
          },
        },
      ]),
  );
  await page.getByRole('button', { name: /Активные работы:/ }).click();
  const jobs = page.getByRole('dialog');
  await jobs.getByText('Причина ошибки', { exact: true }).click();
  await expect(jobs).toContainText('HTTP 422');
  await expect(jobs).toContainText('Unsupported output size');
  await expect(jobs).toContainText('req-background-123');
  expect(state.tasks).toHaveLength(0);
});

test('video clears sent references immediately, restores a failed draft and leaves the next draft intact', async ({
  page,
}) => {
  await mockApi(page);
  const requests: any[] = [];
  const releases: (() => void)[] = [];
  await page.route('**/api/task', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    requests.push(route.request().postDataJSON());
    await new Promise<void>((resolve) => releases.push(resolve));
    await route.fulfill({
      status: 400,
      json: { code: 'AI_VENDOR_ERROR', details: 'Unsupported video resolution' },
    });
  });
  try {
    await page.goto('/video');
    await page.getByRole('button', { name: 'Добавить кадр', exact: true }).click();
    await selectLibraryFile(page, 'Test result');
    await submit(page, 'Оживи лампу', 'video');
    await expect.poll(() => requests.length).toBe(1);
    expect(requests[0].task.references).toEqual([12].map((id) => ({ type: 'FILE', id })));
    expect(requests[0].task.fileIds).toBeUndefined();
    expect(requests[0].options.frameImages).toBeUndefined();
    expect(requests[0].options.inputReferences).toBeUndefined();
    await expect(page.locator('#vd-draft')).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Убрать Test result', exact: true })).toHaveCount(0);
    releases[0]();
    await expect(page.locator('#vd-draft')).toHaveValue('Оживи лампу');
    await expect(page.getByRole('button', { name: 'Убрать Test result', exact: true })).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Unsupported video resolution');
    await page.getByRole('button', { name: 'Собрать видео', exact: true }).click();
    await expect.poll(() => requests.length).toBe(2);
    await page.locator('#vd-draft').fill('Следующий видеозапрос');
    releases[1]();
    await expect(page.locator('.image-result-pending')).toHaveCount(0);
    await expect(page.locator('#vd-draft')).toHaveValue('Следующий видеозапрос');
    await expect(page.getByRole('button', { name: 'Убрать Test result', exact: true })).toHaveCount(0);
    expect(requests).toHaveLength(2);
  } finally {
    releases.forEach((release) => release());
  }
});

test('folder actions keep their spacing when buttons wrap', { tag: '@smoke' }, async ({ page }) => {
  await mockApi(page);
  await page.goto('/library');
  await page.getByRole('button', { name: 'Новая папка', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Новая папка' });
  const create = dialog.getByRole('button', { name: 'Создать' });
  await expect(create).toBeDisabled();
  for (const width of [1440, 390, 240]) {
    await page.setViewportSize({ width, height: 844 });
    await expectFooterSpacing(dialog.locator('.modal-footer'));
  }
  await dialog.getByRole('textbox').fill('Материалы');
  await expect(create).toBeEnabled();
  await create.focus();
  await expect(create).toBeFocused();
  const cancel = await dialog.getByRole('button', { name: 'Отмена' }).boundingBox();
  const submit = await create.boundingBox();
  expect(submit!.y - cancel!.y - cancel!.height).toBeCloseTo(12, 0);
  await expectFooterSpacing(dialog.locator('.modal-footer'));
});

for (const width of [1440, 390]) {
  test(`file dialogs and active jobs show a visible title and file metadata stays filled without tags at ${width}px`, async ({
    page,
  }, testInfo) => {
    const state = await mockApi(page);
    await page.setViewportSize({ width, height: 1000 });
    const savedImage = {
      ...file,
      name: 'Cloud S3 check_1794402779937.png',
      tags: ['cloud-s3-check', 'private-tag'],
    };
    let items = [
      savedImage,
      {
        ...file,
        id: 13,
        name: 'Видео без параметров.mp4',
        type: 'VIDEO',
        mime: 'video/mp4',
        path: '/test-video.mp4',
        tags: [],
      },
      {
        ...file,
        id: 14,
        name: 'Документ без параметров.txt',
        type: 'DOCUMENT',
        mime: 'text/plain',
        tags: [],
      },
      { ...file, id: 80, name: 'Папка проекта', type: 'DIRECTORY', tags: [] },
    ];
    await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination(items) }));
    await page.route('**/api/file/12', (route) => route.fulfill({ json: savedImage }));
    const header = async (title: string): Promise<void> => {
      const dialog = page.getByRole('dialog').last();
      await expect(dialog).toBeVisible();
      await expect(
        dialog.locator('.modal-head').getByRole('heading', { name: title, exact: true }),
      ).toBeVisible();
      await expect(dialog.locator('.modal-head h2')).toHaveCSS(
        'font-size',
        title === 'Новая папка' ? '18px' : '16px',
      );
      await expect(dialog.locator('.modal-head h2')).toHaveCSS('text-overflow', 'ellipsis');
      await expect(dialog.locator('.modal-head')).toHaveCSS('border-bottom-style', 'solid');
      const footer = dialog.locator('.modal-footer').last();
      if (await footer.count()) {
        await expect(footer).toHaveCSS('border-top-width', '1px');
        await expect(footer).toBeInViewport();
        await expectFooterSpacing(footer);
        const bounds = await footer.boundingBox();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      }
      const titleBox = await dialog.locator('.modal-head h2').boundingBox();
      const closeBox = await dialog.getByRole('button', { name: 'Закрыть', exact: true }).boundingBox();
      expect(Math.abs(titleBox!.y + titleBox!.height / 2 - closeBox!.y - closeBox!.height / 2)).toBeLessThan(
        1,
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    };
    await page.goto('/library');
    await expect(page.locator('.file-tag-chips')).toHaveCount(0);
    for (const [name, kind] of [
      [savedImage.name, 'Изображение'],
      ['Видео без параметров.mp4', 'Видео'],
      ['Документ без параметров.txt', 'Документ'],
      ['Папка проекта', 'Папка'],
    ]) {
      const card = page.locator('.library-card').filter({ has: page.locator('h3', { hasText: name }) });
      await expect(card.locator('.artifact-meta')).toHaveText(kind);
      await expect(card.locator('time')).toHaveText('01.11.2026');
    }
    const entry = page
      .locator('.file-entry')
      .filter({ has: page.locator('h3', { hasText: savedImage.name }) });
    await entry.locator('.file-actions > summary').click();
    await openFileMenuGroup(page);
    await entry.getByRole('button', { name: 'Название и теги', exact: true }).click();
    await header('Название и теги');
    await expect(page.getByLabel('Теги через запятую')).toHaveValue('cloud-s3-check, private-tag');
    await page.screenshot({ path: testInfo.outputPath(`dialog-edit-${width}.png`) });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Новая папка', exact: true }).click();
    await header('Новая папка');
    await page.keyboard.press('Escape');
    await entry.locator('.library-card').click();
    await header(savedImage.name);
    await page.keyboard.press('Escape');
    if (width <= 780) await page.getByRole('button', { name: 'Открыть меню' }).click();
    await page.getByRole('button', { name: /Активные работы:/ }).click();
    await header('Активные работы');
    await page.screenshot({ path: testInfo.outputPath(`dialog-jobs-${width}.png`) });
    await page.keyboard.press('Escape');
    await page.goto('/image');
    await page.getByRole('button', { name: 'Добавить изображение', exact: true }).click();
    await header('Библиотека');
    await page.screenshot({ path: testInfo.outputPath(`dialog-library-${width}.png`) });
    await page.keyboard.press('Escape');
    items = [{ ...savedImage, origin: { kind: 'GENERATION' } } as typeof savedImage];
    await page.goto('/image');
    const image = page.locator('.image-result-open').first();
    await page.getByRole('tab', { name: 'Генерации' }).click();
    await image.focus();
    await image.press('Enter');
    await header(savedImage.name);
    await page.screenshot({ path: testInfo.outputPath(`dialog-image-${width}.png`) });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(state.tasks).toHaveLength(0);
    expect(state.sends).toHaveLength(0);
  });
}

for (const path of ['/library', '/history', '/artifacts']) {
  test(`large content lists batch socket refreshes without per-card API reads at ${path}`, async ({
    page,
  }) => {
    const state = await mockApi(page);
    state.conversations.push(...Array.from({ length: 24 }, (_, index) => savedConversation(101 + index)));
    const files = Array.from({ length: 24 }, (_, index) => ({
      ...file,
      id: 1000 + index,
      name: `Generated ${index}.png`,
    }));
    await page.route('**/api/file?*', (route) =>
      route.fulfill({
        json: {
          ...pagination(files),
          total: 6000,
          pages: 250,
        },
      }),
    );
    await page.route('**/api/artifact?*', (route) =>
      route.fulfill({
        json: {
          ...pagination(
            files.map((item) => ({
              ...item,
              type: 'FILE',
              fileType: 'IMAGE',
              activityDate: item.createdDate,
            })),
          ),
          total: 6000,
          pages: 250,
        },
      }),
    );
    const reads: string[] = [];
    let cancelled = 0;
    page.on('request', (request) => {
      if (request.method() === 'GET' && new URL(request.url()).pathname.includes('/api/'))
        reads.push(request.url());
    });
    page.on('requestfailed', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/')) cancelled++;
    });
    await page.goto(path);
    const selector = path === '/history' ? '.history-list .history-card' : '.file-entry';
    await expect(page.locator(selector)).toHaveCount(24);
    await expect.poll(() => !!state.socket).toBeTruthy();
    await page.waitForTimeout(600);
    const initial = [...reads];
    const count = (items: string[], endpoint: string): number =>
      items.filter((url) => new URL(url).pathname === endpoint).length;
    const endpoint =
      path === '/artifacts' ? '/api/artifact' : path === '/library' ? '/api/file' : '/api/conversation';
    const initialLists = count(initial, endpoint);
    expect(count(initial, '/genfactory/api/session')).toBe(1);
    expect(count(initial, '/api/aimodels')).toBe(0);
    expect(initial.filter((url) => /\/api\/(file|conversation)\/\d+/.test(new URL(url).pathname))).toEqual(
      [],
    );
    reads.length = 0;
    cancelled = 0;
    for (let index = 0; index < 100; index++) {
      for (const [name, data] of [
        ['FileAddedEvent', { id: 1000 + index }],
        ['ConversationChangedEvent', { id: 101, item: { status: 'LOADED' } }],
        ['CoinBalanceChangedEvent', {}],
        ['TaskFinishedEvent', { id: `finished-${index}`, session: `image-${index}` }],
      ])
        state.socket!.send(
          '42/gnosisai,' + JSON.stringify(['transportSocketEvent', { uid: crypto.randomUUID(), name, data }]),
        );
    }
    await expect.poll(() => count(reads, endpoint)).toBeGreaterThan(0);
    await page.waitForTimeout(700);
    expect(count(reads, endpoint)).toBeLessThanOrEqual(initialLists);
    expect(count(reads, '/api/init')).toBe(1);
    expect(count(reads, '/api/task')).toBe(1);
    expect(count(reads, '/api/aimodels')).toBe(0);
    expect(reads.filter((url) => /\/api\/(file|conversation)\/\d+/.test(new URL(url).pathname))).toEqual([]);
    expect(cancelled).toBe(0);
    await expect(page.locator(selector)).toHaveCount(24);
    expect(state.tasks).toHaveLength(0);
  });
}

test('video settings remain available for the next request while a conversation runs', async ({ page }) => {
  const state = await mockApi(page);
  const model = catalog.find(
    (item) =>
      item.reference.provider === 'OPEN_ROUTER_VIDEO' &&
      item.schema.properties?.options?.properties?.duration,
  )!;
  const conversation: IConversation = {
    ...savedConversation(),
    status: 'LOADING',
    options: {
      model: agent.reference.model,
      tools: [{ uid: 'VIDEO', settings: { model: model.reference, options: {} } }],
    },
  };
  state.conversations.push(conversation);
  await page.goto('/chat?conversation=101');
  const settings = page.locator('.image-aspect-trigger');
  await expect(settings).toBeEnabled();
  await expect.poll(() => !!state.socket).toBeTruthy();
  conversation.status = 'LOADED';
  state.socket!.send(
    '42/gnosisai,' +
      JSON.stringify([
        'transportSocketEvent',
        {
          uid: crypto.randomUUID(),
          name: 'ConversationChangedEvent',
          data: { id: 101, item: { status: 'LOADED' } },
        },
      ]),
  );
  await expect(settings).toBeEnabled();
  await settings.click();
  const duration = page.getByRole('group', { name: 'Длительность', exact: true });
  await expect(duration).toBeVisible();
  expect(state.sends).toHaveLength(0);
  expect(state.tasks).toHaveLength(0);
});

test('stalled OAuth exchange times out and allows a fresh login without replaying its code', async ({
  page,
}) => {
  test.setTimeout(35_000);
  await mockApi(page, false);
  let exchanges = 0;
  await page.route('**/api/login', () => {
    exchanges++;
  });
  await page.addInitScript(() =>
    sessionStorage.setItem(
      'genfactory.oauth',
      JSON.stringify({
        state: 'stalled',
        createdAt: Date.now(),
        redirectUri: location.origin + '/auth/callback',
      }),
    ),
  );
  await page.goto('/auth/callback?state=stalled&code=old-code');
  await expect(page.getByRole('heading', { name: 'Не удалось войти' })).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => sessionStorage.getItem('genfactory.oauth'))).toBeNull();
  await page.getByRole('button', { name: 'Попробовать войти снова', exact: true }).click();
  await expect(page).toHaveURL(/sso\.example\.test.*openid-connect\/auth/);
  expect(new URL(page.url()).searchParams.get('state')).not.toBe('stalled');
  expect(exchanges).toBe(1);
});

for (const path of ['/image', '/chat']) {
  test(`template preserves multiple references and sends them in selection order on ${path}`, async ({
    page,
  }, testInfo) => {
    const state = await mockApi(page);
    const models = structuredClone(catalog);
    const chosen = models.find((m) => m.reference.model === 'sourceful/riverflow-v2.6-pro')!;
    chosen.schema.properties!.task!.properties!.fileIds!.maxItems = 2;
    await page.route('**/api/aimodels?*', (route) =>
      route.fulfill({
        json: catalogResponse(
          route.request().url(),
          catalogProvider(new URL(route.request().url())) === 'OPEN_ROUTER_CONVERSATION'
            ? [agent]
            : models.filter((m) => m.reference.provider === catalogProvider(new URL(route.request().url()))),
        ),
      }),
    );
    const files = [
      file,
      { ...file, id: 13, uid: 'second', name: 'Second reference', origin: { kind: 'GENERATION' as const } },
    ];
    await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination(files) }));
    await page.route(/\/api\/file\/\d+$/, (route) =>
      route.fulfill({
        json: files.find((file) => file.id === Number(route.request().url().split('/').pop())),
      }),
    );
    await page.goto(path);
    if (path === '/chat') await page.getByRole('button', { name: 'Изображение', exact: true }).click();
    if (path === '/image') {
      await expect(page.getByRole('button', { name: 'Модель', exact: true })).toBeVisible({
        timeout: 15_000,
      });
      await chooseModel(page, 'OPEN_ROUTER_IMAGE:sourceful/riverflow-v2.6-pro');
    } else {
      await page.getByRole('button', { name: /^Модель:/ }).click();
      await page.getByRole('option', { name: modelTitle(chosen), exact: true }).click();
    }
    await page
      .getByRole('button', {
        name: path === '/image' ? 'Добавить изображение' : 'Добавить файл',
        exact: true,
      })
      .click();
    const initialPicker = page.getByRole('dialog', { name: 'Библиотека' });
    await initialPicker.getByText('Second reference', { exact: true }).click();
    await initialPicker.getByText('Test result', { exact: true }).click();
    const mark = initialPicker.locator('.file-select-mark.is-selected').first();
    await expect(mark).toHaveCSS('display', 'grid');
    const centered = await mark.evaluate((el) => {
      const box = el.getBoundingClientRect(),
        icon = el.querySelector('svg')!.getBoundingClientRect();
      return (
        Math.abs(box.x + box.width / 2 - icon.x - icon.width / 2) < 1 &&
        Math.abs(box.y + box.height / 2 - icon.y - icon.height / 2) < 1
      );
    });
    expect(centered).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('library-selection-border.png') });
    await initialPicker.getByRole('button', { name: 'Добавить (2)', exact: true }).click();
    const title = 'Главное фото на белом фоне (маркетплейс)';
    if (path === '/image') {
      await page.getByRole('button', { name: 'Использовать шаблон ' + title, exact: true }).click();
    } else {
      await page.getByRole('button', { name: 'Развернуть панель' }).click();
      await page.getByRole('button', { name: 'Открыть шаблон: ' + title, exact: true }).click();
    }
    await page.getByLabel('Название вашего продукта', { exact: true }).fill('Корзина');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.composer-attachment')).toHaveCount(2);
    expect(state.tasks).toHaveLength(0);
    expect(state.sends).toHaveLength(0);
    await page
      .getByRole('button', {
        name: path === '/image' ? 'Собрать изображение' : 'Отправить запрос',
        exact: true,
      })
      .click();
    if (path === '/image') {
      await expect.poll(() => state.tasks.length).toBe(1);
      expect(state.tasks[0].task.references).toEqual([13, 12].map((id) => ({ type: 'FILE', id })));
      expect(state.tasks[0].task.fileIds).toBeUndefined();
    } else {
      await expect.poll(() => state.sends.length).toBe(1);
      expect(state.sends[0].references).toEqual([13, 12].map((id) => ({ type: 'FILE', id })));
    }
  });
}

for (const picker of [false, true]) {
  test(`pagination keeps space after cards and above the bottom edge, picker ${picker}`, async ({
    page,
  }, testInfo) => {
    await mockApi(page);
    const files = Array.from({ length: 12 }, (_, i) => ({ ...file, id: 20 + i, name: `Reference ${i}` }));
    await page.route('**/api/file?*', (route) =>
      route.fulfill({ json: { ...pagination(files), pages: 2, total: 25 } }),
    );
    await page.goto(picker ? '/image' : '/library');
    if (picker) await page.getByRole('button', { name: 'Добавить изображение', exact: true }).click();
    const surface = picker ? page.getByRole('dialog', { name: 'Библиотека' }) : page.locator('.library-page');
    const pager = surface.locator('.pagination');
    await expect(pager).toBeVisible();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      if (picker)
        await surface.locator('.file-browser').evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
      else await pager.scrollIntoViewIfNeeded();
      const bounds = await pager.evaluate((el) => {
        const grid = el.parentElement!.querySelector('.library-grid')!.getBoundingClientRect();
        const button = el.querySelector('button')!.getBoundingClientRect();
        const footer = el.closest('dialog')?.querySelector('.modal-footer')?.getBoundingClientRect();
        return {
          top: button.top - grid.bottom,
          bottom: footer ? footer.top - button.bottom : parseFloat(getComputedStyle(el).paddingBottom),
        };
      });
      expect(bounds.top).toBeGreaterThanOrEqual(8);
      expect(bounds.bottom).toBeGreaterThanOrEqual(8);
      await page.screenshot({ path: testInfo.outputPath(`pagination-spacing-${width}.png`) });
    }
  });
}

for (const path of ['/image', '/chat']) {
  test(`template without variables applies immediately and attachment hint lasts one second on ${path}`, async ({
    page,
  }, testInfo) => {
    const state = await mockApi(page);
    await page.goto(path);
    if (path === '/chat') await page.getByRole('button', { name: 'Изображение', exact: true }).click();
    if (path === '/chat') await page.getByRole('button', { name: 'Развернуть панель' }).click();
    const title = 'Портрет в масштабе';
    const apply = async () => {
      if (path === '/image')
        await page.getByRole('button', { name: `Использовать шаблон ${title}`, exact: true }).click();
      else {
        const card = page
          .locator('.cw-card')
          .filter({ has: page.getByRole('button', { name: `Открыть шаблон: ${title}`, exact: true }) });
        await card.hover();
        await card.locator('.cw-template-open').click();
      }
    };
    await expect(
      page.getByRole('button', {
        name: (path === '/image' ? 'Использовать шаблон ' : 'Открыть шаблон: ') + title,
        exact: true,
      }),
    ).toBeVisible();
    await page.clock.install({ time: new Date('2026-11-13T12:00:00Z') });
    await page.clock.pauseAt(new Date('2026-11-13T12:00:01Z'));
    await apply();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator(path === '/image' ? '#img-draft' : '#cw-draft')).toHaveValue(
      /Ultra-photorealistic/,
    );
    const add = page.getByRole('button', {
      name: path === '/image' ? 'Добавить изображение' : 'Добавить файл',
      exact: true,
    });
    await expect(add).toHaveClass(/template-glow-active/);
    await expect(add).toHaveCSS('animation-name', 'none');
    await expect(add).toHaveCSS('transition-duration', '0s');
    await page.clock.runFor(999);
    await expect(add).toHaveClass(/template-glow-active/);
    await page.clock.runFor(1);
    await expect(add).not.toHaveClass(/template-glow-active/);
    await expect(add).toHaveClass(/needs-template-images/);
    await page.clock.resume();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`template-applied-${width}.png`) });
    }
    await add.click();
    await selectLibraryFile(page, 'Test result');
    await expect(add).not.toHaveClass(/needs-template-images/);
    expect(state.tasks).toHaveLength(0);
    expect(state.sends).toHaveLength(0);
  });
}

for (const modelId of ['bytedance/seedance-2.5', 'alibaba/wan-3.0']) {
  for (const path of ['/video', '/chat']) {
    test(`mixed video references survive reload and reach the request on ${path} with ${modelId}`, async ({
      page,
    }, testInfo) => {
      test.setTimeout(120_000);
      const state = await mockApi(page);
      const models = structuredClone(catalog);
      const chosen = models.find((m) => m.reference.model === modelId)!;
      chosen.schema.properties!.task!.properties!.fileIds = {
        type: 'array',
        items: { type: 'integer' },
        maxItems: modelId === 'alibaba/wan-3.0' ? 15 : 40,
      };
      chosen.schema.properties!.options!.properties!.inputReferences = {
        type: 'array',
        maxItems: modelId === 'alibaba/wan-3.0' ? 15 : 40,
        items: {
          type: 'object',
          properties: { url: { type: 'string' }, type: { enum: ['image', 'video'] } },
          required: ['url', 'type'],
        },
        'x-referenceLimits': {
          image: { maxItems: modelId === 'alibaba/wan-3.0' ? 10 : 30 },
          video: {
            maxItems: modelId === 'alibaba/wan-3.0' ? 5 : 10,
            maxBytes: 200 * 1024 * 1024,
            mimeTypes: ['video/mp4', 'video/quicktime'],
          },
        },
      };
      await page.route('**/api/aimodels?*', (route) =>
        route.fulfill({
          json: catalogResponse(
            route.request().url(),
            catalogProvider(new URL(route.request().url())) === 'OPEN_ROUTER_CONVERSATION'
              ? [agent]
              : models.filter(
                  (m) => m.reference.provider === catalogProvider(new URL(route.request().url())),
                ),
          ),
        }),
      );
      const clip = {
        ...file,
        id: 14,
        uid: 'reference-clip',
        name: 'Исходный ролик.mp4',
        type: 'VIDEO',
        mime: 'video/mp4',
        size: 1024,
        path: '/test-video.mp4',
      };
      const files = [file, clip];
      await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination(files) }));
      await page.route(/\/api\/file\/\d+$/, (route) =>
        route.fulfill({ json: files.find((f) => f.id === Number(route.request().url().split('/').pop())) }),
      );
      await page.goto(path);
      if (path === '/video') await chooseModel(page, `OPEN_ROUTER_VIDEO:${modelId}`);
      else {
        await page.getByRole('button', { name: 'Видео', exact: true }).first().click();
        await page.getByRole('button', { name: /^Модель:/ }).click();
        await page.getByRole('option', { name: modelTitle(chosen), exact: true }).click();
      }
      await applyVideoTemplate(page, path, 'Послание в объектив');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.locator(path === '/video' ? '#vd-draft' : '#cw-draft')).toHaveValue(
        /Герой - тот, кто на загруженном фото/,
      );
      // Templates select Wan; the selected model must survive editing and reload.
      if (path === '/video') await chooseModel(page, `OPEN_ROUTER_VIDEO:${modelId}`);
      else {
        await page.getByRole('button', { name: /^Модель:/ }).click();
        await page.getByRole('option', { name: modelTitle(chosen), exact: true }).click();
      }
      await page
        .getByRole('button', {
          name: path === '/video' ? 'Добавить фото или видео' : 'Добавить файл',
          exact: true,
        })
        .click();
      const picker = page.getByRole('dialog', { name: 'Библиотека' });
      await picker.getByText(clip.name, { exact: true }).click();
      await picker.getByText(file.name, { exact: true }).click();
      await picker.getByRole('button', { name: 'Добавить (2)', exact: true }).click();
      await expect(page.locator('.composer-attachment')).toHaveCount(2);
      await expect(page.locator('.composer-attachment').first()).toContainText(clip.name);
      // Wait for the existing draft debounce before reloading.
      await expect
        .poll(() => page.evaluate(() => JSON.stringify(localStorage)))
        .toContain('Исходный ролик.mp4');
      await page.reload();
      await expect(page.locator('.composer-attachment')).toHaveCount(2);
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({ path: testInfo.outputPath(`mixed-references-${width}.png`) });
      }
      await page
        .getByRole('button', { name: path === '/video' ? 'Собрать видео' : 'Отправить запрос', exact: true })
        .click();
      if (path === '/video') {
        await expect.poll(() => state.tasks.length).toBe(1);
        expect(state.tasks[0].task.references).toEqual([14, 12].map((id) => ({ type: 'FILE', id })));
        expect(state.tasks[0].task.fileIds).toBeUndefined();
        expect(state.tasks[0].task.referenceMode).toBe('references');
      } else {
        await expect.poll(() => state.sends.length).toBe(1);
        expect(state.sends[0].references).toEqual([14, 12].map((id) => ({ type: 'FILE', id })));
        expect(state.sends[0].settings.instructions).toContain('Режим видеореференсов: references');
      }
    });
  }
}

test('Grok conversation accepts a photo as its first frame', async ({ page }) => {
  const state = await mockApi(page);
  const grok = catalog.find((m) => m.reference.model === 'x-ai/grok-imagine-video-1.5-lite')!;
  const conversation = savedConversation(150);
  conversation.options.tools = [
    {
      uid: 'VIDEO',
      settings: {
        model: grok.reference,
        options: { duration: 10, generateAudio: true },
        isLockSelection: true,
      },
    },
  ];
  state.conversations.push(conversation);
  await page.goto('/chat?conversation=150');
  await expect(page.getByRole('button', { name: /^Модель:/ })).toContainText('Grok');
  await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
  await selectLibraryFile(page, 'Test result');
  await expect(page.locator('.composer-attachment')).toHaveCount(1);
  await expect(
    page.getByText('Модель не поддерживает выбранное количество референсов.', { exact: true }),
  ).toHaveCount(0);
  expect(state.sends).toHaveLength(0);
});

test('media skeleton loads, reports failure and retries without opening the file', async ({
  page,
}, testInfo) => {
  await mockApi(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let fail = false;
  await page.route('**/media/gallery-1.jpg', async (route) => {
    await pending;
    if (fail) return route.fulfill({ status: 404, body: '' });
    await route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jF1kAAAAASUVORK5CYII=',
        'base64',
      ),
    });
  });
  await page.goto('/library', { waitUntil: 'domcontentloaded' });
  const frame = page.locator('.library-card .media-loading-frame').first();
  await expect(frame.locator('.skeleton')).toBeVisible();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const bounds = await frame.evaluate((element) => {
      const skeleton = element.querySelector('.skeleton')!.getBoundingClientRect();
      const tile = element.closest('.library-media')!.getBoundingClientRect();
      return {
        gapLeft: skeleton.left - tile.left,
        gapTop: skeleton.top - tile.top,
        gapRight: tile.right - skeleton.right,
        gapBottom: tile.bottom - skeleton.bottom,
      };
    });
    for (const gap of Object.values(bounds)) expect(Math.abs(gap)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath(`skeleton-${width}.png`) });
  }
  release();
  await expect(frame.locator('.skeleton')).toHaveCount(0);
  await expect(frame.locator('img')).toHaveJSProperty('naturalWidth', 1);
  await expect(page.getByRole('link', { name: 'Мой аккаунт' })).toContainText('GF');
  fail = true;
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(frame).toContainText('Не удалось загрузить');
  fail = false;
  await frame.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect(frame.locator('.media-loading-error')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('video previews load on visibility and pause when scrolled away', async ({ page }) => {
  await mockApi(page);
  const requested = new Set<string>();
  page.on('request', (request) => requested.add(new URL(request.url()).pathname));
  await page.goto('/chat', { waitUntil: 'domcontentloaded' });
  await page.locator('#cw-mode').getByRole('button', { name: 'Видео', exact: true }).click();
  await page.getByRole('button', { name: 'Развернуть панель', exact: true }).click();
  const videos = page.locator('#cw-gallery video');
  await expect(videos.first()).toBeAttached();
  await expect
    .poll(() => videos.evaluateAll((nodes) => nodes.filter((n) => n.hasAttribute('src')).length))
    .toBeGreaterThan(0);
  const initial = await videos.evaluateAll((nodes) => ({
    total: nodes.length,
    active: nodes.filter((n) => n.hasAttribute('src')).length,
  }));
  expect(initial.active).toBeLessThan(initial.total);
  const firstSrc = await videos.first().getAttribute('src');
  expect(firstSrc).toContain('/previews/');
  const lastCard = page.locator('#cw-gallery .cw-card').last();
  const lastId = await lastCard.locator('..').getAttribute('data-masonry-key');
  const last = templates[Number(lastId) - 1];
  const sources = [last.previewSrc || last.src, last.poster || last.src.replace(/\.mp4$/, '.jpg')];
  expect(sources.some((source) => requested.has(source))).toBe(false);
  await videos.last().scrollIntoViewIfNeeded();
  await expect.poll(() => sources.every((source) => requested.has(source))).toBe(true);
  await expect.poll(() => videos.first().evaluate((node) => (node as HTMLVideoElement).paused)).toBe(true);
  await expect(videos.first()).toHaveAttribute('src', firstSrc!);
});

test(
  'finished Studio video reveals its player when only metadata is delivered',
  { tag: '@mobile-layout' },
  async ({ page }) => {
    const state = await mockApi(page);
    state.conversations.push(savedConversation());
    state.messages.set(101, [
      { id: 1, role: 'USER', text: 'Создай ролик', files: [], createdDate: file.createdDate },
      {
        id: 2,
        role: 'ASSISTANT',
        text: 'Готово',
        createdDate: file.createdDate,
        files: [{ ...file, type: 'VIDEO', mime: 'video/mp4', path: '/tests/fixtures/preview.mp4' }],
      },
    ]);
    await page.addInitScript(() => {
      document.addEventListener('loadeddata', (event) => event.stopImmediatePropagation(), true);
    });
    await page.goto('/chat?conversation=101', { waitUntil: 'domcontentloaded' });
    const frame = page.locator('.cw-thread .cw-shot-frame');
    const video = frame.locator('video[controls]');
    await frame.scrollIntoViewIfNeeded();
    await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.videoWidth)).toBeGreaterThan(0);
    await expect(frame).toHaveAttribute('aria-busy', 'false');
    await expect(video).toBeVisible();
    await expect(frame.locator('.skeleton')).toHaveCount(0);
  },
);

test('conversation skeletons stay inside image and video frames', async ({ page }, testInfo) => {
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  state.messages.set(101, [
    { id: 1, role: 'USER', text: 'Покажи результаты', files: [], createdDate: file.createdDate },
    {
      id: 2,
      role: 'ASSISTANT',
      text: 'Результаты',
      files: [file, { ...file, id: 13, type: 'VIDEO', mime: 'video/mp4', path: '/test-video.mp4' }],
      createdDate: file.createdDate,
    },
  ]);
  const pending = new Promise<void>(() => {});
  await page.route('**/media/gallery-1.jpg', async (route) => {
    await pending;
    await route.abort();
  });
  await page.route('**/test-video.mp4', async (route) => {
    await pending;
    await route.abort();
  });
  await page.goto('/chat?conversation=101', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.cw-thread .media-loading-frame')).toHaveCount(2);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const geometry = await page.locator('.cw-thread .media-loading-frame').evaluateAll((nodes) =>
      nodes.map((n) => {
        const frame = n.getBoundingClientRect(),
          skel = n.querySelector('.skeleton')!.getBoundingClientRect(),
          thread = n.closest('.cw-thread')!.getBoundingClientRect();
        return {
          contained:
            skel.left >= frame.left - 1 &&
            skel.right <= frame.right + 1 &&
            skel.top >= frame.top - 1 &&
            skel.bottom <= frame.bottom + 1,
          withinThread: frame.left >= thread.left - 1 && frame.right <= thread.right + 1,
          width: frame.width,
          height: frame.height,
          overflow: getComputedStyle(n).overflow,
        };
      }),
    );
    for (const g of geometry) {
      expect(g.contained).toBe(true);
      expect(g.withinThread).toBe(true);
      expect(g.width).toBeGreaterThan(0);
      expect(g.height).toBeCloseTo(Math.min(360, g.width * 0.75), -1);
      expect(g.overflow).toBe('hidden');
    }
    await page.screenshot({ path: testInfo.outputPath(`conversation-skeleton-${width}.png`) });
  }
});

test('video settings use designer previews and preserve option selection', async ({ page }) => {
  await page.route('**/media/studio-settings/*.webp', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"/>',
    }),
  );
  const state = await openStudioVideoSettings(page);
  await page.getByRole('button', { name: 'Обстановка Не задано' }).click();
  const option = page.getByRole('button', { name: 'В студии', exact: true });
  const preview = option.locator('img');
  await expect(preview).toBeVisible();
  await expect
    .poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await option.click();
  await expect(option).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Обстановка В студии' }).locator('img')).toHaveAttribute(
    'src',
    (await preview.getAttribute('src'))!,
  );
  expect(state.sends).toHaveLength(0);
});

test('undersized video references are blocked before a paid request', async ({ page }) => {
  const state = await mockApi(page);
  const models = structuredClone(catalog);
  const chosen = models.find((m) => m.reference.model === 'bytedance/seedance-2.5')!;
  chosen.schema.properties!.task!.properties!.fileIds = { type: 'array', maxItems: 40 };
  chosen.schema.properties!.options!.properties!.inputReferences = {
    type: 'array',
    maxItems: 40,
    items: { properties: { type: { enum: ['image', 'video'] } } },
    'x-referenceLimits': { video: { maxItems: 10, minPixels: 407696 } },
  };
  await page.route('**/api/aimodels?*', (route) =>
    route.fulfill({
      json: catalogResponse(
        route.request().url(),
        catalogProvider(new URL(route.request().url())) === 'OPEN_ROUTER_CONVERSATION'
          ? [agent]
          : models.filter((m) => m.reference.provider === catalogProvider(new URL(route.request().url()))),
      ),
    }),
  );
  const clip = {
    ...file,
    id: 13,
    name: 'Small reference',
    type: 'VIDEO',
    mime: 'video/mp4',
    path: '/media/templates/2026-11-13/video/previews/17.mp4',
    size: 10000,
  };
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([clip]) }));
  await page.route('**/api/file/13', (route) => route.fulfill({ json: clip }));
  await page.route('**/media/templates/2026-11-13/video/**', (route) =>
    route.fulfill({
      path: new URL(
        route.request().url().includes('previews/')
          ? '../fixtures/legacy-templates/preview-17.mp4'
          : '../fixtures/landscape.mp4',
        import.meta.url,
      ).pathname,
      contentType: 'video/mp4',
    }),
  );
  await page.goto('/video');
  await chooseModel(page, 'OPEN_ROUTER_VIDEO:bytedance/seedance-2.5');
  await page.getByRole('button', { name: 'Добавить фото или видео', exact: true }).click();
  await selectLibraryFile(page, clip.name);
  await submit(page, 'Continue this clip', 'video');
  await expect(page.getByRole('alert').filter({ hasText: 'Слишком маленькое видео' })).toBeVisible();
  expect(state.tasks).toHaveLength(0);
  expect(state.sends).toHaveLength(0);
  clip.path = '/media/templates/2026-11-13/video/06.mp4';
  await submit(page, 'Continue this clip', 'video');
  await expect.poll(() => state.tasks.length).toBe(1);
  expect(state.tasks[0].task.references).toEqual([13].map((id) => ({ type: 'FILE', id })));
  expect(state.tasks[0].task.fileIds).toBeUndefined();
});

test(
  'chat video template selects Wan and keeps the updated identity instructions',
  { tag: '@smoke' },
  async ({ page }) => {
    const state = await mockApi(page);
    await page.goto('/chat');
    await page.getByRole('button', { name: 'Видео', exact: true }).first().click();
    await applyVideoTemplate(page, '/chat', 'Послание в объектив');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('#cw-draft')).toHaveValue(/^Duration: 18-second video/);
    await expect(page.locator('#cw-draft')).toHaveValue(/Герой - тот, кто на загруженном фото/);
    await expect(page.getByRole('button', { name: /^Модель:/ })).toContainText('Wan');
    await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
    await selectLibraryFile(page, file.name);
    await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
    await expect.poll(() => state.sends.length).toBe(1);
    expect(state.sends[0].settings.instructions ?? '').not.toContain('Структура: Один кадр');
    expect(state.sends[0].settings.tools[0].settings.options.duration).toBe(18);
  },
);

async function templateVideoSetup(page: Page) {
  page.setDefaultTimeout(20000);
  const state = await mockApi(page);
  const templateIndex = templates.findIndex((item) => item.title === 'Замена персонажа в танце');
  const template = templates[templateIndex];
  const prompts = JSON.parse(
    readFileSync(
      new URL('../fixtures/legacy-templates/template-prompts/video.json', import.meta.url),
      'utf8',
    ),
  );
  await page.route(
    (url) =>
      ['/genfactory/api/template/299', '/genfactory/api/template/' + (templateIndex + 1)].includes(
        url.pathname,
      ),
    (route) =>
      route.fulfill({
        json: {
          ...template,
          referenceVideoSrc:
            'https://genfactory.gnosisai.ru/media/templates/2026-11-13/video/references/03.mp4',
          id: String(templateIndex + 1),
          prompt: prompts[template.id],
        },
      }),
  );
  const models = structuredClone(catalog);
  const wan = models.find((item) => item.reference.model === 'alibaba/wan-3.0')!;
  wan.schema.properties!.task!.properties!.fileIds = {
    type: 'array',
    items: { type: 'integer' },
    maxItems: 15,
  };
  wan.schema.properties!.options!['x-videoInput'] = { autoRatio: true, frameRatio: 'source' };
  wan.schema.properties!.options!.properties!.inputReferences = {
    type: 'array',
    maxItems: 15,
    items: { type: 'object', properties: { url: { type: 'string' }, type: { enum: ['image', 'video'] } } },
    'x-referenceLimits': {
      image: { maxItems: 10 },
      video: { maxItems: 5, maxTotalDuration: 15, maxCombinedDuration: 30, mimeTypes: ['video/mp4'] },
    },
  };
  await page.route('**/api/aimodels?*', (route) =>
    route.fulfill({
      json: catalogResponse(
        route.request().url(),
        catalogProvider(new URL(route.request().url())) === 'OPEN_ROUTER_CONVERSATION'
          ? [agent]
          : models.filter(
              (item) => item.reference.provider === catalogProvider(new URL(route.request().url())),
            ),
      ),
    }),
  );
  const clip = {
    ...file,
    id: 314,
    name: '03.mp4',
    type: 'VIDEO',
    mime: 'video/mp4',
    path: '/media/templates/2026-11-13/video/references/03.mp4',
  };
  await page.route('**/media/templates/2026-11-13/video/references/03.mp4', (route) =>
    route.fulfill({
      path: new URL('../fixtures/landscape.mp4', import.meta.url).pathname,
      contentType: 'video/mp4',
    }),
  );
  await page.route('**/api/file', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    state.uploads++;
    return route.fulfill({ json: clip });
  });
  await page.route('**/api/file/314', (route) => route.fulfill({ json: clip }));
  return { state, clip };
}

async function applyVideoTemplate(page: Page, path: string, title: string) {
  if (path === '/video') {
    await page.getByRole('button', { name: `Использовать шаблон ${title}`, exact: true }).click();
  } else {
    const expand = page.getByRole('button', { name: 'Развернуть панель', exact: true });
    if (await expand.isVisible()) await expand.click();
    await page.getByRole('button', { name: `Открыть шаблон: ${title}`, exact: true }).click();
  }
}

for (const path of ['/video', '/chat']) {
  test(`template video attaches automatically, survives reload and reaches generation on ${path}`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const { state, clip } = await templateVideoSetup(page);
    await page.goto(path);
    if (path === '/chat') await page.getByRole('button', { name: 'Видео', exact: true }).first().click();
    if (path === '/video') await page.locator('.img-settings .cw-plus').click();
    else await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
    await selectLibraryFile(page, file.name);
    await applyVideoTemplate(page, path, 'Замена персонажа в танце');
    await expect(page.locator('.composer-attachment')).toHaveCount(2);
    await expect(page.locator('.composer-attachment').first()).toContainText(clip.name);
    expect(state.uploads).toBe(0);
    await applyVideoTemplate(page, path, 'Замена персонажа в танце');
    await expect(page.locator('.composer-attachment')).toHaveCount(2);
    await expect
      .poll(() => page.evaluate(() => JSON.stringify(localStorage)))
      .toContain('templateVideoReference');
    await page.reload();
    await expect(page.locator('.composer-attachment')).toHaveCount(2);
    await applyVideoTemplate(page, path, 'Замена персонажа в танце');
    await expect(page.locator('.composer-attachment')).toHaveCount(2);
    expect(state.uploads).toBe(0);
    await page.setViewportSize({ width: 390, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('template-reference-mobile.png') });
    await page
      .getByRole('button', { name: path === '/video' ? 'Собрать видео' : 'Отправить запрос', exact: true })
      .click();
    if (path === '/video') {
      await expect.poll(() => state.tasks.length).toBe(1);
      expect(state.tasks[0].task).not.toHaveProperty('fileIds');
      expect(state.tasks[0].task.references).toEqual([
        {
          type: 'URL',
          mime: 'video/mp4',
          url: 'https://genfactory.gnosisai.ru/media/templates/2026-11-13/video/references/03.mp4',
        },
        { type: FileReferenceType.FILE, id: file.id },
      ]);
      expect(state.tasks[0].task.referenceMode).toBe('references');
    } else {
      await expect.poll(() => state.sends.length).toBe(1);
      expect(state.sends[0].references).toEqual([
        {
          type: 'URL',
          url: 'https://genfactory.gnosisai.ru/media/templates/2026-11-13/video/references/03.mp4',
          mime: 'video/mp4',
        },
        { type: 'FILE', id: 12 },
      ]);
      expect(state.sends[0].text).not.toContain('[Genfactory:studio-context');
      expect(state.sends[0].settings.instructions).toContain('Режим видеореференсов: references');
    }
  });

  if (path === '/chat')
    test(`template selection does not download the source even when the media endpoint fails on ${path}`, async ({
      page,
    }) => {
      const { state } = await templateVideoSetup(page);
      await page.goto(path);
      if (path === '/chat') await page.getByRole('button', { name: 'Видео', exact: true }).first().click();
      const draft = page.locator('#cw-draft');
      await draft.fill('Мой исходный текст');
      const source = '**/media/templates/2026-11-13/video/references/03.mp4';
      await page.route(source, (route) => route.fulfill({ status: 503, body: 'Unavailable' }));
      await applyVideoTemplate(page, path, 'Замена персонажа в танце');
      await expect(page.locator('.composer-attachment')).toHaveCount(1);
      await expect(page.locator('.cw-plus .upload-button-spinner')).toHaveCount(0);
      expect(state.uploads).toBe(0);
      expect(state.tasks).toHaveLength(0);
      expect(state.sends).toHaveLength(0);
      await page.unroute(source);
      await applyVideoTemplate(page, path, 'Замена персонажа в танце');
      await expect(page.locator('.composer-attachment')).toHaveCount(1);
      await applyVideoTemplate(page, path, 'Послание в объектив');
      await expect(page.locator('.composer-attachment')).toHaveCount(0);
    });
}

for (const path of ['/chat']) {
  test(`public template selection does not leak into another editor on ${path}`, async ({ page }) => {
    const { state } = await templateVideoSetup(page);
    await page.goto(path);
    await page.getByRole('button', { name: 'Видео', exact: true }).first().click();
    await applyVideoTemplate(page, path, 'Замена персонажа в танце');
    await expect(page.locator('.composer-attachment')).toHaveCount(1);
    await expect(page.locator('.cw-plus .upload-button-spinner')).toHaveCount(0);
    await page.getByRole('link', { name: 'Изображения', exact: true }).click();
    await expect(page).toHaveURL(/\/image/);
    await expect(page.locator('.composer-attachment')).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Идея', exact: true })).toHaveValue('');
    expect(state.uploads).toBe(0);
  });
}

for (const path of ['/video', '/chat']) {
  test(`a manually reattached template video stays when another template is applied on ${path}`, async ({
    page,
  }) => {
    const { clip } = await templateVideoSetup(page);
    await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([file, clip]) }));
    await page.goto(path);
    if (path === '/chat') await page.getByRole('button', { name: 'Видео', exact: true }).first().click();
    await applyVideoTemplate(page, path, 'Замена персонажа в танце');
    await expect(page.locator('.composer-attachment')).toHaveCount(1);
    await page.getByRole('button', { name: `Убрать ${clip.name}`, exact: true }).click();
    if (path === '/video') await page.locator('.img-settings .cw-plus').click();
    else await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
    await selectLibraryFile(page, clip.name);
    await expect(page.locator('.composer-attachment')).toHaveCount(1);
    await applyVideoTemplate(page, path, 'Послание в объектив');
    await expect(page.locator('.composer-attachment')).toHaveCount(1);
    await expect(page.locator('.composer-attachment')).toContainText(clip.name);
  });
}

for (const width of [390, 1440])
  test(`image video and library open files in the shared viewer ${width}`, async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width, height: 900 });
    let item = { ...file, origin: { kind: 'GENERATION' } };
    await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([item]) }));
    await page.route('**/api/file/12', (route) => route.fulfill({ json: item }));
    for (const path of ['/image', '/video', '/library']) {
      const video = path === '/video';
      item = {
        ...file,
        origin: { kind: 'GENERATION' },
        ...(video ? { type: 'VIDEO', mime: 'video/mp4', path: '/test-video.mp4' } : {}),
      };
      await page.goto(path);
      if (path !== '/library') await page.getByRole('tab', { name: 'Генерации' }).click();
      const trigger = page.locator(path === '/library' ? '.library-card' : '.image-result-open').first();
      await trigger.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toHaveClass(/file-preview-dialog/);
      await expect(dialog).not.toHaveClass(/home-image-view/);
      await expect(dialog.getByRole('heading', { name: file.name, exact: true })).toBeVisible();
      const media = dialog.locator(video ? '.media-preview video' : '.media-preview img');
      await expect(media).toBeVisible();
      await openViewerActions(page);
      await openFileMenuGroup(page);
      await expect(dialog.getByRole('link', { name: 'Оригинал' })).toHaveAttribute(
        'href',
        video ? /test-video.mp4$/ : /gallery-1.jpg$/,
      );
      await expect(dialog.getByRole('button', { name: 'Скачать файл', exact: true })).toBeVisible();
      if (!video) {
        await openFileMenuGroup(page, 'Использовать в…');
        await expect(dialog.getByRole('button', { name: 'Как референс', exact: true })).toBeVisible();
      }
      await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      if (path !== '/library') await expect(trigger).toBeFocused();
      else await expect(trigger).toBeVisible();
    }
  });

test('generation sources and attached message links use the shared file viewer', async ({ page }) => {
  const state = await mockApi(page);
  const source = { ...file, id: 13, name: 'Original reference', path: '/media/gallery-2.jpg' };
  const generated = {
    ...file,
    origin: {
      kind: 'GENERATION' as const,
      sourceFileIds: [13],
      generation: {
        model: { provider: 'OPEN_ROUTER_IMAGE', model: 'google/gemini-2.5-flash-image' },
        prompt: 'Portrait',
        options: {},
      },
    },
  };
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([generated]) }));
  await page.route('**/api/file/12', (route) => route.fulfill({ json: generated }));
  await page.route('**/api/file/13', (route) => route.fulfill({ json: source }));
  await page.goto('/library');
  await page.locator('.library-card').first().click();
  await openViewerActions(page);
  await openFileMenuGroup(page);
  await page.getByRole('button', { name: 'Параметры генерации', exact: true }).click();
  await page.getByRole('button', { name: source.name, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: source.name, exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть', exact: true }).click();
  state.conversations.push(savedConversation());
  state.messages.set(101, [
    {
      id: 1,
      role: 'ASSISTANT',
      text: '[Открыть результат](/media/gallery-1.jpg)',
      files: [generated],
      createdDate: file.createdDate,
    },
  ]);
  await page.goto('/chat?conversation=101');
  await page.getByRole('link', { name: 'Открыть результат', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveClass(/file-preview-dialog/);
  await expect(page.getByRole('dialog').getByRole('heading', { name: file.name, exact: true })).toBeVisible();
  expect(page.context().pages()).toHaveLength(1);
  expect(state.sends).toHaveLength(0);
  expect(state.tasks).toHaveLength(0);
});

test(`chat restores a public template reference without fetching a private file`, async ({ page }) => {
  const { state } = await templateVideoSetup(page);
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Видео', exact: true }).first().click();
  await applyVideoTemplate(page, '/chat', 'Замена персонажа в танце');
  await expect(page.locator('.composer-attachment')).toHaveCount(1);
  expect(state.uploads).toBe(0);
  await page.locator('.composer-attachment-remove').click();
  await expect(page.locator('.composer-attachment')).toHaveCount(0);
  // Full navigation also verifies persistence beyond the React Query lifetime.
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Видео', exact: true }).first().click();
  let lookups = 0;
  await page.route('**/api/file/314', (route) => {
    lookups++;
    return route.fulfill({
      status: 503,
      json: { message: 'Unavailable' },
    });
  });
  await applyVideoTemplate(page, '/chat', 'Замена персонажа в танце');
  await expect(page.locator('.composer-attachment')).toHaveCount(1);
  expect(lookups).toBe(0);
  expect(state.uploads).toBe(0);
});

const publishedImages = [
  { id: '10', kind: 'image', title: 'Первый шаблон', src: '/media/gallery-1.jpg', prompt: 'Первый промпт' },
  { id: '11', kind: 'image', title: 'Второй шаблон', src: '/media/gallery-2.jpg', prompt: 'Второй промпт' },
];

async function mockPublishedImages(page: Page) {
  await mockApi(page);
  await page.route('**/genfactory/api/template?*', (route) =>
    route.fulfill({ json: pagination(publishedImages.map(({ prompt, ...card }) => card)) }),
  );
  await page.route(/\/genfactory\/api\/template\/\d+$/, (route) =>
    route.fulfill({
      json: publishedImages.find((item) =>
        route
          .request()
          .url()
          .endsWith('/' + item.id),
      ),
    }),
  );
}

for (const path of ['/image', '/chat']) {
  test(`template prompts load individually on selection on ${path}`, async ({ page }) => {
    await mockPublishedImages(page);
    const requests: string[] = [];
    page.on('request', (request) => {
      if (/\/genfactory\/api\/template\/\d+$/.test(request.url()))
        requests.push(request.url().split('/').pop()!);
    });
    await page.goto(path);
    if (path === '/chat') await page.getByRole('button', { name: 'Изображение', exact: true }).click();
    expect(requests).toEqual([]);
    for (const item of publishedImages) {
      if (path === '/image')
        await page.getByRole('button', { name: `Использовать шаблон ${item.title}`, exact: true }).click();
      else await applyVideoTemplate(page, path, item.title);
      await expect(page.locator(path === '/image' ? '#img-draft' : '#cw-draft')).toHaveValue(item.prompt);
    }
    expect(requests).toEqual(publishedImages.map((item) => item.id));
  });
}

test('late template prompt cannot overwrite an edited draft', async ({ page }) => {
  await mockPublishedImages(page);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = false;
  await page.route('**/genfactory/api/template/10', async (route) => {
    started = true;
    await pending;
    await route.fallback();
  });
  await page.goto('/image');
  await page.getByRole('button', { name: 'Использовать шаблон Первый шаблон', exact: true }).click();
  await expect.poll(() => started).toBe(true);
  await page.locator('#img-draft').fill('Мой новый текст');
  const response = page.waitForResponse('**/genfactory/api/template/10');
  release();
  await response;
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(page.locator('#img-draft')).toHaveValue('Мой новый текст');
});

test('long image history keeps pagination and the shared viewer working', async ({ page }) => {
  await mockApi(page);
  let nextPageRequested = false;
  const generated = Array.from({ length: 250 }, (_, index) => ({
    ...file,
    id: 1000 + index,
    name: `History ${index}`,
    preview: {
      image: { status: 'READY', url: file.path, width: 400, height: 300, mime: 'image/png', size: 100 },
    },
    origin: { kind: 'GENERATION', generation: { model: catalog[0].reference, prompt: 'test', options: {} } },
  }));
  await page.route('**/api/file?*', (route) => {
    const pageIndex = Number(new URL(route.request().url()).searchParams.get('pageIndex') || 0);
    if (pageIndex) nextPageRequested = true;
    return route.fulfill({
      json: { ...pagination(pageIndex ? [] : generated), pageIndex, pages: 2, total: 250 },
    });
  });
  await page.goto('/image');
  await page.getByRole('tab', { name: 'Генерации' }).click();
  const first = page.getByRole('button', { name: 'Открыть History 249', exact: true }).first();
  await expect(first).toBeVisible({ timeout: 15000 });
  await expect.poll(() => page.locator('.image-result').count()).toBeLessThan(80);
  await first.click();
  await expect(page.locator('.file-preview-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(first).toBeFocused();
  await page.locator('[data-masonry-key="next-page"]').scrollIntoViewIfNeeded();
  await expect.poll(() => nextPageRequested).toBe(true);
});

for (const path of ['/video', '/chat']) {
  test(`video templates restore their duration and stay editable on ${path}`, async ({ page }) => {
    const { state } = await templateVideoSetup(page);
    await page.route(/\.mp4(?:\?|$)/, (route) => route.abort());
    await page.goto(path);
    if (path === '/chat') await page.getByRole('button', { name: 'Видео', exact: true }).first().click();
    const trigger = page.locator('.image-aspect-trigger');
    await trigger.click();
    const duration = page.getByRole('status', { name: 'Длительность видео' });
    await expect(duration).toHaveText('8 с');
    await page.getByRole('button', { name: 'Уменьшить длительность' }).click();
    await expect(duration).toHaveText('6 с');
    const draft = page.locator(path === '/video' ? '#vd-draft' : '#cw-draft');
    await page.keyboard.press('Escape');
    await applyVideoTemplate(page, path, 'Замена персонажа в танце');
    await trigger.click();
    await expect(draft).toHaveValue(/^Duration: 15-second video\./);
    await page.getByRole('button', { name: 'Уменьшить длительность' }).click();
    await expect(draft).toHaveValue(/^Duration: 10-second video\./);
    expect(state.tasks).toHaveLength(0);
    expect(state.sends).toHaveLength(0);
  });
}

test('unsupported template duration preserves the form and does not upload a reference', async ({ page }) => {
  const { state } = await templateVideoSetup(page);
  const models = structuredClone(catalog);
  const firstVideo = models.find((item) => item.reference.provider === 'OPEN_ROUTER_VIDEO')!;
  firstVideo.schema.properties!.options!.properties!.duration = { type: 'integer', enum: [1, 4, 6, 8] };
  const wan = models.find((item) => item.reference.model === 'alibaba/wan-3.0')!;
  wan.schema.properties!.options!.properties!.duration = { type: 'integer', enum: [2, 4, 6, 8] };
  await page.route('**/api/aimodels?*', (route) =>
    route.fulfill({
      json: catalogResponse(
        route.request().url(),
        models.filter((item) => item.reference.provider === catalogProvider(new URL(route.request().url()))),
      ),
    }),
  );
  await page.goto('/video');
  await chooseModel(page, 'OPEN_ROUTER_VIDEO:' + firstVideo.reference.model);
  await page.locator('#vd-draft').fill('Сохранить мой текст');
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  await page
    .getByRole('group', { name: 'Длительность', exact: true })
    .getByText('1 с', { exact: true })
    .click();
  await page.keyboard.press('Escape');
  await applyVideoTemplate(page, '/video', 'Замена персонажа в танце');
  await expect(page.getByRole('alert')).toContainText('не поддерживается моделью');
  await expect(page.locator('#vd-draft')).toHaveValue('Сохранить мой текст');
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  await expect(page.getByRole('radio', { name: '1 с', exact: true })).toBeChecked();
  expect(state.uploads).toBe(0);
  expect(state.tasks).toHaveLength(0);
});

test('public template reference can be removed or switched without uploads or source fetches', async ({
  page,
}) => {
  const { state } = await templateVideoSetup(page);
  let sourceFetches = 0;
  page.on('request', (request) => {
    if (
      request.url().includes('/media/templates/') &&
      request.url().endsWith('.mp4') &&
      ['fetch', 'xhr'].includes(request.resourceType())
    )
      sourceFetches++;
  });
  await page.goto('/video');
  for (const title of [
    'Замена персонажа в танце',
    'Замена героев в сцене у бара',
    'Новая сцена по видеореференсу',
  ]) {
    await applyVideoTemplate(page, '/video', title);
    await expect(page.locator('.composer-attachment')).toHaveCount(1);
    await expect(page.locator('.composer-attachment')).toContainText(
      {
        'Замена персонажа в танце': '03.mp4',
        'Замена героев в сцене у бара': '05.mp4',
        'Новая сцена по видеореференсу': '08.mp4',
      }[title]!,
    );
    await expect(page.locator('.composer-attachment-preview .file-placeholder')).toBeVisible();
    await expect(
      page.locator('.composer-attachment-preview img, .composer-attachment-preview video'),
    ).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Убрать 08.mp4', exact: true }).click();
  await expect(page.locator('.composer-attachment')).toHaveCount(0);
  await applyVideoTemplate(page, '/video', 'Замена персонажа в танце');
  await applyVideoTemplate(page, '/video', 'Послание в объектив');
  await expect(page.locator('.composer-attachment')).toHaveCount(0);
  expect(state.uploads).toBe(0);
  expect(sourceFetches).toBe(0);
  expect(state.tasks).toHaveLength(0);
});

test('public template request failure restores its reference and the user photo', async ({ page }) => {
  const { state } = await templateVideoSetup(page);
  await page.route('**/api/task', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 503, json: { code: 'BAD_GATEWAY', message: 'Unavailable' } })
      : route.fallback(),
  );
  await page.goto('/video');
  await page.locator('.img-settings .cw-plus').click();
  await selectLibraryFile(page, file.name);
  await applyVideoTemplate(page, '/video', 'Замена персонажа в танце');
  await expect(page.locator('.composer-attachment')).toHaveCount(2);
  await expect(page.locator('#vd-draft')).not.toHaveValue('');
  await page.getByRole('button', { name: 'Собрать видео', exact: true }).click();
  await expect(page.getByText(/Сервис временно недоступен.*Проверьте результат/)).toBeVisible();
  await expect(page.locator('.composer-attachment')).toHaveCount(2);
  await expect(page.locator('.composer-attachment').first()).toContainText('03.mp4');
  expect(state.uploads).toBe(0);
});

test('conversation previews are rounded, URL references use placeholders and fullscreen video fits the frame', async ({
  page,
}) => {
  const state = await mockApi(page);
  state.conversations.push({ ...savedConversation(), tags: ['genfactory', 'content-studio'] });
  const url = 'https://external.example.test/reference.mp4';
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url() === url) requests.push(url);
  });
  state.messages.set(101, [
    {
      id: 1,
      role: 'USER',
      text: 'Используй референсы',
      files: [file],
      references: [
        { type: FileReferenceType.FILE, id: file.id },
        { type: FileReferenceType.URL, url, mime: 'video/mp4' },
      ],
      createdDate: file.createdDate,
    },
    {
      id: 2,
      role: 'ASSISTANT',
      text: 'Готово',
      files: [
        { ...file, id: 13, type: 'VIDEO', mime: 'video/mp4', path: '/test-video.mp4', preview: undefined },
      ],
      createdDate: file.createdDate,
    },
  ]);
  await page.goto('/chat?conversation=101');
  const thumb = page.locator('.as-thumbs .content-thumb').first();
  await expect(thumb).toBeVisible();
  expect(
    await thumb.evaluate((element) => ({
      radius: getComputedStyle(element).borderRadius,
      overflow: getComputedStyle(element).overflow,
    })),
  ).toEqual({ radius: '10px', overflow: 'hidden' });
  const external = page.locator('.content-external-reference');
  await expect(external.locator('.file-placeholder')).toBeVisible();
  await expect(external.locator('img, video')).toHaveCount(0);
  expect(requests).toEqual([]);
  await thumb.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('rounded-reference-placeholders.png') });
  const video = page.locator('video.as-pic');
  await expect(video).toBeVisible();
  await video.evaluate((element) => element.requestFullscreen());
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.tagName)).toBe('VIDEO');
  await expect(video).toHaveCSS('object-fit', 'contain');
  const box = await video.boundingBox();
  expect(box!.width).toBe(page.viewportSize()!.width);
  expect(box!.height).toBe(page.viewportSize()!.height);
  await page.screenshot({ path: test.info().outputPath('conversation-video-fullscreen.png') });
  await page.evaluate(() => document.exitFullscreen());
});

for (const width of [390, 768, 1440]) {
  test(`artifacts loading cards keep their geometry after the first response ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockApi(page);
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/artifact?*', async (route) => {
      await pending;
      await route.fulfill({
        json: pagination(
          Array.from({ length: 8 }, (_, index) => ({
            id: 100 + index,
            userId: 7,
            name: `Result ${index}`,
            createdDate: file.createdDate,
            activityDate: file.createdDate,
            ...(index % 2 === 0
              ? { type: 'FILE', fileType: 'IMAGE', mime: file.mime, size: 12 }
              : {
                  type: 'CONVERSATION',
                  messageCount: 12,
                  status: 'LOADED',
                  workspace: 'CONTENT_STUDIO',
                  isArchived: false,
                  isFavorite: false,
                }),
          })),
        ),
      });
    });
    await page.goto('/artifacts');
    const grid = page.locator('.artifacts-page .history-list');
    const placeholders = grid.locator('.history-card-loading');
    await expect(placeholders).toHaveCount(8);
    const bounds = (selector: string) =>
      grid.locator(selector).evaluateAll((elements) =>
        elements.map((element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return { x, y, width, height };
        }),
      );
    const before = await bounds('.history-card-loading');
    release();
    await expect(placeholders).toHaveCount(0);
    await expect(grid.locator('.file-entry, .history-card')).toHaveCount(8);
    const after = await bounds('.file-entry, .history-card');

    for (let index = 0; index < before.length; index++) {
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(before[index][key] - after[index][key]), `card ${index} ${key}`).toBeLessThanOrEqual(
          1,
        );
      }
    }
  });
}

for (const width of [390, 1440]) {
  test(`dialog header stays visible while long content scrolls at ${width}px`, async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width, height: 240 });
    await page.goto('/library');
    await page.locator('.file-entry .file-actions > summary').first().click();
    await page.getByRole('button', { name: 'Удалить', exact: true }).click();
    const dialog = page.getByRole('dialog');
    const geometry = await dialog.evaluate((element) => {
      const header = element.querySelector('.modal-head')!;
      const content = element.querySelector('.file-form > p')!;
      const before = {
        header: header.getBoundingClientRect().top,
        content: content.getBoundingClientRect().top,
      };
      element.scrollTop = element.scrollHeight;
      return {
        horizontal: element.scrollWidth - element.clientWidth,
        scroll: element.scrollTop,
        headerShift: header.getBoundingClientRect().top - before.header,
        contentShift: content.getBoundingClientRect().top - before.content,
      };
    });
    expect(geometry.horizontal).toBe(0);
    expect(geometry.scroll).toBeGreaterThan(0);
    expect(Math.abs(geometry.headerShift)).toBeLessThanOrEqual(1);
    expect(geometry.contentShift).toBeLessThan(0);
    await expect(dialog.getByRole('button', { name: 'Закрыть', exact: true })).toBeInViewport();
    await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
    await expect(dialog).toHaveCount(0);
  });
}

for (const path of ['/chat', '/image']) {
  test(`applying a template fills the draft without focusing it on ${path}`, async ({ page }) => {
    await mockApi(page);
    await page.goto(path);
    if (path === '/chat') await page.getByRole('button', { name: 'Изображение', exact: true }).click();
    const draft = page.locator(path === '/chat' ? '#cw-draft' : '#img-draft');
    await draft.fill('Мой исходный текст');
    const title = 'Главное фото на белом фоне (маркетплейс)';
    if (path === '/chat') await page.getByRole('button', { name: 'Развернуть панель' }).click();
    const action = path === '/chat' ? 'Открыть шаблон: ' : 'Использовать шаблон ';
    const template = page.getByRole('button', { name: action + title, exact: true });
    // The center of a missing preview has its own retry action.
    if (path === '/image') await template.click({ position: { x: 24, y: 24 } });
    else await template.click();
    const field = page.getByLabel('Название вашего продукта', { exact: true });
    await expect(field).toBeVisible();
    await expect(draft).not.toBeFocused();
    await field.fill('Красная чашка');
    await expect(draft).toHaveValue(/Красная чашка/);
  });
}

test('template previews keep a skeleton until media loads on image, video and Studio', async ({ page }) => {
  test.setTimeout(60000);
  await mockApi(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ['/image', '/video', '/chat']) {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pattern = /\/media\/.*\.(?:jpg|jpeg|webp|png)(?:[?#]|$)/i;
    const stall = async (request: import('@playwright/test').Route) => {
      await gate;
      await request.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64"/></svg>',
      });
    };
    await page.route(pattern, stall);
    try {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      if (route === '/chat')
        await page.getByRole('button', { name: 'Шаблоны и настройки', exact: true }).click();
      const preview = page.locator('.template-card-media').nth(route === '/chat' ? 0 : 6);
      await preview.scrollIntoViewIfNeeded();
      const card = preview.locator('xpath=ancestor::article[1]');
      await expect(preview.locator('.media-loading-skeleton')).toBeVisible();
      await expect(preview.locator('img')).toHaveCSS('opacity', '0');
      if (route !== '/chat') {
        await preview.hover();
        await expect(card).toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
        await expect(card).toHaveCSS('box-shadow', 'none');
        await expect(card.locator('.card-overlay')).toBeHidden();
      }
      const before = (await preview.boundingBox())!;
      release();
      await expect(preview.locator('.media-loading-skeleton')).toHaveCount(0);
      await expect(preview.locator('img')).toBeVisible();
      await expect(preview.locator('img')).toHaveCSS('opacity', '1');
      if (route !== '/chat') await expect(card.locator('.card-overlay')).toBeVisible();
      const after = (await preview.boundingBox())!;
      expect(after.width).toBeCloseTo(before.width, 0);
      expect(after.height).toBeCloseTo(before.height, 0);
    } finally {
      release();
      await page.unroute(pattern, stall);
    }
  }
});

test('mobile video, library and history cards stack independently with even gaps', async ({ page }) => {
  const state = await mockApi(page);
  state.conversations.push({ ...savedConversation(101), status: 'LOADING' });
  await page.setViewportSize({ width: 390, height: 844 });
  state.generated = [12, 13, 14, 15].map((id) => ({
    ...file,
    id,
    type: 'VIDEO',
    mime: 'video/mp4',
    path: '/test-video.mp4',
    origin: { kind: 'GENERATION' },
  }));
  await page.goto('/video?conversation=101');
  const videoWall = page.locator('.generation-wall .masonry-cards');
  await expect(videoWall.locator('.image-result-pending')).toBeVisible();
  await expect(videoWall.locator('.video-result').first()).toBeVisible();
  await expectColumnGaps(videoWall, 10);

  const libraryFiles = [600, 150, 400, 240].map((height, index) => ({
    ...file,
    id: 20 + index,
    name: `Фото ${index + 1}`,
    preview: { image: { status: 'READY', url: file.path, width: 300, height } },
  }));
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination(libraryFiles) }));
  await page.goto('/library');
  const libraryWall = page.locator('.library-masonry .masonry-cards');
  await expect(libraryWall.locator('.file-entry')).toHaveCount(4);
  await expectColumnGaps(libraryWall, 10);
  const controls = page.locator('.file-controls');
  const toolbar = (await controls.boundingBox())!;
  const gallery = (await libraryWall.boundingBox())!;
  expect(gallery.x).toBeCloseTo(toolbar.x, 0);
  expect(gallery.width).toBeCloseTo(toolbar.width, 0);
  expect(gallery.y - toolbar.y - toolbar.height).toBeCloseTo(0, 0);
  await expect(controls).toHaveCSS('padding-bottom', '12px');

  await page.route('**/api/artifact?*', (route) =>
    route.fulfill({
      json: pagination(
        libraryFiles.map((item) => ({
          ...item,
          type: 'FILE',
          fileType: 'IMAGE',
          activityDate: item.createdDate,
        })),
      ),
    }),
  );
  await page.goto('/artifacts');
  const historyWall = page.locator('.history-view-grid .masonry-cards');
  await expect(historyWall.locator('.file-entry')).toHaveCount(4);
  await expect(page.locator('.history-day')).toHaveCount(1);
  await expectColumnGaps(historyWall, 10);

  async function expectColumnGaps(wall: ReturnType<Page['locator']>, gap: number) {
    await expect(wall).toHaveAttribute('data-columns', '2');
    await expect
      .poll(() =>
        wall.evaluate((grid) => {
          const [a, b, c, d] = [...grid.children].slice(0, 4).map((item) => item.getBoundingClientRect());
          return [Math.round(c.top - a.bottom), Math.round(d.top - b.bottom), Math.abs(c.top - d.top) > 1];
        }),
      )
      .toEqual([gap, gap, true]);
  }
});

test('media results and library use the same mobile card menu as History', async ({ page }) => {
  test.slow();
  const state = await mockApi(page);
  state.conversations.push(savedConversation());
  await page.route('**/api/artifact?*', (route) =>
    route.fulfill({
      json: pagination([
        {
          ...savedConversation(),
          type: 'CONVERSATION',
          activityDate: file.createdDate,
          createdDate: file.createdDate,
        },
      ]),
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });

  for (const route of ['/image', '/video', '/library', '/artifacts', '/history']) {
    const video = route === '/video';
    await page.route('**/api/file?*', (request) =>
      request.fulfill({
        json: pagination([
          {
            ...file,
            ...(video ? { type: 'VIDEO', mime: 'video/mp4', path: '/test-video.mp4' } : {}),
            origin: { kind: 'GENERATION' },
          },
        ]),
      }),
    );
    await page.goto(route);
    if (route === '/image' || video) await page.getByRole('tab', { name: 'Генерации' }).click();
    const trigger =
      route === '/history' || route === '/artifacts'
        ? page.getByLabel('Действия работы Saved creative work', { exact: true })
        : page.getByLabel('Действия с «Test result»', { exact: true });
    await expect(trigger).toHaveCSS('width', '40px');
    await expect(trigger).toHaveCSS('border-radius', '10px');
    await expect(trigger).toHaveCSS('opacity', '1');
    await trigger.click();
    const panel = trigger.locator('..').locator('[data-action-panel]');
    await expect(panel).toHaveCSS('background-color', 'rgb(23, 23, 27)');
  }
});

test('result card deletion is last and removes the file after confirmation', async ({ page }) => {
  await mockApi(page);
  let deleted = false;
  await page.route('**/api/file?*', (route) =>
    route.fulfill({ json: pagination(deleted ? [] : [{ ...file, origin: { kind: 'GENERATION' } }]) }),
  );
  await page.route('**/api/file/12', (route) => {
    if (route.request().method() === 'DELETE') {
      deleted = true;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: file });
  });
  await page.goto('/image');
  await page.getByRole('tab', { name: 'Генерации' }).click();
  const card = page.locator('.image-result').first();
  await card.hover();
  await expect(card.locator('.img-actions')).toHaveCount(0);
  await expect(card.locator('.file-actions > summary')).toHaveCount(1);
  await card.getByLabel('Действия с «Test result»', { exact: true }).click();
  const menu = card.getByLabel('Действия с текущим файлом');
  await expect(menu.getByRole('button', { name: 'Скачать файл', exact: true })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Переделать Test result', exact: true })).toBeVisible();
  const remove = menu.getByRole('button', { name: 'Удалить', exact: true });
  await expect(menu.locator(':scope > button').last()).toHaveText('Удалить');
  await remove.click();
  const dialog = page.getByRole('dialog', { name: 'Удалить файл', exact: true });
  await expect(dialog).toBeVisible();
  expect(deleted).toBe(false);
  const confirm = dialog.getByRole('button', { name: 'Удалить', exact: true });
  await expect(confirm).toHaveCSS('color', 'rgb(17, 17, 17)');
  await confirm.hover();
  await expect(confirm).toHaveCSS('color', 'rgb(17, 17, 17)');
  await confirm.click();
  await expect.poll(() => deleted).toBe(true);
  await expect(page.locator('.image-result')).toHaveCount(0);
});

test('mobile navigation fits a narrow viewport', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/image');
  await page.getByRole('button', { name: 'Открыть меню', exact: true }).click();
  const menu = page.getByRole('complementary', { name: 'Основное меню', exact: true });
  await expect(menu).toBeVisible();
  await expect
    .poll(async () =>
      menu.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.left >= 0 &&
          r.right <= innerWidth &&
          r.top >= 0 &&
          r.bottom <= innerHeight &&
          el.scrollWidth <= el.clientWidth
        );
      }),
    )
    .toBe(true);
});

test('library file action confirmations retain dark text on accent buttons', async ({ page }) => {
  await mockApi(page);
  await page.goto('/library');
  for (const action of ['Удалить', 'Название и теги', 'Переместить']) {
    await page.locator('.file-actions > summary').first().click();
    if (action !== 'Удалить') await openFileMenuGroup(page);
    await page.locator('.file-actions[open]').getByRole('button', { name: action, exact: true }).click();
    const dialog = page.getByRole('dialog');
    const confirm = dialog.locator('.modal-footer .button.primary');
    await expect(confirm).toHaveCSS('color', 'rgb(17, 17, 17)');
    await confirm.hover();
    await expect(confirm).toHaveCSS('color', 'rgb(17, 17, 17)');
    await dialog.getByRole('button', { name: 'Отмена', exact: true }).click();
  }
});

test('mobile file viewer actions and menu fit and deletion closes the viewer', async ({ page }) => {
  await mockApi(page);
  let deleted = false;
  await page.route('**/api/file/12', (route) => {
    if (route.request().method() === 'DELETE') {
      deleted = true;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: file });
  });
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/library');
  await page
    .getByRole('button', { name: /Test result/ })
    .first()
    .click();
  const viewer = page.getByRole('dialog', { name: 'Test result', exact: true });
  await expect(viewer).toBeVisible();
  await viewer.locator('.preview-menu > summary').click();
  const header = viewer.locator('.preview-menu-panel');
  await expect(header.getByRole('button', { name: 'Скачать файл', exact: true })).toBeVisible();
  await openFileMenuGroup(page);
  await expect(header.getByRole('link', { name: 'Оригинал', exact: true })).toHaveAttribute(
    'target',
    '_blank',
  );
  await viewer.locator('.preview-menu > summary').click();
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 640 });
    await viewer.locator('.preview-menu > summary').click();
    const panel = viewer.locator('.preview-menu-panel');
    await expect(panel).toBeVisible();
    const rect = await panel.boundingBox();
    expect(rect!.x).toBeGreaterThanOrEqual(0);
    expect(rect!.x + rect!.width).toBeLessThanOrEqual(width);
    expect(rect!.y + rect!.height).toBeLessThanOrEqual(640);
    await viewer.locator('.preview-menu > summary').click();
  }
  await viewer.locator('.preview-menu > summary').click();
  await header.getByRole('button', { name: 'Удалить', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: 'Удалить файл', exact: true });
  await expect(confirm.locator('.button.primary')).toHaveCSS('color', 'rgb(17, 17, 17)');
  await confirm.getByRole('button', { name: 'Удалить', exact: true }).click();
  await expect.poll(() => deleted).toBe(true);
  await expect(viewer).toHaveCount(0);
});

for (const mode of ['file', 'clipboard', 'activation', 'link', 'unsupported']) {
  test(`file sharing supports ${mode} without eager downloads`, async ({ page }) => {
    await mockApi(page);
    let downloads = 0;
    await page.route('**/api/file/12/content', (route) => {
      downloads++;
      return route.fulfill({ contentType: 'image/png', body: Buffer.from('original file bytes') });
    });
    await page.addInitScript((mode) => {
      const state = { calls: [] as any[], clipboard: '', active: mode !== 'activation' };
      (window as any).shareTest = state;
      Object.defineProperty(navigator, 'userActivation', {
        configurable: true,
        value: {
          get isActive() {
            return state.active;
          },
        },
      });
      Object.defineProperty(navigator, 'canShare', {
        configurable: true,
        value: (data: ShareData) => mode !== 'unsupported' && !!data.files?.length,
      });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value:
          mode === 'clipboard'
            ? undefined
            : async (data: ShareData) => {
                state.calls.push({
                  name: data.files?.[0].name,
                  type: data.files?.[0].type,
                  text: await data.files?.[0].text(),
                  url: data.url,
                });
                if (state.calls.length === 1 && mode === 'file')
                  throw new DOMException('Cancelled', 'AbortError');
              },
      });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            state.clipboard = text;
          },
        },
      });
    }, mode);
    await page.goto('/library');
    await page
      .getByRole('button', { name: /Test result/ })
      .first()
      .click();
    const viewer = page.getByRole('dialog', { name: 'Test result', exact: true });
    await viewer.locator('.preview-menu > summary').click();
    expect(downloads).toBe(0);
    const share = viewer.getByRole('button', {
      name: mode === 'clipboard' || mode === 'link' ? 'Поделиться ссылкой' : 'Отправить файл',
      exact: true,
    });
    await share.click();
    if (mode === 'unsupported') {
      await expect(viewer).toContainText('Браузер не может отправить этот файл');
      expect(await page.evaluate(() => (window as any).shareTest.calls.length)).toBe(0);
      expect(await page.evaluate(() => (window as any).shareTest.clipboard)).toBe('');
    } else if (mode === 'link') {
      await expect.poll(() => page.evaluate(() => (window as any).shareTest.calls.length)).toBe(1);
      expect(await page.evaluate(() => (window as any).shareTest.calls[0].url)).toContain(
        '/media/gallery-1.jpg',
      );
      expect(downloads).toBe(0);
    } else if (mode === 'clipboard') {
      await expect(page.locator('.app-toast')).toContainText('Ссылка на файл скопирована');
      expect(await page.evaluate(() => (window as any).shareTest.clipboard)).toContain(
        '/media/gallery-1.jpg',
      );
      expect(downloads).toBe(0);
    } else {
      if (mode === 'activation') {
        await expect(viewer).toContainText('Файл готов.');
        expect(await page.evaluate(() => (window as any).shareTest.calls.length)).toBe(0);
        await page.evaluate(() => {
          (window as any).shareTest.active = true;
        });
      } else {
        await expect.poll(() => page.evaluate(() => (window as any).shareTest.calls.length)).toBe(1);
        await expect(viewer).not.toContainText('Не удалось поделиться');
      }
      await share.click();
      await expect(viewer.locator('.preview-menu')).not.toHaveAttribute('open');
      const calls = await page.evaluate(() => (window as any).shareTest.calls);
      expect(calls.at(-1)).toMatchObject({ type: 'image/png', text: 'original file bytes' });
      expect(calls.at(-1).url).toBeUndefined();
      expect(downloads).toBe(1);
    }
  });
}

for (const width of [360, 1440]) {
  test(`file menus share common actions and offer redo on generated cards at ${width}px`, async ({
    page,
  }) => {
    await mockApi(page);
    await page.setViewportSize({ width, height: 844 });
    const result = { ...file, origin: { kind: 'GENERATION' } };
    await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([result]) }));
    await page.route('**/api/file/12', (route) => route.fulfill({ json: result }));
    for (const path of ['/library', '/image']) {
      await page.goto(path);
      if (path === '/image') await page.getByRole('tab', { name: 'Генерации' }).click();
      const menu = page.locator('.file-actions').first();

      await menu.locator(':scope > summary').click();
      const panel = menu.locator('.preview-menu-panel');
      await expect(panel).toBeVisible();
      const actions = (await panel.locator(':scope > button, :scope > a').allTextContents()).map((text) =>
        text.trim(),
      );
      const expected = [
        'Скачать файл',
        ...(path === '/image' ? ['Переделать'] : []),
        'Поделиться ссылкой',
        'Отправить файл',
        'Удалить',
      ];
      expect(actions).toEqual(expected);
      await expect(panel.locator('.file-menu-group > summary')).toHaveText([
        'Использовать в…',
        'Дополнительно',
      ]);
      await expect(panel.getByRole('button', { name: 'Анимировать', exact: true })).toBeHidden();
      await expect(panel.getByRole('link', { name: 'Оригинал' })).toBeHidden();
      await expect(panel.getByRole('button', { name: 'Как референс', exact: true })).toBeHidden();
      await openFileMenuGroup(page, 'Использовать в…');
      await expect(panel.getByRole('button', { name: 'Как референс', exact: true })).toBeVisible();
      await expect(panel.getByRole('button', { name: 'Анимировать', exact: true })).toBeVisible();
      await openFileMenuGroup(page);
      await expect(panel.getByRole('link', { name: 'Оригинал' })).toBeVisible();
      await expect(panel.getByRole('button', { name: 'Как референс', exact: true })).toBeHidden();
      await expect(panel.getByRole('button', { name: 'Анимировать', exact: true })).toBeHidden();
      const box = await panel.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      expect(box!.y + box!.height).toBeLessThanOrEqual(844);
      await page.keyboard.press('Escape');
      await expect(menu).not.toHaveAttribute('open');
      if (path === '/library')
        await page
          .getByRole('button', { name: /Test result/ })
          .first()
          .click();
      else await page.getByRole('button', { name: 'Открыть Test result', exact: true }).click();
      const viewer = page.getByRole('dialog', { name: 'Test result', exact: true });
      await viewer.locator('.preview-menu > summary').click();
      await expect(viewer.locator('.preview-menu-panel')).toBeVisible();
      expect(
        (await viewer.locator('.preview-menu-panel > button, .preview-menu-panel > a').allTextContents()).map(
          (text) => text.trim(),
        ),
      ).toEqual(expected.filter((action) => action !== 'Переделать'));
      await openFileMenuGroup(page);
      await viewer.getByRole('button', { name: 'Название и теги', exact: true }).click();
      const editor = page.getByRole('dialog', { name: 'Название и теги', exact: true });
      await expect(editor.getByLabel('Название', { exact: true })).toHaveValue('Test result');
      await page.keyboard.press('Escape');
      await expect(editor).toHaveCount(0);
      await expect(viewer).toBeVisible();
    }
  });
}

for (const width of [360, 840]) {
  test(`studio settings overlay dims and locks the background at ${width}px`, async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/chat');
    const open = page.getByRole('button', {
      name: width === 360 ? 'Шаблоны и настройки' : 'Развернуть панель',
      exact: true,
    });
    await open.click();
    const dialog = page.getByRole('dialog', { name: 'Шаблоны и настройки' });
    await dialog.getByRole('tab', { name: 'Настройки', exact: true }).click();
    await expect.poll(() => dialog.evaluate((el) => getComputedStyle(el, '::backdrop').opacity)).toBe('1');
    expect(await dialog.evaluate((el) => getComputedStyle(el, '::backdrop').backgroundColor)).toBe(
      'rgba(0, 0, 0, 0.55)',
    );
    await expect(page.locator('html')).toHaveCSS('overflow', 'hidden');
    const box = (await dialog.boundingBox())!;
    expect(Math.round(box.y + box.height)).toBe(844);
    expect(Math.round(box.x + box.width)).toBe(width);
    expect(width === 360 ? box.y : box.x).toBeGreaterThan(0);
    await page.mouse.click(4, 4);
    await expect(dialog).toBeHidden();
    await expect(open).toBeFocused();
    await open.click();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });
}

test('studio template tiles keep clear of the hint while scrolling', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto('/chat');
  await page.getByRole('button', { name: 'Развернуть панель' }).click();
  const body = page.locator('#studio-gallery .cw-gallery-body');
  await expect(body.locator('.cw-card').first()).toBeVisible();
  expect(
    await body.evaluate((el) => {
      el.scrollTop = 160;
      const hint = el.previousElementSibling!;
      const text = document.createRange();
      text.selectNodeContents(hint);
      return el.scrollTop > 0 && el.getBoundingClientRect().top - text.getBoundingClientRect().bottom >= 8;
    }),
  ).toBe(true);
  await expect(
    body
      .locator('.cw-card-media')
      .getByText(/^(Нужно фото|Изображение|Видео)$/)
      .filter({ visible: true }),
  ).toHaveCount(0);
});

for (const width of [360, 1440]) {
  test(`studio template card applies directly and favorite stays independent at ${width}px`, async ({
    page,
  }) => {
    const state = await mockApi(page);
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/chat');
    await page.getByRole('button', { name: 'Видео', exact: true }).click();
    const draft = page.locator('#cw-draft');
    await draft.fill('Мой черновик');
    if (width < 720) await page.getByRole('button', { name: 'Шаблоны и настройки', exact: true }).click();
    else await page.getByRole('button', { name: 'Развернуть панель' }).click();
    const card = page.locator('.cw-card').filter({
      has: page.getByRole('button', { name: 'Открыть шаблон: Послание в объектив', exact: true }),
    });
    await expect(card.locator('.cw-add')).toHaveCount(0);
    await card.getByRole('button', { name: 'В избранное: Послание в объектив', exact: true }).click();
    await expect(draft).toHaveValue('Мой черновик');
    await expect(page.getByRole('dialog')).toHaveCount(width < 720 ? 1 : 0);
    const apply = card.getByRole('button', { name: 'Открыть шаблон: Послание в объектив', exact: true });
    if (width < 720) await apply.click();
    else {
      await apply.focus();
      await page.keyboard.press('Space');
    }
    await expect(draft).toHaveValue(/Герой - тот, кто на загруженном фото/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(state.sends).toHaveLength(0);
    expect(state.tasks).toHaveLength(0);
  });
}

test('clearing the studio prompt keeps its photo for the replacement prompt', async ({ page }) => {
  const state = await mockApi(page);
  await page.goto('/chat');
  await page.locator('input[type=file]').setInputFiles({
    name: 'cup.png',
    mimeType: 'image/png',
    buffer: Buffer.from('fake'),
  });
  const photo = page.getByRole('button', { name: 'Убрать cup.png', exact: true });
  await expect(photo).toBeVisible();
  const prompt = page.locator('#cw-draft');
  await prompt.fill('Первый вариант');
  await prompt.press('ControlOrMeta+a');
  await prompt.press('Backspace');
  await expect(prompt).toHaveValue('');
  await expect(photo).toBeVisible();
  await prompt.fill('Новый ракурс');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  expect(state.sends[0].references).toEqual([{ type: 'FILE', id: 12 }]);
});

for (const width of [390, 1440]) {
  test(`studio keeps instructions out of persisted user text at ${width}px`, async ({ page }) => {
    const state = await mockApi(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/chat');
    await page.getByRole('button', { name: 'Видео', exact: true }).click();
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'cup.png', mimeType: 'image/png', buffer: Buffer.from('fake') });
    await expect(page.getByRole('button', { name: 'Убрать cup.png', exact: true })).toBeVisible();
    await page.locator('#cw-draft').fill('Сделай ещё — я выбрал другую модель');
    await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
    await expect.poll(() => state.sends.length).toBe(1);
    const sent = state.sends[0];
    expect(sent.text).toBe('Сделай ещё — я выбрал другую модель');
    expect(sent.settings.instructions).toContain('Структура: Один кадр');
    expect(sent.settings.instructions).toContain('Режим видеореференсов: frames');
    expect(sent.references).toEqual([{ type: 'FILE', id: 12 }]);
    expect(sent.settings.tools[0].settings.isLockSelection).toBe(true);
    await expect(page.locator('.as-ask').first()).toHaveText(sent.text);
    await page.reload();
    await expect(page.locator('.as-ask').first()).toHaveText(sent.text);
  });
}

for (const height of [640, 844]) {
  test(
    `mobile studio composer has no extra bottom strip at height ${height}`,
    { tag: '@mobile-layout' },
    async ({ page }) => {
      await page.setViewportSize({ width: 390, height });
      await mockApi(page);
      await page.goto('/chat');
      await expect(page.locator('#cw-draft')).toBeVisible();
      const geometry = await page.evaluate(() => {
        const studio = document.querySelector('.content-studio')!.getBoundingClientRect();
        const chat = document.querySelector('.content-studio .cw-chat')!.getBoundingClientRect();
        const composer = document.querySelector('#cw-compose')!.getBoundingClientRect();
        const tabs = document.querySelector('#cw-mode')!.getBoundingClientRect();
        return {
          center: (tabs.left + tabs.right - composer.left - composer.right) / 2,
          extra: studio.bottom - chat.bottom,
          gap: chat.bottom - composer.bottom,
          horizontal: document.documentElement.scrollWidth > innerWidth,
        };
      });
      expect(geometry.extra).toBeCloseTo(0, 0);
      expect(geometry.gap).toBeCloseTo(8, 0);
      expect(geometry.center).toBeCloseTo(0, 0);
      expect(geometry.horizontal).toBe(false);
      await page.screenshot({ path: `/tmp/gnosis-mobile-studio-bottom-${height}.png` });
    },
  );
}

test('socket completion keeps the user turn mounted without periodic conversation polling', async ({
  page,
}) => {
  await page.clock.install();
  const state = await mockApi(page);
  const conversation = {
    ...savedConversation(),
    status: 'LOADING' as const,
    tags: ['genfactory', 'content-studio'],
  };
  state.conversations.push(conversation);
  const ask: IConversationMessage = {
    id: 1,
    role: 'USER',
    text: 'Сохрани вложение',
    files: [file],
    createdDate: file.createdDate,
  };
  state.messages.set(101, [ask]);
  let reads = 0;
  page.on('request', (request) => {
    if (
      /\/api\/conversation(?:\/101(?:\/message)?)?(?:\?|$)/.test(request.url()) &&
      request.method() === 'GET'
    )
      reads++;
  });
  await page.goto('/chat?conversation=101');
  await expect.poll(() => state.joinedRooms.includes('conversation101')).toBe(true);
  const thumb = page.locator('.as-thumbs .content-thumb').first();
  await expect(thumb).toBeVisible();
  await page.evaluate(() => {
    (window as any).originalTurn = document.querySelector('.cw-turn');
    (window as any).originalThumb = document.querySelector('.as-thumbs .content-thumb');
  });
  await page.clock.runFor(6000);
  const initialReads = reads;
  await page.clock.runFor(31000);
  expect(reads).toBe(initialReads);
  state.conversations[0] = { ...conversation, status: 'LOADED' };
  state.messages.set(101, [
    ask,
    { id: 2, role: 'ASSISTANT', text: 'Ответ по сокету', createdDate: file.createdDate },
  ]);
  state.socket!.send(
    '42/gnosisai,' +
      JSON.stringify([
        'transportSocketEvent',
        { uid: crypto.randomUUID(), name: 'ConversationMessageAddedEvent', data: { id: 101 } },
      ]),
  );
  await page.clock.runFor(5500);
  await expect(page.getByText('Ответ по сокету', { exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (window as any).originalTurn === document.querySelector('.cw-turn') &&
        (window as any).originalThumb === document.querySelector('.as-thumbs .content-thumb'),
    ),
  ).toBe(true);
});

test('a short tab switch with a connected socket does not refetch stale queries', async ({ page }) => {
  const state = await mockApi(page);
  let fileReads = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/file' && request.method() === 'GET') fileReads++;
  });
  await page.goto('/library');
  await expect(page.getByRole('button', { name: /Test result/ }).first()).toBeVisible();
  await expect.poll(() => !!state.socket).toBe(true);
  // The first successful connection uses the initial library response.
  expect(fileReads).toBe(1);
  await page.clock.install();
  // Keep the mocked Engine.IO connection alive during the simulated tab absence.
  state.socket!.send('2');
  await expect.poll(() => state.pongs).toBeGreaterThan(0);
  await page.clock.runFor(6000);
  const baseline = fileReads;
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  // Longer than query staleTime (30s), shorter than the tab refresh threshold (60s).
  await page.clock.fastForward(35_000);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.runFor(1000);
  expect(fileReads).toBe(baseline);
});

test('expired JWT refreshes once and preserves the session across reload', async ({ page }) => {
  await mockApi(page, false);
  const expired = { ...authTokens(), access: authToken('test-session', 1) };
  const renewed = authTokens();
  await page.addInitScript((token) => {
    if (!localStorage.getItem('genfactory.keycloak.tokens')) {
      localStorage.setItem('genfactory.keycloak.tokens', JSON.stringify({ id: 'test-session', token }));
      localStorage.setItem('genfactory.session', 'test-session');
    }
  }, expired);
  let refreshes = 0;
  await page.route('**/api/openId/getTokenByRefreshToken', async (route) => {
    refreshes++;
    expect(route.request().postDataJSON()).toEqual({ token: expired.refresh });
    await route.fulfill({ json: renewed });
  });
  const initialized = page.waitForRequest('**/genfactory/api/session');
  await page.goto('/account');
  expect((await initialized).headers().authorization).toBe(`Bearer ${renewed.access}`);
  await expect(page.getByRole('button', { name: 'Выйти из аккаунта', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Выйти из аккаунта', exact: true })).toBeVisible();
  expect(refreshes).toBe(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('genfactory.keycloak.tokens')!))).toEqual({
    id: 'test-session',
    token: renewed,
  });
});

test('image attachment picker retains failed files for retry and removal', async ({ page }) => {
  await mockApi(page);
  let attempts = 0;
  await page.route('**/api/file', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    attempts++;
    if (attempts === 1) return route.abort('connectionreset');
    await route.fulfill({ json: { ...file, id: 101 } });
  });
  await page.goto('/image');
  await page.getByRole('button', { name: 'Добавить изображение', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Библиотека' });
  await picker.locator('input[type=file]').setInputFiles([
    {
      name: 'photo.jpg',
      mimeType: 'image/jpeg',
      buffer: readFileSync(new URL('../../public/media/gallery-1.jpg', import.meta.url)),
    },
    { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('broken') },
  ]);
  const failures = picker.locator('.file-upload-failures > div');
  const jpeg = failures.filter({ hasText: 'photo.jpg' });
  const png = failures.filter({ hasText: 'broken.png' });
  await expect(jpeg).toContainText('Проверьте интернет');
  await expect(png).toContainText('Не удалось прочитать фото');
  await jpeg.getByRole('button', { name: 'Повторить' }).click();
  await expect(jpeg).toHaveCount(0);
  await png.getByRole('button', { name: 'Удалить' }).click();
  await expect(failures).toHaveCount(0);
  expect(attempts).toBe(2);
});

for (const reload of [false, true]) {
  test(`content studio conversation queue preserves order and cancellation across ${reload ? 'reload' : 'navigation'}`, async ({
    page,
  }) => {
    test.slow();
    const state = await mockApi(page);
    const conversation = savedConversation();
    conversation.status = 'LOADING';
    state.conversations.push(conversation, savedConversation(102));
    await page.goto('/chat?conversation=101');
    const draft = page.locator('#cw-draft');
    await expect.poll(() => state.joinedRooms.includes('conversation101')).toBe(true);
    const queue = page.getByRole('region', { name: 'Очередь запросов' });
    for (const title of ['Запрос один', 'Убрать этот запрос', 'Запрос три']) {
      await draft.fill(title);
      await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
      await expect(queue.getByText(title, { exact: true })).toBeVisible();
    }
    await queue.getByRole('button', { name: 'Убрать из очереди: Убрать этот запрос' }).click();
    expect(state.sends).toHaveLength(0);
    if (reload) {
      conversation.status = 'LOADED';
      await page.reload();
      await expect(queue.getByText('Запрос один', { exact: true })).toBeVisible();
      expect(state.sends).toHaveLength(0);
      await queue.getByRole('button', { name: 'Продолжить очередь' }).click();
    } else {
      await page.evaluate(() => {
        history.pushState({}, '', '/chat?conversation=102');
        dispatchEvent(new PopStateEvent('popstate'));
      });
      await expect(queue).toBeHidden();
      conversation.status = 'LOADED';
    }
    await expect.poll(() => state.sends.map((item) => item.id), { timeout: 20000 }).toEqual([101, 101]);
    expect(state.sends[0].text).toContain('Запрос один');
    expect(state.sends[1].text).toContain('Запрос три');
  });
}

for (const width of [390, 1440]) {
  test(`@smoke conversation queue restores only the matching accepted message at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await mockApi(page);
    const conversation = savedConversation();
    conversation.status = 'LOADING';
    state.conversations.push(conversation);
    const text = 'Изменить одежду на фотографии';
    const message: IConversationMessage = {
      id: 41,
      role: 'USER',
      text,
      references: [{ id: file.id, type: FileReferenceType.FILE, mime: file.mime }],
      createdDate: file.createdDate,
    };
    state.messages.set(101, [
      { ...message, id: 40 },
      { ...message, references: [{ type: FileReferenceType.FILE, id: 99 }] },
    ]);
    await page.goto('/chat?conversation=101');
    await expect(page.locator('#cw-draft')).toBeVisible();
    await page.evaluate(
      ({ text, id }) => {
        sessionStorage.setItem(
          'genfactory.chat.queue.7.101',
          JSON.stringify({
            waiting: [],
            sending: {
              id: 'pending',
              title: text,
              afterMessageId: 40,
              body: { text, references: [{ type: 'FILE', id }] },
            },
          }),
        );
      },
      { text, id: file.id },
    );
    await page.reload();
    const check = page.getByRole('button', { name: 'Сверить с историей' });
    await expect(check).toBeVisible();
    await check.click();
    await expect(page.getByRole('region', { name: 'Очередь запросов' })).toContainText(
      'Подтверждения в истории пока нет',
    );
    expect(await check.evaluate((button) => button.getBoundingClientRect().right <= innerWidth)).toBe(true);
    const skip = page.getByRole('button', { name: 'Пропустить запрос' });
    await expect(skip).toBeEnabled();
    await check.focus();
    await expect(check).toBeFocused();
    await expect(check).toHaveClass(/primary/);
    const notice = page.locator('.cw-queue-notice');
    await expect(page.locator('.cw-queue')).toHaveCSS('margin-top', '12px');
    const actions = notice.locator('.as-actions');
    const statusBox = (await notice.getByRole('status').boundingBox())!;
    const actionsBox = (await actions.boundingBox())!;
    expect(actionsBox.y - statusBox.y - statusBox.height).toBeCloseTo(12, 0);
    const first = (await skip.boundingBox())!;
    const last = (await check.boundingBox())!;
    expect(first.height).toBeGreaterThanOrEqual(44);
    expect(last.height).toBe(first.height);
    expect(
      last.y === first.y ? last.x - first.x - first.width : last.y - first.y - first.height,
    ).toBeGreaterThanOrEqual(8);
    expect(await notice.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    state.messages.set(101, [message]);
    if (width === 390) await page.reload();
    else {
      await expect.poll(() => state.joinedRooms.includes('conversation101') && !!state.socket).toBe(true);
      state.socket!.send(
        '42/gnosisai,' +
          JSON.stringify([
            'transportSocketEvent',
            {
              uid: crypto.randomUUID(),
              name: 'ConversationMessageAddedEvent',
              data: { id: 101, message },
            },
          ]),
      );
    }
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem('genfactory.chat.queue.7.101')))
      .toBeNull();
    await expect(check).toHaveCount(0);
    expect(state.sends).toHaveLength(0);
  });
}

test('conversation queue reconciles an interrupted send before continuing', async ({ page }) => {
  const state = await mockApi(page);
  const conversation = savedConversation();
  conversation.status = 'LOADING';
  state.conversations.push(conversation);
  const posts: string[] = [];
  await page.route('**/api/conversation/101/message', async (route) => {
    const body = route.request().postDataJSON();
    posts.push(body.text);
    if (posts.length > 1) return route.fallback();
    state.messages.set(101, [
      { id: 40, role: 'USER', text: body.text, references: body.references, createdDate: file.createdDate },
    ]);
    await route.abort('failed');
  });
  await page.goto('/chat?conversation=101');
  for (const title of ['Первый в очереди', 'Следующий в очереди']) {
    await page.locator('#cw-draft').fill(title);
    await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Убрать из очереди: ' + title })).toBeVisible();
  }
  conversation.status = 'LOADED';
  await expect(page.getByText('Сообщение с этим текстом и вложениями есть в истории.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Сверить с историей' })).toHaveCount(0);
  expect(posts).toHaveLength(1);
  await page.getByRole('button', { name: 'Продолжить очередь' }).click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1]).toContain('Следующий в очереди');
});

for (const queued of [false, true]) {
  test(`OpenAI assistant uses an OpenRouter tool for a ${queued ? 'queued' : 'direct'} message`, async ({
    page,
  }) => {
    const state = await mockApi(page);
    const conversation = savedConversation(168);
    conversation.model = 'OPEN_AI_CONVERSATION';
    conversation.options = { model: 'gpt-4o-mini' };
    conversation.status = queued ? 'LOADING' : 'LOADED';
    state.conversations.push(conversation);
    await page.goto('/chat?conversation=168');
    await page.locator('#cw-draft').fill('Проверка модели инструмента');
    await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
    if (queued) {
      await expect(
        page.getByRole('button', { name: 'Убрать из очереди: Проверка модели инструмента' }),
      ).toBeVisible();
      conversation.status = 'LOADED';
    }
    await expect.poll(() => state.sends.length).toBe(1);
    expect(state.sends[0].id).toBe(168);
    expect(conversation.model).toBe('OPEN_AI_CONVERSATION');
    expect(conversation.options.model).toBe('gpt-4o-mini');
    expect(
      state.sends[0].settings.tools.some((item: { settings?: { model?: { provider: string } } }) =>
        ['OPEN_ROUTER_IMAGE', 'OPEN_ROUTER_VIDEO'].includes(item.settings?.model?.provider || ''),
      ),
    ).toBe(true);
    expect(state.creates).toHaveLength(0);
  });
}

for (const width of [390, 1440]) {
  test(`chat status and expandable messages share insets at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await mockApi(page);
    state.conversations.push({ ...savedConversation(), status: 'LOADING' });
    state.messages.set(101, [
      {
        id: 1,
        role: 'USER',
        text: Array(12).fill('Строка сообщения').join('\n'),
        createdDate: file.createdDate,
      },
    ]);
    await page.goto('/chat?conversation=101');
    await expect(page.getByText('Готовим ответ…', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Открыть в работах' })).toHaveCount(0);
    for (const label of ['Показать ещё', 'Свернуть']) {
      const toggle = page.getByRole('button', { name: label, exact: true });
      await expect(toggle).toBeVisible();
      const spacing = await toggle.evaluate((element) => {
        const bubble = element.closest('.as-bubble')!;
        const status = document.querySelector('.studio-pending-result')!;
        const content = element.previousElementSibling!.getBoundingClientRect();
        const button = element.getBoundingClientRect();
        return {
          status: getComputedStyle(status).padding,
          bubble: getComputedStyle(bubble).padding,
          indent: button.left - content.left,
          above: button.top - content.bottom,
          below: bubble.getBoundingClientRect().bottom - button.bottom,
        };
      });
      expect(spacing).toEqual({ status: '10px 12px', bubble: '10px 12px', indent: 0, above: 12, below: 10 });
      await toggle.click();
    }
  });
}

test('first chat request precedes the waiting status when history arrives late', async ({ page }) => {
  const state = await mockApi(page);
  const text = 'Первый запрос';
  state.conversations.push({ ...savedConversation(), status: 'LOADING' });
  state.messages.set(101, [{ id: 1, role: 'USER', text, createdDate: file.createdDate }]);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/conversation/101/message?*', async (route) => {
    await gate;
    await route.fallback();
  });
  await page.goto('/chat?conversation=101');
  try {
    await expect(page.getByText('Загружаем сообщения…', { exact: true })).toBeAttached();
    await expect(page.getByText('Готовим ответ…', { exact: true })).toHaveCount(0);
  } finally {
    release();
  }
  const turn = page.locator('.cw-turn').filter({ hasText: text });
  await expect(turn).toContainText(/Первый запрос[\s\S]*Готовим ответ…/);
});

for (const [uid, label] of [
  ['IMAGE', 'Кадр готовится…'],
  ['VIDEO', 'Ролик готовится…'],
]) {
  test(`chat shows a pending media card while ${uid} is running`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 740 });
    const state = await mockApi(page);
    state.conversations.push({ ...savedConversation(), status: 'LOADING' });
    state.messages.set(101, [
      {
        id: 1,
        role: 'USER',
        text: Array(15).fill('Описание кадра').join('\n'),
        createdDate: file.createdDate,
      },
    ]);
    state.progress = { data: { tools: [{ uid, status: 'STARTED' }] } };
    await page.goto('/chat?conversation=101');
    const pending = page.locator('.studio-pending-media [role="status"]');
    await expect(pending).toHaveText(label, { timeout: 15_000 });
    await expect(pending.locator('.img-spin')).toBeVisible();
    await expect(pending).toHaveCSS('aspect-ratio', uid === 'VIDEO' ? '16 / 9' : '1 / 1');
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(pending).toBeInViewport();
    await pending.screenshot({ path: test.info().outputPath('pending-' + uid + '.png') });
    await expect.poll(() => state.joinedRooms.includes('conversation101')).toBe(true);
    const emit = (name: string, data: unknown) =>
      state.socket!.send(
        '42/gnosisai,' + JSON.stringify(['transportSocketEvent', { uid: crypto.randomUUID(), name, data }]),
      );
    for (const tools of [[{ uid, status: 'FINISHED' }, { uid: 'TTS' }], []]) {
      state.progress = { data: { tools } };
      emit('TaskProgressedEvent', { session: 'conversation101', data: { tools } });
      await expect(page.getByText('Создаём озвучку', { exact: true })).toHaveCount(tools.length ? 1 : 0);
      await expect(pending).toHaveText(label);
      await expect(page.getByText('Готовим ответ…', { exact: true })).toHaveCount(0);
    }
    const result = uid === 'VIDEO' ? { ...file, type: 'VIDEO', mime: 'video/mp4' } : file;
    state.conversations[0].status = 'LOADED';
    const refreshed = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/conversation/101/message' &&
        response.request().method() === 'GET',
    );
    emit('ConversationChangedEvent', { id: 101, item: { status: 'LOADED' } });
    await refreshed;
    await expect(pending).toHaveText(label);
    state.messages
      .get(101)!
      .push({ id: 2, role: 'ASSISTANT', files: [result], createdDate: file.createdDate });
    emit('ConversationMessageAddedEvent', { id: 101 });
    await expect(page.getByRole('button', { name: 'Скачать', exact: true })).toBeVisible({ timeout: 12_000 });
    await expect(pending).toHaveCount(0);
    const reply = page.locator('.as-bot-main[data-arriving]');
    await expect(reply).toHaveCSS('animation-name', 'enter');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(reply).toHaveCSS('animation-name', 'none');
    await page.setViewportSize({ width: 320, height: 740 });
    await expect(page.getByText('Открыть в работах', { exact: true })).toHaveCount(0);
  });
}

for (const width of [390, 1440]) {
  for (const kind of ['image', 'video'] as const) {
    test(`template composer matches ${kind} and studio at ${width}px`, async ({ page }) => {
      test.slow();
      const state = await mockApi(page);
      await page.route(/\.mp4(?:\?|$)/, (route) => route.abort());
      await page.setViewportSize({ width, height: 900 });
      const video = kind === 'video';
      const title = video ? 'Полёт над Нью-Йорком' : 'Портрет в масштабе';
      const index = templates.findIndex((item) => item.title === title);
      const template = templates[index];
      const prompts = JSON.parse(
        readFileSync(
          new URL('../fixtures/legacy-templates/template-prompts/' + kind + '.json', import.meta.url),
          'utf8',
        ),
      );
      await page.route('**/genfactory/api/template/' + (index + 1), (route) =>
        route.fulfill({ json: { ...template, id: String(index + 1), prompt: prompts[template.id] } }),
      );
      if (!video) {
        const sample = structuredClone(
          catalog.find((item) => item.reference.provider === 'OPEN_ROUTER_IMAGE')!,
        );
        sample.reference.model = 'google/gemini-nano-banana-2.1';
        await page.route(
          (url) => url.pathname === '/api/aimodels' && catalogProvider(url) === 'OPEN_ROUTER_IMAGE',
          (route) => route.fulfill({ json: catalogPage([sample]) }),
        );
      }
      let expectedPrompt: string | undefined;
      for (const studio of [false, true]) {
        await page.goto(studio ? '/chat' : '/' + kind, { waitUntil: 'domcontentloaded' });
        if (studio) {
          await page
            .locator('#cw-mode')
            .getByRole('button', { name: video ? 'Видео' : 'Изображение', exact: true })
            .click();
          if (width >= 780) await page.getByRole('button', { name: 'Развернуть панель' }).click();
          if (width < 780)
            await page.getByRole('button', { name: 'Шаблоны и настройки', exact: true }).click();
        }
        await page
          .getByRole('button', {
            name: (studio ? 'Открыть шаблон: ' : 'Использовать шаблон ') + title,
            exact: true,
          })
          .first()
          .click();
        const field = page.locator('.feed-template-fields');
        await expect(field.locator('.feed-template-chips')).toContainText(title);
        const input = field.locator('textarea');
        if (studio) await expect(input).toHaveValue(expectedPrompt!);
        else expectedPrompt = await input.inputValue();
        const add = field.getByRole('button', { name: 'Добавить фото 1', exact: true });
        expect(
          await field.evaluate((el) => {
            const textarea = el.querySelector('textarea')!;
            textarea.scrollTop = textarea.scrollHeight;
            const labels = Array.from(el.querySelectorAll('.feed-photo-tile > span'));
            return (
              textarea.getBoundingClientRect().top -
              Math.max(...labels.map((label) => label.getBoundingClientRect().bottom))
            );
          }),
        ).toBeGreaterThanOrEqual(8);
        expect(
          await field.evaluate(
            (el) => el.nextElementSibling!.getBoundingClientRect().top - el.getBoundingClientRect().bottom,
          ),
        ).toBeCloseTo(8);
        const photoRow = field.locator('.composer-attachment-row');
        expect(await photoRow.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
        await expect(add).toBeInViewport();
        await expect(add).toHaveCSS('width', width < 780 ? '64px' : '56px');
        await expect(field.getByText(/^Не хватает фото/)).toHaveCount(0);
        await expect(
          field.getByRole('button', { name: 'Сбросить шаблон' }).getByText(title, { exact: true }),
        ).toBeVisible();
        await page.locator(studio ? '#cw-compose .cw-send' : '.img-dock .cw-send').click();
        await expect(add).toBeFocused();
        await add.click();
        await selectLibraryFile(page, 'Test result');
        await expect(field.getByRole('button', { name: 'Убрать Test result' })).toBeVisible();
        await expect(add).toHaveCount(0);
        const reset = field.getByRole('button', { name: 'Сбросить шаблон' });
        await reset.getByText(studio ? title : '×', { exact: true }).click();
        await expect(page.locator('.feed-template-chips')).toHaveCount(0);
      }
      expect(state.sends).toHaveLength(0);
      expect(state.tasks).toHaveLength(0);
    });
  }
}

for (const [kind, title] of [
  ['image', 'Главное фото на белом фоне (маркетплейс)'],
  ['video', 'Studio product turn'],
] as const) {
  for (const width of [390, 1440]) {
    test(`archive ${kind} uses the shared template composer and keeps editable fields at ${width}px`, async ({
      page,
    }) => {
      test.slow();
      await mockApi(page);
      const index = templates.findIndex((item) => item.title === title && item.kind === kind);
      expect(index).toBeGreaterThanOrEqual(0);
      await page.route('**/genfactory/api/template?*', (route) =>
        route.fulfill({ json: pagination([{ ...templates[index], id: String(index + 1) }]) }),
      );
      await page.route(/\.mp4(?:\?|$)/, (route) => route.abort());
      await page.setViewportSize({ width, height: 900 });
      for (const studio of [false, true]) {
        await page.goto(studio ? '/chat' : '/' + kind, { waitUntil: 'domcontentloaded' });
        if (studio) {
          await page
            .locator('#cw-mode')
            .getByRole('button', { name: kind === 'video' ? 'Видео' : 'Изображение', exact: true })
            .click();
          await page
            .getByRole('button', {
              name: width === 390 ? 'Шаблоны и настройки' : 'Развернуть панель',
              exact: true,
            })
            .click();
        }
        await page
          .getByRole('button', {
            name: (studio ? 'Открыть шаблон: ' : 'Использовать шаблон ') + title,
            exact: true,
          })
          .first()
          .click();
        const field = page.locator('.feed-template-fields');
        await expect(field.locator('.feed-template-chips')).toContainText(title);
        await field
          .getByRole('group', { name: 'Параметры шаблона' })
          .getByLabel('Название вашего продукта', { exact: true })
          .fill('Кружка');
        await expect(field.locator('textarea')).toHaveValue(/Кружка/);
        const add = field.getByRole('button', { name: 'Добавить фото 1', exact: true });
        await expect(add).toHaveCSS('width', width === 390 ? '64px' : '56px');
        await add.click();
        await selectLibraryFile(page, 'Test result');
        await expect(field.getByRole('button', { name: 'Убрать Test result' })).toBeVisible();
        await field.getByRole('button', { name: 'Сбросить шаблон' }).click();
        await expect(page.locator('.feed-template-chips')).toHaveCount(0);
      }
    });
  }
}

test('library loading cards reserve the file grid before the list arrives', async ({ page }) => {
  await mockApi(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/file?*', async (route) => {
      await pending;
      await route.fallback();
    });
    await page.goto('/library', { waitUntil: 'domcontentloaded' });
    const loading = page.getByRole('status', { name: 'Загружаем файлы…' }).locator('.file-entry').first();
    let before;
    try {
      await expect(loading).toBeVisible();
      before = await loading.boundingBox();
    } finally {
      release();
    }
    const loaded = page.locator('.asset-feed .file-entry').filter({ hasText: 'Test result' }).first();
    await expect(loaded).toBeVisible();
    const after = await loaded.boundingBox();
    expect(before).toBeTruthy();
    for (const k of ['x', 'y', 'width', 'height'] as const)
      expect(Math.abs(before![k] - after![k]), k).toBeLessThanOrEqual(1);
  }
});

test('video and studio galleries show one card per archive clip', async ({ page }) => {
  test.slow();
  await mockApi(page);
  await page.route(/\.mp4(?:\?|$)/, (route) => route.abort());
  await page.goto('/video', { waitUntil: 'domcontentloaded' });
  const gallery = page.getByRole('tabpanel');
  await expect(
    gallery.getByRole('button', { name: 'Использовать шаблон Полёт над Нью-Йорком', exact: true }),
  ).toHaveCount(1);
  await expect(
    gallery.getByRole('button', { name: 'Использовать шаблон Модельный лист персонажа', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('tab', { name: 'Генерации' }).click();
  await expect(gallery.locator('.card[data-kind="gen"]')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Перемешать' }).click();
  await expect(gallery.locator('.card[data-kind="gen"]')).toHaveCount(0);
  await page.goto('/chat', { waitUntil: 'domcontentloaded' });
  await page.locator('#cw-mode').getByRole('button', { name: 'Видео', exact: true }).click();
  await page.getByRole('button', { name: 'Развернуть панель' }).click();
  await expect(
    page.getByRole('button', { name: 'Открыть шаблон: Полёт над Нью-Йорком', exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole('button', { name: 'Открыть шаблон: Модельный лист персонажа', exact: true }),
  ).toHaveCount(0);
});

for (const path of ['/image', '/video', '/chat']) {
  test(`composer grows to eight lines and scrolls attachments in one row on ${path}`, async ({ page }) => {
    test.slow();
    if (path === '/video') await templateVideoSetup(page);
    else await mockApi(page);
    await page.setViewportSize({ width: 390, height: 844 });
    const files = Array.from({ length: 4 }, (_, i) => ({
      ...file,
      id: 200 + i,
      uid: 'layout-' + i,
      name: 'Материал ' + i,
    }));
    await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination(files) }));
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    if (path === '/video') await chooseModel(page, 'OPEN_ROUTER_VIDEO:alibaba/wan-3.0');
    const input = page.locator('#cw-draft, #img-draft, #vd-draft');
    const size = () => input.evaluate((el: HTMLTextAreaElement) => [el.clientHeight, el.scrollHeight]);
    await input.fill('Строка');
    const [short] = await size();
    await input.fill(Array(8).fill('Строка').join('\n'));
    const [eight, scroll] = await size();
    expect(eight).toBeGreaterThan(short);
    expect(Math.abs(eight - scroll)).toBeLessThanOrEqual(1);
    await input.fill('Большой промпт '.repeat(200));
    const [long, overflow] = await size();
    expect(Math.abs(eight - long)).toBeLessThanOrEqual(1);
    expect(overflow).toBeGreaterThan(long);
    await input.fill('');
    expect((await size())[0]).toBe(short);
    await page.locator('form .cw-plus').first().click();
    const picker = page.getByRole('dialog', { name: 'Библиотека' });
    for (const item of files) await picker.getByText(item.name, { exact: true }).click();
    await picker.getByRole('button', { name: 'Добавить (4)', exact: true }).click();
    const strip = page
      .locator('form .img-files, form .cw-files')
      .filter({ has: page.locator('.composer-attachment') });
    await expect(strip.locator('.composer-attachment')).toHaveCount(4);
    const geometry = await strip.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
      return [
        new Set(
          Array.from(el.querySelectorAll('.composer-attachment'), (n) =>
            Math.round(n.getBoundingClientRect().top),
          ),
        ).size,
        el.scrollLeft,
      ];
    });
    expect(geometry[0]).toBe(1);
    expect(geometry[1]).toBeGreaterThan(0);
  });
}

test('library toolbar alignment across viewport sizes', async ({ page }) => {
  await mockApi(page);
  await mockTeams(page, [{ id: 3, name: 'Команда с длинным названием в библиотеке' }]);
  await page.goto('/library');
  await page.getByLabel('Библиотека', { exact: true }).waitFor();
  for (const width of [320, 390, 768, 820, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const boxes = await page.locator('.file-controls').evaluate((el) =>
      [
        '.select-control',
        '.chips',
        '.library-search',
        '[aria-label="Новая папка"]',
        '[aria-label="Загрузить файл"]',
      ].map((selector) => {
        const { x, y, width, height } = el.querySelector(selector)!.getBoundingClientRect();
        return [x, y, width, height].map(Math.round);
      }),
    );
    const [library, types, search, folder, upload] = boxes;
    const center = ([, y, , height]: number[]) => y + height / 2;
    expect(center(library)).toBe(center(types));
    expect(center(search)).toBe(center(folder));
    expect(center(folder)).toBe(center(upload));
    expect(types[0] - library[0] - library[2]).toBe(12);
    expect(folder[0] - search[0] - search[2]).toBe(12);
    expect(upload[0] - folder[0] - folder[2]).toBe(12);
    expect(upload[0] + upload[2]).toBeLessThanOrEqual(width);
    if (center(library) === center(search)) {
      expect(library[0]).toBeGreaterThan(upload[0] + upload[2]);
    } else {
      expect(library[1]).toBeGreaterThan(search[1]);
      expect(library[0]).toBe(search[0]);
    }
  }
  const brand = page.getByRole('link', { name: 'GenFactory — главная' });
  await brand.hover();
  await expect(brand).toHaveCSS('color', 'rgb(221, 249, 74)');
});

for (const width of [1440, 390]) {
  test(`@smoke maintenance pauses generation without losing or sending the draft at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await mockApi(page);
    let status = 'available';
    let configs = 0;
    await page.route('/api/config', (route) => {
      configs++;
      return status === 'offline'
        ? route.fulfill({ status: 503, json: { code: 'GENERATION_DRAINING' } })
        : route.fulfill({ json: { maintenance: { status } } });
    });
    await page.goto('/chat');
    const draft = page.locator('#cw-draft');
    const prompt = 'Снять утренний туман над озером';
    const send = page.getByRole('button', { name: 'Отправить запрос', exact: true });
    await draft.fill(prompt);
    await expect(send).toBeEnabled();
    await expect.poll(() => configs).toBe(1);
    status = 'maintenance';
    await page.evaluate(() => window.dispatchEvent(new Event('genfactory:maintenance')));
    const notice = page.getByRole('status', { name: 'Обновление сервиса' });
    await expect(notice).toBeVisible();
    await expect(send).toBeDisabled();
    await draft.press('Enter');
    await expect(draft).toHaveValue(prompt);
    await expect.poll(() => configs).toBeGreaterThan(1);
    status = 'offline';
    const dialog = page.getByRole('dialog', { name: 'Обновляем сервис' });
    await expect(dialog).toBeVisible();
    await page.reload();
    await expect(dialog).toBeVisible();
    status = 'available';
    await expect(dialog).toBeHidden();
    await expect(send).toBeEnabled();
    await expect(draft).toHaveValue(prompt);
    expect(state.creates).toHaveLength(0);
    expect(state.sends).toHaveLength(0);
  });
}

for (const width of [1440, 390]) {
  for (const ratio of ['16:9', 'auto']) {
    test(`Wan history photo uses ${ratio} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const { state } = await templateVideoSetup(page);
      const conversation = savedConversation();
      const model = { provider: 'OPEN_ROUTER_VIDEO', model: 'alibaba/wan-3.0' };
      conversation.options.tools = [
        { uid: 'VIDEO', settings: { model, options: { aspectRatio: '9:16' }, isLockSelection: true } },
      ];
      state.conversations.push(conversation);
      state.messages.set(101, [
        { id: 1, role: 'USER', text: 'Оживи фото', files: [file], createdDate: file.createdDate },
      ]);
      await page.goto('/chat?conversation=101');
      await expect(page.getByText('Оживи фото', { exact: true }).first()).toBeVisible({ timeout: 30000 });
      await page.locator('.image-aspect-trigger').click();
      await page.locator(`input[type=radio][value="${ratio}"]`).locator('..').click();
      await page.keyboard.press('Escape');
      await page.locator('#cw-draft').fill('Теперь с большим количеством противников');
      await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
      await expect.poll(() => state.sends.length).toBe(1);
      const { settings, references } = state.sends[0];
      expect(references).toEqual([]);
      expect(settings.tools[0]).toMatchObject({ uid: 'VIDEO', settings: { model, isLockSelection: true } });
      const options = settings.tools[0].settings.options;
      if (ratio === 'auto') expect(options).not.toHaveProperty('aspectRatio');
      else expect(options.aspectRatio).toBe(ratio);
      expect(settings.tools[0].settings.referenceMode).toBe('references');
      expect(settings.instructions).toContain('Режим видеореференсов: references.');
    });
  }
}

test('Wan honors an explicitly selected start frame in Studio', async ({ page }) => {
  const { state } = await templateVideoSetup(page);
  const conversation = savedConversation();
  conversation.options.tools = [
    {
      uid: 'VIDEO',
      settings: {
        model: { provider: 'OPEN_ROUTER_VIDEO', model: 'alibaba/wan-3.0' },
        options: { aspectRatio: '16:9' },
        isLockSelection: true,
      },
    },
  ];
  state.conversations.push(conversation);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/chat?conversation=101');
  await expect(page.locator('.image-aspect-trigger')).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: 'Шаблоны и настройки', exact: true }).click();
  await page.getByRole('tab', { name: /^Настройки/ }).click();
  await page.getByRole('button', { name: /Начальный кадр/ }).click();
  await page.getByRole('button', { name: 'Выбрать начальный кадр', exact: true }).click();
  await page.getByRole('button', { name: 'Из библиотеки', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Библиотека' })
    .getByRole('heading', { name: 'Test result', exact: true })
    .click();
  await expect(page.getByRole('button', { name: /Начальный кадр Test result/ })).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть шаблоны и настройки', exact: true }).click();
  await page.locator('#cw-draft').fill('Оживи начальный кадр');
  await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(1);
  const { settings, references } = state.sends[0];
  expect(references).toEqual([{ type: 'FILE', id: file.id }]);
  expect(settings.tools[0].settings.referenceMode).toBe('frames');
  expect(settings.tools[0].settings.options).not.toHaveProperty('aspectRatio');
  expect(settings.instructions).toContain('Режим видеореференсов: frames.');
});

for (const [modelId, hint] of [
  ['runway/gen-4.5', 'Модель может обрезать края фото'],
  ['x-ai/grok-imagine-video-1.5-lite', 'Модель берёт пропорции начального кадра'],
] as const) {
  for (const path of ['/chat', '/video']) {
    test(`photo format notice on ${path} for ${modelId}`, async ({ page }, testInfo) => {
      const state = await mockApi(page);
      const model = structuredClone(
        catalog.find((m) => m.reference.model === 'x-ai/grok-imagine-video-1.5-lite')!,
      );
      model.name = modelId;
      model.reference.model = modelId;
      model.schema.properties!.options!['x-videoInput'] = {
        frameRatio: modelId === 'runway/gen-4.5' ? 'crop' : 'source',
      };
      model.schema.properties!.options!.properties!.model = {
        type: 'string',
        enum: [modelId],
        default: modelId,
      };
      await page.route('**/api/aimodels?*', (route) =>
        route.fulfill({
          json: catalogResponse(
            route.request().url(),
            catalogProvider(new URL(route.request().url())) === 'OPEN_ROUTER_CONVERSATION'
              ? [agent]
              : [model],
          ),
        }),
      );
      if (path === '/chat') {
        const conversation = savedConversation();
        conversation.options.tools = [
          {
            uid: 'VIDEO',
            settings: { model: model.reference, options: { duration: 8 }, isLockSelection: true },
          },
        ];
        state.conversations.push(conversation);
      }
      await page.goto(path === '/chat' ? '/chat?conversation=101' : '/video');
      await expect(page.locator('.image-aspect-trigger').first()).toBeVisible({ timeout: 30000 });
      await expect(page.getByText(hint, { exact: false })).toHaveCount(0);
      await page
        .getByRole('button', {
          name: path === '/chat' ? 'Добавить файл' : 'Добавить кадр',
          exact: true,
        })
        .click();
      await selectLibraryFile(page, 'Test result');
      const notice = page.getByText(hint, { exact: false });
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(notice).toBeInViewport();
        await expect(
          page.getByRole('button', {
            name: path === '/chat' ? 'Отправить запрос' : 'Собрать видео',
            exact: true,
          }),
        ).toBeInViewport();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({ path: testInfo.outputPath('photo-' + width + '.png') });
      }
      expect(state.sends).toHaveLength(0);
      expect(state.tasks).toHaveLength(0);
    });
  }
}

for (const width of [390, 1440]) {
  for (const route of ['video', 'chat']) {
    test(`video result warnings in ${route} at ${width}px`, { tag: '@smoke' }, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      const state = await mockApi(page);
      state.conversations.push(savedConversation(95));
      const result = {
        ...file,
        type: 'VIDEO',
        mime: 'video/mp4',
        path: '/test-video.mp4',
        origin: {
          kind: 'GENERATION' as const,
          videoWarnings: {
            aspectRatio: { expected: '16:9', actual: '9:16', sourceFrame: true },
            duration: {
              expected: 30,
              actual: 8,
              supportedDurations: Array.from({ length: 29 }, (_, i) => i + 2),
            },
          },
        },
      };
      state.messages.set(95, [
        { id: 315, role: 'USER', text: 'Создай видео', createdDate: file.createdDate },
        { id: 316, role: 'ASSISTANT', text: 'Ролик готов', files: [result], createdDate: file.createdDate },
      ]);
      await page.goto(`/${route}?conversation=95`);
      const notice = page.getByRole('status', { name: 'Отличия от настроек видео' });
      await expect(notice).toBeVisible();
      await expect(notice).toContainText('9:16 вместо 16:9');
      await expect(notice).toContainText('пропорции первого кадра');
      await expect(notice).toContainText('8 с вместо 30 с');
      await expect(notice).toContainText('от 2 до 30 с');
      await expect(notice).toContainText('Точная причина неизвестна');
      await notice.scrollIntoViewIfNeeded();
      await expect(notice).toBeInViewport();
      expect(await notice.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath('result.png') });
      expect(state.sends).toHaveLength(0);
    });
  }
}

for (const path of ['/video', '/chat']) {
  test(
    `Formula 1 keeps the original script, 30 seconds and photo after a template switch on ${path}`,
    { tag: '@smoke' },
    async ({ page }) => {
      const { state } = await templateVideoSetup(page);
      const original = readFileSync(
        new URL('../fixtures/formula-one-original.txt', import.meta.url),
        'utf8',
      ).trimEnd();
      const [formula, freeze] = videoBaselines;
      const items = [{ ...formula, prompt: original }, freeze].map((item) => ({
        ...templates.find((template) => template.title === item.title),
        ...item,
        version: item.id === formula.id ? 7 : 3,
        fields: {},
        tags: [],
      }));
      await page.route('**/genfactory/api/template?*', (route) =>
        route.fulfill({ json: pagination(items.map(({ prompt, ...card }) => card)) }),
      );
      for (const item of items) {
        await page.route('**/genfactory/api/template/' + item.id, (route) => route.fulfill({ json: item }));
      }
      await page.goto(path);
      const direct = path === '/video';
      if (!direct) await page.getByRole('button', { name: 'Видео', exact: true }).first().click();
      const draft = page.locator(direct ? '#vd-draft' : '#cw-draft');
      await applyVideoTemplate(page, path, freeze.title);
      await expect(draft).toHaveValue(freeze.prompt);
      await applyVideoTemplate(page, path, formula.title);
      await expect(draft).toHaveValue(original);
      if (direct) await page.locator('.img-settings .cw-plus').click();
      else await page.getByRole('button', { name: 'Добавить файл', exact: true }).click();
      await selectLibraryFile(page, file.name);
      await expect(page.locator('.composer-attachment')).toHaveCount(1);
      await expect
        .poll(() => page.evaluate(() => JSON.stringify(localStorage)))
        .toContain('hesitation has a price');
      await page.reload();
      await expect(draft).toHaveValue(original);
      await expect(page.locator('.composer-attachment')).toHaveCount(1);
      await page
        .getByRole('button', { name: direct ? 'Собрать видео' : 'Отправить запрос', exact: true })
        .click();
      await expect.poll(() => state.tasks.length + state.sends.length).toBe(1);
      expect(direct ? state.tasks[0] : state.sends[0]).toMatchObject({
        application: {
          id: 'genfactory',
          source: { id: formula.id, version: 7 },
          data: { originalPrompt: original, inline: true, templates: [{ id: formula.id, version: 7 }] },
        },
      });
      const reference = [{ type: 'FILE', id: file.id }];
      if (direct) {
        expect(state.tasks[0]).toMatchObject({
          model: formula.model.provider,
          options: { model: formula.model.model, duration: 30, aspectRatio: '16:9' },
          task: { prompt: original, referenceMode: 'references', references: reference },
        });
        expect(state.tasks[0].task.references).toEqual(reference);
      } else {
        expect(state.sends[0].text).toBe(original);
        expect(state.sends[0].references).toEqual(reference);
        expect(state.sends[0].settings.tools).toContainEqual(
          expect.objectContaining({
            uid: 'VIDEO',
            settings: expect.objectContaining({
              model: formula.model,
              isLockSelection: true,
              referenceMode: 'references',
              options: expect.objectContaining({ duration: 30, aspectRatio: '16:9' }),
            }),
          }),
        );
      }
    },
  );
}

for (const path of ['/image', '/video', '/chat']) {
  for (const width of [390, 1440]) {
    test(`pricing uses the selected wallet for estimates on ${path} at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockApi(page);
      await page.route('**/genfactory/api/session', (route) =>
        route.fulfill({
          json: {
            user: { id: 7 },
            balances: { RUB: '1000' },
            resources: { gnosis: [], genfactory: [] },
            groups: [{ id: 3, name: 'Редакция', ownerId: 7, coinId: 'RUB', budget: '500' }],
          },
        }),
      );
      await page.route('**/api/task/estimate', (route) => {
        const amount = route.request().postDataJSON().payer?.id === 3 ? '105' : '120';
        return route.fulfill({ json: { status: 'FIXED', total: { amount, coinId: 'RUB' } } });
      });
      await Promise.all([page.waitForResponse('**/api/task/estimate'), page.goto(path)]);
      const price = page.locator('.generation-estimate');
      await expect(price).toHaveText('120 GF');
      await page.getByRole('button', { name: /^Настройки результата/ }).click();
      await page.getByRole('combobox', { name: 'Счёт списания' }).selectOption('3');
      await expect(price).toHaveText('105 GF');
      await page.getByRole('combobox', { name: 'Счёт списания' }).selectOption('personal');
      await expect(price).toHaveText('120 GF');
    });
  }
}

for (const path of ['/video', '/chat']) {
  test('Veo reference duration on ' + path, async ({ page }) => {
    const state = await mockApi(page);
    const model = structuredClone(catalog.find((m) => m.reference.model === 'bytedance/seedance-2.5')!);
    model.name = 'Veo 3.1';
    model.reference.model = 'google/veo-3.1';
    const { task, options } = model.schema.properties!;
    task.properties!.referenceMode = { type: 'string', enum: ['frames', 'references'] };
    options['x-videoInput'] = { referenceDurations: [8] };
    options.properties!.model = {
      type: 'string',
      enum: [model.reference.model],
      default: model.reference.model,
    };
    options.properties!.duration = { type: 'integer', enum: [4, 6, 8], default: 6 };
    options.properties!.inputReferences = {
      type: 'array',
      maxItems: 3,
      items: { type: 'object', properties: { url: { type: 'string' }, type: { const: 'image' } } },
    };
    await page.route('**/api/aimodels?*', (route) => {
      const url = route.request().url();
      const provider = catalogProvider(new URL(url));
      if (provider !== 'OPEN_ROUTER_VIDEO' && provider !== 'OPEN_ROUTER_CONVERSATION')
        return route.fallback();
      return route.fulfill({
        json: catalogResponse(url, provider === 'OPEN_ROUTER_VIDEO' ? [model] : [agent]),
      });
    });
    const chat = path === '/chat';
    await page.goto(path);
    if (chat) await page.getByRole('button', { name: 'Видео', exact: true }).click();
    const settings = page.locator('.image-aspect-trigger');
    const group = page.getByRole('group', { name: 'Длительность', exact: true });
    const four = group.getByRole('radio', { name: '4 с', exact: true });
    const eight = group.getByRole('radio', { name: '8 с', exact: true });
    const attach = async (): Promise<void> => {
      await page
        .getByRole('button', {
          name: chat ? 'Добавить файл' : /^Добавить (кадр|фото или видео)$/,
          exact: true,
        })
        .click();
      await selectLibraryFile(page, 'Test result');
    };
    await settings.click();
    await four.locator('..').click();
    await page.keyboard.press('Escape');
    await attach();
    await settings.click();
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(group).toBeInViewport();
      await expect(group.getByRole('radio')).toHaveCount(1);
      await expect(eight).toBeChecked();
      await expect(eight).toBeDisabled();
    }
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Убрать Test result', exact: true }).click();
    await settings.click();
    await expect(group.getByRole('radio')).toHaveCount(3);
    await expect(four).toBeChecked();
    await page.keyboard.press('Escape');
    await attach();
    if (chat) {
      await page.locator('#cw-draft').fill('Оживи фото');
      await page.getByRole('button', { name: 'Отправить запрос', exact: true }).click();
      await expect.poll(() => state.sends.length).toBe(1);
      expect(state.sends[0].settings.tools[0].settings.options.duration).toBe(8);
    } else {
      await submit(page, 'Оживи фото', 'video');
      await expect.poll(() => state.tasks.length).toBe(1);
      expect(state.tasks[0].task.referenceMode).toBe('references');
      expect(state.tasks[0].options.duration).toBe(8);
    }
  });
}

test('artifact filters combine search, local days, model and file type before paging', async ({
  page,
}, testInfo) => {
  await mockApi(page);
  const requests: URLSearchParams[] = [];
  await page.route('**/api/artifact?*', (route) => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params);
    return route.fulfill({
      json: { ...pagination([]), pageIndex: Number(params.get('pageIndex')), pages: 2, total: 25 },
    });
  });
  await page.goto('/artifacts');
  await page.getByRole('textbox', { name: 'Поиск по истории' }).fill('чашка');
  await expect.poll(() => requests.at(-1)?.get('search')).toBe('чашка');
  await page.getByRole('button', { name: 'Следующая страница' }).click();
  await expect.poll(() => requests.at(-1)?.get('pageIndex')).toBe('1');
  const open = page.getByRole('button', { name: 'Фильтры', exact: true });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Фильтры' });
  await dialog.getByLabel('Дата начала').fill('2026-12-12');
  await dialog.getByLabel('Дата окончания').fill('2026-12-12');
  await dialog.getByLabel('Тип файла').selectOption('VIDEO');
  await dialog.getByLabel('Модель').fill('Veo 3.1');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(dialog.getByRole('button', { name: 'Применить' })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('filters-' + width + '.png') });
  }
  await dialog.getByRole('button', { name: 'Применить' }).click();
  await expect.poll(() => requests.at(-1)?.get('model')).toBe('Veo 3.1');
  const [from, to] = await page.evaluate(() => [12, 13].map((day) => new Date(2026, 11, day).toISOString()));
  expect(Object.fromEntries(requests.at(-1)!)).toMatchObject({
    pageIndex: '0',
    search: 'чашка',
    from,
    to,
    conditions: JSON.stringify({ fileType: 'VIDEO' }),
  });
  await open.click();
  await dialog.getByRole('button', { name: 'Сбросить' }).click();
  await expect(open).not.toHaveClass(/active/);
  const search = page.getByRole('textbox', { name: 'Поиск по истории' });
  await expect(search).toHaveValue('чашка');
  await search.fill('кувшин');
  await expect.poll(() => requests.at(-1)?.get('search')).toBe('кувшин');
  expect(requests.at(-1)?.has('model')).toBe(false);
  for (const key of ['from', 'to', 'conditions']) expect(requests.at(-1)?.has(key)).toBe(false);
});

for (const kind of ['IMAGE', 'VIDEO'] as const) {
  test(
    'artifact repeat opens editable ' + kind + ' with original sources and no automatic charge',
    async ({ page }, testInfo) => {
      const state = await mockApi(page);
      const video = kind === 'VIDEO';
      if (video) await page.setViewportSize({ width: 390, height: 844 });
      const model = catalog.find((item) => item.reference.provider === 'OPEN_ROUTER_' + kind)!;
      const generation = {
        model: model.reference,
        prompt: 'Керамическая чашка на столе',
        options: video ? { duration: 8 } : { resolution: '2K' },
      };
      const result = {
        ...file,
        id: 21,
        name: 'Чашка',
        type: kind,
        mime: video ? 'video/mp4' : 'image/png',
        origin: { kind: 'GENERATION', sourceFileIds: [12], generation },
      };
      await page.route('**/api/file/21', (route) => route.fulfill({ json: result }));
      await page.route('**/api/artifact?*', (route) =>
        route.fulfill({
          json: pagination([
            { ...result, type: 'FILE', fileType: kind, activityDate: file.createdDate, generation },
          ]),
        }),
      );
      await page.goto('/artifacts');
      await page.getByLabel('Действия с «Чашка»', { exact: true }).click();
      await page.getByRole('button', { name: 'Переделать Чашка', exact: true }).click();
      const draft = page.locator(video ? '#vd-draft' : '#img-draft');
      await expect(draft).toHaveValue(generation.prompt);
      await expect(page.getByRole('button', { name: 'Убрать Test result', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Убрать Чашка', exact: true })).toHaveCount(0);
      await expect(draft).toBeEditable();
      await page.locator('.img-dock').screenshot({ path: testInfo.outputPath('repeat-' + kind + '.png') });
      await draft.fill('Чашка в солнечном свете');
      await expect.poll(() => page.evaluate(() => history.state?.usr?.repeatFileId)).toBeUndefined();
      await page.reload();
      await expect(draft).toHaveValue('Чашка в солнечном свете');
      expect(state.tasks).toHaveLength(0);
      expect(state.sends).toHaveLength(0);
      await submit(page, 'Чашка в солнечном свете', kind.toLowerCase());
      await expect.poll(() => state.tasks.length).toBe(1);
      expect(state.tasks[0].options).toMatchObject({ ...generation.options, model: model.reference.model });
      expect(state.tasks[0].task.references).toEqual([{ type: 'FILE', id: 12 }]);
    },
  );
}
test('artifact repeat refuses a missing original without a paid request', async ({ page }) => {
  const state = await mockApi(page);
  const generation = {
    model: catalog.find((item) => item.reference.provider === 'OPEN_ROUTER_IMAGE')!.reference,
    prompt: 'Оживить фото',
    options: {},
  };
  const result = { ...file, origin: { kind: 'GENERATION', sourceFileIds: [41], generation } };
  await page.route('**/api/file/12', (route) => route.fulfill({ json: result }));
  await page.route('**/api/file/41', (route) =>
    route.fulfill({ status: 404, json: { code: 'FILE_NOT_FOUND' } }),
  );
  await page.route('**/api/artifact?*', (route) =>
    route.fulfill({
      json: pagination([
        { ...result, type: 'FILE', fileType: 'IMAGE', activityDate: file.createdDate, generation },
      ]),
    }),
  );
  await page.goto('/artifacts');
  await page.getByLabel('Действия с «Test result»', { exact: true }).click();
  await page.getByRole('button', { name: 'Переделать Test result', exact: true }).click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await expect(page.locator('#img-draft')).toHaveValue('');
  expect(state.tasks).toHaveLength(0);
});
