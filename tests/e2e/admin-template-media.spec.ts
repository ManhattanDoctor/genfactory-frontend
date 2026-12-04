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
