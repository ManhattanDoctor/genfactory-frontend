import { expect, test } from '@playwright/test';
import { mockApi } from './apiRoutes';
import { mockSession } from './session';

test('администратор видит действие и фильтрует журнал по автору', async ({ page }) => {
  let hasEvents = false;
  await mockSession(page, 'admin-actions-test');
  await page.routeWebSocket('**/socket.io/**', () => {});
  await mockApi(page, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/genfactory/api/session')
      return route.fulfill({
        json: {
          user: { id: 8 },
          balances: {},
          groups: [],
          resources: {
            gnosis: [
              { name: 'action', scopes: ['list'] },
              { name: 'user', scopes: ['search'] },
            ],
            genfactory: [],
          },
        },
      });
    if (
      url.pathname === '/api/userSearch/Анна' ||
      decodeURIComponent(url.pathname) === '/api/userSearch/Анна'
    )
      return route.fulfill({ json: [{ id: 12, login: 'anna', preferences: { name: 'Анна' } }] });
    if (url.pathname === '/api/management/action' && hasEvents && !url.searchParams.has('actorId'))
      return route.fulfill({
        json: {
          items: [
            {
              id: 1,
              date: '2026-12-10T09:00:00Z',
              actorId: 8,
              userId: 14,
              type: 'COIN_BALANCE_CORRECTED',
              details: { amount: '-250', coinId: 'RUB' },
            },
            {
              id: 2,
              date: '2026-12-10T09:00:00Z',
              actorId: 8,
              groupId: 3,
              userId: 14,
              type: 'FILE_GROUP_REMOVED',
              details: { fileId: 21, fileName: 'Бриф.pdf' },
            },
            {
              id: 3,
              date: '2026-12-10T09:00:00Z',
              actorId: 8,
              userId: 14,
              type: 'USER_TOKEN_CHANGED',
              details: {
                userTokenId: 5,
                previous: { permissions: [] },
                current: { permissions: ['task:execute'] },
              },
            },
            {
              id: 4,
              date: '2026-12-10T09:00:00Z',
              actorId: 8,
              userId: 14,
              type: 'BILLING_RULE_CHANGED',
              details: {
                billingRuleId: 5,
                billingGroupId: 3,
                previous: { percent: '-20' },
                current: { percent: '0' },
              },
            },
          ],
          pages: 1,
          total: 4,
        },
      });
    return route.fulfill({ json: { items: [], pages: 0, total: 0 } });
  });
  await page.goto('/admin/actions');
  await expect(page.getByRole('link', { name: 'Журнал действий' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'В журнале пока нет записей' })).toBeVisible();
  hasEvents = true;
  await page.reload();
  await expect(page.getByText('Автор № 8 · Пользователь № 14 · -2,50 GF')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Доступ команды к файлу отозван' })).toBeVisible();
  await expect(page.getByText(/«Бриф.pdf» · Файл № 21/)).toBeVisible();
  await expect(page.getByText(/Ключ № 5 · Без разрешений → task:execute/)).toBeVisible();
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByText('Автор № 8 · Команда №3 · участник №14 · -20% → 0%')).toBeVisible();
    const heading = page.locator('h2.section-heading');
    await expect(heading).toHaveCSS('font-size', '16px');
    await expect(heading).toHaveCSS('font-weight', '700');
    await expect(heading).toHaveCSS('font-family', /Manrope/);
    const controls = page.locator('.action-filters :is(input, select)');
    for (const control of await controls.all()) {
      await expect(control).toHaveCSS('height', '44px');
      const box = await control.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    const dates = page.locator('.action-filters .date-control');
    await expect(dates).toHaveCount(2);
    for (const field of await dates.all()) {
      const input = (await field.locator('input').boundingBox())!;
      const arrow = (await field.locator('.select-chevron').boundingBox())!;
      expect(input.x + input.width - arrow.x - arrow.width).toBeCloseTo(12, 0);
      expect(arrow.y + arrow.height / 2).toBeCloseTo(input.y + input.height / 2, 0);
    }
    const row = page.locator('.action-row').first();
    expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await expect(page.getByRole('button', { name: 'Применить' })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Автор', exact: true }).fill('Анна');
  const filtered = page.waitForRequest((req) => new URL(req.url()).searchParams.get('actorId') === '12');
  await page.getByRole('option', { name: /Анна/ }).click();
  await filtered;
  await expect(page.getByText('Ничего не найдено')).toBeVisible();
});
