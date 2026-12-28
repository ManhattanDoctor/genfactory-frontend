import { test, expect } from '@playwright/test';
import { mockApi } from './apiRoutes';
import { mockSession } from './session';

for (const width of [390, 768, 1440]) {
  test('операции и права на расчёт при ширине ' + width, { tag: '@smoke' }, async ({ page }) => {
    const allowed = width !== 768;
    await page.setViewportSize({ width, height: 780 });
    await mockSession(page, 'admin-operations');
    await page.routeWebSocket('**/socket.io/**', () => {});
    const retryRefund = width === 390;
    const refunds: unknown[] = [];
    const requests: URLSearchParams[] = [];
    const failures: URLSearchParams[] = [];
    await mockApi(page, (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/init') return route.fulfill({ json: { user: { id: 7 }, balances: {} } });
      if (url.pathname === '/api/group') return route.fulfill({ json: [] });
      if (url.pathname === '/genfactory/api/session')
        return route.fulfill({
          json: {
            user: { id: 7 },
            balances: {},
            groups: [],
            resources: {
              genfactory: [],
              gnosis: [
                { name: 'payment-transaction', scopes: allowed ? ['list', 'execute'] : ['list'] },
                { name: 'user', scopes: ['search'] },
                ...(allowed ? [{ name: 'billing-rule', scopes: ['read'] }] : []),
              ],
            },
          },
        });
      if (url.pathname.startsWith('/api/userSearch/'))
        return route.fulfill({ json: [{ id: 203, login: 'Анна' }] });
      if (url.pathname.includes('statistics/groups/'))
        return route.fulfill({ json: [{ id: 11, name: 'Студия' }] });
      if (url.pathname.endsWith('/statistics')) return route.fulfill({ json: [] });
      if (url.pathname === '/api/management/task/failure') {
        failures.push(url.searchParams);
        const item = {
          id: 64,
          operationId: 'task:42',
          userId: 203,
          type: 'IMAGE',
          model: 'black-forest-labs/flux.2-klein-4b',
          createdDate: '2026-12-22T13:00:00Z',
          payer: { type: 'GROUP', id: 11 },
          reason: 'SAVE_FAILED',
          usd: '0.012345',
          rub: null,
        };
        const items = [
          item,
          {
            ...item,
            id: 63,
            operationId: 'async-job:13',
            type: 'VIDEO',
            model: 'bytedance/seedance-2.5',
            reason: 'CANCELLED',
            usd: null,
          },
          {
            ...item,
            id: 62,
            operationId: 'task:41',
            payer: { type: 'USER', id: 203 },
            reason: 'CONTENT_MODERATION',
            usd: '0',
          },
        ].filter(
          (entry) =>
            !url.searchParams.get('operationId') || url.searchParams.get('operationId') === entry.operationId,
        );
        return route.fulfill({ json: { items, total: items.length, pages: 1 } });
      }
      if (url.pathname === '/api/paymentTransaction/refund') {
        refunds.push(route.request().postDataJSON());
        if (retryRefund && refunds.length === 1) return route.fulfill({ status: 500, json: {} });
        return route.fulfill({
          json: {
            id: 700,
            createdDate: '2026-12-22T13:30:00Z',
            details: { refund: { transactionId: 504, automatic: false, actorId: 7, reason: 'По обращению' } },
          },
        });
      }
      if (url.pathname === '/api/paymentTransaction') {
        requests.push(url.searchParams);
        const filter = JSON.parse(url.searchParams.get('conditions')!);
        const id = filter.id ?? 504;
        const item = {
          id,
          userId: 203,
          groupId: filter.groupId,
          type: 'TASK_PURCHASE',
          amount: '10800',
          coinId: 'RUB',
          credit: 'PR-00',
          debet: 'CO-00',
          createdDate: '2026-12-22T13:00:00Z',
          activatedDate: '2026-12-22T13:00:00Z',
          details: {
            rates: [{ from: 'USD', to: 'RUB', value: '90' }],
            amounts: [{ coinId: 'USD', amount: '1' }],
            billing:
              id === 504
                ? {
                    baseAmount: '90',
                    retailAmount: '135',
                    amount: '108',
                    markupPercent: '50',
                    adjustmentPercent: '-20',
                    coinId: 'RUB',
                  }
                : undefined,
          },
        };
        return route.fulfill({ json: { items: id === 999 ? [] : [item], total: 1, pages: 1 } });
      }
      return route.fulfill({ json: { items: [], pages: 0, total: 0 } });
    });
    await page.goto('/admin/statistics');
    await page.getByLabel('Вид отчёта').selectOption('user');
    await page.locator('#statistics-user').fill('Анна');
    await page.getByRole('option', { name: /Анна/ }).click();
    await page.getByRole('tab', { name: 'Операции' }).click();
    await expect(page.locator('#operation-user')).toHaveValue('Анна · № 203');
    const field = page.getByLabel('Номер транзакции');
    await field.fill('504');
    await page.getByLabel('Тип операции').selectOption('TASK_PURCHASE');
    await page.getByLabel('Дата начала').fill('2026-12-22');
    await page.getByLabel('Дата окончания').fill('2026-12-22');
    const details = page.getByRole('button', { name: 'Детали операции №504' });
    const row = page.locator('.transaction-row').filter({ has: details });
    await expect(row.getByText('Детали', { exact: true })).toHaveCount(0);
    await row.click({ position: { x: 6, y: 6 } });
    const filters = () => JSON.parse(requests.at(-1)!.get('conditions')!);
    expect(filters()).toMatchObject({
      id: 504,
      userId: 203,
      type: 'TASK_PURCHASE',
      createdDate: { value: Date.parse('2026-12-21T21:00Z') },
      created_date: { value: Date.parse('2026-12-22T21:00Z') },
    });
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('.operation-total')).toHaveText('Итого 108,00 GF');
    await expect(dialog.getByText('1 USD = 90 ₽')).toHaveCount(allowed ? 1 : 0);
    await expect(dialog.getByText('135 GF')).toHaveCount(allowed ? 1 : 0);
    await expect(dialog.getByText('1 USD', { exact: true })).toHaveCount(allowed ? 1 : 0);
    await page.setViewportSize({ width, height: 460 });
    await dialog.locator('.operation-total').scrollIntoViewIfNeeded();
    await expect(dialog.locator('.modal-head')).toBeInViewport();
    const start = dialog.getByRole('button', { name: 'Вернуть средства' });
    await expect(start).toHaveCount(allowed ? 1 : 0);
    if (allowed) {
      await start.click();
      const confirmation = page.getByRole('dialog', { name: 'Вернуть средства?' });
      await expect(confirmation).toBeVisible();
      await expect(confirmation).toContainText('Списание №504');
      await expect(confirmation).toContainText('личный счёт пользователя №203');
      await confirmation.getByRole('button', { name: 'Отмена' }).click();
      await expect(confirmation).toHaveCount(0);
      await expect(start).toBeFocused();
      expect(refunds).toEqual([]);
      await start.click();
      const submit = confirmation.getByRole('button', { name: 'Вернуть', exact: true });
      await expect(submit).toBeDisabled();
      await confirmation.getByLabel(/Причина возврата/).fill(' По обращению ');
      expect(await confirmation.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
      const payload = { transactionId: 504, reason: 'По обращению' };
      await submit.click();
      if (retryRefund) {
        await expect(confirmation.getByRole('alert')).toContainText('Не удалось подтвердить возврат');
        await expect(confirmation.getByLabel(/Причина возврата/)).toHaveValue(' По обращению ');
        expect(refunds).toEqual([payload]);
        await submit.click();
      }
      await expect(confirmation).toHaveCount(0);
      await expect(dialog.getByText('Администратор №7')).toBeVisible();
      await expect(start).toHaveCount(0);
      expect(refunds).toEqual(retryRefund ? [payload, payload] : [payload]);
    }
    const close = dialog.getByRole('button', { name: 'Закрыть', exact: true });
    await expect(close).toBeInViewport();
    for (const element of [dialog, page.locator('.admin-operations')])
      expect(await element.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
    await close.click();
    await expect(details).toBeFocused();
    await page.setViewportSize({ width, height: 780 });
    const reset = page.getByRole('button', { name: 'Сбросить фильтры' });
    if (width === 1440) expect((await reset.boundingBox())!.width).toBeLessThan(260);
    await reset.click();
    await page.locator('#operation-group').fill('студ');
    await page.getByRole('option', { name: /Студия/ }).click();
    await field.fill('501');
    await page.getByRole('button', { name: 'Детали операции №501' }).press('Enter');
    expect(filters()).toEqual({ id: 501, groupId: 11 });
    await expect(dialog.getByText('1 USD = 90 ₽')).toHaveCount(allowed ? 1 : 0);
    await expect(dialog.getByText(/разбивка наценки/)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await field.fill('999');
    const panel = page.locator('.admin-operations');
    const empty = panel.locator('.list-empty h2');
    await expect(empty).toHaveText('Ничего не найдено');
    await expect(empty).toHaveCSS('font-weight', '400');
    await expect(empty).toHaveCSS('color', 'rgb(154, 154, 160)');
    await panel.screenshot({
      animations: 'disabled',
      path: test.info().outputPath('empty-operations-' + width + '.png'),
    });
    await reset.click();
    await page.getByLabel('Тип операции').selectOption('failures');
    await expect(panel.locator('.transaction-row')).toHaveCount(3);
    await expect(panel.getByText('Пользователь №203 · Команда №11').first()).toBeVisible();
    await expect(panel.getByText('Пользователь №203 · Личный счёт')).toBeVisible();
    await expect(panel.getByText('Отменено')).toBeVisible();
    expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
    await panel.screenshot({
      animations: 'disabled',
      path: test.info().outputPath('admin-list-' + width + '.png'),
    });
    for (const [id, cost] of [
      [64, '0,012345 USD'],
      [63, 'Пока неизвестна'],
      [62, '0 USD'],
    ] as const) {
      await page.getByRole('button', { name: 'Детали операции №' + id }).click();
      await expect(dialog.getByText('Себестоимость')).toHaveCount(allowed ? 1 : 0);
      await expect(dialog.getByText(cost, { exact: true })).toHaveCount(allowed ? 1 : 0);
      expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
      if (id === 64) {
        await expect(dialog.getByText('task:42')).toBeVisible();
        await expect(dialog.getByText('Не удалось сохранить результат')).toBeVisible();
        await dialog.screenshot({
          animations: 'disabled',
          path: test.info().outputPath('admin-details-' + width + '.png'),
        });
      }
      await page.keyboard.press('Escape');
    }
    await page.locator('#operation-user').fill('Анна');
    await page.getByRole('option', { name: /Анна/ }).click();
    await page.locator('#operation-group').fill('студ');
    await page.getByRole('option', { name: /Студия/ }).click();
    await page.getByLabel('Дата начала').fill('2026-12-22');
    await page.getByLabel('Дата окончания').fill('2026-12-22');
    await page.getByLabel('Номер операции').fill('task:42');
    await expect(panel.locator('.transaction-row')).toHaveCount(1);
    expect(Object.fromEntries(failures.at(-1)!)).toMatchObject({
      userId: '203',
      groupId: '11',
      operationId: 'task:42',
      from: '2026-12-21T21:00:00.000Z',
      to: '2026-12-22T21:00:00.000Z',
    });
    await reset.click();
    await expect(field).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Детали операции №504' })).toBeVisible();
  });
}
