import { expect, test } from '@playwright/test';
import { mockApi } from './apiRoutes';
import { mockSession } from './session';

test('wallet statistics navigation, periods and team payer scope', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-09T12:00:00Z'));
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
          transactionCount: 70267,
          intervals: [
            { date: url.searchParams.get('from'), amount: '1590.45000000000004', transactionCount: 70267 },
          ],
          models: [
            {
              amount: '1000',
              reference: { model: 'vendor/long-model-name-with-an-extended-version-number-2026' },
            },
            { amount: '590.45000000000004' },
          ],
          ...(path.startsWith('/api/group/')
            ? { users: [{ userId: 98, amount: '1590.45000000000004', transactionCount: 70267 }] }
            : {}),
        },
      ];
    }
    if (path.endsWith('/statistics') && url.searchParams.get('period') === 'day') {
      data = [{ coinId: 'RUB', amount: '0', transactionCount: 0, intervals: [], models: [] }];
    }
    return route.fulfill({ json: data });
  });
  await page.goto('/account#statistics');
  await expect(page.getByText('Без разбивки')).toBeVisible();
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 700 });
  const amount = page.getByRole('list', { name: 'Расход по моделям' }).locator('b').first();
  expect(
    await amount.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getClientRects().length;
    }),
  ).toBe(1);
  await page.setViewportSize(viewport);
  await expect(page.getByRole('heading', { name: 'По участникам' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Предыдущий период' }).click();
  const picker = page.getByRole('combobox', { name: 'Период аналитики' });
  await expect(picker.locator('option:checked')).toContainText('Ноябрь');
  await expect(picker.locator('option[value=custom]')).toHaveCount(0);
  await picker.selectOption('day');
  await expect(picker.locator('option:checked')).toHaveText('09.11.2026');
  await expect(page.getByText('За этот период списаний нет.')).toBeVisible();
  await expect(page.locator('.statistics-facts')).toHaveCount(0);
  await picker.selectOption('quarter');
  await expect(picker.locator('option:checked')).toHaveText('4 квартал 2026');
  await expect.poll(() => filters.at(-1)?.get('from')).toBe('2026-09-30T21:00:00.000Z');
  await picker.selectOption('year');
  await expect.poll(() => filters.at(-1)?.get('period')).toBe('year');
  await page.goto('/group/8');
  await page.getByRole('tab', { name: 'Аналитика' }).click();
  await expect(page.getByText('Без разбивки')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByRole('list', { name: 'Расходы участников' })).toHaveCount(0);
  const participant = page.getByRole('combobox', { name: 'Участник команды' });
  await participant.selectOption({ label: 'Пользователь № 98' });
  await expect.poll(() => filters.at(-1)?.get('userId')).toBe('98');
  await picker.selectOption('week');
  const facts = page.locator('.statistics-facts');
  await expect(facts.locator('dd')).toHaveText(['15,90 GF', '70\u00a0267', '15,90 GF', '70\u00a0267']);
  await expect(facts.locator('dt')).toHaveText([
    'Потрачено всего',
    'Списаний всего',
    'Потрачено',
    'Списаний',
  ]);
  await expect(picker.locator('option:checked')).toHaveText('07.12 – 13.12.2026');
  const columns = await facts.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  expect(columns).toBe(page.viewportSize()!.width <= 780 ? 2 : 4);
  await expect.poll(() => filters.at(-1)?.get('period')).toBe('week');
  expect(filters.at(-1)?.get('userId')).toBe('98');
  await expect(picker.locator('option[value=custom]')).toHaveCount(0);
  await picker.selectOption('day');
  await expect(page.getByText('За этот период списаний нет.')).toBeVisible();
  await expect(page.locator('.statistics-facts')).toHaveCount(0);
  await expect(participant).toHaveValue('98');
  await participant.selectOption({ label: 'Все участники' });
  await expect.poll(() => filters.at(-1)?.has('userId')).toBe(false);
});
