import { expect, test } from '@playwright/test';
import { mockApi } from './apiRoutes';
import { mockSession } from './session';

test('администратор видит действие и фильтрует журнал по автору', async ({ page }) => {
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
    if (url.pathname === '/api/management/action' && !url.searchParams.has('actorId'))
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
          ],
          pages: 1,
          total: 1,
        },
      });
    return route.fulfill({ json: { items: [], pages: 0, total: 0 } });
  });
  await page.goto('/admin/actions');
  await expect(page.getByRole('link', { name: 'Журнал действий' })).toBeVisible();
  await expect(page.getByText('Автор № 8 · Пользователь № 14 · -2,50 GF')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Применить' })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Автор', exact: true }).fill('Анна');
  const filtered = page.waitForRequest((req) => new URL(req.url()).searchParams.get('actorId') === '12');
  await page.getByRole('option', { name: /Анна/ }).click();
  await filtered;
  await expect(page.getByText('Действий по выбранным фильтрам нет.')).toBeVisible();
});
