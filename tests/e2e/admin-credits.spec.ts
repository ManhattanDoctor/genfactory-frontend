import { mockApi } from './apiRoutes';
import { expect, test } from '@playwright/test';
import { mockSession } from './session';

for (const access of ['denied', 'no-search', 'exact', 'search']) {
  const allowed = access === 'exact' || access === 'search';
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
        data =
          access !== 'denied'
            ? [
                { name: 'coin-balance', scopes: ['edit', 'read'] },
                { name: 'user', scopes: allowed ? ['read', 'search'] : ['read'] },
              ]
            : [];
      if (decodeURIComponent(path) === '/api/userSearch/Мария')
        data = [
          {
            id: 14,
            login: 'credit-test@example.test',
            preferences: { name: 'Мария', picture: 'https://avatar.example.test/photo' },
          },
          { id: 15, preferences: { name: 'Мария', picture: 'https://avatar.example.test/missing' } },
          { id: 16, preferences: { name: 'Мария' } },
        ];
      if (path === '/api/management/user/14') data = { id: 14, login: 'credit-test@example.test' };
      if (path === '/api/coin/14/accounts') data = { RUB: credits.length ? '125025' : '0' };
      if (path === '/api/coin/balance/status') {
        expect(route.request().postDataJSON()).toEqual(credits[0]);
        return route.fulfill({ json: { applied: access === 'search' } });
      }
      if (path === '/api/coin/balance') {
        credits.push(route.request().postDataJSON());
        if (credits.length === 1) return route.abort();
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: data });
    });
    await page.route('/genfactory/api/config', (route) =>
      route.fulfill({ json: { gnosisApiUrl: 'https://gnosis.test/api' } }),
    );
    await page.goto('/admin/credits');
    if (!allowed) {
      await expect(page.getByText('Нет доступа к финансам.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Финансы' })).toHaveCount(0);
      return;
    }
    await expect(page.getByRole('link', { name: 'Финансы' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Выдача кредитов', selected: true })).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(1);
    const layout = await page.locator('.account-page').evaluate((el) => ({
      page: el.clientWidth,
      available: el.parentElement!.clientWidth,
    }));
    expect(layout.page).toBe(layout.available);
    let release!: () => void;
    const balanceGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/coin/14/accounts', async (route) => {
      await balanceGate;
      await route.fallback();
    });
    if (access === 'search') {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.route('https://avatar.example.test/*', (route) => {
        expect(route.request().headers().referer).toBeUndefined();
        if (route.request().url().endsWith('/missing')) return route.fulfill({ status: 404, body: '' });
        return route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"/>',
        });
      });
      const input = page.getByRole('combobox', { name: 'Получатель кредитов' });
      await input.fill('Мария');
      await expect(page.getByRole('option', { name: /Мария.*ID 14/ })).toBeVisible();
      await expect
        .poll(() => page.locator('#credit-match-14 img').evaluate((el: HTMLImageElement) => el.naturalWidth))
        .toBe(24);
      for (const id of [15, 16]) await expect(page.locator('#credit-match-' + id + ' svg')).toBeVisible();
      await expect(page.getByRole('option', { selected: true })).toContainText('Мария');
      await input.press('Enter');
      await expect(input).toHaveValue('14');
    } else {
      await page.getByLabel('Получатель кредитов').fill('14');
      await page.getByRole('button', { name: 'Найти' }).click();
    }
    await expect(page.locator('.credit-admin > form').first()).toHaveCSS('border-top-style', 'solid');
    try {
      const loader = page.getByRole('status', { name: 'Загружаем пользователя и баланс' });
      await expect(loader).toBeVisible();
      const offset = await loader.evaluate((el) => {
        const card = el.parentElement!.getBoundingClientRect();
        const spinner = el.getBoundingClientRect();
        return Math.max(
          Math.abs(spinner.x + spinner.width / 2 - card.x - card.width / 2),
          Math.abs(spinner.y + spinner.height / 2 - card.y - card.height / 2),
        );
      });
      expect(offset).toBeLessThan(1);
    } finally {
      release();
    }
    await expect(page.getByRole('heading', { name: 'credit-test@example.test' })).toBeVisible();
    const amount = page.getByLabel('Сумма начисления, GF');
    const grant = page.getByRole('button', { name: 'Начислить', exact: true });
    await amount.fill('-1');
    await expect(grant).toBeDisabled();
    await amount.fill('1250,25');
    await expect(grant).toBeDisabled();
    const reason = page.getByLabel('Причина начисления');
    await reason.fill('Бонус');
    await expect(reason).toBeFocused();
    expect(await reason.evaluate((el) => getComputedStyle(el).fontSize)).toBe(
      await amount.evaluate((el) => getComputedStyle(el).fontSize),
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      page.viewportSize()!.width,
    );
    await page.screenshot({ path: test.info().outputPath('credit-form.png'), animations: 'disabled' });
    expect((await grant.boundingBox())!.y).toBeCloseTo((await amount.boundingBox())!.y, 0);
    await grant.click();
    const dialog = page.getByRole('dialog');
    const divider = await dialog.locator('.modal-head').evaluate((el) => getComputedStyle(el).borderBottom);
    await expect(dialog.locator('.modal-footer')).toHaveCSS('border-top', divider);
    await page.getByRole('button', { name: 'Отмена' }).click();
    expect(credits).toHaveLength(0);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          void navigator.locks.request(
            'gf:credit:7',
            () =>
              new Promise<void>((release) => {
                window.addEventListener('release-credit', () => release(), { once: true });
                resolve();
              }),
          );
        }),
    );
    await grant.click();
    await page.getByRole('button', { name: 'Подтвердить', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('в другой вкладке');
    expect(credits).toHaveLength(0);
    await page.evaluate(() => window.dispatchEvent(new Event('release-credit')));
    await grant.click();
    await page.getByRole('button', { name: 'Подтвердить', exact: true }).click();
    const check = page.getByRole('button', { name: 'Проверить начисление' });
    await expect(check).toBeVisible();
    await page.reload();
    await check.click();
    if (access === 'exact') {
      await page.getByRole('button', { name: 'Повторить начисление' }).click();
    }
    await expect(page.getByRole('status')).toContainText('Начислено');
    expect(credits).toHaveLength(access === 'exact' ? 2 : 1);
    if (access === 'exact') expect(credits[1]).toEqual(credits[0]);
    expect(credits[0]).toMatchObject({
      userId: 14,
      coinId: 'RUB',
      amount: '125025',
      reason: 'Бонус',
      traceId: expect.any(String),
    });
    if (access === 'search') {
      await page.getByLabel('Получатель кредитов').fill('14');
      await page.getByRole('button', { name: 'Найти' }).click();
      await amount.fill('1250,25');
      await reason.fill('Бонус');
      await grant.click();
      await page.getByRole('button', { name: 'Подтвердить', exact: true }).click();
      await expect(amount).toHaveValue('');
      expect(credits).toHaveLength(2);
      expect(credits[1]).not.toEqual(credits[0]);
    }
  });
}
