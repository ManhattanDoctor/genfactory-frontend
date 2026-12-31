import { expect, test } from '@playwright/test';
import { expectFooterSpacing } from './footerSpacing';
import { readFile } from 'node:fs/promises';
import { mockApi } from './apiRoutes';
import { mockSession } from './session';

for (const allowed of [false, true]) {
  test('management statistics access and filters: ' + allowed, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-10T12:00:00Z'));
    await mockSession(page, 'admin-statistics-test');
    await page.routeWebSocket('**/socket.io/**', () => {});
    const reports: URLSearchParams[] = [];
    const estimateRequests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.endsWith('/statistics/video-estimates'))
        estimateRequests.push(request.url());
    });
    await mockApi(page, (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/genfactory/api/session')
        return route.fulfill({
          json: {
            user: { id: 8 },
            balances: {},
            groups: [],
            resources: {
              gnosis: allowed
                ? [
                    { name: 'payment-transaction', scopes: ['list'] },
                    { name: 'user', scopes: ['search'] },
                  ]
                : [],
              genfactory: [],
            },
          },
        });
      if (url.pathname.startsWith('/api/management/paymentTransaction/statistics/groups/')) {
        const term = decodeURIComponent(url.pathname.split('/').pop()!);
        return route.fulfill({
          json:
            term === 'студ'
              ? [{ id: 12, name: 'Студия' }]
              : term === '19'
                ? [{ id: 19, name: 'Дизайн' }]
                : [],
        });
      }
      if (url.pathname === '/api/management/paymentTransaction/statistics') {
        reports.push(url.searchParams);
        return route.fulfill({
          json: url.searchParams.has('groupId')
            ? [
                {
                  coinId: 'RUB',
                  amount: '1234.5',
                  transactionCount: 1,
                  models: [{ amount: '1234.5' }],
                  intervals: [],
                },
              ]
            : [
                {
                  coinId: 'RUB',
                  amount: '0',
                  transactionCount: 0,
                  models: [],
                  intervals: [],
                  dashboard: url.searchParams.has('userId')
                    ? undefined
                    : {
                        registrations: 11,
                        activeUsers: 4,
                        starts: 8,
                        errors: 2,
                        models: [
                          {
                            model: 'vendor/very-long-name-of-a-model-in-the-catalog',
                            starts: 8,
                            errors: 2,
                            amount: '0',
                          },
                        ],
                      },
                },
              ],
        });
      }
      if (url.pathname === '/api/userSearch/Anna')
        return route.fulfill({ json: [{ id: 14, login: 'Anna' }] });
      return route.fulfill({ json: { items: [], pages: 0, total: 0 } });
    });
    await page.goto('/admin/statistics');
    if (!allowed) {
      await expect(page.getByText('Нет доступа к аналитике.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Аналитика' })).toHaveCount(0);
      expect(reports).toHaveLength(0);
      return;
    }
    await expect(page.getByText('За этот период списаний нет', { exact: true })).toBeVisible();
    const overview = page.getByRole('region', { name: 'Сводка за период' });
    await expect(overview.locator('dd')).toHaveText(['11', '4', '8', '2']);
    await expect(overview.getByText('Регистрации', { exact: true })).toBeVisible();
    await expect(overview.getByText('Маржа')).toHaveCount(0);
    expect(estimateRequests).toHaveLength(0);
    const csv = page.getByRole('button', { name: 'Экспорт в CSV' });
    await expect(csv).toHaveCount(0);
    expect(reports[0].has('userId') || reports[0].has('groupId')).toBe(false);
    const period = page.getByLabel('Период аналитики');
    await period.selectOption('last7');
    await expect.poll(() => reports.at(-1)?.get('from')).toBe('2026-12-03T21:00:00.000Z');
    await period.selectOption('last30');
    await expect.poll(() => reports.at(-1)?.get('from')).toBe('2026-11-10T21:00:00.000Z');
    expect(reports.at(-1)?.get('to')).toBe('2026-12-10T21:00:00.000Z');
    await period.selectOption('custom');
    const dates = page.getByRole('group', { name: 'Даты отчёта' });
    await dates.getByLabel('Дата начала', { exact: true }).fill('2026-11-25');
    await dates.getByLabel('Дата окончания', { exact: true }).fill('2026-12-05');
    await expect.poll(() => reports.at(-1)?.get('to')).toBe('2026-12-05T21:00:00.000Z');
    expect(reports.at(-1)?.get('from')).toBe('2026-11-24T21:00:00.000Z');
    const count = reports.length;
    await dates.getByLabel('Дата окончания', { exact: true }).fill('2026-11-24');
    await expect(page.getByText('Дата окончания должна быть не раньше даты начала.')).toBeVisible();
    expect(reports).toHaveLength(count);
    await dates.getByLabel('Дата окончания', { exact: true }).fill('2026-12-05');
    const mode = page.getByLabel('Вид отчёта');
    await mode.selectOption('user');
    const bounds = async () =>
      Promise.all(
        [
          mode,
          page.locator('.statistics-filters input'),
          page.getByRole('group', { name: 'Выбор даты' }),
        ].map((control) => control.boundingBox()),
      );
    const [scope, search, date] = await bounds();
    expect(search!.x + search!.width).toBeLessThanOrEqual(scope!.x);
    expect(scope!.y).toBeCloseTo(search!.y, 0);
    expect(date!.y).toBeCloseTo(search!.y, 0);
    expect(search!.height).toBeCloseTo(date!.height, 0);
    await page.getByRole('combobox', { name: 'Пользователь' }).fill('Anna');
    await page.getByRole('option', { name: /Anna/ }).click();
    await expect.poll(() => reports.at(-1)?.get('userId')).toBe('14');
    await expect(overview).toHaveCount(0);
    await mode.selectOption('group');
    const group = page.getByRole('combobox', { name: 'Команда', exact: true });
    await group.fill('студ');
    await expect(page.getByRole('option', { name: /Студия/ })).toBeVisible();
    await expect(page.getByRole('option', { name: /Дизайн/ })).toHaveCount(0);
    await group.press('Enter');
    await expect.poll(() => reports.at(-1)?.get('groupId')).toBe('12');
    expect(reports.at(-1)?.has('userId')).toBe(false);
    expect(reports.at(-1)?.get('from')).toBe('2026-11-24T21:00:00.000Z');
    expect(reports.at(-1)?.get('to')).toBe('2026-12-05T21:00:00.000Z');
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const first = await dates.getByLabel('Дата начала').boundingBox();
      const last = await dates.getByLabel('Дата окончания').boundingBox();
      expect(first!.y).toBe(last!.y);
      expect(first!.x + first!.width).toBeLessThan(last!.x);
      expect(last!.x + last!.width).toBeLessThanOrEqual(width);
    }
    const [mobileScope, mobileSearch, mobileDate] = await bounds();
    expect(mobileScope!.y).toBeGreaterThanOrEqual(mobileSearch!.y + mobileSearch!.height);
    expect(mobileDate!.y).toBeGreaterThanOrEqual(mobileScope!.y + mobileScope!.height);
    expect(mobileScope!.width).toBeCloseTo(mobileSearch!.width, 0);
    await group.fill('19');
    await page.getByRole('option', { name: /Дизайн/ }).click();
    await expect.poll(() => reports.at(-1)?.get('groupId')).toBe('19');
    await expect(page.getByText('Стоимость видео до и после запуска')).toHaveCount(0);
    expect(estimateRequests).toHaveLength(0);
    const footer = page.locator('.statistics-footer');
    await expect(footer).toHaveCSS('border-top-style', 'solid');
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(page.locator('.admin-statistics')).toHaveCSS('padding-bottom', '8px');
      await expect(csv).toBeEnabled();
      await csv.scrollIntoViewIfNeeded();
      await expectFooterSpacing(footer);
      await csv.focus();
      await expect(csv).toBeFocused();
      await expect(csv).toBeInViewport({ ratio: 1 });
      await expect(footer).toHaveCSS('margin-top', '0px');
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const footerBox = await footer.boundingBox();
    const buttonBox = await csv.boundingBox();
    expect(buttonBox!.x + buttonBox!.width).toBeCloseTo(footerBox!.x + footerBox!.width, 0);
    const [download] = await Promise.all([page.waitForEvent('download'), csv.click()]);
    expect(download.suggestedFilename()).toBe('genfactory-group-19-2026-11-25_2026-12-05.csv');
    const contents = await readFile((await download.path())!, 'utf8');
    expect(contents).toContain('"По моделям";"";"Без разбивки";"12,345";"RUB";""');
    const emptyResult = page.waitForResponse((response) =>
      decodeURIComponent(new URL(response.url()).pathname).endsWith('/groups/несуществующая'),
    );
    await group.fill('несуществующая');
    await emptyResult;
    await expect(group).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByText('Совпадений нет.')).toHaveCount(0);
    const position = await mode.boundingBox();
    await group.fill('студ');
    await expect(page.getByRole('option', { name: /Студия/ })).toBeVisible();
    expect((await mode.boundingBox())?.y).toBe(position?.y);
    await expect(mode).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
}

for (const width of [390, 1440]) {
  test('notification links open the exact event and order at width ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockSession(page, 'admin-note');
    await page.routeWebSocket('**/socket.io/**', () => {});
    let allowed = true;
    let reads = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await mockApi(page, async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/genfactory/api/session')
        return route.fulfill({
          json: {
            user: { id: 8 },
            balances: {},
            groups: [],
            resources: {
              gnosis: allowed ? [{ name: 'payment-transaction', scopes: ['list'] }] : [],
              genfactory: [{ name: 'template', scopes: ['edit'] }],
            },
          },
        });
      const url = new URL(route.request().url());
      if (path === '/genfactory/api/admin/notification/list') {
        const empty = url.searchParams.get('status') === 'FAILED';
        return route.fulfill({
          json: {
            items: empty
              ? []
              : [
                  {
                    id: 42,
                    level: 4,
                    status: 'SENT',
                    attempts: 2,
                    message: 'Отклонения видео',
                    createdDate: '2026-12-19T13:12:00Z',
                  },
                ],
            total: empty ? 0 : 21,
            pages: empty ? 0 : 2,
          },
        });
      }
      if (path === '/genfactory/api/admin/notification/get') {
        await gate;
        reads++;
        return route.fulfill({
          json: {
            createdDate: '2026-12-19T13:12:00Z',
            level: 4,
            status: 'SENT',
            attempts: 2,
            sentDate: '2026-12-19T13:12:01Z',
            ...(url.searchParams.get('id') === '42'
              ? {
                  message: '🔴 Отклонения видео\nГотово — 5, ошибок — 1',
                  outcomes: [
                    {
                      source: '305',
                      version: 7,
                      duration: 1,
                      aspect: 2,
                      succeeded: 5,
                      failed: 0,
                      incomplete: 1,
                    },
                    {
                      source: '322',
                      version: 3,
                      duration: 0,
                      aspect: 0,
                      succeeded: 0,
                      failed: 1,
                      incomplete: 0,
                    },
                  ],
                }
              : {
                  message: '🔴 Задержка зачисления',
                  orderId: 'fa0c2731-62a8-4ee3-bf98-a9dd66c45f91',
                  creditedDate: '2026-12-19T13:16:00Z',
                }),
          },
        });
      }
      return route.fulfill({ json: { items: [], pages: 0, total: 0 } });
    });
    const check = async () =>
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.goto('/admin/statistics?tab=notifications');
    const history = page.locator('.admin-notifications');
    await expect(history.getByText('Отклонения видео')).toBeVisible();
    await check();
    const layout = await history.evaluate((card) => {
      const bounds = (selector: string) => card.querySelector(selector)!.getBoundingClientRect();
      const center = (selector: string) => bounds(selector).x + bounds(selector).width / 2;
      return {
        arrowOffset: center('.transaction-main > svg') - center('.account-list-header button'),
        thumbnail: bounds('.transaction-preview').width,
        gap: bounds('h3').left - bounds('.transaction-preview').right,
        height: bounds('form .button').height - bounds('form input').height,
      };
    });
    expect(layout).toEqual({ arrowOffset: 0, thumbnail: 48, gap: 12, height: 0 });
    await history.getByRole('combobox', { name: 'Доставка в Telegram' }).selectOption('FAILED');
    await expect(history.getByText('Ничего не найдено')).toBeVisible();
    await history.getByRole('button', { name: 'Сбросить' }).click();
    await expect(history.getByText('Отклонения видео')).toBeVisible();
    await history.getByRole('combobox', { name: 'Важность' }).selectOption('4');
    await expect(page).toHaveURL(/tab=notifications&level=4$/);
    await history.getByPlaceholder('Текст или номер').fill('видео');
    await history.getByRole('button', { name: 'Найти' }).click();
    await expect(page).toHaveURL((url) => url.searchParams.get('search') === 'видео');
    await history.getByRole('button', { name: 'Следующая страница' }).click();
    await expect(history.getByText('2 / 2')).toBeVisible();
    await history.getByRole('link', { name: /Уведомление №42/ }).click();
    const loader = page.getByRole('status', { name: 'Загружаем уведомление' });
    try {
      await expect(loader).toBeVisible();
      await expect(loader).toHaveCSS('width', '32px');
      const offset = await loader.evaluate((element) => {
        const body = element.closest('.operation-body')!.getBoundingClientRect();
        const icon = element.getBoundingClientRect();
        return (
          Math.max(
            Math.abs(icon.left + icon.right - body.left - body.right),
            Math.abs(icon.top + icon.bottom - body.top - body.bottom),
          ) / 2
        );
      });
      expect(offset).toBeLessThan(1);
      await page.getByRole('dialog').screenshot({ path: test.info().outputPath('loading.png') });
    } finally {
      release();
    }
    await expect(page.getByText('Попыток отправки')).toBeVisible();
    await expect(page.locator('.modal-footer').getByRole('link', { name: 'Шаблон №305' })).toHaveAttribute(
      'href',
      '/admin/templates/305',
    );
    await expect(page.getByText('№305 · версия 7')).toBeVisible();
    await expect(page.getByText('Ошибки генерации')).toBeVisible();
    await expect(page.getByText('Файлы без полных измерений')).toBeVisible();
    await expect(page.getByText('0 из 0')).toHaveCount(0);
    await check();
    const dialog = page.getByRole('dialog', { name: 'Уведомление №42' });
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/notification=42/);
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page).not.toHaveURL(/notification=/);
    await expect(history.getByPlaceholder('Текст или номер')).toHaveValue('видео');
    await expect(history.getByRole('combobox', { name: 'Важность' })).toHaveValue('4');
    await expect(history.getByText('2 / 2')).toBeVisible();
    await page.goto('/admin/statistics?tab=notifications&notification=43');
    await expect(page.getByRole('dialog', { name: 'Уведомление №43' })).toBeVisible();
    await expect(page.getByText(/Заказ fa0c2731/)).toBeVisible();
    await expect(page.getByText(/16:16:00 МСК/)).toBeVisible();
    await check();
    await page.goto('/admin/statistics?notification=43');
    await expect(page.getByRole('dialog', { name: 'Уведомление №43' })).toBeVisible();
    await expect(page.getByText(/Заказ fa0c2731/)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/statistics\?tab=notifications$/);
    await expect(history.getByText('Отклонения видео')).toBeVisible();
    allowed = false;
    await page.goto('/admin/statistics?tab=notifications&notification=44');
    await expect(page.getByText('Нет доступа к аналитике.')).toBeVisible();
    expect(reads).toBe(3);
  });
}

test('management dashboard shows model margins and unknown costs on desktop and mobile', async ({ page }) => {
  await mockSession(page, 'admin-dashboard');
  await page.routeWebSocket('**/socket.io/**', () => {});
  await mockApi(page, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/genfactory/api/session')
      return route.fulfill({
        json: {
          user: { id: 8 },
          balances: {},
          groups: [],
          resources: {
            gnosis: [
              { name: 'payment-transaction', scopes: ['list'] },
              { name: 'billing-rule', scopes: ['read'] },
            ],
            genfactory: [],
          },
        },
      });
    if (path.endsWith('/paymentTransaction/statistics'))
      return route.fulfill({
        json: [
          {
            coinId: 'RUB',
            amount: '1500',
            transactionCount: 2,
            models: [],
            intervals: [
              { date: '2026-12-01T00:00:00Z', amount: '500', transactionCount: 1 },
              { date: '2026-12-02T00:00:00Z', amount: '1000', transactionCount: 1 },
            ],
            providerCost: '1200.5012',
            dashboard: {
              registrations: 3,
              activeUsers: 1,
              starts: 3,
              errors: 1,
              models: [
                {
                  model: 'vendor/long-model-name-without-spaces-2026',
                  starts: 2,
                  errors: 0,
                  amount: '1500',
                  providerCost: '1200.5012',
                  marginPercent: '20.00',
                },
                {
                  model: 'other',
                  starts: 1,
                  errors: 1,
                  amount: '0',
                  providerCost: null,
                  marginPercent: null,
                },
              ],
            },
          },
        ],
      });
    return route.fulfill({ json: { items: [], pages: 0, total: 0 } });
  });
  await page.goto('/admin/statistics');
  await expect(page.getByText('12,01 ₽', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'По моделям' })).toHaveCount(0);
  await expect(page.locator('.statistics-panel')).not.toContainText('GF');
  await expect(page.locator('.statistics-facts').getByText('15,00 ₽').first()).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Потрачено, ₽' })).toBeVisible();
  const table = page.getByRole('table', { name: 'По моделям' });
  await expect(table.getByRole('row').nth(1).locator('td')).toHaveText(['2', '0', '15,00', '12,01', '20%']);
  await expect(table.getByRole('row').nth(2)).toContainText('Нет полных данных');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const summary = page.getByRole('region', { name: 'Сводка за период' });
    for (const side of ['top', 'bottom']) {
      await expect(summary).toHaveCSS(`border-${side}-width`, '1px');
      await expect(summary).toHaveCSS(`padding-${side}`, '16px');
    }
    const chart = await page.locator('article .statistics-axis').boundingBox();
    const box = await summary.boundingBox();
    const totals = await page.locator('article .statistics-chart > dl[aria-live]').boundingBox();
    expect(box!.y - chart!.y - chart!.height).toBeGreaterThanOrEqual(16);
    expect(totals!.y - box!.y - box!.height).toBeGreaterThanOrEqual(16);
    expect((await table.boundingBox())!.y - totals!.y - totals!.height).toBeGreaterThanOrEqual(16);
    const region = page.getByRole('region', { name: 'Показатели моделей' });
    await region.focus();
    await expect(region).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const styles = await page.locator('.statistics-facts dt:first-child').evaluateAll((nodes) =>
      nodes.map((node) => {
        const css = getComputedStyle(node);
        return [
          css.fontFamily,
          css.fontSize,
          css.fontWeight,
          css.lineHeight,
          css.letterSpacing,
          css.color,
          css.padding,
          css.textAlign,
        ].join('|');
      }),
    );
    expect(styles.length).toBeGreaterThan(4);
    expect(new Set(styles).size).toBe(1);
    expect(await region.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await region.evaluate((node) => {
      node.blur();
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
    await page.screenshot({ path: test.info().outputPath('overview-' + width + '.png'), fullPage: true });
  }
});
