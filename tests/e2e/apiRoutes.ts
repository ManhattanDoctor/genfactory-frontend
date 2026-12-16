import type { Page, Route } from '@playwright/test';

export async function mockApi(page: Page, handler: (route: Route) => unknown): Promise<void> {
  await page.route((url) => /^\/(?:genfactory\/)?api\//.test(url.pathname), handler);
  await page.route('/config.json', (route) => route.fulfill({ json: { apiUrl: '/genfactory/api' } }));
  await page.route('/genfactory/api/config', (route) => route.fulfill({ json: { gnosisApiUrl: '/api' } }));
}
