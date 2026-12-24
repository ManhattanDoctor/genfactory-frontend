import { expect, test, type Locator, type Page } from '@playwright/test';
import { mockApi } from './apiRoutes';
import { mockSession } from './session';

async function setup(page: Page, resources: { name: string; scopes: string[] }[]) {
  await mockSession(page, 'finance');
  await page.routeWebSocket('**/socket.io/**', () => {});
  const requests: string[] = [];
  await mockApi(page, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/genfactory/api/session')
      return route.fulfill({
        json: { user: { id: 7 }, balances: {}, groups: [], resources: { gnosis: resources, genfactory: [] } },
      });
    if (path.endsWith('/statistics')) return route.fulfill({ json: [] });
    if (path.startsWith('/api/coin/')) requests.push(path);
    return route.fulfill({ json: { items: [], pages: 0, total: 0 } });
  });
  return requests;
}

async function tabStyle(tab: Locator) {
  return tab.evaluate((el) => {
    const style = getComputedStyle(el);
    return [
      style.fontFamily,
      style.fontSize,
      style.fontWeight,
      style.lineHeight,
      style.letterSpacing,
      style.color,
      style.backgroundColor,
      style.padding,
      style.borderRadius,
      style.alignItems,
      style.gap,
    ];
  });
}

const rules = { name: 'billing-rule', scopes: ['list'] };
const rates = { name: 'coin-rate', scopes: ['list'] };
for (const width of [390, 768, 1440]) {
  test('Финансы — вкладки и переходы ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const requests = await setup(page, [
      rules,
      rates,
      { name: 'coin-balance', scopes: ['read', 'edit'] },
      { name: 'user', scopes: ['read', 'search'] },
      { name: 'payment-transaction', scopes: ['list'] },
    ]);
    await page.goto('/admin/finance');
    const tabs = page.getByRole('tablist', { name: 'Разделы финансов' });
    const selected = page.getByRole('tab', { selected: true });
    const panel = page.getByRole('tabpanel');
    await expect(tabs.getByRole('tab')).toHaveText(['Ценообразование', 'Курсы валют', 'Выдача кредитов']);
    await expect(selected).toHaveText('Ценообразование');
    await expect(panel.getByText('Нет правил ценообразования')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Новое правило' })).toHaveCount(0);
    expect(requests).toEqual(['/api/coin/billingRule']);
    const active = await tabStyle(selected);
    const inactive = await tabStyle(tabs.getByRole('tab').nth(1));
    if (width > 780) {
      await expect(page.getByRole('link', { name: 'Финансы' })).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('link', { name: /^(Выдача кредитов|Ценообразование)$/ })).toHaveCount(0);
    }
    await expect(tabs.locator('.studio-tab-label')).toHaveCount(3);
    await page.evaluate(() => document.fonts.ready);
    expect(
      await tabs
        .locator('.studio-tab-label')
        .evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth + 1)),
    ).toBe(true);
    await page.screenshot({ path: test.info().outputPath('finance.png'), animations: 'disabled' });
    await selected.press('ArrowRight');
    await expect(selected).toBeFocused();
    await expect(panel).toHaveAccessibleName('Курсы валют');
    await expect(panel.getByText('Курс доллара не задан')).toBeVisible();
    await expect(panel.getByRole('button', { name: /^(Изменить|Задать) курс$/ })).toHaveCount(0);
    expect(requests).toEqual(['/api/coin/billingRule', '/api/coin/rate']);
    await tabs.getByRole('tab', { name: 'Выдача кредитов' }).click();
    await expect(page.getByLabel('Получатель кредитов')).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/finance\?tab=credits$/);
    await page.reload();
    await expect(selected).toHaveText('Выдача кредитов');
    await page.goBack();
    await expect(selected).toHaveText('Курсы валют');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThan(2);
    await page.goto('/admin/statistics');
    await expect(page.getByRole('tablist', { name: 'Разделы аналитики' })).toBeVisible();
    expect(await tabStyle(selected)).toEqual(active);
    expect(await tabStyle(page.getByRole('tab', { name: 'Операции' }))).toEqual(inactive);
  });
}

test('Прямая ссылка на недоступную вкладку не запрашивает её данные', async ({ page }) => {
  const requests = await setup(page, [rates]);
  await page.goto('/admin/finance?tab=pricing');
  await expect(page.getByRole('tab')).toHaveText(['Курсы валют']);
  await expect(page.getByText('Курс доллара не задан')).toBeVisible();
  expect(requests).toEqual(['/api/coin/rate']);
});
