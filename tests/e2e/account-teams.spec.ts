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
    let invitations: { id: number; email: string; role: string }[] = [];
    const transfers: Array<{ traceId: string }> = [];
    const groupReads: string[] = [];
    await mockApi(page, (route) => {
      const req = route.request(),
        path = decodeURIComponent(new URL(req.url()).pathname);
      let body: unknown = { items: [], total: 0, pages: 0 };
      if (path.endsWith('/invitation')) {
        expect(administrator).toBe(true);
        if (req.method() === 'POST') {
          invitations = [{ ...req.postDataJSON(), id: 8 }];
          return route.fulfill({ status: 204 });
        }
        body = invitations;
      }
      if (path === '/api/group/4/invitation/8' && req.method() === 'PUT') {
        expect(req.postDataJSON()).toEqual({ role: 'ADMIN' });
        Object.assign(invitations[0], req.postDataJSON());
        return route.fulfill({ status: 204 });
      }
      if (path === '/api/group/4/invitation/8' && req.method() === 'DELETE') {
        invitations = [];
        return route.fulfill({ status: 204 });
      }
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
        if (req.postDataJSON().source === 'GROUP') {
          teams[1].budget = '52.50';
          personalBalance = '9775';
          return route.fulfill({ status: 204 });
        }
        teams[1].budget = '62.50';
        personalBalance = '8775';
        if (transfers.length === 1) return route.abort('failed');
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
        const video = {
          ...transaction,
          id: 82,
          type: 'GROUP_TASK_PURCHASE',
          debet: 'CO-00',
          credit: 'GR-00',
          details: { model: 'OPEN_AI_CONVERSATION', consumption: { tools: [{ type: 'VIDEO' }] } },
        };
        body = { items: [transaction, video, { ...transaction, id: 81, userId: 99 }], total: 3, pages: 1 };
      }
      if (path.includes('transaction')) body = { items: [], total: 0, pages: 0 };
      return route.fulfill({ json: body });
    });
    await page.goto('/account');
    const create = page.getByRole('button', { name: 'Создать команду' });
    async function checkBalanceHeading() {
      const header = page.locator('.balance-card .balance-head');
      const offset = await header.evaluate((element) => {
        const heading = element.querySelector('h2')!.getBoundingClientRect();
        const button = element
          .querySelector('button[aria-label^="Обновить баланс"]')!
          .getBoundingClientRect();
        return Math.abs(heading.y + heading.height / 2 - button.y - button.height / 2);
      });
      expect(offset).toBeLessThan(1);
    }
    async function checkLayout() {
      await checkBalanceHeading();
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
    await checkBalanceHeading();
    const primaryStyle = await typography('Баланс');
    const firstTab = page.getByRole('tablist', { name: 'Разделы аккаунта' }).getByRole('tab').first();
    await expect(firstTab).toHaveAccessibleName('Операции');
    await expect(firstTab).toHaveAttribute('aria-selected', 'true');
    const listStyle = await typography('Операции');
    await page.reload();
    await expect(page.getByRole('tab', { name: 'Операции' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Команды' }).click();
    await expect(
      page.getByRole('tabpanel', { name: 'Команды' }).getByRole('link', { name: /^Студия/ }),
    ).toBeVisible();
    const summary = page.locator('.team-list-item .gf-model-summary');
    await expect(summary).toHaveText('50,00 GF · 2 участника');
    expect(await typography('Ваш аккаунт')).toEqual(primaryStyle);
    expect(await typography('Команды')).toEqual(listStyle);
    expect(startupRequests).toEqual(['/genfactory/api/session', '/genfactory/api/session']);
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
      await page
        .getByRole('tabpanel', { name: 'Команды' })
        .getByRole('link', { name: /^Студия/ })
        .click();
      await expect(page).toHaveURL(/\/group\/3$/);
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Приглашения' })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Моё участие' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Добавить участника' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Пополнить баланс команды' })).toHaveCount(0);
      await expect(page.locator('#balance-history')).toHaveCount(0);
      const refreshed = page.waitForRequest((req) => new URL(req.url()).pathname === '/api/group/3');
      await page.getByRole('button', { name: 'Обновить баланс команды' }).click();
      await refreshed;
      expect(groupReads).toEqual([]);
      await checkLayout();
      await page.getByRole('link', { name: 'К командам' }).click();
      await expect(page).toHaveURL(/\/account#teams$/);
      return;
    }
    await create.click();
    await page.getByLabel('Название команды').fill('Новая команда');
    await page.getByRole('button', { name: 'Создать', exact: true }).click();
    const teamTabs = page.getByRole('tablist', { name: 'Разделы команды' }).getByRole('tab');
    await expect(teamTabs).toHaveText([
      'Операции',
      'Аналитика',
      'Участники',
      'Приглашения',
      'Журнал действий',
    ]);
    await expect(teamTabs.first()).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: 'Участники' }).click();
    await page.getByRole('button', { name: 'Добавить участника' }).click();
    await page.getByRole('combobox', { name: 'Пользователь' }).fill('Мария');
    await page.getByRole('option', { name: /Мария/ }).click();
    const period = page.getByLabel('Период лимита');
    await expect(period).toHaveValue('total');
    await period.selectOption('week');
    await page.getByLabel('Лимит расходов, GF').fill('12,50');
    await page.getByRole('button', { name: 'Добавить', exact: true }).click();
    await expect(page).toHaveURL(/\/group\/4#members$/);
    await expect(page.getByRole('heading', { name: 'Новая команда' })).toBeVisible();
    await expect(page.getByText('maria', { exact: true })).toBeVisible();
    expect(groupReads).toContain('/api/group/4/paymentTransaction');
    await page.getByRole('tab', { name: 'Приглашения' }).click();
    await page.getByRole('button', { name: 'Пригласить по email' }).click();
    await page.getByLabel('Email', { exact: true }).fill('invitee@example.test');
    await page.getByRole('button', { name: 'Пригласить', exact: true }).click();
    await expect(page.getByText('invitee@example.test', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Изменить приглашение: invitee@example.test' }).click();
    await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeDisabled();
    await page.getByRole('dialog').getByLabel('Роль').selectOption('ADMIN');
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await expect(page.getByRole('tabpanel', { name: 'Приглашения' })).toContainText('Администратор');
    await page.getByRole('button', { name: 'Отозвать приглашение: invitee@example.test' }).click();
    await page.getByRole('button', { name: 'Отозвать', exact: true }).click();
    await expect(page.getByText('Нет ожидающих приглашений', { exact: true })).toBeVisible();
    await page.getByRole('tab', { name: 'Операции' }).click();
    const first = page.locator('#balance-history .transaction-row').first();
    await expect(first).toContainText('+12,50 GF');
    await expect(first).toContainText('Инициатор: maria');
    await expect(first.getByRole('img', { name: 'Перевод на баланс группы' })).toBeVisible();
    const video = page.locator('#balance-history .transaction-row').nth(1);
    await expect(video.getByRole('img', { name: /^Видео/ })).toBeVisible();
    await expect(video.locator('button.transaction-preview, img, video')).toHaveCount(0);
    await expect(first.getByRole('button', { name: 'Детали' })).toHaveCount(0);
    await expect(page.locator('#balance-history .transaction-row').last()).toContainText(
      'Инициатор: Пользователь № 99',
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.getByRole('tab', { name: 'Операции' }).click();
      const operationsStyle = await typography('Операции');
      const transactions = await page.getByRole('heading', { name: 'Операции' }).boundingBox();
      await page.getByRole('tab', { name: 'Участники' }).click();
      expect(await typography('Участники')).toEqual(operationsStyle);
      expect(await typography('Баланс')).toEqual(primaryStyle);
      const members = await page.getByRole('heading', { name: 'Участники' }).boundingBox();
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
    await expect(dialog.getByRole('alert')).toContainText('Проверьте баланс команды');
    await dialog.getByRole('button', { name: 'Отмена' }).click();
    await page.getByRole('button', { name: 'Пополнить баланс команды' }).click();
    await amount.fill('12.5');
    await transfer.click();
    await expect(dialog).toHaveCount(0);
    const balance = page.locator('.balance-card .balance-row');
    await expect(balance.locator('strong')).toHaveText('62,50');
    await expect(balance.locator('span')).toHaveText('GF');
    await expect(page.locator('.gf-account-meta')).toContainText('87,75 GF');
    expect(transfers).toEqual([
      { groupId: 4, amount: '12.50', source: 'PERSONAL', traceId: expect.any(String) },
      { groupId: 4, amount: '12.5', source: 'PERSONAL', traceId: transfers[0].traceId },
    ]);
    await page.getByRole('button', { name: 'Вывести с баланса команды' }).click();
    await expect(dialog).toContainText('Доступно 62,50 GF');
    await amount.fill('62,51');
    await expect(transfer).toBeDisabled();
    await amount.fill('10');
    await transfer.click();
    await expect(dialog).toHaveCount(0);
    await expect(balance.locator('strong')).toHaveText('52,50');
    await expect(page.locator('.gf-account-meta')).toContainText('97,75 GF');
    expect(transfers.at(-1)).toMatchObject({
      groupId: 4,
      amount: '10',
      source: 'GROUP',
      traceId: expect.any(String),
    });
    await page.getByRole('button', { name: 'Изменить настройки: maria' }).click();
    await expect(page.getByLabel('Лимит расходов, GF')).toHaveValue('');
    await expect(period).toBeVisible();
    expect(writes).toEqual([{ userId: 14, role: 'MEMBER', limit: { value: '12.50', period: 'week' } }]);
  });
}

for (const canCreate of [false, true]) {
  test('account with no teams, create permission=' + canCreate, async ({ page }) => {
    await mockSession(page, 'team-user');
    await page.routeWebSocket('**/socket.io/**', () => {});
    await mockApi(page, (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/genfactory/api/session')
        return route.fulfill({
          json: {
            user: { id: 7 },
            balances: { RUB: '0' },
            groups: [],
            resources: { gnosis: canCreate ? [{ name: 'group', scopes: ['add'] }] : [], genfactory: [] },
          },
        });
      return route.fulfill({ json: { items: [], total: 0, pages: 0 } });
    });
    await page.goto('/account');
    await expect(page.getByRole('button', { name: 'Обновить баланс' })).toBeVisible();
    const tabs = page.getByRole('tablist', { name: 'Разделы аккаунта' });
    await expect(tabs.getByRole('tab', { name: 'Аналитика' })).toBeVisible();
    await expect(tabs.getByRole('tab', { name: 'Команды' })).toHaveCount(canCreate ? 1 : 0);
    await expect(page.getByRole('heading', { name: 'Операции', exact: true })).toBeVisible();
    if (canCreate) {
      await page.getByRole('tab', { name: 'Команды' }).click();
      await expect(
        page.getByRole('heading', { name: 'Вы пока не состоите в командах', exact: true }),
      ).toBeVisible();
    }
    await expect(page.getByRole('button', { name: 'Создать команду' })).toHaveCount(canCreate ? 1 : 0);
  });
}

for (const role of ['owner', 'group admin', 'instance admin'] as const) {
  test('team deletion as ' + role, async ({ page }) => {
    await mockSession(page, 'team-user');
    await page.routeWebSocket('**/socket.io/**', () => {});
    const team = {
      id: 3,
      name: 'Студия',
      coinId: 'RUB',
      budget: '0',
      ownerId: role === 'owner' ? 7 : 12,
      member: { userId: 7, role: 'ADMIN' },
    };
    let attempts = 0;
    await mockApi(page, (route) => {
      const path = new URL(route.request().url()).pathname;
      const groups = attempts < 2 ? [team] : [];
      if (path === '/genfactory/api/session')
        return route.fulfill({
          json: {
            user: { id: 7 },
            balances: { RUB: '0' },
            groups,
            resources: {
              gnosis: role === 'instance admin' ? [{ name: 'group', scopes: ['remove'] }] : [],
              genfactory: [],
            },
          },
        });
      if (path === '/api/group/3') {
        if (route.request().method() === 'DELETE') {
          attempts++;
          return attempts === 1
            ? route.fulfill({ status: 409, json: { code: 'GROUP_FINANCIAL_HISTORY' } })
            : route.fulfill({ status: 204 });
        }
        return route.fulfill({ json: team });
      }
      if (path === '/api/group') return route.fulfill({ json: groups });
      return route.fulfill({ json: { items: [], total: 0, pages: 0 } });
    });
    await page.goto('/group/3');
    await expect(page.getByRole('heading', { name: team.name })).toBeVisible();
    const button = page.getByRole('button', { name: 'Удалить команду' });
    for (const name of ['Вывести с баланса команды', 'Пополнить баланс команды']) {
      await expect(page.getByRole('button', { name })).toHaveCount(role === 'owner' ? 1 : 0);
    }
    if (role === 'group admin') {
      await expect(button).toHaveCount(0);
      return;
    }
    await button.click();
    const dialog = page.getByRole('dialog', { name: 'Удалить команду?' });
    await expect(dialog).toContainText(team.name);
    await dialog.getByRole('button', { name: 'Отмена' }).click();
    expect(attempts).toBe(0);
    await button.click();
    await dialog.getByRole('button', { name: 'Удалить', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('финансовые операции или история запусков');
    await dialog.getByRole('button', { name: 'Удалить', exact: true }).click();
    await expect(page).toHaveURL(/\/account#teams$/);
    await expect(page.locator('a[href="/group/3"]')).toHaveCount(0);
    expect(attempts).toBe(2);
  });
}
