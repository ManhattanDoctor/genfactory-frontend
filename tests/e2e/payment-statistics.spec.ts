import { expect, test } from '@playwright/test';
import { mockApi } from './apiRoutes';
import { mockSession } from './session';

test('wallet statistics navigation, periods and team payer scope', async ({ page }) => {
  await mockSession(page, 'statistics');
  await page.routeWebSocket('**/socket.io/**', () => {});
  const team = {
    id: 8,
    name: 'Команда',
    ownerId: 7,
    coinId: 'RUB',
    budget: '500',
    member: { userId: 7, role: 'ADMIN' },
    members: [],
  };
  const account = {
    user: { id: 7 },
    groups: [team],
    balances: { RUB: '100' },
    resources: { gnosis: [], genfactory: [] },
  };
  const filters: URLSearchParams[] = [];
  await mockApi(page, (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    let data: unknown = { items: [], pages: 0, total: 0 };
    if (path === '/api/group/8') data = team;
    if (path === '/api/task' || path === '/api/openId/resources') data = [];
    if (path === '/api/group') data = [team];
    if (path === '/api/init' || path === '/genfactory/api/session') data = account;
    if (path.endsWith('/statistics')) {
      filters.push(url.searchParams);
      data = [
        {
          coinId: 'RUB',
          amount: '1590.45000000000004',
          transactionCount: 1,
          intervals: [
            { date: url.searchParams.get('from'), amount: '1590.45000000000004', transactionCount: 1 },
          ],
          models: [{ amount: '1590.45000000000004' }],
          ...(path.startsWith('/api/group/')
            ? { users: [{ userId: 98, amount: '1590.45000000000004', transactionCount: 1 }] }
            : {}),
        },
      ];
    }
    return route.fulfill({ json: data });
  });
  await page.goto('/account#statistics');
  await expect(page.getByText('Без разбивки')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'По участникам' })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Год', exact: true }).click();
  await expect.poll(() => filters.at(-1)?.get('period')).toBe('year');
  await page.goto('/group/8');
  await page.getByRole('tab', { name: 'Аналитика' }).click();
  await expect(page.getByText('Без разбивки')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Пользователь № 98' }).click();
  await expect.poll(() => filters.at(-1)?.get('userId')).toBe('98');
  await page.getByRole('tab', { name: 'Неделя' }).click();
  await expect.poll(() => filters.at(-1)?.get('period')).toBe('week');
  expect(filters.at(-1)?.get('userId')).toBe('98');
  await page.getByRole('button', { name: 'Все участники' }).click();
  await expect.poll(() => filters.at(-1)?.has('userId')).toBe(false);
});
