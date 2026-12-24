import { test } from '@playwright/test';
import { expect, type Locator } from '@playwright/test';

export async function expectFooterSpacing(footer: Locator) {
  await expect(footer).toBeVisible();
  const gaps = await footer.evaluate((actions) => {
    const panel = actions.closest('dialog, section')!;
    const items = Array.from(actions.children).flatMap((item) => Array.from(item.getClientRects()));
    const above = Math.min(...items.map((box) => box.top)) - actions.getBoundingClientRect().top - actions.clientTop;
    const below = panel.getBoundingClientRect().bottom - parseFloat(getComputedStyle(panel).borderBottomWidth) - Math.max(...items.map((box) => box.bottom));
    return [above, below].map(Math.round);
  });
  const name = await footer.evaluate((el) => el.closest('dialog, section')!.className.replaceAll(' ', '-'));
  const width = footer.page().viewportSize()!.width;
  console.log('MEASURE',name,width,gaps.join('/'));
  if ([390,1440].includes(width)) await footer.page().screenshot({path:test.info().outputPath('preview-'+name+'-'+width+'.png')});
  expect.soft(gaps, 'Action panel spacing').toEqual([16, 16]);
}
