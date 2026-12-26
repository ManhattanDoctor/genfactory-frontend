import { mockApi } from './apiRoutes';
import { expect, test } from '@playwright/test';
import { mockSession } from './session';

for (const width of [390, 1440]) {
  test('disabled top-up explains how to get GF at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockSession(page, 'topup-preview');
    await page.routeWebSocket('**/socket.io/**', () => {});
    const writes: string[] = [];
    await mockApi(page, (route) => {
      const req = route.request();
      if (!['GET', 'OPTIONS', 'HEAD'].includes(req.method()))
        writes.push(req.method() + ' ' + new URL(req.url()).pathname);
      const path = new URL(req.url()).pathname;
      if (path === '/genfactory/api/session')
        return route.fulfill({ json: { isCanTopUp: false, resources: { gnosis: [], genfactory: [] } } });
      const body =
        path === '/api/init'
          ? { user: { id: 7 }, balances: { RUB: '100000' } }
          : path === '/api/task'
            ? []
            : { items: [], pages: 0, total: 0, pageSize: 20, pageIndex: 0 };
      return route.fulfill({ json: body });
    });
    await page.goto('/account');
    await page.getByRole('button', { name: 'Пополнить баланс' }).click();
    const dialog = page.getByRole('dialog', { name: 'Пополнить баланс' });
    await expect(
      dialog.getByText('Самостоятельное пополнение баланса временно недоступно.', { exact: false }),
    ).toBeVisible();
    await expect(dialog.getByLabel('Сумма, GF')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Оплатить' })).toHaveCount(0);
    await expect(dialog.getByRole('combobox', { name: 'Счёт команды' })).toHaveCount(0);
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await dialog.getByRole('button', { name: 'Закрыть' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.balance-row')).toContainText('1 000,00');
    expect(writes).toEqual([]);
  });
}

test(
  'top-up retries the same order after a lost response and refreshes the credited balance',
  { tag: '@smoke' },
  async ({ page }) => {
    await mockSession(page, 'topup-retry');
    await page.routeWebSocket('**/socket.io/**', () => {});
    const orders: Array<{ id: string; rubles: number }> = [];
    let credited = false;
    await mockApi(page, (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      if (path === '/genfactory/api/session')
        return route.fulfill({ json: { isCanTopUp: true, resources: { gnosis: [], genfactory: [] } } });
      if (path === '/api/init')
        return route.fulfill({
          json: { user: { id: 7 }, balances: { RUB: credited ? '270000' : '100000' } },
        });
      if (path === '/genfactory/api/payment' && req.method() === 'POST') {
        orders.push(req.postDataJSON());
        if (orders.length === 1) return route.abort('failed');
        return route.fulfill({ json: { status: 'pending' } });
      }
      if (orders.length && path === '/genfactory/api/payment/' + orders[0].id) {
        credited = true;
        return route.fulfill({ json: { status: 'credited' } });
      }
      return route.fulfill({
        json: path === '/api/task' ? [] : { items: [], pages: 0, total: 0, pageSize: 20, pageIndex: 0 },
      });
    });
    await page.goto('/account');
    await expect(page.locator('.balance-row')).toContainText('1 000,00');
    await page.getByRole('button', { name: 'Пополнить баланс' }).click();
    const dialog = page.getByRole('dialog', { name: 'Пополнить баланс' });
    const amount = dialog.getByLabel('Сумма, GF');
    const pay = dialog.getByRole('button', { name: 'Оплатить', exact: true });
    await amount.fill('99');
    await expect(pay).toBeDisabled();
    await amount.fill('1700');
    await pay.click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    expect(orders).toHaveLength(1);
    expect(orders[0]).toEqual({ id: expect.stringMatching(/^[a-f0-9-]{36}$/), rubles: 1700 });
    await pay.click();
    await expect(dialog.getByText('Средства зачислены на ваш баланс.')).toBeVisible();
    expect(orders).toEqual([orders[0], orders[0]]);
    await expect(page.locator('.balance-row')).toContainText('2 700,00');
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('genfactory.payment.7'))).toBeNull();
  },
);

for (const width of [390, 1440]) {
  test(
    'creditsBuy opens the personal form without creating a payment at ' + width,
    { tag: '@smoke' },
    async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await mockSession(page, 'topup-link');
      await page.routeWebSocket('**/socket.io/**', () => {});
      const payments: string[] = [];
      await mockApi(page, (route) => {
        const req = route.request();
        const path = new URL(req.url()).pathname;
        if (path.startsWith('/genfactory/api/payment')) {
          payments.push(req.method() + ' ' + path);
          return route.fulfill({ json: { status: 'canceled' } });
        }
        if (path === '/genfactory/api/session')
          return route.fulfill({
            json: {
              user: { id: 7 },
              balances: { RUB: '100000' },
              groups: [],
              isCanTopUp: true,
              resources: { gnosis: [], genfactory: [] },
            },
          });
        return route.fulfill({ json: path === '/api/task' ? [] : { items: [], pages: 0, total: 0 } });
      });
      const dialog = page.getByRole('dialog', { name: 'Пополнить баланс' });
      await page.goto('/account?creditsBuy&source=link#balance-history');
      await expect(dialog.getByLabel('Сумма, GF')).toHaveValue('500');
      await expect(dialog.getByRole('button', { name: 'Оплатить' })).toBeEnabled();
      expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
      await page.keyboard.press('Escape');
      await expect(page).toHaveURL(/\/account\?source=link#balance-history$/);
      await page.reload();
      await expect(page.getByRole('button', { name: 'Пополнить баланс' })).toBeVisible();
      await expect(dialog).toHaveCount(0);
      expect(payments).toEqual([]);
      await page.goto('/account?creditsBuy&payment=order-7');
      await expect(dialog.getByText('Платёж отменён.')).toBeVisible();
      await expect(dialog.getByLabel('Сумма, GF')).toHaveCount(0);
      await dialog.getByRole('button', { name: 'Закрыть' }).click();
      await expect(page).toHaveURL(/\/account$/);
      await expect(dialog).toHaveCount(0);
      expect(payments).toEqual(['GET /genfactory/api/payment/order-7']);
    },
  );
}
