import { mockApi } from './apiRoutes';
import { mockSession } from './session';
import { mediaTaskResponse } from './mediaTaskMock';
import { catalogProvider, catalogPage, catalogResponse } from './modelCatalog';
import { modelTitle } from '../../src/features/catalog/presentation';
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
const catalog = JSON.parse(readFileSync(new URL('../fixtures/catalog.json', import.meta.url), 'utf8')).filter(
  (m: any) => m.reference.provider === 'OPEN_ROUTER_VIDEO',
);
for (const [index, model] of catalog.entries()) {
  Object.assign(model.schema.properties.options.properties, {
    duration: {
      type: 'integer',
      enum:
        model.reference.model === 'alibaba/wan-3.0'
          ? Array.from({ length: 29 }, (_, i) => i + 2)
          : [4, 6, 8, 10],
    },
    aspectRatio: { type: 'string', enum: ['9:16', '16:9', '1:1'] },
    generateAudio: ['x-ai/grok-imagine-video-1.5-lite', 'alibaba/wan-3.0'].includes(model.reference.model)
      ? { type: 'boolean', const: true, default: true }
      : { type: 'boolean' },
    resolution: { type: 'string', enum: index === 2 ? ['480p', '720p'] : ['480p', '720p', '1080p'] },
  });
}
const agent = JSON.parse(readFileSync(new URL('../fixtures/agent.json', import.meta.url), 'utf8'));
const source = {
  id: 12,
  uid: 'source',
  userId: 7,
  name: 'Чашка.png',
  path: '/media/gallery-1.jpg',
  type: 'IMAGE',
  mime: 'image/png',
  createdDate: '2026-11-05T12:00:00Z',
};
const result = {
  ...source,
  id: 13,
  uid: 'video-result',
  name: 'Чашка.mp4',
  path: '/media/prototype/content/video/previews/01.mp4',
  type: 'VIDEO',
  mime: 'video/mp4',
  preview: { image: { status: 'READY', url: '/media/gallery-1.jpg' } },
  origin: {
    kind: 'GENERATION',
    sourceFileIds: [12],
    generation: {
      model: catalog[0].reference,
      prompt: 'Медленный поворот чашки',
      options: { duration: 4, aspectRatio: '1:1', resolution: '720p', generateAudio: true },
    },
  },
};
const pagination = (items: unknown[]) => ({
  items,
  total: items.length,
  pages: 1,
  pageSize: 24,
  pageIndex: 0,
});
const cards = JSON.parse(
  readFileSync(new URL('../fixtures/legacy-templates/templates.json', import.meta.url), 'utf8'),
).filter((item: { title: string }) =>
  ['Studio product turn', 'Послание в объектив', 'Оживающая вышивка на кепке'].includes(item.title),
);
const prompts = JSON.parse(
  readFileSync(new URL('../fixtures/legacy-templates/template-prompts/video.json', import.meta.url), 'utf8'),
);
async function selectDuration(page: Page, value: string) {
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  const choice = page.getByRole('radio', { name: value, exact: true });
  await choice.locator('..').click();
  await expect(choice).toBeChecked();
  await page.keyboard.press('Escape');
}
async function expectDuration(page: Page, value: string) {
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Длительность видео' })).toHaveText(value);
  await page.keyboard.press('Escape');
}
async function setup(page: Page, guest = false) {
  if (!guest) await mockSession(page, 'video-test');
  await page.routeWebSocket('**/socket.io/**', () => {});
  const state = {
    creates: [] as any[],
    sends: [] as any[],
    tasks: [] as any[],
    completed: undefined as any,
    conversation: undefined as any,
    messages: [] as any[],
    uploads: 0,
  };
  await mockApi(page, async (route) => {
    if (new URL(route.request().url()).pathname === '/api/task' && route.request().method() === 'GET')
      return route.fulfill({ json: [] });
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    let body: any = {};
    if (path === '/genfactory/api/template')
      return route.fulfill({
        json: pagination(cards.map((card: object, index: number) => ({ ...card, id: String(index + 1) }))),
      });
    if (path.startsWith('/genfactory/api/template/')) {
      const id = path.split('/').pop()!;
      const item = cards[Number(id) - 1];
      if (!item) return route.fulfill({ status: 404, json: { message: 'Unknown template' } });
      return route.fulfill({ json: { ...item, id, prompt: prompts[item.id] } });
    }
    if (path === '/api/init') body = { user: { id: 7 }, balances: { RUB: '10000' } };
    else if (path === '/api/aimodels')
      body = catalogProvider(url) === 'OPEN_ROUTER_CONVERSATION' ? [agent] : catalog;
    else if (path === '/api/task' && req.method() === 'POST') {
      const input = req.postDataJSON();
      state.tasks.push(input);
      body = mediaTaskResponse(result, input);
      state.completed = body.files[0];
    } else if (path === '/api/conversation' && req.method() === 'POST') {
      state.creates.push(req.postDataJSON());
      body = state.conversation = {
        ...req.postDataJSON(),
        id: 101,
        userId: 7,
        status: 'LOADED',
        createdDate: source.createdDate,
      };
    } else if (path === '/api/conversation') body = pagination([]);
    else if (path === '/api/conversation/101') body = state.conversation;
    else if (path === '/api/conversation/101/message' && req.method() === 'POST') {
      state.sends.push(req.postDataJSON());
      body = { ...req.postDataJSON(), id: 1, files: [source] };
      state.messages = [{ id: 2, role: 'ASSISTANT', text: 'Готово', files: [result] }, body];
    } else if (path === '/api/conversation/101/message') body = pagination(state.messages);
    else if (path === '/api/file/12') body = source;
    else if (path === '/api/file/13') body = state.completed || result;
    else if (path === '/api/file' && req.method() === 'POST') {
      state.uploads++;
      body = source;
    } else if (path === '/api/file')
      body = pagination(
        JSON.parse(url.searchParams.get('conditions') || '{}').type === 'VIDEO'
          ? state.tasks.length || state.sends.length
            ? [state.completed || result]
            : []
          : [source],
      );
    else if (path === '/api/fileTag') body = pagination([]);
    await route.fulfill({ json: catalogResponse(route.request().url(), body) });
  });
  return state;
}

async function pickSource(page: Page, name = 'Чашка.png'): Promise<void> {
  const picker = page.getByRole('dialog', { name: 'Библиотека' });
  await picker.getByRole('button', { name: new RegExp(name) }).click();
  const confirm = picker.getByRole('button', { name: /^Добавить \(\d+\)$/ });
  if (await confirm.isVisible()) await confirm.click();
}
async function applyVideoTemplate(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Использовать шаблон Studio product turn', exact: true }).click();
  await page.getByRole('button', { name: 'Добавить фото 1', exact: true }).click();
  await pickSource(page);
}

test('Wan keeps audio enabled when restoring a saved draft that requested silence', async ({ page }) => {
  const state = await setup(page);
  await page.route('**/genfactory/api/template?*', (route) => route.fulfill({ json: pagination([]) }));
  const wan = catalog.find((model: any) => model.reference.model === 'alibaba/wan-3.0');
  expect(wan).toBeDefined();
  await page.goto('/video');
  await page.getByRole('button', { name: 'Модель', exact: true }).click();
  await page.getByRole('option', { name: modelTitle(wan), exact: true }).click();
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Звук', exact: true })).toHaveCount(0);
  await expect(page.locator('.video-model-limits')).toContainText('Со звуком');
  await page.keyboard.press('Escape');
  await page.locator('#vd-draft').fill('Чашка медленно поворачивается');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('genfactory.draft.v1.7.video:new:all')))
    .toContain('Чашка');
  await page.evaluate(() => {
    const key = 'genfactory.draft.v1.7.video:new:all';
    const draft = JSON.parse(localStorage.getItem(key)!);
    draft.value.options.generateAudio = false;
    localStorage.setItem(key, JSON.stringify(draft));
  });
  await page.reload();
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Звук', exact: true })).toHaveCount(0);
  await expect(page.locator('.video-model-limits')).toContainText('Со звуком');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Собрать видео', exact: true }).click();
  await expect.poll(() => state.tasks.length).toBe(1);
  expect(state.tasks[0].options.generateAudio).toBe(true);
});

test('video canvas shows designer templates, guest composer and responsive geometry', async ({ page }) => {
  const state = await setup(page, true);
  await page.route('/api/config', (route) =>
    route.fulfill({
      json: { keycloak: { url: 'https://sso.example.test', realm: 'gnosis', clientId: 'gnosis' } },
    }),
  );
  await page.route('https://sso.example.test/**', (route) => route.fulfill({ body: 'Mock sign-in' }));
  await page.goto('/video');
  await expect(page.locator('.video-workspace')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Использовать шаблон / })).toHaveCount(cards.length);
  await page.getByRole('button', { name: 'Использовать шаблон Studio product turn', exact: true }).click();
  await expect(page).toHaveURL(/sso\.example\.test.*openid-connect\/auth/);
  expect(state.creates).toHaveLength(0);
  expect(state.tasks).toHaveLength(0);
});

test('video template fields update the prompt inline and survive reload', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/video');
  const apply = page.getByRole('button', { name: 'Использовать шаблон Studio product turn', exact: true });
  await apply.click();
  const fields = page.getByRole('group', { name: 'Параметры шаблона' });
  const prompt = page.locator('#vd-draft');
  await expect(fields).toBeVisible();
  await expect(prompt).not.toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Добавить фото 1', exact: true }).click();
  await pickSource(page);
  const send = page.getByRole('button', { name: 'Собрать видео', exact: true });
  await expect(send).toBeDisabled();
  await fields.getByRole('textbox').fill('Синяя чашка');
  await fields.getByRole('combobox').selectOption('Другое');
  await fields.getByLabel('Свой фон').fill('Песчаный пляж');
  await prompt.fill((await prompt.inputValue()) + '\nСохранить ручную правку');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('genfactory.draft.v1.7.video:new:all')))
    .toContain('Сохранить ручную правку');
  await page.reload();
  await expect(fields.getByLabel('Свой фон')).toHaveValue('Песчаный пляж');
  await fields.getByLabel('Свой фон').fill('Морской берег');
  await expect(prompt).toHaveValue(/Синяя чашка/);
  await expect(prompt).toHaveValue(/Морской берег/);
  await expect(prompt).toHaveValue(/Сохранить ручную правку/);
  await send.click();
  await expect.poll(() => state.tasks.length).toBe(1);
  expect(state.tasks[0].task.prompt).toContain('Морской берег');
  await page.getByRole('tab', { name: 'Шаблоны' }).click();
  await apply.click();
  await page.getByRole('button', { name: 'Сбросить шаблон' }).click();
  await expect(prompt).toHaveValue('');
  await expect(fields).toHaveCount(0);
});

test('video sends template, first frame and real settings through VIDEO and restores redo without attaching the output', async ({
  page,
}) => {
  const state = await setup(page);
  await page.goto('/video');
  await expect(page.getByRole('button', { name: 'Звук', exact: true })).toHaveCount(0);
  await applyVideoTemplate(page);
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  for (const name of ['720p', 'Набор сцен'])
    await page.getByRole('radio', { name, exact: true }).locator('..').click();
  const duration = page.getByRole('status', { name: 'Длительность видео' });
  const seconds = parseInt(await duration.innerText(), 10);
  for (let i = seconds; i > 4; i--)
    await page.getByRole('button', { name: 'Уменьшить длительность' }).click();
  await expect(duration).toHaveText('4 с');
  await page.keyboard.press('Escape');
  const templateText = await page.locator('#vd-draft').inputValue();
  expect(templateText).toContain('4-second');
  await page.locator('#vd-draft').fill(templateText + '\nПокажи чашку с разных сторон');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('genfactory.draft.v1.7.video:new:all')))
    .toContain('Покажи чашку');
  await page.reload();
  await expect(page.locator('#vd-draft')).toHaveValue(templateText + '\nПокажи чашку с разных сторон');
  await expectDuration(page, '4 с');
  await page.getByRole('button', { name: 'Собрать видео', exact: true }).click();
  await expect(page.locator('.video-result')).toHaveCount(1);
  expect(state.tasks).toHaveLength(1);
  expect(state.uploads).toBe(0);
  expect(state.tasks[0].task.references).toEqual([{ type: 'FILE', id: 12 }]);
  expect(state.tasks[0]).toMatchObject({
    isSaveResult: true,
    model: 'OPEN_ROUTER_VIDEO',
    options: { duration: 4, resolution: '720p', generateAudio: true },
  });
  expect(state.creates).toHaveLength(0);
  expect(state.sends).toHaveLength(0);
  expect(state.tasks[0].options).not.toHaveProperty('aspectRatio');
  expect(state.tasks[0].task.prompt).toContain(templateText);
  expect(state.tasks[0].task.prompt).toContain('несколько сцен');
  await page.locator('.video-result').hover();
  await page.getByLabel('Действия с «Чашка.mp4»', { exact: true }).click();
  await page.getByRole('button', { name: 'Переделать Чашка.mp4', exact: true }).click();
  await expect(page.locator('#vd-draft')).toHaveValue(/Покажи чашку с разных сторон[\s\S]*Ролик не подошёл/);
  await expect(page.getByRole('button', { name: 'Убрать Чашка.png', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Убрать Чашка.mp4', exact: true })).toHaveCount(0);
  await expectDuration(page, '4 с');
  expect(state.tasks).toHaveLength(1);
});

for (const width of [390, 1440])
  test(`video composer and menus stay within viewport ${width}`, async ({ page }) => {
    await setup(page);
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/video');
    await page.getByRole('button', { name: 'Модель', exact: true }).click();
    const menu = await page.getByRole('listbox', { name: 'Модель' }).boundingBox();
    expect(menu!.x).toBeGreaterThanOrEqual(0);
    expect(menu!.x + menu!.width).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Настройки', exact: true }).click();
    const settings = page.getByRole('dialog', { name: 'Настройки', exact: true });
    await expect(settings).toBeInViewport();
    await expect(settings.getByRole('group', { name: 'Длительность' })).toBeVisible();
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

test('video model search appears from six models and stays opaque while scrolling', async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 390, height: 540 });
  const allModels = Array.from({ length: 6 }, (_, index) => {
    const model = catalog[index % catalog.length];
    return {
      ...model,
      name: `Video model ${index + 1}`,
      reference: { ...model.reference, model: `test/video-model-${index + 1}` },
    };
  });
  let models = allModels.slice(0, 5);
  await page.route('**/api/aimodels?*', (route) =>
    catalogProvider(route.request().url()) === 'OPEN_ROUTER_VIDEO'
      ? route.fulfill({ json: catalogPage(models) })
      : route.fallback(),
  );
  const trigger = page.getByRole('button', { name: 'Модель', exact: true });
  const picker = page.getByRole('listbox', { name: 'Модель', exact: true });
  const search = picker.getByRole('searchbox', { name: 'Поиск моделей' });
  const header = picker.locator('.image-model-head');
  await page.goto('/video');
  await trigger.click();
  await expect(picker.getByRole('option')).toHaveCount(5);
  await expect(header).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();

  models = allModels;
  await page.reload();
  await trigger.click();
  await expect(picker.getByRole('option')).toHaveCount(6);
  await expect(search).toBeVisible();
  await expect(header).toHaveCSS('background-color', 'rgb(28, 28, 32)');
  const results = picker.locator('.gf-model-results');
  await results.evaluate((element) => (element.scrollTop = element.scrollHeight));
  expect(await results.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(search).toBeInViewport();
  await search.fill(models[0].reference.model);
  await expect(picker.getByRole('option')).toHaveCount(1);
});

test('video model information closes with Escape', async ({ page }) => {
  await setup(page);
  await page.goto('/video');
  await page.getByRole('button', { name: 'Модель', exact: true }).click();
  await page
    .getByRole('button', { name: /^О модели / })
    .first()
    .click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('existing video conversations show running, clarification and failure states without retrying', async ({
  page,
}) => {
  const state = await setup(page);
  state.conversation = {
    id: 101,
    userId: 7,
    status: 'LOADED',
    model: agent.reference.provider,
    options: {
      model: agent.reference.model,
      tools: [{ uid: 'VIDEO', settings: { model: catalog[0].reference } }],
    },
  };
  state.messages = [{ id: 2, role: 'ASSISTANT', text: 'Готово', files: [result] }];
  await page.goto('/video?conversation=101');
  await expect(page.locator('.video-result')).toHaveCount(1);
  state.messages = [{ id: 3, role: 'ASSISTANT', text: 'Как должна двигаться камера?', files: [] }];
  state.conversation.status = 'LOADING';
  await page.reload();
  await expect(page.locator('.image-result-pending')).toHaveCount(0);
  await page.locator('#vd-draft').fill('Новый видеозапрос');
  await expect(page.getByRole('button', { name: 'Собрать видео', exact: true })).toBeEnabled();
  await expect(page.locator('.media-answer-card')).toContainText('Как должна двигаться камера?');
  state.conversation.status = 'LOADED';
  await page.reload();
  await expect(page.locator('.media-answer-card')).toContainText('Как должна двигаться камера?');
  await expect(page.locator('.image-result-pending')).toHaveCount(0);
  state.conversation.status = 'ERROR';
  state.messages = [];
  await page.reload();
  await expect(page.locator('.video-result-failed')).toContainText('Ролик не собрался.');
  await expect(page.locator('.image-result-pending')).toHaveCount(0);
  expect(state.tasks).toHaveLength(0);
  expect(state.sends).toHaveLength(0);
  expect(state.creates).toHaveLength(0);
});

test('video download failure allows manual download retry and viewer failure does not generate again', async ({
  page,
}) => {
  const state = await setup(page);
  await page.goto('/video');
  await expect(page.getByRole('button', { name: 'Настройки', exact: true })).toBeEnabled();
  await page.locator('#vd-draft').fill('Чашка');
  await page.getByRole('button', { name: 'Собрать видео', exact: true }).click();
  await expect(page.locator('.video-result')).toHaveCount(1);
  await page.route('**/api/file/13/download', (route) =>
    route.fulfill({ status: 503, json: { message: 'Unavailable' } }),
  );
  const actions = page.getByLabel('Действия с «Чашка.mp4»', { exact: true });
  const download = page.getByRole('button', { name: 'Скачать файл', exact: true });
  // The loaded thumbnail determines the card height and overlay button positions.
  await expect(page.locator('.video-result .image-result-open img')).toHaveJSProperty('complete', true);
  await expect(page.locator('.video-result .image-result-open img')).not.toHaveJSProperty('naturalWidth', 0);
  await page.locator('.video-result .image-result-open').focus();
  await page.locator('.video-result').hover();
  await actions.click();
  await download.click();
  await expect(page.getByRole('alert')).toContainText('Сервис временно недоступен');
  await expect(actions).toBeEnabled();
  await page.route('**/api/file/13/download', (route) =>
    route.fulfill({ json: { url: new URL('/original.mp4', page.url()).href } }),
  );
  await page.route('**/original.mp4', (route) =>
    route.fulfill({
      headers: { 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent('Чашка.mp4') },
      contentType: 'video/mp4',
      body: readFileSync(new URL('../fixtures/preview.mp4', import.meta.url)),
    }),
  );
  const saved = page.waitForEvent('download');
  await actions.click();
  await download.click();
  expect((await saved).suggestedFilename()).toBe('Чашка.mp4');
  await expect(page.getByRole('alert').filter({ hasText: 'Сервис временно недоступен' })).toHaveCount(0);
  await page.route('**/media/prototype/content/video/previews/01.mp4', (route) => route.abort());
  const open = page.locator('.video-result .image-result-open');
  await open.focus();
  await open.press('Enter');
  await expect(page.getByRole('dialog').locator('.file-placeholder')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('status', { name: 'Загрузка файла' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  expect(state.tasks).toHaveLength(1);
});

test('video reload restores templates for empty history and keeps existing videos', async ({ page }) => {
  await setup(page);
  const card = { id: '301', kind: 'video', title: 'Поворот камеры', src: result.path, poster: source.path };
  await page.route('**/genfactory/api/template?*', (route) => route.fulfill({ json: pagination([card]) }));
  let items: (typeof result)[] = [];
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination(items) }));
  await page.goto('/video');
  const generations = page.getByRole('tab', { name: 'Генерации' });
  await generations.click();
  await expect(generations).toHaveAttribute('aria-selected', 'true');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Использовать шаблон Поворот камеры' })).toBeVisible();
  items = [result];
  await generations.click();
  await page.reload();
  await expect(page.locator('.video-result')).toBeVisible();
  await expect(generations).toHaveAttribute('aria-selected', 'true');
});

test('broken short video preview falls back to the poster without loading the original', async ({ page }) => {
  const state = await setup(page);
  let originals = 0;
  await page.route('**/broken-preview.mp4', (route) => route.abort());
  await page.route('**/original-video.mp4', (route) => {
    originals++;
    return route.abort();
  });
  await page.route('**/api/file?**', (route) =>
    route.fulfill({
      json: pagination([
        {
          ...result,
          path: '/original-video.mp4',
          preview: { ...result.preview, video: { status: 'READY', url: '/broken-preview.mp4' } },
        },
      ]),
    }),
  );
  await page.goto('/video');
  await page.getByRole('tab', { name: 'Генерации' }).click();
  await page.locator('.video-result .image-result-open').hover();
  await expect(page.locator('.video-result .image-result-open img')).toHaveAttribute(
    'src',
    /\/media\/gallery-1\.jpg$/,
  );
  expect(originals).toBe(0);
  expect(state.tasks).toHaveLength(0);
});

test('Wan uses both catalog-supported frames in order and restores them for a revision', async ({ page }) => {
  const state = await setup(page);
  const wan = catalog.find((model: any) => model.reference.model === 'alibaba/wan-3.0');
  const endFrame = { ...source, id: 14, uid: 'end-frame', name: 'Конечный кадр.png' };
  const video = {
    ...result,
    origin: {
      ...result.origin,
      sourceFileIds: [12, 14],
      generation: { ...result.origin.generation, model: wan.reference },
    },
  };
  await page.route('**/api/file?*', (route) =>
    route.fulfill({
      json: pagination(state.completed ? [state.completed, source, endFrame] : [source, endFrame]),
    }),
  );
  await page.route('**/api/file/14', (route) => route.fulfill({ json: endFrame }));
  await page.route('**/api/file/13', (route) => route.fulfill({ json: video }));
  await page.route('**/api/task', (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    const input = route.request().postDataJSON();
    state.tasks.push(input);
    const body = mediaTaskResponse(video, input);
    state.completed = body.files[0];
    return route.fulfill({ json: body });
  });
  await page.goto('/video');
  await page.getByRole('button', { name: 'Модель', exact: true }).click();
  await page.getByRole('option', { name: /Wan/i }).click();
  for (const name of ['Чашка.png', 'Конечный кадр.png']) {
    await page.getByRole('button', { name: 'Добавить кадр', exact: true }).click();
    await pickSource(page, name);
    await expect(page.getByRole('button', { name: `Убрать ${name}`, exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Добавить кадр', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Библиотека' })).toHaveCount(0);
  await expect(
    page.getByText('Для выбранной модели можно добавить до 2 референсов.', { exact: true }),
  ).toBeVisible();
  await page.locator('#vd-draft').fill('Плавный переход от стартового кадра к конечному');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('genfactory.draft.v1.7.video:new:all')))
    .toContain('Конечный кадр.png');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Убрать Конечный кадр.png', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Убрать Чашка.png', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Собрать видео', exact: true }).click();
  await expect(page.locator('.video-result')).toHaveCount(1);
  expect(state.tasks).toHaveLength(1);
  expect(state.tasks[0].task.references).toEqual([
    { type: 'FILE', id: 12 },
    { type: 'FILE', id: 14 },
  ]);
  expect(state.tasks[0].options).not.toHaveProperty('aspectRatio');
  expect(state.tasks[0]).toMatchObject({
    isSaveResult: true,
    model: wan.reference.provider,
    options: { model: wan.reference.model },
  });
  await page.locator('.video-result .image-result-open').focus();
  await page.locator('.video-result').hover();
  await page.getByLabel('Действия с «Чашка.mp4»', { exact: true }).click();
  await page.getByRole('button', { name: 'Переделать Чашка.mp4', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Убрать Чашка.png', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Убрать Конечный кадр.png', exact: true })).toBeVisible();
  expect(state.tasks).toHaveLength(1);
});

test('a video model limited to one frame still blocks the second attachment', async ({ page }) => {
  const state = await setup(page);
  const single = structuredClone(catalog[0]);
  single.schema.properties.options.properties.frameImages.maxItems = 1;
  await page.route('**/api/aimodels?*', (route) =>
    catalogProvider(route.request().url()) === 'OPEN_ROUTER_VIDEO'
      ? route.fulfill({ json: catalogPage([single]) })
      : route.fallback(),
  );
  await page.goto('/video');
  await page.getByRole('button', { name: 'Добавить кадр', exact: true }).click();
  await pickSource(page);
  await page.getByRole('button', { name: 'Добавить кадр', exact: true }).click();
  await expect(
    page.getByText('Для выбранной модели можно добавить до 1 референсов.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Библиотека' })).toHaveCount(0);
  expect(state.tasks).toHaveLength(0);
});

test('applying an updated video template selects Wan and sends its new prompt', async ({ page }) => {
  const state = await setup(page);
  await page.goto('/video');
  await selectDuration(page, '6 с');
  await page.getByRole('button', { name: 'Использовать шаблон Послание в объектив', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#vd-draft')).toHaveValue(/Герой - тот, кто на загруженном фото/);
  await expect(page.getByRole('button', { name: 'Модель', exact: true })).toContainText('Wan');
  await expectDuration(page, '18 с');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('genfactory.draft.v1.7.video:new:all')))
    .toContain('videoTemplateMinimum');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Модель', exact: true })).toContainText('Wan');
  await expectDuration(page, '18 с');
  await page.getByRole('button', { name: 'Собрать видео', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Добавить фото 1' })).toBeFocused();
  expect(state.tasks).toHaveLength(0);
  await page.getByRole('button', { name: 'Добавить фото 1', exact: true }).click();
  await pickSource(page);
  await page.getByRole('button', { name: 'Собрать видео', exact: true }).click();
  await expect.poll(() => state.tasks.length).toBe(1);
  expect(state.tasks[0].options.model).toBe('alibaba/wan-3.0');
  expect(state.tasks[0].options.duration).toBe(18);
  expect(state.tasks[0].task.prompt).toContain('Герой - тот, кто на загруженном фото');
});

test('a template recommendation replaces the previous duration when switching to Wan', async ({ page }) => {
  await setup(page);
  await page.goto('/video');
  await selectDuration(page, '6 с');
  await page
    .getByRole('button', { name: 'Использовать шаблон Оживающая вышивка на кепке', exact: true })
    .click();
  await expect(page.getByRole('button', { name: 'Модель', exact: true })).toContainText('Wan');
  await expectDuration(page, '8 с');
});

test('generated video keeps its poster during slow hover playback and releases the player on leave', async ({
  page,
}, testInfo) => {
  await setup(page);
  const preview = {
    ...result,
    preview: {
      image: { status: 'READY', url: '/media/gallery-1.jpg', width: 480, height: 270 },
      video: { status: 'READY', url: '/hover-preview.mp4' },
    },
  };
  await page.route('**/api/file?*', (route) => route.fulfill({ json: pagination([preview]) }));
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/hover-preview.mp4', async (route) => {
    await gate;
    await route.fulfill({
      contentType: 'video/mp4',
      body: readFileSync(new URL('../fixtures/legacy-templates/preview-17.mp4', import.meta.url)),
    });
  });
  await page.goto('/video');
  await page.getByRole('tab', { name: 'Генерации' }).click();
  const card = page.locator('.video-result').first();
  const poster = card.locator('.media-video-poster');
  await expect(poster).toBeVisible();
  await expect(card.locator('video')).toHaveCount(0);
  const before = await card.boundingBox();
  await card.locator('.media-video-preview').hover();
  await expect(card.locator('video')).toHaveCount(1);
  await expect(poster).toBeVisible();
  await card.screenshot({ path: testInfo.outputPath('hover-waiting.png') });
  release();
  await expect
    .poll(() =>
      card
        .locator('video')
        .evaluate((v) => !(v as HTMLVideoElement).paused && (v as HTMLVideoElement).readyState >= 2),
    )
    .toBe(true);
  await expect(poster).toBeHidden();
  expect(Math.abs((await card.boundingBox())!.height - before!.height)).toBeLessThan(1);
  await card.locator('video').evaluate((v) => v.dispatchEvent(new Event('waiting')));
  await expect(poster).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(card.locator('video')).toHaveCount(0);
  await expect(poster).toBeVisible();
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(poster).toBeVisible();
  await expect(card.locator('video')).toHaveCount(0);
});

test('video template composer aligns attachments, photo slots and prompt', async ({ page }) => {
  await setup(page);
  const title = 'Замена героев в сцене у бара';
  const cards = JSON.parse(
    readFileSync(new URL('../fixtures/legacy-templates/templates.json', import.meta.url), 'utf8'),
  );
  const sourceCard = cards.find((card: { title: string }) => card.title === title);
  const prompts = JSON.parse(
    readFileSync(
      new URL('../fixtures/legacy-templates/template-prompts/video.json', import.meta.url),
      'utf8',
    ),
  );
  const card = {
    ...sourceCard,
    id: '301',
    referenceVideoSrc: new URL(sourceCard.referenceVideoSrc, 'http://127.0.0.1:5173').href,
  };
  await page.route(card.referenceVideoSrc, (route) =>
    route.fulfill({
      contentType: 'video/mp4',
      body: readFileSync(new URL('../fixtures/preview.mp4', import.meta.url)),
    }),
  );
  await page.route('**/genfactory/api/template?*', (route) => route.fulfill({ json: pagination([card]) }));
  await page.route('**/genfactory/api/template/301', (route) =>
    route.fulfill({ json: { ...card, prompt: prompts[sourceCard.id] } }),
  );
  await page.goto('/video');
  await page.getByRole('button', { name: 'Использовать шаблон Замена героев в сцене у бара' }).click();
  const field = page.locator('.img-dock .cw-field');
  const slot = field.getByRole('button', { name: 'Добавить фото 1', exact: true });
  await expect(slot).toBeVisible();
  await expect(field.locator('.video-model-limits')).toHaveCount(0);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const rows = await field.evaluate((element) =>
      Array.from(element.children).map((child) => {
        const box = child.getBoundingClientRect();
        const css = getComputedStyle(child);
        return { left: box.left + parseFloat(css.paddingLeft), top: box.top, bottom: box.bottom };
      }),
    );
    expect(rows).toHaveLength(3);
    const row = field.locator('.img-files');
    const attachment = await row.locator('.composer-attachment-preview').first().boundingBox();
    const button = await slot.boundingBox();
    expect(attachment).not.toBeNull();
    expect(button).not.toBeNull();
    expect(button!.width).toBeCloseTo(attachment!.width);
    expect(button!.height).toBe(attachment!.height);
    expect(button!.x).toBeCloseTo(
      attachment!.x +
        attachment!.width +
        parseFloat(await row.evaluate((el) => getComputedStyle(el).columnGap)),
    );
    expect(button!.y + button!.height / 2).toBeCloseTo(attachment!.y + attachment!.height / 2);
    for (const [index, row] of rows.entries()) {
      expect(row.left).toBeCloseTo(rows[0].left);
      if (index) expect(row.top - rows[index - 1].bottom).toBeCloseTo(8);
    }
  }
  await field.getByRole('button', { name: 'Сбросить шаблон' }).getByText(title, { exact: true }).click();
  await expect(field.locator('.composer-attachment')).toHaveCount(0);
  await expect(slot).toHaveCount(0);
  await expect(field.locator('textarea')).toHaveValue('');
});

test('resetting a video template clears the attached photo from the draft', async ({ page }) => {
  await setup(page);
  await page.goto('/video');
  await applyVideoTemplate(page);
  const field = page.locator('.img-dock .cw-field');
  await expect(field.getByRole('button', { name: 'Убрать Чашка.png' })).toBeVisible();
  await field.getByRole('button', { name: 'Сбросить шаблон' }).click();
  await expect(field.locator('.composer-attachment')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Добавить кадр' })).toBeEnabled();
  await expect(field.locator('.composer-attachment')).toHaveCount(0);
});

test(
  'designer video template matches its composer settings through submission',
  { tag: '@smoke' },
  async ({ page }) => {
    const state = await setup(page);
    await page.route('**' + result.path, (route) =>
      route.fulfill({
        contentType: 'video/mp4',
        path: new URL('../fixtures/preview.mp4', import.meta.url).pathname,
      }),
    );
    const card = {
      id: '301',
      kind: 'video',
      title: 'Прыжок в парке',
      src: '/media/prototype/content/video/previews/01.mp4',
      references: { min: 1 },
      recommendedDuration: 8,
      model: { provider: 'OPEN_ROUTER_VIDEO', model: 'bytedance/seedance-2.5' },
    };
    await page.route('**/genfactory/api/template?*', (route) => route.fulfill({ json: pagination([card]) }));
    await page.route('**/genfactory/api/template/301', (route) =>
      route.fulfill({ json: { ...card, prompt: 'Собери экшен: герой прыгает в парке.' } }),
    );
    await page.goto('/video');
    await page.getByRole('button', { name: 'Использовать шаблон Прыжок в парке', exact: true }).click();
    const prompt = page.getByLabel('Идея ролика', { exact: true });
    await expect(prompt).toHaveValue(/Собери экшен:/);
    await page.getByRole('button', { name: 'Собрать видео', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Добавить фото 1' })).toBeFocused();
    expect(state.tasks).toHaveLength(0);
    await page.getByRole('button', { name: 'Настройки', exact: true }).click();
    await page
      .getByRole('group', { name: 'Длительность', exact: true })
      .getByText('6 с', { exact: true })
      .click();
    await page.keyboard.press('Escape');
    await expect(prompt).toHaveValue('Собери экшен: герой прыгает в парке.');
    await prompt.fill((await prompt.inputValue()) + ' Вечерний свет.');
    await page.getByRole('button', { name: 'Добавить фото 1', exact: true }).click();
    await pickSource(page);
    await expect(page.locator('.video-template-hint')).toHaveCount(0);
    const visible = await prompt.inputValue();
    await page.getByRole('button', { name: 'Собрать видео', exact: true }).click();
    await expect.poll(() => state.tasks.length).toBe(1);
    expect(state.tasks[0].task.prompt).toBe(visible);
    expect(state.tasks[0].options.duration).toBe(6);
    expect(state.tasks[0].task.references[0].id).toBe(source.id);
    await page.getByRole('button', { name: 'Открыть Чашка.mp4', exact: true }).click();
    await expect(page.getByRole('dialog').locator('video[controls]')).toBeVisible();
  },
);

test('video setting tiles send duration, resolution, sound and structure', async ({ page }) => {
  const state = await setup(page);
  await page.route('**/genfactory/api/template?*', (route) => route.fulfill({ json: pagination([]) }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/video');
  await page.getByRole('button', { name: 'Модель', exact: true }).click();
  const seedance = catalog.find((model: any) => model.reference.model === 'bytedance/seedance-2.5');
  await page.getByRole('option', { name: modelTitle(seedance), exact: true }).click();
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Настройки', exact: true });

  for (const [title, value] of [
    ['Длительность', '8 с'],
    ['Разрешение', '720p'],
    ['Звук', 'Со звуком'],
    ['Структура ролика', 'Набор сцен'],
  ]) {
    const group = panel.getByRole('group', { name: title, exact: true });
    await group.getByText(value, { exact: true }).click();
    await expect(group.getByRole('radio', { name: value, exact: true })).toBeChecked();
  }

  await expect(panel.getByRole('radio', { name: '720p', exact: true })).toHaveAccessibleDescription(
    'Для обычного просмотра',
  );
  const durationGrid = panel.locator('[data-field="duration"]');
  const durationWidth = (await durationGrid.boundingBox())!.width;
  expect(durationWidth).toBeGreaterThanOrEqual((await panel.boundingBox())!.width * 0.45);
  await page.keyboard.press('Escape');
  await page.locator('#vd-draft').fill('Чашка медленно поворачивается');
  await page.getByRole('button', { name: 'Собрать видео', exact: true }).click();
  await expect
    .poll(() => state.tasks[0]?.options)
    .toMatchObject({
      duration: 8,
      resolution: '720p',
      generateAudio: true,
    });
  expect(state.tasks[0].task.prompt).toContain('несколько сцен');
});

test('video duration stepper updates the composer estimate without starting a task', async ({ page }) => {
  const state = await setup(page);
  await page.route('**/genfactory/api/template?*', (route) => route.fulfill({ json: pagination([]) }));
  await page.route('**/api/task/estimate', (route) => {
    const { options } = route.request().postDataJSON();
    return route.fulfill({
      json: { status: 'ESTIMATED', total: { amount: String(options.duration), coinId: 'RUB' } },
    });
  });
  await page.goto('/video');
  await page.getByRole('button', { name: 'Модель', exact: true }).click();
  const wan = catalog.find((model: any) => model.reference.model === 'alibaba/wan-3.0');
  await page.getByRole('option', { name: modelTitle(wan), exact: true }).click();
  await page.getByRole('button', { name: 'Настройки', exact: true }).click();
  const duration = page.getByRole('group', { name: 'Длительность', exact: true });
  const value = duration.getByRole('status', { name: 'Длительность видео' });
  const increase = duration.getByRole('button', { name: 'Увеличить длительность' });
  const decrease = duration.getByRole('button', { name: 'Уменьшить длительность' });
  const initial = Number((await value.innerText()).split(' ')[0]);

  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(value).toHaveText(initial + ' с');
    await increase.press('Enter');
    await expect(value).toHaveText(initial + 1 + ' с');
    await decrease.click();
    await expect(value).toHaveText(initial + ' с');
    const bounds = await duration.boundingBox();
    const stepper = await duration.locator('.gen-duration-stepper').boundingBox();
    expect(stepper!.width).toBeGreaterThanOrEqual(bounds!.width / 2);
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
  }
  await increase.click();
  await expect(page.locator('.generation-estimate')).toHaveText('≈ ' + (initial + 1) + ' GF');
  expect(state.tasks).toHaveLength(0);
});

for (const width of [390, 1440]) {
  test(
    `video templates restore their own duration after manual changes at ${width}px`,
    { tag: '@smoke' },
    async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const state = await setup(page);
      const cards = [
        { id: '305', title: 'Трейлер Формулы-1', recommendedDuration: 30 },
        { id: '322', title: 'Остановить время', recommendedDuration: 15 },
      ].map((card) => ({
        ...card,
        kind: 'video',
        src: '/media/prototype/content/video/previews/01.mp4',
        model: { provider: 'OPEN_ROUTER_VIDEO', model: 'alibaba/wan-3.0' },
      }));
      await page.route('**/genfactory/api/template?*', (route) => route.fulfill({ json: pagination(cards) }));
      for (const card of cards) {
        const seconds = card.recommendedDuration;
        const prompt = `Duration: ${seconds}-second video. 0-${seconds} seconds: ${card.title}.`;
        await page.route('**/genfactory/api/template/' + card.id, (route) =>
          route.fulfill({ json: { ...card, prompt } }),
        );
      }
      await page.goto('/video');
      const draft = page.getByLabel('Идея ролика', { exact: true });
      for (const [index, card] of [cards[0], cards[1], cards[0]].entries()) {
        await page.getByRole('button', { name: 'Использовать шаблон ' + card.title }).click();
        const seconds = card.recommendedDuration;
        await expect(draft).toHaveValue(
          `Duration: ${seconds}-second video. 0-${seconds} seconds: ${card.title}.`,
        );
        await page.getByRole('button', { name: 'Настройки', exact: true }).click();
        await expect(page.getByRole('status', { name: 'Длительность видео' })).toHaveText(seconds + ' с');
        if (index === 2) {
          await page.keyboard.press('Escape');
          break;
        }
        await page.getByRole('button', { name: 'Уменьшить длительность' }).click();
        await page.keyboard.press('Escape');
        await expect(draft).toHaveValue(new RegExp(`^Duration: ${seconds - 1}-second`));
      }
      expect(state.tasks).toHaveLength(0);
      const visible = await draft.inputValue();
      await page.getByRole('button', { name: 'Собрать видео', exact: true }).click();
      await expect.poll(() => state.tasks.length).toBe(1);
      expect(state.tasks[0].options.duration).toBe(30);
      expect(state.tasks[0].task.prompt).toBe(visible);
    },
  );
}
