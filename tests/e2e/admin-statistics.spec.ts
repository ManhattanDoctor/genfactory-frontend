import { expect, test } from '@playwright/test';
import { mockApi } from './apiRoutes';
import { mockSession } from './session';

for (const allowed of [false, true]) {
  test('management statistics access and filters: ' + allowed, async ({ page }) => {
    await mockSession(page, 'admin-statistics-test');
    await page.routeWebSocket('**/socket.io/**', () => {});
    const reports: URLSearchParams[] = [];
    await mockApi(page, (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/genfactory/api/session')
        return route.fulfill({
          json: {
            user: { id: 8 },
            balances: {},
            groups: [],
            resources: {
              gnosis: allowed
                ? [
                    { name: 'payment-transaction', scopes: ['list'] },
                    { name: 'user', scopes: ['search'] },
                  ]
                : [],
              genfactory: [],
            },
          },
        });
      if (url.pathname.startsWith('/api/management/paymentTransaction/statistics/groups/')) {
        const term = decodeURIComponent(url.pathname.split('/').pop()!);
        return route.fulfill({
          json:
            term === 'студ'
              ? [{ id: 12, name: 'Студия' }]
              : term === '19'
                ? [{ id: 19, name: 'Дизайн' }]
                : [],
        });
      }
      if (url.pathname === '/api/management/paymentTransaction/statistics') {
        reports.push(url.searchParams);
        return route.fulfill({
          json: [{ coinId: 'RUB', amount: '0', transactionCount: 0, models: [], intervals: [] }],
        });
      }
      if (url.pathname === '/api/userSearch/Anna')
        return route.fulfill({ json: [{ id: 14, login: 'Anna' }] });
      return route.fulfill({ json: { items: [], pages: 0, total: 0 } });
    });
    await page.goto('/admin/statistics');
    if (!allowed) {
      await expect(page.getByText('Нет доступа к аналитике.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Аналитика' })).toHaveCount(0);
      expect(reports).toHaveLength(0);
      return;
    }
    await expect(page.getByText('За этот период списаний нет.')).toBeVisible();
    expect(reports[0].has('userId') || reports[0].has('groupId')).toBe(false);
    const mode = page.getByLabel('Вид отчёта');
    await mode.selectOption('user');
    const bounds = async () =>
      Promise.all(
        [
          mode,
          page.locator('.statistics-filters input'),
          page.getByRole('group', { name: 'Выбор даты' }),
        ].map((control) => control.boundingBox()),
      );
    const [scope, search, date] = await bounds();
    expect(search!.x + search!.width).toBeLessThanOrEqual(scope!.x);
    expect(scope!.y).toBeCloseTo(search!.y, 0);
    expect(date!.y).toBeCloseTo(search!.y, 0);
    expect(search!.height).toBeCloseTo(date!.height, 0);
    await page.getByRole('combobox', { name: 'Пользователь' }).fill('Anna');
    await page.getByRole('option', { name: /Anna/ }).click();
    await expect.poll(() => reports.at(-1)?.get('userId')).toBe('14');
    await mode.selectOption('group');
    const group = page.getByRole('combobox', { name: 'Команда', exact: true });
    await group.fill('студ');
    await expect(page.getByRole('option', { name: /Студия/ })).toBeVisible();
    await expect(page.getByRole('option', { name: /Дизайн/ })).toHaveCount(0);
    await group.press('Enter');
    await expect.poll(() => reports.at(-1)?.get('groupId')).toBe('12');
    expect(reports.at(-1)?.has('userId')).toBe(false);
    expect(reports.at(-1)?.get('from')).toBe(reports[0].get('from'));
    await page.setViewportSize({ width: 390, height: 844 });
    const [mobileScope, mobileSearch, mobileDate] = await bounds();
    expect(mobileScope!.y).toBeGreaterThanOrEqual(mobileSearch!.y + mobileSearch!.height);
    expect(mobileDate!.y).toBeGreaterThanOrEqual(mobileScope!.y + mobileScope!.height);
    expect(mobileScope!.width).toBeCloseTo(mobileSearch!.width, 0);
    await group.fill('19');
    await page.getByRole('option', { name: /Дизайн/ }).click();
    await expect.poll(() => reports.at(-1)?.get('groupId')).toBe('19');
    await group.fill('несуществующая');
    await expect(page.getByText('Совпадений нет.')).toBeVisible();
    await expect(mode).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
}
