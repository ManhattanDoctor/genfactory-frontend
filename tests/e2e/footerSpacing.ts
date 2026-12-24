import { expect, type Locator } from '@playwright/test';

export async function expectFooterSpacing(footer: Locator) {
  await expect(footer).toBeVisible();
  expect.soft(await footer.evaluate((el) => getComputedStyle(el).gap)).toBe('12px');
  const gaps = await footer.evaluate((actions) => {
    const panel = actions.closest('dialog, section')!;
    const items = Array.from(actions.children).flatMap((item) => Array.from(item.getClientRects()));
    const above =
      Math.min(...items.map((box) => box.top)) - actions.getBoundingClientRect().top - actions.clientTop;
    const below =
      panel.getBoundingClientRect().bottom -
      parseFloat(getComputedStyle(panel).borderBottomWidth) -
      Math.max(...items.map((box) => box.bottom));
    return [above, below].map(Math.round);
  });
  expect.soft(gaps, 'Action panel spacing').toEqual([16, 16]);
}
