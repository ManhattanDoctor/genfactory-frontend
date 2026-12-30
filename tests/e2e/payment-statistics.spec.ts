import { readFile } from 'node:fs/promises';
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
    members: [{ userId: 14, user: { preferences: { name: '=Иван "А"' } } }],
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
          providerCost: '100',
          charged: '2090.45000000000004',
          refunded: '500',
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
            ? {
                users: url.searchParams.has('userId')
                  ? [{ userId: 98, amount: '1590.45000000000004', transactionCount: 70267 }]
                  : [
                      { userId: 14, amount: '1000', transactionCount: 1 },
                      { userId: 98, amount: '590.45000000000004', transactionCount: 70266 },
                    ],
              }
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
  const csv = page.getByRole('button', { name: 'Экспорт в CSV' });
  const downloadReport = async (filename: string): Promise<string> => {
    await csv.scrollIntoViewIfNeeded();
    await expect(csv).toBeInViewport({ ratio: 1 });
    const [download] = await Promise.all([page.waitForEvent('download'), csv.click()]);
    expect(download.suggestedFilename()).toBe(filename);
    const text = await readFile(await download.path(), 'utf8');
    expect(text).not.toContain('Расходы поставщика');
    expect(text).toContain('"Всего";"";"";"15,9045000000000004";"GF";"70267"');
    return text;
  };
  const personal = await downloadReport('genfactory-user-7-2026-12-01_2026-12-31.csv');
  expect(personal).not.toContain('Участник');
  expect(personal).toContain('"Возвращено";"";"";"5,00"');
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
  await expect(page.getByText('За этот период списаний нет', { exact: true })).toBeVisible();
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
  await page.setViewportSize({ width: 390, height: 844 });
  const group = await downloadReport('genfactory-group-8-2026-12-01_2026-12-31.csv');
  expect(group).toContain('"ID участника";"Участник"');
  expect(group).toContain(`"10,00";"GF";"1";"14";"'=Иван ""А"""`);
  expect(group).toContain('"5,9045000000000004";"GF";"70266";"98";"Пользователь № 98"');
  expect(group.split('\r\n').every((row) => row.split(';').length === 8)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize(viewport);
  const participant = page.getByRole('combobox', { name: 'Участник команды' });
  await participant.selectOption({ label: 'Пользователь № 98' });
  await expect.poll(() => filters.at(-1)?.get('userId')).toBe('98');
  await picker.selectOption('week');
  const facts = page.locator('.statistics-facts');
  await expect(facts.locator('dd')).toHaveText([
    '20,90 GF',
    '5,00 GF',
    '15,90 GF',
    '70\u00a0267',
    '15,90 GF',
    '70\u00a0267',
  ]);
  await expect(facts.locator('dt')).toHaveText([
    'Списано',
    'Возвращено',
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
  const selected = await downloadReport('genfactory-group-8-user-98-2026-12-07_2026-12-13.csv');
  expect(selected).toContain('"98";"Пользователь № 98"');
  expect(selected).not.toContain('Иван');
  await expect(picker.locator('option[value=custom]')).toHaveCount(0);
  await picker.selectOption('day');
  await expect(page.getByText('За этот период списаний нет', { exact: true })).toBeVisible();
  await expect(page.locator('.statistics-facts')).toHaveCount(0);
  await expect(participant).toHaveValue('98');
  await participant.selectOption({ label: 'Все участники' });
  await expect.poll(() => filters.at(-1)?.has('userId')).toBe(false);
});

test(
  'empty statistics use the library text style even without currency rows',
  { tag: '@smoke' },
  async ({ page }) => {
    await mockSession(page, 'statistics');
    await page.routeWebSocket('**/socket.io/**', () => {});
    await mockApi(page, (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/api/init' || pathname === '/genfactory/api/session')
        return route.fulfill({
          json: { user: { id: 7 }, groups: [], balances: {}, resources: { gnosis: [], genfactory: [] } },
        });
      return route.fulfill({
        json:
          pathname.endsWith('/statistics') ||
          ['/api/task', '/api/openId/resources', '/api/group'].includes(pathname)
            ? []
            : { items: [], pages: 0, total: 0 },
      });
    });
    await page.goto('/account#statistics');
    const panel = page.locator('.statistics-panel');
    const message = panel.locator('.list-empty h2');
    await expect(message).toHaveText('За этот период списаний нет');
    await expect(panel.locator('.statistics-chart,.statistics-list,.statistics-footer')).toHaveCount(0);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(message).toHaveCSS('font-size', '14px');
      await expect(message).toHaveCSS('font-weight', '400');
      await expect(message).toHaveCSS('line-height', '20px');
      await expect(message).toHaveCSS('color', 'rgb(154, 154, 160)');
      await expect(message).toHaveCSS('text-align', 'center');
      await expect(panel.locator('.list-empty')).toHaveCSS('padding', '48px 20px');
      expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
      await panel.screenshot({
        animations: 'disabled',
        path: test.info().outputPath('empty-statistics-' + width + '.png'),
      });
    }
  },
);
