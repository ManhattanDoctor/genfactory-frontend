import { test, expect } from '@playwright/test';

test('health reports simultaneous failures and separates local media from the public stand', async ({
  page,
}) => {
  await page.route('**/config.json', (route) => route.fulfill({ json: { apiUrl: 'http://127.0.0.1:5173' } }));
  await page.route('**/showcase/modes/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<html/>' }),
  );
  await page.route('**/template?**', (route) => route.fulfill({ json: { total: 0, items: [] } }));
  await page.route('**/health/ready', (route) =>
    route.fulfill({
      status: 503,
      json: {
        status: 'unavailable',
        checks: [{ operation: 'postgres', elapsedMs: 30, error: 'ETIMEDOUT' }],
      },
    }),
  );
  await page.route('**/health/stand', (route) =>
    route.fulfill({
      json: {
        site: 'https://site.example',
        checkedAt: Date.now(),
        checks: [
          {
            operation: 'gnosis.ready',
            elapsedMs: 80,
            error: 'DEGRADED',
            dependencies: [
              { operation: 'billing.video', elapsedMs: 5, error: 'NO_SAMPLE_ESTIMATE' },
              { operation: 'keycloak.client', elapsedMs: 12, error: 'invalid_client', status: 401 },
            ],
          },
          { operation: 'templates.image', elapsedMs: 5, error: 'EMPTY_CATALOG' },
          { operation: 'templates.image.preview', elapsedMs: 0, skippedBy: 'templates.image' },
          { operation: 'gnosis.websocket', elapsedMs: 45 },
        ],
      },
    }),
  );
  await page.goto('/health');
  const issues = page.getByRole('alert');
  for (const code of [
    'ETIMEDOUT',
    'MEDIA_UNAVAILABLE',
    'EMPTY_CATALOG',
    'NO_SAMPLE_ESTIMATE',
    'invalid_client',
  ]) {
    await expect(issues).toContainText(code);
  }
  await expect(page.locator('[data-state=skip]')).toContainText('Шаблоны изображений');
  await expect(page.locator('[data-state=ok]')).toContainText('WebSocket');
  await page.route('**/health/ready', (route) =>
    route.fulfill({ json: { status: 'ok', checks: [{ operation: 'postgres', elapsedMs: -1 }] } }),
  );
  await page.getByRole('button', { name: 'Обновить' }).click();
  await expect(issues).toContainText('INVALID_RESPONSE');
  for (const width of [1180, 390, 320]) {
    await page.setViewportSize({ width, height: 820 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
