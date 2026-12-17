import { mockApi } from './apiRoutes';
import { mockSession } from './session';
import { catalogResponse } from './modelCatalog';
import { test, expect } from '@playwright/test';
const pagination = { items: [], total: 0, pages: 0, pageSize: 24, pageIndex: 0 };
for (const [tag, target] of [
  ['image', 'image'],
  ['video', 'video'],
  ['chat', 'agent'],
  ['prompt', 'prompt'],
  ['script', 'script'],
])
  test(`billing opens saved ${tag} workspace without sending`, async ({ page }) => {
    await mockSession(page, 'test');
    await page.routeWebSocket('**/socket.io/**', () => {});
    let sends = 0;
    await mockApi(page, (route) => {
      const path = new URL(route.request().url()).pathname;
      if (route.request().method() === 'POST') sends++;
      const body =
        path === '/api/init'
          ? { user: { id: 7 }, balances: { RUB: '1000' } }
          : path === '/api/conversation/50'
            ? {
                id: 50,
                userId: 7,
                name: 'Работа',
                status: 'LOADED',
                model: 'OPEN_AI_CONVERSATION',
                options: { model: 'gpt-4o-mini', tools: [] },
                tags: [tag],
              }
            : path === '/api/aimodels'
              ? []
              : pagination;
      return route.fulfill({ json: catalogResponse(route.request().url(), body) });
    });
    await page.goto('/open?conversation=50');
    await expect(page).toHaveURL(new RegExp(`/${target}\\?conversation=50$`));
    expect(sends).toBe(0);
  });
test('resolver stays on the error page when access is denied', async ({ page }) => {
  await mockSession(page, 'test');
  await page.routeWebSocket('**/socket.io/**', () => {});
  await mockApi(page, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/conversation/50')
      return route.fulfill({ status: 403, json: { message: 'Access denied' } });
    return route.fulfill({ json: path === '/api/init' ? { user: { id: 7 }, balances: {} } : pagination });
  });
  await page.goto('/open?conversation=50');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/\/open\?conversation=50$/);
});
