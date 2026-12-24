import { test } from '@playwright/test';
import { expect, type Locator } from '@playwright/test';

export async function expectFooterSpacing(footer: Locator) {
  await expect(footer).toBeVisible();
  expect.soft(await footer.evaluate((el) => getComputedStyle(el).gap)).toBe('12px');
  const gaps = await footer.evaluate((actions) => {
    const panel = actions.closest('dialog, section')!;
    const items = Array.from(actions.children).flatMap((item) => Array.from(item.getClientRects()));
    const above = Math.min(...items.map((box) => box.top)) - actions.getBoundingClientRect().top - actions.clientTop;
    const below = panel.getBoundingClientRect().bottom - parseFloat(getComputedStyle(panel).borderBottomWidth) - Math.max(...items.map((box) => box.bottom));
    return [above, below].map(Math.round);
  });
  console.log("STYLES",await footer.evaluate(el=>{
    const dlg=el.closest('dialog, section')!;
    const items=[...el.children].map(c=>c.getBoundingClientRect());
    return JSON.stringify([dlg.className,innerWidth,getComputedStyle(el).gap,items.length>1&&items[0].bottom<=items[1].top, ...Array.from(dlg.querySelectorAll('h2, label, [role=alert], button.button, input, [role=status]')).slice(0,12).map(c=>{
      const css=getComputedStyle(c);
      return [c.tagName,css.fontFamily,css.fontSize,css.fontWeight,css.lineHeight,css.letterSpacing,css.color,css.padding,css.textAlign];
    })]);
  }));
  const name = await footer.evaluate((el) => el.closest('dialog, section')!.className.replaceAll(' ', '-'));
  const width = footer.page().viewportSize()!.width;
  console.log('MEASURE',name,width,gaps.join('/'));
  if ([390,1440].includes(width)) await footer.page().screenshot({path:test.info().outputPath('preview-'+name+'-'+width+'.png')});
  expect.soft(gaps, 'Action panel spacing').toEqual([16, 16]);
}
