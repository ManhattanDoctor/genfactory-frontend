import { mockApi } from './apiRoutes';
import { mockSession } from './session';
import { catalogProvider, catalogResponse } from './modelCatalog';
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
const catalog = JSON.parse(readFileSync(new URL('../fixtures/banana-catalog.json', import.meta.url), 'utf8'));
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
  name: 'Чашка.png',
  path: '/media/gallery-1.jpg',
  type: 'VIDEO',
  mime: 'video/mp4',
  preview: { image: { status: 'READY', url: '/media/gallery-1.jpg' } },
  origin: {
    kind: 'GENERATION',
    sourceFileIds: [12],
    generation: {
      model: catalog[0].reference,
      prompt: 'Медленный поворот чашки',
      options: { duration: 4, aspectRatio: '1:1' },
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
async function setup(
  page: Page,
  answer = JSON.stringify({
    status: 'ready',
    title: 'Синяя чашка',
    prompt: 'A blue cup on white',
    observations: [{ fileId: 12, text: 'Чашка на белом фоне' }],
    clarifications: [],
    limitations: [],
  }),
  material: any = source,
) {
  await mockSession(page, 'video-test');
  await page.routeWebSocket('**/socket.io/**', () => {});
  const state = {
    creates: [] as any[],
    sends: [] as any[],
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
    if (path === '/api/init') body = { user: { id: 7 }, balances: { RUB: '10000' } };
    else if (path === '/api/aimodels')
      body =
        catalogProvider(url) === 'OPEN_ROUTER_CONVERSATION'
          ? [agent]
          : catalogProvider(url) === 'OPEN_ROUTER_TEXT'
            ? [
                {
                  reference: { provider: 'OPEN_ROUTER_TEXT', model: 'google/gemini-2.5-pro' },
                  name: 'Gemini 2.5 Pro',
                  capabilities: ['VIDEO_INPUT', 'TEXT_OUTPUT'],
                  schema: {},
                },
              ]
            : catalog.filter((m: any) => m.reference.provider === catalogProvider(url));
    else if (path === '/api/conversation' && req.method() === 'POST') {
      state.creates.push(req.postDataJSON());
      body = state.conversation = {
        ...req.postDataJSON(),
        id: 101,
        userId: 7,
        status: 'LOADED',
        createdDate: material.createdDate,
      };
    } else if (path === '/api/conversation') body = pagination([]);
    else if (path === '/api/conversation/101') {
      if (req.method() === 'PUT') state.conversation = { ...state.conversation, ...req.postDataJSON() };
      body = state.conversation;
    } else if (path === '/api/conversation/101/message' && req.method() === 'POST') {
      state.sends.push(req.postDataJSON());
      body = { ...req.postDataJSON(), id: 1, files: [material] };
      state.messages = [{ id: 2, role: 'ASSISTANT', text: answer, files: [] }, body];
    } else if (path === '/api/conversation/101/message') body = pagination(state.messages);
    else if (path === '/api/file/12') body = material;
    else if (path === '/api/file/13') body = result;
    else if (path === '/api/file' && req.method() === 'POST') {
      state.uploads++;
      body = material;
    } else if (path === '/api/file')
      body = pagination(
        JSON.parse(url.searchParams.get('conditions') || '{}').type === 'VIDEO'
          ? state.sends.length
            ? [result]
            : []
          : [material],
      );
    else if (path === '/api/fileTag' || path === '/genfactory/api/template') body = pagination([]);
    await route.fulfill({ json: catalogResponse(route.request().url(), body) });
  });
  return state;
}

async function prepare(page: Page) {
  await page.goto('/prompt');
  await page.getByRole('button', { name: 'Добавить изображение или видео', exact: true }).click();
  await page.getByRole('dialog').getByRole('heading', { name: 'Чашка.png', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Добавить (1)', exact: true }).click();
}
test('prompt analyzes image without tools and restores result before handoff', async ({ page }) => {
  const state = await setup(page);
  await prepare(page);
  await expect(page.locator('.prompt-brand')).toBeVisible();
  await page.getByRole('button', { name: 'Куда пойдёт промпт', exact: true }).click();
  await page.getByRole('option', { name: 'Для Nano Banana', exact: true }).click();
  await page.getByRole('button', { name: 'Собрать промпт', exact: true }).click();
  await expect(page).toHaveURL(/prompt\?conversation=101/);
  await expect(page.locator('.prompt-card h3')).toHaveText('Синяя чашка');
  expect(state.sends).toHaveLength(1);
  expect(state.sends[0].settings.tools).toEqual([]);
  expect(state.sends[0].settings.isToolsDisabled).toBe(true);
  expect(state.sends[0].references).toEqual([{ type: 'FILE', id: 12 }]);
  await page.reload();
  await expect(page.locator('.prompt-card h3')).toHaveText('Синяя чашка');
  await page.locator('.prompt-card').hover();
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as any).__copied = text;
        },
      },
    }),
  );
  await page.getByRole('button', { name: 'Скопировать промпт', exact: true }).click();
  await expect(page.locator('.app-toast')).toHaveText('Промпт скопирован');
  await expect(page.locator('.app-toast')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__copied)).toBe('A blue cup on white');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Скачать TXT', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('prompt.txt');
  await page.getByRole('button', { name: 'Открыть промпт', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Чашка на белом фоне');
  await page.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await page.locator('.prompt-card').hover();
  await page.getByRole('button', { name: 'В генератор', exact: true }).click();
  await expect(page).toHaveURL(/image\?studio=banana/);
  await expect(page.locator('#nb-draft')).toHaveValue('A blue cup on white');
  await expect(page.getByRole('button', { name: 'Убрать Чашка.png', exact: true })).toHaveCount(1);
  expect(state.sends).toHaveLength(1);
});
for (const answer of [
  'broken',
  JSON.stringify({
    status: 'needs_clarification',
    title: 'Уточнение',
    prompt: null,
    observations: [],
    clarifications: ['Какой фон?'],
    limitations: [],
  }),
])
  test(`prompt blocks handoff for ${answer.slice(0, 10)}`, async ({ page }) => {
    const state = await setup(page, answer);
    await prepare(page);
    await page.getByRole('button', { name: 'Собрать промпт', exact: true }).click();
    await expect(page.locator('.prompt-card h3')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'В генератор', exact: true })).toHaveCount(0);
    expect(state.sends).toHaveLength(1);
  });
for (const width of [390, 1440])
  test(`prompt empty canvas and controls fit ${width}`, async ({ page }) => {
    await setup(page);
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/prompt');
    await expect(page.locator('.prompt-brand')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Собрать промпт', exact: true })).toBeDisabled();
    for (const name of ['Задача', 'Куда пойдёт промпт', 'Язык']) {
      await page.getByRole('button', { name, exact: true }).click();
      const box = await page.getByRole('listbox', { name, exact: true }).boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      await page.keyboard.press('Escape');
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/prompt-new-${width}.png` });
  });

test('prompt restores draft inputs and permits return to Auto without sending', async ({ page }) => {
  const state = await setup(page);
  await prepare(page);
  await page.locator('#gp-note').fill('Сохрани чашку');
  await page.getByRole('button', { name: 'Модель', exact: true }).click();
  await page.getByRole('option', { name: 'Claude Opus 5.5', exact: true }).click();
  await page.getByRole('button', { name: 'Модель', exact: true }).click();
  await page.getByRole('option', { name: 'Авто', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Модель', exact: true })).toHaveText('Авто');
  await page.waitForTimeout(300);
  await page.reload();
  await page.getByRole('button', { name: /Восстановить/ }).click();
  await expect(page.locator('#gp-note')).toHaveValue('Сохрани чашку');
  await expect(page.getByRole('button', { name: 'Убрать Чашка.png', exact: true })).toHaveCount(1);
  expect(state.sends).toHaveLength(0);
});

for (const existing of [false, true])
  test(`prompt analyzes the original video and restores its source, saved OpenAI assistant: ${existing}`, async ({
    page,
  }) => {
    const video = {
      ...source,
      name: 'Ролик.mp4',
      type: 'VIDEO',
      mime: 'video/mp4',
      size: 1000,
      preview: { image: { status: 'READY', url: '/media/gallery-1.jpg' } },
    };
    const state = await setup(page, undefined, video);
    if (existing) {
      const reference = { provider: 'OPEN_AI_CONVERSATION', model: 'gpt-4o-mini' };
      state.conversation = {
        id: 101,
        userId: 7,
        status: 'LOADED',
        model: reference.provider,
        options: { model: reference.model },
        tags: ['genfactory', 'prompt'],
      };
      await page.route('**/api/aimodels/details?*', (route) =>
        route.fulfill({ json: { ...agent, reference } }),
      );
    }
    await page.goto(existing ? '/prompt?conversation=101' : '/prompt');
    await page.getByRole('button', { name: 'Добавить изображение или видео', exact: true }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Ролик.mp4/ })
      .first()
      .click();
    await page.getByRole('dialog').getByRole('button', { name: 'Добавить (1)' }).click();
    await page.getByRole('button', { name: 'Собрать промпт', exact: true }).click();
    await expect(page.locator('.prompt-card h3')).toHaveText('Синяя чашка');
    expect(state.sends[0].references).toEqual([{ type: 'FILE', id: 12 }]);
    expect(state.sends[0].settings.tools).toEqual([
      {
        uid: 'VIDEO_RECOGNITION',
        isRequired: true,
        settings: {
          model: { provider: 'OPEN_ROUTER_TEXT', model: 'google/gemini-2.5-pro' },
          options: { maxTokens: 4096 },
          isLockSelection: true,
        },
      },
    ]);
    expect(state.conversation.options.tools).toEqual(
      state.sends[0].settings.tools.map(({ isRequired, ...tool }: { isRequired?: boolean }) => tool),
    );
    expect(state.conversation.options.tools[0]).not.toHaveProperty('isRequired');
    expect(state.sends[0].text).toContain('VIDEO_RECOGNITION');
    expect(state.creates).toHaveLength(existing ? 0 : 1);
    expect(state.conversation.model).toBe(existing ? 'OPEN_AI_CONVERSATION' : agent.reference.provider);
    expect(state.conversation.options.model).toBe(existing ? 'gpt-4o-mini' : agent.reference.model);
    expect(state.uploads).toBe(0);
    await page.reload();
    await expect(page.locator('.prompt-card').getByRole('img', { name: 'Ролик.mp4' })).toBeVisible();
    await page.locator('.prompt-card').hover();
    await page.getByRole('button', { name: 'В генератор', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Убрать Ролик.mp4', exact: true })).toHaveCount(0);
    expect(state.sends).toHaveLength(1);
  });

test('prompt rejects oversized videos before a paid request', async ({ page }) => {
  const state = await setup(page, undefined, {
    ...source,
    name: 'Большой.mp4',
    type: 'VIDEO',
    mime: 'video/mp4',
    size: 13 * 1024 * 1024,
  });
  await page.goto('/prompt');
  await page.getByRole('button', { name: 'Добавить изображение или видео', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Большой.mp4/ })
    .first()
    .click();
  await expect(page.getByRole('alert')).toContainText('12 МБ');
  expect(state.sends).toHaveLength(0);
  expect(state.creates).toHaveLength(0);
});
