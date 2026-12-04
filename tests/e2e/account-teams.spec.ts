import { expect, test } from '@playwright/test';
import { mockApi } from './apiRoutes';
import { mockSession } from './session';

for (const administrator of [true, false]) {
  test('account team controls and current membership, administrator=' + administrator, async ({ page }) => {
    await mockSession(page, 'team-user');
    await page.routeWebSocket('**/socket.io/**', () => {});
    if (!administrator) await page.setViewportSize({ width: 390, height: 844 });
    const owner = { id: 1, userId: 7, role: 'ADMIN' };
    const other = { id: 2, userId: 14, role: 'MEMBER', user: { login: 'maria' }, limit: null };
    const team = {
      id: 3,
      name: 'Студия',
      budget: '50',
      coinId: 'RUB',
      ownerId: 7,
      member: administrator ? owner : other,
      members: administrator ? [owner] : [],
    };
    const teams = [team];
    const writes: unknown[] = [];
    const startupRequests: string[] = [];
    let personalBalance = '10025';
    const transfers: unknown[] = [];
    const groupReads: string[] = [];
    await mockApi(page, (route) => {
      const req = route.request(),
        path = decodeURIComponent(new URL(req.url()).pathname);
      let body: unknown = { items: [], total: 0, pages: 0 };
      if (path === '/api/task') body = [];
      const account = { user: { id: administrator ? 7 : 14 }, balances: { RUB: personalBalance } };
      const resources = administrator
        ? [
            { name: 'group', scopes: ['add'] },
            { name: 'user', scopes: ['search'] },
          ]
        : [];
      if (
        req.method() === 'GET' &&
        ['/genfactory/api/session', '/api/init', '/api/openId/resources', '/api/group'].includes(path)
      )
        startupRequests.push(path);
      if (path === '/api/init') body = account;
      if (path === '/api/openId/resources') body = resources;
      if (path === '/genfactory/api/session')
        body = {
          ...account,
          groups: teams.map(({ members, ...group }) => ({ ...group, memberCount: 2 })),
          resources: { gnosis: resources, genfactory: [] },
        };
      if (path === '/api/group') {
        if (req.method() === 'POST') {
          const { name } = req.postDataJSON();
          const created = { ...team, id: 4, name };
          teams.push(created);
          body = created;
        } else body = teams;
      }
      if (/^\/api\/group\/\d+$/.test(path)) body = teams.find((item) => path.endsWith('/' + item.id));
      if (path === '/api/userSearch/Мария')
        body = [{ id: 14, login: 'maria', preferences: { name: 'Мария' } }];
      if (path === '/api/group/4/budget' && req.method() === 'POST') {
        transfers.push(req.postDataJSON());
        teams[1].budget = '62.50';
        personalBalance = '8775';
        return route.fulfill({ status: 204 });
      }
      if (path === '/api/group/4/member') {
        writes.push(req.postDataJSON());
        teams[1].members.push(other);
        body = other;
      }
      if (path.endsWith('/paymentTransaction') && path.startsWith('/api/group/')) {
        groupReads.push(path);
        const conditions = JSON.parse(new URL(req.url()).searchParams.get('conditions')!);
        expect(conditions.userId).toBeUndefined();
        expect(conditions.debet.value).toBe('GR-00');
        const transaction = {
          id: 80,
          groupId: 4,
          userId: 14,
          amount: '1250',
          coinId: 'RUB',
          debet: 'GR-00',
          credit: 'PR-00',
          type: 'GROUP_TOP_UP_PERSONAL',
          createdDate: '2026-12-03T08:00:00Z',
          activatedDate: '2026-12-03T08:00:00Z',
        };
        body = { items: [transaction, { ...transaction, id: 81, userId: 99 }], total: 2, pages: 1 };
      }
      if (path.includes('transaction')) body = { items: [], total: 0, pages: 0 };
      return route.fulfill({ json: body });
    });
    await page.goto('/account');
    const create = page.getByRole('button', { name: 'Создать команду' });
    async function checkLayout() {
      const headings = page.locator('.team-page-heading');
      const first = await headings.first().boundingBox();
      const last = await headings.last().boundingBox();
      expect(last!.x).toBe(first!.x);
      expect(last!.width).toBe(first!.width);
      const member = await page.locator('.team-member .user-avatar').first().boundingBox();
      const row = page.locator('.team-member').first();
      const inset = await row.evaluate((element) => parseFloat(getComputedStyle(element).paddingLeft));
      expect(member!.x).toBe(first!.x + inset);
      await page.locator('.team-page').screenshot({ path: test.info().outputPath('team-page.png') });
    }
    await expect(page.getByRole('link', { name: /^Студия/ })).toBeVisible();
    const summary = page.locator('.team-list-item .gf-model-summary');
    await expect(summary).toHaveText('50 GF · 2 участника');
    async function typography(name: string) {
      return page.getByRole('heading', { name, exact: true }).evaluate((element) => {
        const style = getComputedStyle(element);
        return [
          style.fontFamily,
          style.fontSize,
          style.fontWeight,
          style.lineHeight,
          style.letterSpacing,
          style.color,
        ];
      });
    }
    const primaryStyle = await typography('Баланс');
    const listStyle = await typography('Все операции');
    expect(await typography('Ваш аккаунт')).toEqual(primaryStyle);
    expect(await typography('Команды')).toEqual(listStyle);
    expect(startupRequests).toEqual(['/genfactory/api/session']);
    if (administrator) {
      for (const width of [390, 768, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        const button = (await create.boundingBox())!;
        const refresh = (await page.getByRole('button', { name: 'Обновить баланс' }).boundingBox())!;
        expect(button.width).toBe(button.height);
        expect(button.width).toBe(refresh.width);
        const plus = (await create.locator('svg').boundingBox())!;
        const arrow = (await page.locator('.team-list-item svg').first().boundingBox())!;
        expect(arrow.x + arrow.width / 2).toBeCloseTo(plus.x + plus.width / 2, 0);
      }
    }
    if (!administrator) {
      await expect(create).toHaveCount(0);
      await page.getByRole('link', { name: /^Студия/ }).click();
      await expect(page).toHaveURL(/\/group\/3$/);
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Моё участие' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Добавить участника' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Пополнить баланс команды' })).toHaveCount(0);
      await expect(page.locator('#balance-history')).toHaveCount(0);
      expect(groupReads).toEqual([]);
      await checkLayout();
      await page.getByRole('link', { name: 'К командам' }).click();
      await expect(page).toHaveURL(/\/account#teams$/);
      return;
    }
    await create.click();
    await page.getByLabel('Название команды').fill('Новая команда');
    await page.getByRole('button', { name: 'Создать', exact: true }).click();
    await page.getByRole('button', { name: 'Добавить участника' }).click();
    await page.getByRole('combobox', { name: 'Пользователь' }).fill('Мария');
    await page.getByRole('option', { name: /Мария/ }).click();
    const period = page.getByLabel('Период лимита');
    await expect(period).toHaveValue('total');
    await period.selectOption('week');
    await page.getByLabel('Лимит расходов, GF').fill('12,50');
    await page.getByRole('button', { name: 'Добавить', exact: true }).click();
    await expect(page).toHaveURL(/\/group\/4$/);
    await expect(page.getByRole('heading', { name: 'Новая команда' })).toBeVisible();
    await expect(page.getByText('maria', { exact: true })).toBeVisible();
    const first = page.locator('#balance-history .transaction-row').first();
    await expect(first).toContainText('+12,50 GF');
    await expect(first).toContainText('Инициатор: maria');
    await expect(page.locator('#balance-history .transaction-row').last()).toContainText(
      'Инициатор: Пользователь № 99',
    );
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await typography('Участники')).toEqual(await typography('Все операции'));
      expect(await typography('Баланс команды')).toEqual(primaryStyle);
      const members = await page.getByRole('heading', { name: 'Участники' }).boundingBox();
      const transactions = await page.getByRole('heading', { name: 'Все операции' }).boundingBox();
      expect(members!.x).toBe(transactions!.x);
    }
    await checkLayout();
    await page.getByRole('button', { name: 'Пополнить баланс команды' }).click();
    const dialog = page.getByRole('dialog');
    const amount = dialog.getByLabel('Сумма, GF');
    const transfer = dialog.getByRole('button', { name: 'Перевести' });
    await amount.fill('100,26');
    await expect(transfer).toBeDisabled();
    await expect(dialog.getByRole('alert')).toContainText('Недостаточно средств');
    await amount.fill('12,50');
    await transfer.click();
    await expect(dialog).toHaveCount(0);
    const balance = page.locator('.balance-card .balance-row');
    await expect(balance.locator('strong')).toHaveText('62.50');
    await expect(balance.locator('span')).toHaveText('GF');
    await expect(page.locator('.gf-account-meta')).toContainText('87,75 GF');
    expect(transfers).toEqual([
      { groupId: 4, amount: '12.50', source: 'PERSONAL', traceId: expect.any(String) },
    ]);
    await page.getByRole('button', { name: 'Изменить настройки: maria' }).click();
    await expect(page.getByLabel('Лимит расходов, GF')).toHaveValue('');
    await expect(period).toBeVisible();
    expect(writes).toEqual([{ userId: 14, role: 'MEMBER', limit: '12.50', limitPeriod: 'week' }]);
  });
}
