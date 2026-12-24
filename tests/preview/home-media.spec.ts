import { expect, test } from '@playwright/test';

for (const width of [1440, 390]) {
  test('home displays three posters and plays each visible video at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const cards = page.getByRole('region', { name: 'Режимы работы' }).getByRole('link');
    await expect(cards).toHaveCount(3);
    const modes = ['studio', 'images', 'video'];
    for (const [index, name] of modes.entries()) {
      const card = cards.nth(index);
      await card.scrollIntoViewIfNeeded();
      const poster = card.locator('img');
      await expect(poster).toBeVisible();
      await expect(poster).toHaveCSS('opacity', '1');
      await expect
        .poll(
          () =>
            poster.evaluate((img: HTMLImageElement) =>
              img.complete && img.naturalWidth > 0 && img.naturalHeight > 0 ? img.currentSrc : '',
            ),
          { message: 'Загрузка постера ' + name },
        )
        .toContain('/modes/' + name + '-');
      await expect(card.locator('video')).toHaveJSProperty('paused', true);
    }
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const [index, name] of modes.entries()) {
      const video = cards.nth(index).locator('video');
      await cards.nth(index).scrollIntoViewIfNeeded();
      await expect(video).toBeVisible();
      await expect(video).toHaveCSS('opacity', '1');
      await expect(video).toHaveAttribute('src', new RegExp('/modes/' + name + '-'));
      const start = await video.evaluate((el: HTMLVideoElement) => el.currentTime);
      await expect
        .poll(
          () =>
            video.evaluate(
              (el: HTMLVideoElement, initial) =>
                el.videoWidth > 0 && !el.paused && !el.error && el.currentTime !== initial,
              start,
            ),
          { message: 'Воспроизведение ' + name },
        )
        .toBe(true);
    }
    const preview = page.locator('.gf-wall img').first();
    await preview.scrollIntoViewIfNeeded();
    await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  });
}
