import { expectFooterSpacing } from './footerSpacing';
import { expect, test } from '@playwright/test';
import { mockSession } from './session';
import { mockApi } from './apiRoutes';

test('an editor can retry one video attachment and save the prepared set together', async ({ page }) => {
  await mockSession(page, 'template-editor');
  const path = '/genfactory/api/admin/template/21';
  const item = {
    id: '21',
    title: 'Чашка',
    kind: 'video',
    status: 'HIDDEN',
    lockVersion: 1,
    position: null,
    content: {
      title: 'Чашка',
      prompt: 'Пар над чашкой',
      fields: {},
      settings: {},
      media: {},
      mediaPrefix: null,
    },
  };
  const roles: string[] = [];
  let saved: any;
  await page.routeWebSocket('**/socket.io/**', () => {});
  await mockApi(page, async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/genfactory/api/'))
      return route.fallback();
    if (url.pathname.startsWith(path + '/media/')) {
      const role = url.pathname.split('/').pop()!;
      roles.push(role);
      expect(req.headers()['content-type']).toBe('application/octet-stream');
      expect(req.postDataBuffer()?.length).toBeGreaterThan(0);
      if (role === 'reference' && roles.filter((r) => r === role).length === 1)
        return route.fulfill({ status: 503 });
      return route.fulfill({
        status: 201,
        json: { id: role + '-upload', role, media: role === 'main' ? { src: '/clip.mp4' } : {} },
      });
    }
    if (url.pathname === '/genfactory/api/admin/template' && req.method() === 'POST')
      return route.fulfill({ status: 201, json: item });
    if (url.pathname === path) {
      if (req.method() === 'PUT') {
        saved = req.postDataJSON();
        item.lockVersion++;
      }
      return route.fulfill({ json: item });
    }
    const data: Record<string, unknown> = {
      '/api/init': { user: { id: 7 }, balances: {} },
      '/api/openId/resources': [],
      '/genfactory/api/session': { resources: { genfactory: [{ name: 'template', scopes: ['edit'] }] } },
      '/api/aimodels': { items: [], total: 0, pages: 0 },
    };
    return route.fulfill({ json: data[url.pathname] ?? { items: [], total: 0, pages: 0 } });
  });
  await page.goto('/admin/templates');
  await page.getByRole('button', { name: 'Создать шаблон' }).click();
  const dialog = page.getByRole('dialog');
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expectFooterSpacing(dialog.locator('.modal-footer'));
  }
  await dialog.getByLabel('Название').fill('Чашка');
  await dialog.getByLabel('Тип', { exact: true }).selectOption('video');
  const input = page.locator('input[type=file]');
  const file = (name: string, mimeType: string) => ({ name, mimeType, buffer: Buffer.from('fixture') });
  await input.setInputFiles([
    file('cup.mp4', 'video/mp4'),
    file('cover.jpg', 'image/jpeg'),
    file('steam.mp4', 'video/mp4'),
  ]);
  await expect(page.getByLabel('Назначение: cup.mp4')).toHaveValue('main');
  await expect(page.getByLabel('Назначение: cover.jpg')).toHaveValue('cover');
  await expect(page.getByLabel('Назначение: steam.mp4')).toHaveValue('reference');
  await dialog.getByRole('button', { name: 'Создать', exact: true }).click();
  await expect(page).toHaveURL(/admin\/templates\/21$/);
  const save = page.getByRole('button', { name: 'Сохранить', exact: true });
  await save.click();
  await expect(page.getByText('Не удалось загрузить файл.')).toBeVisible();
  await expect(save).toBeEnabled();
  expect(saved).toBeUndefined();
  await save.click();
  await expect.poll(() => saved?.uploads.ids).toEqual(['main-upload', 'cover-upload', 'reference-upload']);
  expect(roles.sort()).toEqual(['cover', 'main', 'reference', 'reference']);
  expect(saved.lockVersion).toBe(1);
});

test('admin template tags match the studio tags and favorites survive reload', async ({ page }) => {
  await mockSession(page, 'template-editor');
  await page.routeWebSocket('**/socket.io/**', () => {});
  const entry = (id: string, title: string, tags: string[]) => ({
    id,
    title,
    kind: 'image',
    status: 'ACTIVE',
    lockVersion: 1,
    position: null,
    content: { prompt: '', fields: {}, settings: { tags }, media: {}, mediaPrefix: null },
  });
  const first = entry('21', 'Карточка продукта', ['Соцсети']);
  const titleMatch = entry('22', 'Соцсети: обложка', ['Обложки']);
  const earlierFavorite = {
    ...entry('29', 'Старая карточка', ['Каталог']),
    kind: 'video',
    content: {
      ...entry('29', 'Старая карточка', ['Каталог']).content,
      media: { src: '/original.mp4', previewSrc: '/template-preview.mp4', poster: '/poster.jpg' },
    },
  };
  const paging = (items: unknown[]) => ({ items, total: items.length, pageIndex: 0, pageSize: 20, pages: 1 });
  await page.addInitScript(() => {
    const key = 'genfactory.preferences.v1.7';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ favoriteTemplates: ['29'] }));
  });
  await mockApi(page, async (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (!pathname.startsWith('/api/') && !pathname.startsWith('/genfactory/api/')) return route.fallback();
    const details = [first, titleMatch, earlierFavorite].find(
      (item) => pathname === '/genfactory/api/admin/template/' + item.id,
    );
    if (details) return route.fulfill({ json: details });
    if (pathname === '/genfactory/api/admin/template') {
      const search = searchParams.get('search');
      if (search) expect(search).toBe('Соцсети');
      return route.fulfill({ json: paging([first, titleMatch]) });
    }
    const data: Record<string, unknown> = {
      '/api/init': { user: { id: 7 }, balances: {} },
      '/api/openId/resources': [],
      '/genfactory/api/session': {
        user: { id: 7 },
        balances: {},
        resources: { genfactory: [{ name: 'template', scopes: ['edit'] }] },
      },
      '/genfactory/api/template': paging([
        { id: '21', kind: 'image', tags: ['Соцсети'] },
        { id: '29', kind: 'image', tags: ['Каталог'] },
      ]),
    };
    return route.fulfill({ json: data[pathname] ?? paging([]) });
  });

  await page.goto('/admin/templates');
  const filters = page.getByRole('group', { name: 'Теги', exact: true });
  const favorites = filters.getByRole('button', { name: 'Избранные шаблоны' });
  const star = page.getByRole('button', { name: 'В избранное: Карточка продукта', exact: true });
  await expect(filters.getByRole('button', { name: 'Каталог', exact: true })).toBeVisible();
  await expect(filters.getByRole('button', { name: 'Обложки', exact: true })).toHaveCount(0);
  await filters.getByRole('button', { name: 'Соцсети', exact: true }).click();
  await expect(star).toBeVisible();
  await expect(page.getByRole('button', { name: 'Редактировать шаблон: Соцсети: обложка' })).toHaveCount(0);

  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/\/admin\/templates$/);
  await favorites.click();
  const videoCard = page.getByRole('button', { name: 'Редактировать шаблон: Старая карточка' });
  await expect(videoCard).toBeVisible();
  const preview = videoCard.locator('video');
  await expect(preview).toHaveAttribute('src', '/template-preview.mp4');
  await expect(preview).toHaveJSProperty('controls', false);
  await expect(preview).toHaveJSProperty('muted', true);
  await page.reload();
  await favorites.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  await star.click();
  await expect(star).toHaveCount(0);
  await videoCard.click();
  const original = page.locator('.admin-template-editor video');
  await expect(original).toHaveAttribute('src', '/original.mp4');
  await expect(original).toHaveJSProperty('controls', true);
  await expect(original).toHaveJSProperty('muted', false);
});
