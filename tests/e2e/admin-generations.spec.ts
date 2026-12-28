import { readFileSync } from 'node:fs';
import { test, expect, type Locator } from '@playwright/test';
import { mockApi } from './apiRoutes';
import { mockSession } from './session';

async function layout(panel: Locator) {
  return panel.evaluate((el) => {
    const row = el.querySelector('.transaction-main')!;
    const label = getComputedStyle(el.querySelector('h3')!);
    return [
      getComputedStyle(row).padding,
      getComputedStyle(row).columnGap,
      label.fontSize,
      label.fontWeight,
      getComputedStyle(el).borderRadius,
      row.getBoundingClientRect().left,
    ];
  });
}

for (const width of [390, 768, 1440]) {
  test('генерации, файлы и операция ' + width, { tag: '@smoke' }, async ({ page }) => {
    const allowed = width !== 768;
    await page.setViewportSize({ width, height: 780 });
    await mockSession(page, 'admin-generations');
    await page.routeWebSocket('**/socket.io/**', () => {});
    const files: string[] = [];
    const searches: URLSearchParams[] = [];
    const user = { id: 7 };
    const createdDate = '2026-12-22T13:00:00Z';
    const base = { userId: 203, model: 'google/gemini-3-pro-image-preview', type: 'IMAGE', createdDate };
    const rows = [
      {
        ...base,
        operationId: 'task:42',
        status: 'SUCCEEDED',
        transactionId: 504,
        amount: '10800',
        coinId: 'RUB',
        fileIds: [45],
      },
      { ...base, operationId: 'task:43', status: 'FAILED', groupId: 11, reason: 'PROVIDER_ERROR' },
      { ...base, operationId: 'async-job:44', status: 'PROCESSING', model: 'alibaba/wan-3.0', type: 'VIDEO' },
      { ...base, operationId: 'task:45', status: 'SUCCEEDED', fileIds: [47] },
      {
        ...base,
        operationId: 'async-job:48',
        type: 'VIDEO',
        model: 'wan',
        status: 'SUCCEEDED',
        fileIds: [48],
        conversationTransactionId: 505,
      },
    ];
    await page.route('**/gen-video.mp4', (route) =>
      route.fulfill({
        contentType: 'video/mp4',
        body: readFileSync(new URL('../fixtures/preview.mp4', import.meta.url)),
      }),
    );
    await page.route('**/gen-sample.png', (route) =>
      route.fulfill({
        contentType: 'image/png',
        body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
          'base64',
        ),
      }),
    );
    await mockApi(page, (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      if (path === '/genfactory/api/session')
        return route.fulfill({
          json: {
            user,
            balances: {},
            groups: [],
            resources: {
              genfactory: [],
              gnosis: [
                { name: 'payment-transaction', scopes: ['list', 'execute'] },
                { name: 'user', scopes: ['search'] },
                ...(allowed ? [{ name: 'file', scopes: ['read'] }] : []),
              ],
            },
          },
        });
      if (path === '/api/init') return route.fulfill({ json: { user, balances: {} } });
      if (path === '/api/group' || path.endsWith('/statistics') || path.includes('aiModel'))
        return route.fulfill({ json: [] });
      if (path === '/api/management/generation') {
        const search = url.searchParams;
        searches.push(search);
        const items = rows.filter((i) => !search.get('status') || search.get('status') === i.status);
        return route.fulfill({ json: { items, total: items.length, pages: 1 } });
      }
      if (path === '/api/paymentTransaction') {
        const conversation = url.searchParams.get('conditions') === JSON.stringify({ id: 505 });
        return route.fulfill({
          json: {
            items: [
              {
                ...base,
                id: conversation ? 505 : 504,
                operationId: 'task:42',
                activatedDate: createdDate,
                credit: 'PR-00',
                debet: 'CO-00',
                type: 'TASK_PURCHASE',
                amount: '10800',
                coinId: 'RUB',
              },
            ],
            pages: 1,
            total: 1,
          },
        });
      }
      if (path.startsWith('/api/file/')) {
        files.push(path);
        if (path.endsWith('/47')) return route.fulfill({ status: 404, json: { code: 404 } });
        const id = Number(path.split('/').pop());
        if (id === 48)
          return route.fulfill({
            json: {
              id,
              userId: 203,
              name: 'Видео.mp4',
              mime: 'video/mp4',
              type: 'VIDEO',
              path: url.origin + '/gen-video.mp4',
            },
          });
        return route.fulfill({
          json: {
            id,
            userId: 203,
            type: 'IMAGE',
            mime: 'image/png',
            name: id === 45 ? 'Результат.png' : 'Эскиз.png',
            path: url.origin + '/gen-sample.png',
            origin:
              id === 45
                ? {
                    kind: 'GENERATION',
                    sourceFileIds: [46],
                    generation: {
                      model: { model: base.model, provider: 'OPEN_ROUTER_IMAGE' },
                      options: { seed: 0 },
                      prompt: 'Северное сияние над озером',
                    },
                  }
                : undefined,
          },
        });
      }
      return route.fulfill({ json: { items: [], pages: 0, total: 0 } });
    });
    await page.goto('/admin/statistics?tab=operations');
    const panel = page.locator('.admin-operations');
    await expect(panel.locator('.transaction-row')).toHaveCount(1);
    const reference = await layout(panel);
    await page.getByRole('tab', { name: 'Генерации' }).click();
    await expect(panel.locator('.transaction-row')).toHaveCount(rows.length);
    expect(await layout(panel)).toEqual(reference);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(panel.locator('.transaction-row').last().locator('.transaction-amount strong')).toHaveText(
      'В беседе',
    );
    await page.getByRole('button', { name: 'Детали генерации async-job:48' }).click();
    const linked = page.getByRole('dialog', { name: 'Детали генерации' });
    const conversation = linked.locator('.modal-footer').getByRole('button', { name: 'Оплата беседы' });
    await expect(conversation).toBeVisible();
    await expect(linked.getByRole('button', { name: 'Операция', exact: true })).toHaveCount(0);
    expect(await linked.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: test.info().outputPath('conversation.png') });
    await conversation.click();
    const operation = page.getByRole('dialog', { name: 'Операция №505' });
    await expect(operation.getByText('Оплата беседы')).toBeVisible();
    await operation.getByText('Вернуть средства').click();
    await expect(page.getByRole('dialog', { name: 'Вернуть средства?' })).toContainText(
      'вся сумма списания за беседу',
    );
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(linked).toHaveCount(0);
    const thumbnail = panel.locator('.transaction-preview').first();
    if (allowed) {
      const video = panel.locator('.transaction-preview').last();
      await video.scrollIntoViewIfNeeded();
      await expect
        .poll(() => video.locator('video').evaluate((el: HTMLVideoElement) => el.videoWidth))
        .toBeGreaterThan(0);
      await video.hover();
      await expect(video.locator('video')).toHaveJSProperty('paused', true);
      await page.getByRole('button', { name: 'Детали генерации async-job:48' }).click();
      const player = page.getByRole('dialog', { name: 'Детали генерации' }).locator('video');
      await expect(player).toHaveJSProperty('muted', true);
      await expect.poll(() => player.evaluate((el: HTMLVideoElement) => el.currentTime)).toBeGreaterThan(0.1);
      await expect(video.locator('video')).toHaveJSProperty('paused', true);
      await page.keyboard.press('Escape');
      await expect(player).toHaveCount(0);
      await thumbnail.scrollIntoViewIfNeeded();
      await expect(thumbnail.locator('img')).toHaveJSProperty('naturalWidth', 1);
      await thumbnail.click();
      await expect(page.getByRole('dialog', { name: 'Результат.png' })).toBeVisible();
      await page.keyboard.press('Escape');
    } else {
      await expect(thumbnail.locator('img')).toHaveCount(0);
    }
    await page.screenshot({ path: test.info().outputPath('list.png'), fullPage: true });
    await page.getByRole('button', { name: 'Детали генерации task:42' }).click();
    const dialog = page.getByRole('dialog', { name: 'Детали генерации' });
    const footer = dialog.locator('.modal-footer');
    await expect(footer.getByRole('button')).toHaveCount(allowed ? 2 : 1);
    await expect(dialog.getByText('108,00 GF')).toHaveCount(0);
    if (allowed) {
      await expect(dialog.getByText('Северное сияние над озером')).toHaveCount(0);
      await footer.getByRole('button', { name: 'Результат', exact: true }).click();
      await page.locator('.preview-menu > summary').click();
      await page.locator('.file-menu-group > summary').filter({ hasText: 'Дополнительно' }).click();
      await page.getByRole('button', { name: 'Параметры генерации', exact: true }).click();
      const settings = page.getByRole('dialog', { name: 'Параметры генерации' });
      await expect(settings.getByText('Северное сияние над озером')).toBeVisible();
      await expect(settings.getByText('Seed')).toBeVisible();
      await settings.getByText('Эскиз.png').click();
      await expect(page.getByRole('dialog', { name: 'Эскиз.png' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('dialog[open]')).toHaveCount(1);
    } else {
      await expect(dialog.getByText(/нужны права/)).toBeVisible();
      expect(files).toEqual([]);
    }
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: test.info().outputPath('dialog.png') });
    await footer.getByRole('button', { name: 'Операция', exact: true }).click();
    const payment = page.getByRole('dialog', { name: 'Операция №504' });
    await expect(payment.getByText('Вернуть средства')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(payment).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    if (allowed) {
      await page.getByRole('button', { name: 'Детали генерации task:45' }).click();
      await expect(dialog.getByText('Файл №47 недоступен')).toBeVisible();
      await page.keyboard.press('Escape');
    }
    await page.getByRole('combobox', { name: 'Статус', exact: true }).selectOption('FAILED');
    await expect(panel.locator('.transaction-row')).toHaveCount(1);
    await page.getByLabel('Дата начала').fill('2026-12-22');
    await expect.poll(() => searches.at(-1)?.get('from')).toBe('2026-12-21T21:00:00.000Z');
    await page.getByRole('button', { name: 'Детали генерации task:43' }).click();
    await expect(dialog.getByText('Ошибка генерации')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByText('Сбросить фильтры').click();
    await expect(panel.locator('.transaction-row')).toHaveCount(rows.length);
  });
}
