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
    await expect(page.getByRole('button', { name: 'Пополнить баланс', exact: true })).toBeVisible();
    for (const section of ['.balance-card', '.customer-info']) {
      if (section === '.customer-info') await page.goto('/pricing');
      const area = page.locator(section);
      const note = area.locator('p').filter({ hasText: 'Курс: 1 GF = 1 руб.' });
      await expect(note).toBeVisible();
      await expect(note.locator('br')).toHaveCount(0);
      await expect(note).not.toContainText('Ваш баланс.');
      await expect(note).toContainText('GF — валюта сервиса, используемая для генераций.');
      await expect(area).not.toContainText('1 GF = 1 ₽');
      expect(await note.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth && el.getBoundingClientRect().left >= 0)).toBe(true);
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => document.fonts.ready);
      const target = section === '.customer-info' ? note.locator('..') : area;
      await target.scrollIntoViewIfNeeded();
      await expect.poll(() => note.evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return [...range.getClientRects()].every(r => r.left >= 0 && r.right <= innerWidth && r.width <= el.clientWidth + 1);
      })).toBe(true);
      await target.screenshot({animations: 'disabled', path: 'proof/' + section.slice(1) + page.viewportSize()!.width + '.png'});
    }
  });
}
