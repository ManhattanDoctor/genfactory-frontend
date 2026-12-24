import { test, expect, type Locator } from '@playwright/test';
import { mockApi } from './apiRoutes';
import { mockSession } from './session';

async function checkForm(dialog: Locator) {
  const title = dialog.locator('.modal-head h2');
  await expect(title).toHaveCSS('font-family', /Manrope/);
  await expect(title).toHaveCSS('font-size', '16px');
  await expect(title).toHaveCSS('font-weight', '550');
  await expect(dialog.locator('.file-form')).toHaveCSS('row-gap', '16px');
  const action = dialog.locator('.modal-footer .button.primary');
  await expect(action).toHaveCSS('font-size', '14px');
  await expect(action).toHaveCSS('padding', '0px 14px');
  await expect(action).toHaveCSS('min-height', '40px');
}

async function checkDescription(text: Locator) {
  await expect(text).toHaveCSS('font-size', '13px');
  await expect(text).toHaveCSS('font-weight', '400');
  await expect(text).toHaveCSS('line-height', '18.85px');
  await expect(text).toHaveClass(/form-description/);
}

for (const width of [390, 768, 1440]) {
  test('pricing filters and rule editor at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockSession(page, 'pricing');
    await page.routeWebSocket('**/socket.io/**', () => {});
    const search = width !== 768;
    const searches: string[] = [];
    const saved: Record<string, unknown>[] = [{ id: 1, percent: '50' }];
    await mockApi(page, (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      let data: unknown = { items: [], pages: 0, total: 0 };
      if (path === '/genfactory/api/session') data = { resources: { genfactory: [] } };
      if (path === '/api/init') data = { user: { id: 7 }, balances: { RUB: '10000' } };
      if (path === '/api/openId/resources')
        data = [
          { name: 'billing-rule', scopes: ['list', 'add', 'edit', 'remove'] },
          ...(search
            ? [
                { name: 'payment-transaction', scopes: ['list'] },
                { name: 'group', scopes: ['read'] },
                { name: 'user', scopes: ['search'] },
              ]
            : []),
        ];
      if (path.startsWith('/api/management/paymentTransaction/statistics/groups/')) {
        searches.push('team');
        data = [
          { id: 12, name: 'Студия' },
          { id: 13, name: 'Студия 2' },
        ];
      }
      if (path.startsWith('/api/userSearch/')) {
        searches.push('user');
        data = [
          { id: 42, login: 'Анна' },
          { id: 43, login: 'Антон' },
        ];
      }
      if (path === '/api/group/12') data = { id: 12, members: [{ userId: 42, user: { login: 'Анна' } }] };
      if (path === '/api/coin/billingRule') {
        if (req.method() === 'POST') {
          saved.push({ ...req.postDataJSON(), id: 2 });
          return route.fulfill({ status: 204 });
        }
        data = { items: saved, pages: 1, total: saved.length };
      }
      return route.fulfill({ json: data });
    });
    await page.goto('/admin/pricing');
    await expect(page.getByText('Общая наценка +50%')).toBeVisible();
    await expect(page.getByLabel('Номер транзакции')).toHaveCount(0);
    await page.getByRole('button', { name: 'Новое правило' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    if (search) {
      await dialog.locator('#pricing-user').fill('Ан');
      await dialog.getByRole('option', { name: /Анна/ }).click();
      await expect(dialog.locator('#pricing-user')).toHaveValue('Анна · № 42');
    }
    await checkForm(dialog);
    await dialog.getByLabel('Область действия').selectOption('3');
    if (search) {
      const team = dialog.locator('#pricing-group');
      const member = dialog.locator('#pricing-user');
      await expect(member).toBeDisabled();
      await team.fill('Студ');
      await dialog.getByRole('option', { name: /ID 12$/ }).click();
      await expect(team).toHaveValue('Студия · № 12');
      await member.fill('Ан');
      await expect(dialog.getByRole('listbox').getByRole('option')).toHaveCount(1);
      await member.press('Enter');
      await expect(member).toHaveValue('Анна · № 42');
      await team.fill('12');
      await expect(member).toHaveValue('');
      await expect(member).toBeDisabled();
      await dialog.getByRole('option', { name: /ID 12$/ }).click();
      await member.fill('43');
      await expect(dialog.getByRole('listbox').getByRole('option')).toHaveCount(0);
      await member.fill('42');
      await dialog.getByRole('option', { name: /Анна/ }).click();
    } else {
      await dialog.getByLabel('Номер команды').fill('12');
      await dialog.getByLabel('Участник команды').fill('42');
    }
    await page.getByLabel('Корректировка, %').fill('-20');
    await expect(page.getByText('При базе 100 GF клиент заплатит 120 GF')).toBeVisible();
    await page.setViewportSize({ width, height: 520 });
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
    await expect(dialog.getByRole('button', { name: 'Сохранить' })).toBeInViewport();
    await dialog.getByRole('button', { name: 'Сохранить' }).click();
    await checkDescription(dialog.getByText(/При базе 100 GF итог составит/));
    await dialog.getByRole('button', { name: 'Назад' }).click();
    await expect(page.getByLabel('Корректировка, %')).toHaveValue('-20');
    await dialog.getByRole('button', { name: 'Сохранить' }).click();
    await page.getByRole('button', { name: 'Подтвердить' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(/Команда №12 · участник №42 · -20%/)).toBeVisible();
    expect(saved[1]).toMatchObject({ userId: 42, groupId: 12, percent: '-20' });
    if (search) {
      await page.locator('#rule-filter-group').fill('12');
      await page.getByRole('option', { name: /ID 12$/ }).click();
      await page.locator('#rule-filter-user').fill('Ан');
      await page.getByRole('option', { name: /Анна/ }).click();
      await expect(page.locator('.pricing-rule')).toHaveCount(1);
      await page.locator('#rule-filter-user').fill('Ант');
      await expect(page.getByRole('option', { name: /Антон/ })).toHaveCount(0);
      await page.locator('#rule-filter-group').fill('');
      await page.locator('#rule-filter-user').fill('Ант');
      await page.getByRole('option', { name: /Антон/ }).click();
      await expect(page.getByRole('heading', { name: 'Правила не найдены' })).toBeVisible();
      await page.getByRole('button', { name: 'Сбросить фильтры' }).click();
      await expect(page.locator('#rule-filter-user')).toHaveValue('');
      await expect(page.locator('.pricing-rule')).toHaveCount(2);
    } else expect(searches).toEqual([]);
    const rule = page.locator('.pricing-rule').filter({ hasText: 'Общая наценка' }).first();
    await rule.getByRole('button', { name: 'Изменить' }).click();
    await checkForm(dialog);
    await expect(dialog.getByLabel('Область действия')).toBeDisabled();
    await page.keyboard.press('Escape');
    await rule.getByRole('button', { name: 'Удалить' }).click();
    await checkForm(dialog);
    await checkDescription(dialog.getByText(/При базе 100 GF итог составит/));
    await page.keyboard.press('Escape');
    expect(
      await page.locator('.credit-admin').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThan(2);
  });
}

test('пустой список правил и повторная загрузка', async ({ page }) => {
  await mockSession(page, 'pricing');
  await page.routeWebSocket('**/socket.io/**', () => {});
  let failed = true;
  await mockApi(page, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/genfactory/api/session')
      return route.fulfill({
        json: {
          user: { id: 7 },
          balances: {},
          groups: [],
          resources: { gnosis: [{ name: 'billing-rule', scopes: ['list'] }], genfactory: [] },
        },
      });
    if (path === '/api/coin/billingRule' && failed) return route.fulfill({ status: 500, json: {} });
    return route.fulfill({ json: { items: [], pages: 0, total: 0 } });
  });
  await page.goto('/admin/pricing');
  await expect(page.getByText('Не удалось загрузить правила')).toBeVisible();
  failed = false;
  await page.getByRole('button', { name: 'Повторить' }).click();
  const heading = page.getByRole('heading', { name: 'Нет правил ценообразования' });
  await expect(heading).toBeVisible();
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const empty = page.locator('.pricing-admin .transaction-empty');
    await expect(empty).toHaveCSS('text-align', 'center');
    await expect(empty).toHaveCSS('padding', '48px 20px');
    await expect(heading).toHaveCSS('font-size', '18px');
    expect(await empty.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
  }
  await expect(page.getByRole('button', { name: 'Сбросить фильтры' })).toHaveCount(0);
});

for (const width of [390, 768, 1440]) {
  test('история курса и подтверждение изменения ' + width, { tag: '@smoke' }, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockSession(page, 'rate');
    await page.routeWebSocket('**/socket.io/**', () => {});
    const canAdd = width !== 768;
    const items = [
      { id: 2, value: '100', actorId: 7, description: 'Старый курс', createdDate: '2026-12-22T12:15:00Z' },
    ];
    const writes: unknown[] = [];
    const requests: string[] = [];
    await mockApi(page, (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      requests.push(path);
      if (path === '/genfactory/api/session')
        return route.fulfill({
          json: {
            user: { id: 7 },
            balances: {},
            groups: [],
            resources: {
              gnosis: [{ name: 'coin-rate', scopes: canAdd ? ['list', 'add'] : ['list'] }],
              genfactory: [],
            },
          },
        });
      if (path === '/api/coin/rate') {
        if (req.method() === 'POST') {
          const data = req.postDataJSON();
          if (writes.length) return route.fulfill({ status: 409, json: { code: 409 } });
          writes.push(data);
          items.unshift({ ...items[0], ...data, id: 3 });
          return route.fulfill({ status: 204 });
        }
        return route.fulfill({ json: { items, total: items.length, pages: 1, pageIndex: 0, pageSize: 10 } });
      }
      return route.fulfill({ json: { items: [], pages: 0, total: 0 } });
    });
    await page.goto('/admin/pricing');
    await expect(page.getByText('1 USD = 100 ₽')).toBeVisible();
    await expect(page.getByText('Новое правило')).toHaveCount(0);
    expect(requests).not.toContain('/api/coin/billingRule');
    const edit = page.getByRole('button', { name: 'Изменить курс' });
    await expect(edit).toHaveCount(canAdd ? 1 : 0);
    if (canAdd) {
      await edit.click();
      const input = page.getByLabel('Рублей за 1 USD');
      await checkForm(page.getByRole('dialog'));
      console.log('FOOTER_STYLE pricing',width,await page.getByRole('dialog').getByRole('button', { name: 'Отмена' }).evaluate((el)=>{
        const cs=getComputedStyle(el), footer=getComputedStyle(el.closest('footer')!);
        return JSON.stringify([footer.paddingTop,footer.paddingBottom,footer.justifyContent,cs.fontFamily,cs.fontWeight,cs.lineHeight,cs.fontSize,cs.letterSpacing,cs.color,cs.padding,cs.borderRadius,cs.height]);
      }));
      await page.screenshot({path:test.info().outputPath('statistics-pricing-' + width + '.png'),animations:'disabled'});
      await expect(input).toHaveCSS('padding', '12px');
      await expect(input).toHaveCSS('font-size', width <= 720 ? '14px' : '13px');
      const next = page.getByRole('button', { name: 'Далее' });
      for (const value of ['0', '-1', '1e3', '1.1234567', '100,0']) {
        await input.fill(value);
        await expect(next).toBeDisabled();
      }
      await input.fill('97,125');
      await page.getByLabel('Комментарий').fill('Новый курс');
      await next.click();
      await expect(page.getByText('100 ₽ → 97,125 ₽ за 1 USD')).toBeVisible();
      await checkDescription(page.getByText(/Новый курс будет использоваться/));
      expect(writes).toHaveLength(0);
      await page.getByRole('button', { name: 'Назад' }).click();
      await expect(input).toHaveValue('97,125');
      await next.click();
      await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
      await expect(page.getByText('1 USD = 97,125 ₽')).toBeVisible();
      expect(writes).toEqual([{ previousId: 2, value: '97.125', description: 'Новый курс' }]);
    }
    await page.getByRole('button', { name: 'История курса' }).click();
    const dialog = page.getByRole('dialog');
    await checkDescription(dialog.getByText('Старый курс'));
    await expect(dialog.locator('time').first()).toHaveCSS('font-size', '12px');
    await expect(dialog.getByText('Новый курс')).toHaveCount(canAdd ? 1 : 0);
    await expect(dialog.getByText(/Администратор №7/).first()).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Закрыть' })).toHaveCount(1);
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'История курса' })).toBeFocused();
    if (canAdd) {
      await edit.click();
      await dialog.getByLabel('Рублей за 1 USD').fill('96');
      await dialog.getByLabel('Комментарий').fill('А'.repeat(500));
      await dialog.getByRole('button', { name: 'Далее' }).click();
      await page.setViewportSize({ width, height: 460 });
      expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2);
      const save = dialog.getByRole('button', { name: 'Сохранить' });
      await save.click();
      const error = dialog.getByRole('alert');
      await expect(error).toHaveClass('inline-error');
      await error.scrollIntoViewIfNeeded();
      await expect(dialog.locator('.modal-head')).toBeInViewport();
      await expect(save).toBeDisabled();
      await expect(save).toBeInViewport();
      await page.keyboard.press('Escape');
      await expect(edit).toBeFocused();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThan(2);
  });
}
