import { test, expect } from '@playwright/test';
import { mockApi } from './apiRoutes';
import { mockSession } from './session';

for (const width of [390, 1440]) {
  test('pricing uses a separate permission for transaction details at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockSession(page, 'pricing');
    await page.routeWebSocket('**/socket.io/**', () => {});
    let details = false;
    const saved: Record<string, unknown>[] = [{ id: 1, percent: '50' }];
    await mockApi(page, (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      let data: unknown = { items: [], pages: 0, total: 0 };
      if (path === '/genfactory/api/session') data = { resources: { genfactory: [] } };
      if (path === '/api/init') data = { user: { id: 7 }, balances: { RUB: '10000' } };
      if (path === '/api/openId/resources')
        data = [
          { name: 'billing-rule', scopes: ['list', 'add', 'edit', 'remove', ...(details ? ['read'] : [])] },
          { name: 'payment-transaction', scopes: ['list'] },
        ];
      if (path === '/api/coin/billingRule') {
        if (req.method() === 'POST') {
          saved.push({ ...req.postDataJSON(), id: 2 });
          return route.fulfill({ status: 204 });
        }
        data = { items: saved, pages: 1, total: saved.length };
      }
      if (path.includes('paymentTransaction'))
        data = {
          items: [
            {
              id: 55,
              details: {
                billing: {
                  baseAmount: '90',
                  retailAmount: '135',
                  amount: '108',
                  markupPercent: '50',
                  adjustmentPercent: '-20',
                },
              },
            },
          ],
        };
      return route.fulfill({ json: data });
    });
    await page.goto('/admin/pricing');
    await expect(page.getByText('Общая наценка +50%')).toBeVisible();
    await expect(page.getByLabel('Номер транзакции')).toHaveCount(0);
    await page.getByLabel('Область действия').selectOption('3');
    await page.getByLabel('Номер команды').fill('12');
    await page.getByLabel('Номер пользователя').fill('42');
    await page.getByLabel('Корректировка, %').fill('-20');
    await expect(page.getByText('При базе 100 GF клиент заплатит 120 GF')).toBeVisible();
    await page.getByRole('button', { name: 'Сохранить' }).click();
    await page.getByRole('button', { name: 'Подтвердить' }).click();
    await expect(page.getByText(/Команда №12 · участник №42 · -20%/)).toBeVisible();
    expect(saved[1]).toMatchObject({ userId: 42, groupId: 12, percent: '-20' });
    details = true;
    await page.reload();
    await page.getByLabel('Номер транзакции').fill('55');
    await page.getByRole('button', { name: 'Найти' }).click();
    await expect(page.getByText('Итого 108 GF')).toBeVisible();
    expect(
      await page.locator('.credit-admin').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThan(2);
  });
}
