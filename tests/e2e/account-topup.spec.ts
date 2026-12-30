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
    await expect(dialog).toHaveCount(0, { timeout: 6000 });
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

for (const width of [390, 1440]) {
  test(
    'checkout stays stable while loading and grows to fit the payment form at ' + width,
    { tag: ['@smoke', '@mobile-layout'] },
    async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await mockSession(page, 'topup-widget');
      let orders = 0;
      await page.routeWebSocket('**/socket.io/**', () => {});
      await mockApi(page, (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/genfactory/api/session')
          return route.fulfill({ json: { isCanTopUp: true, resources: { gnosis: [], genfactory: [] } } });
        if (path === '/api/init')
          return route.fulfill({ json: { user: { id: 7 }, balances: { RUB: '100000' } } });
        if (path === '/genfactory/api/payment') {
          orders++;
          return route.fulfill({ json: { status: 'pending', confirmationToken: 'test' } });
        }
        return route.fulfill({ json: path === '/api/task' ? [] : { items: [], pages: 0, total: 0 } });
      });
      let release!: () => void;
      const ready = new Promise<void>((resolve) => (release = resolve));
      await page.route('https://yookassa.ru/checkout-widget/**', async (route) => {
        await ready;
        await route.fulfill({
          contentType: 'application/javascript',
          body: `window.YooMoneyCheckoutWidget = class {
          constructor(options) {
            this.colors = options.customization.colors;
            window.failCheckout = options.error_callback;
          }
          render(id) {
            const frame = document.createElement('iframe');
            frame.style.cssText = 'display:block;border:0;width:100%;height:355px';
            this.frame = frame;
            frame.srcdoc = '<body style="background:' + this.colors.background + ';color:white">' +
              '<p>Завершите платёж</p><button style="background:' + this.colors.control_primary +
              ';color:' + this.colors.control_primary_content + '">Заплатить</button></body>';
            setTimeout(() => (frame.style.height = '320px'), 80);
            frame.onload = () => {
              frame.contentDocument.querySelector('button').onclick = () => {
                const overlay = document.createElement('div');
                overlay.className = 'bank-challenge';
                overlay.style.cssText = 'position:fixed;inset:0;display:grid;place-items:center;z-index:2147483647';
                const bank = document.createElement('iframe');
                bank.title = '3-D Secure';
                bank.srcdoc = '<input aria-label="Код"><button>Confirm</button><button>Отмена</button>';
                bank.onload = () => {
                  const doc = bank.contentDocument;
                  doc.querySelector('button').onclick = () => {
                    if (doc.querySelector('input').value === '123456') overlay.remove();
                  };
                  doc.querySelector('button:last-child').onclick = () => overlay.remove();
                };
                overlay.append(bank);
                document.body.append(overlay);
                this.overlay = overlay;
              };
            };
            document.getElementById(id).append(frame);
          }
          destroy() { this.overlay?.remove(); this.frame.remove(); }
        }`,
        });
      });
      await page.goto('/account?creditsBuy');
      const dialog = page.getByRole('dialog', { name: 'Пополнить баланс' });
      const pay = dialog.getByRole('button', { name: 'Оплатить' });
      await expect(pay).toBeEnabled();
      await page.evaluate(() => document.fonts.ready);
      const headingStyle = () =>
        dialog.getByRole('heading').evaluate((node) => {
          const css = getComputedStyle(node);
          return [
            css.fontFamily,
            css.fontSize,
            css.fontWeight,
            css.lineHeight,
            css.letterSpacing,
            css.color,
            css.padding,
            css.textAlign,
          ];
        });
      const heading = await headingStyle();
      const initial = await dialog.boundingBox();
      await pay.click();
      const spinner = dialog.getByRole('status', { name: 'Загружаем форму оплаты' });
      await expect(spinner).toBeVisible();
      const loading = await dialog.boundingBox();
      release();
      const frame = dialog.locator('iframe');
      await expect(frame).toBeVisible();
      await expect(spinner).toBeHidden();
      expect(loading).toEqual(initial);
      expect(await dialog.boundingBox()).toEqual(initial);
      const checkout = dialog.frameLocator('iframe');
      await expect(checkout.locator('body')).toHaveCSS(
        'background-color',
        /^rgb\((26, 26, 30|32, 33, 35)\)$/,
      );
      const submit = checkout.getByRole('button', { name: 'Заплатить' });
      await expect(submit).toHaveCSS('background-color', 'rgb(221, 249, 74)');
      await expect(submit).toHaveCSS('color', 'rgb(17, 17, 17)');
      await submit.click();
      const bank = page.frameLocator('iframe[title="3-D Secure"]');
      const code = bank.getByLabel('Код');
      await code.click({ timeout: 3500 });
      await expect(code).toBeFocused();
      await code.fill('123456');
      await bank.getByRole('button', { name: 'Confirm' }).click();
      await expect(page.locator('.bank-challenge')).toHaveCount(0);
      expect(await headingStyle()).toEqual(heading);
      await submit.click();
      await bank.getByRole('button', { name: 'Отмена' }).click();
      await expect(page.locator('.bank-challenge')).toHaveCount(0);
      await expect(submit).toBeVisible();
      const top = (await frame.boundingBox())!.y;
      await frame.evaluate((el) => (el.style.height = '355px'));
      expect((await frame.boundingBox())!.y).toBe(top);
      await frame.evaluate((el) => (el.style.height = '650px'));
      expect((await dialog.boundingBox())!.height).toBeGreaterThan(initial!.height);
      expect(await dialog.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThan(2);
      await expect(frame).toBeInViewport({ ratio: 1 });
      await frame.evaluate((el) => (el.style.height = '1000px'));
      expect((await dialog.boundingBox())!.height).toBeLessThanOrEqual(844 - 32);
      expect(await dialog.evaluate((el) => el.scrollHeight)).toBeGreaterThan(1000);
      await frame.evaluate((el) => (el.style.height = '320px'));
      expect(await dialog.boundingBox()).toEqual(initial);
      await submit.click();
      await expect(code).toBeVisible();
      await page.evaluate('window.failCheckout()');
      await expect(page.locator('.bank-challenge')).toHaveCount(0);
      await dialog.getByRole('button', { name: 'Повторить' }).click();
      await expect(frame).toBeVisible();
      expect(await dialog.boundingBox()).toEqual(initial);
      await page.setViewportSize({ width, height: 360 });
      await dialog.evaluate((el) => (el.scrollTop = el.scrollHeight));
      expect(await dialog.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('.bank-challenge')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Пополнить баланс' })).toBeEnabled();
      expect(orders).toBe(1);
    },
  );
}

for (const width of [390, 1440]) {
  test(
    'pending payment explains the delay and can be closed without paying again at ' + width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await mockSession(page, 'topup-pending');
      await page.routeWebSocket('**/socket.io/**', () => {});
      const payments: string[] = [];
      await mockApi(page, (route) => {
        const req = route.request();
        const path = new URL(req.url()).pathname;
        if (path.startsWith('/genfactory/api/payment')) {
          payments.push(req.method() + ' ' + path);
          return route.fulfill({ json: { status: 'pending' } });
        }
        if (path === '/genfactory/api/session' || path === '/api/init')
          return route.fulfill({
            json: {
              user: { id: 7 },
              balances: { RUB: '0' },
              groups: [],
              isCanTopUp: true,
              resources: { gnosis: [], genfactory: [] },
            },
          });
        return route.fulfill({ json: path === '/api/task' ? [] : { items: [], pages: 0, total: 0 } });
      });
      await page.clock.install();
      await page.goto('/account?payment=order-7');
      const dialog = page.getByRole('dialog', { name: 'Пополнить баланс' });
      await expect(dialog.getByText('Ждём подтверждения платежа')).toBeVisible();
      await expect(dialog.getByRole('status', { name: 'Проверяем платёж' })).toBeVisible();
      await page.clock.fastForward(31000);
      await expect(dialog.getByText('Подтверждение задерживается')).toBeVisible();
      await expect(dialog.getByText(/не платите повторно/)).toBeVisible();
      expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
      await page.clock.fastForward(31000);
      await expect(dialog.getByText('Зачисление пока не подтверждено')).toBeVisible();
      await expect(dialog.locator('.spinner')).toHaveCount(0);
      const count = payments.length;
      await page.clock.fastForward(15000);
      expect(payments.length).toBe(count);
      await dialog.getByRole('button', { name: 'Проверить ещё раз' }).click();
      await expect.poll(() => payments.length).toBeGreaterThan(count);
      await expect(dialog.getByText('Ждём подтверждения платежа')).toBeVisible();
      await dialog.getByRole('button', { name: 'Понятно' }).click();
      await expect(page).toHaveURL(/\/account$/);
      await expect(dialog).toHaveCount(0);
      expect([...new Set(payments)]).toEqual([
        'GET /genfactory/api/payment/order-7',
        'POST /genfactory/api/payment/order-7/check',
      ]);
    },
  );
}

for (const available of [true, false]) {
  test(
    'checkout return checks the saved order and survives provider check failure: ' + available,
    async ({ page }) => {
      await mockSession(page, 'topup-return');
      await page.routeWebSocket('**/socket.io/**', () => {});
      await page.addInitScript(() => sessionStorage.setItem('genfactory.payment.7', '500/order-7'));
      const payments: string[] = [];
      let credited = false;
      await mockApi(page, (route) => {
        const req = route.request();
        const path = new URL(req.url()).pathname;
        if (path.startsWith('/genfactory/api/payment')) {
          payments.push(req.method() + ' ' + path);
          if (!available && path.endsWith('/check')) return route.fulfill({ status: 503, json: {} });
          credited = true;
          return route.fulfill({ json: { status: 'credited' } });
        }
        if (path === '/genfactory/api/session' || path === '/api/init')
          return route.fulfill({
            json: {
              user: { id: 7 },
              balances: { RUB: credited ? '50000' : '0' },
              groups: [],
              isCanTopUp: true,
              resources: { gnosis: [], genfactory: [] },
            },
          });
        return route.fulfill({ json: path === '/api/task' ? [] : { items: [], pages: 0, total: 0 } });
      });
      await page.goto('/account?payment=order-7');
      await expect(page.getByText('Средства зачислены на ваш баланс.')).toBeVisible();
      await expect(page.locator('.balance-row')).toContainText('500,00');
      await expect(page).toHaveURL(/\/account$/);
      expect(payments).toEqual([
        'POST /genfactory/api/payment/order-7/check',
        ...(available ? [] : ['GET /genfactory/api/payment/order-7']),
      ]);
    },
  );
}
