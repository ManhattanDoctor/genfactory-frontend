import { mockApi } from './apiRoutes';
import { expect, test } from '@playwright/test';
import { mockSession } from './session';

for (const access of ['denied', 'exact', 'search']) {
  const allowed = access !== 'denied';
  test(`credit administration enforces access and confirms the exact amount (${access})`, async ({
    page,
  }) => {
    await mockSession(page, 'test');
    await page.routeWebSocket('**/socket.io/**', () => {});
    const credits: unknown[] = [];
    await mockApi(page, (route) => {
      const { pathname: path, origin } = new URL(route.request().url());
      if (path.startsWith('/api/')) expect(origin).toBe('https://gnosis.test');
      if (path.startsWith('/genfactory/api/')) expect(origin).toBe(new URL(page.url()).origin);
      if (!path.startsWith('/api/') && !path.startsWith('/genfactory/api/')) return route.fallback();
      let data: unknown = { items: [], total: 0, pages: 0 };
      if (path === '/api/init') data = { user: { id: 7 }, balances: { RUB: '0' } };
      if (path === '/genfactory/api/session') data = { resources: { genfactory: [] } };
      if (path === '/api/openId/resources')
        data = allowed
          ? [
              { name: 'coin-balance', scopes: ['edit', 'read'] },
              { name: 'user', scopes: access === 'search' ? ['read', 'search'] : ['read'] },
            ]
          : [];
      if (decodeURIComponent(path) === '/api/userSearch/Мария')
        data = [{ id: 14, login: 'credit-test@example.test', preferences: { name: 'Мария' } }];
      if (path === '/api/management/user/14') data = { id: 14, login: 'credit-test@example.test' };
      if (path === '/api/coin/14/accounts') data = { RUB: credits.length ? '125025' : '0' };
      if (path === '/api/coin/balance') {
        credits.push(route.request().postDataJSON());
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: data });
    });
    await page.route('/genfactory/api/config', (route) =>
      route.fulfill({ json: { gnosisApiUrl: 'https://gnosis.test/api' } }),
    );
    await page.goto('/admin/credits');
    if (!allowed) {
      await expect(page.getByText('Нет доступа к выдаче кредитов.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Выдача кредитов' })).toHaveCount(0);
      return;
    }
    await expect(page.getByRole('link', { name: 'Выдача кредитов' })).toBeVisible();
    const layout = await page.locator('.credit-admin').evaluate((el) => ({
      page: el.clientWidth,
      available: el.parentElement!.clientWidth,
    }));
    expect(layout.page).toBe(layout.available);
    if (access === 'search') {
      await page.setViewportSize({ width: 390, height: 844 });
      const input = page.getByRole('combobox', { name: 'Получатель кредитов' });
      await input.fill('Мария');
      await expect(page.getByRole('option', { name: /Мария.*ID 14/ })).toBeVisible();
      await expect(page.getByRole('option', { selected: true })).toContainText('Мария');
      await input.press('Enter');
      await expect(input).toHaveValue('14');
    } else {
      await page.getByLabel('Логин или ID пользователя').fill('14');
      await page.getByRole('button', { name: 'Найти' }).click();
    }
    await expect(page.getByRole('heading', { name: 'credit-test@example.test' })).toBeVisible();
    const amount = page.getByLabel('Сумма начисления, GF');
    const grant = page.getByRole('button', { name: 'Начислить кредиты' });
    await amount.fill('-1');
    await expect(grant).toBeDisabled();
    await amount.fill('1250,25');
    await page.screenshot({ path: test.info().outputPath('credit-form.png'), animations: 'disabled' });
    await grant.click();
    await page.getByRole('button', { name: 'Отмена' }).click();
    expect(credits).toHaveLength(0);
    await grant.click();
    await page.getByRole('button', { name: 'Подтвердить', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Начислено');
    await expect(page.locator('.credit-balance strong')).toHaveText(/1\s250,25 GF/);
    expect(credits).toHaveLength(1);
    expect(credits[0]).toMatchObject({ userId: 14, coinId: 'RUB', amount: '125025' });
  });
}
