import { videoBaselines } from '../fixtures/videoBaselines';
import { expect, test } from 'vitest';
import { chromium } from '@playwright/test';
import type { ITemplate, ITemplateCard } from '../../src/features/content-studio/materials';
import { prepareComposerTemplate } from '../../src/features/content-studio/templateComposer';
import { templateTimingError } from '../../src/features/content-studio/templateRecipe';
import { mockSession } from '../e2e/session';
import { mockApi } from '../e2e/apiRoutes';
import { catalogPage, catalogProvider } from '../e2e/modelCatalog';
import models from '../fixtures/catalog.json';

const demo = 'https://genfactory.gnosisai.ru';
const baseURL = process.env.LOCAL_CATALOG_UI === '1' ? 'http://127.0.0.1:4173' : demo;
const api = 'https://genfactory-api.gnosisai.ru';
const endpoint = api + '/template';

test('published video templates keep their identity, timeline, model and references in the editor', async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROME_CHANNEL });
  try {
    const page = await browser.newPage({ baseURL, serviceWorkers: 'block', locale: 'ru-RU' });
    page.setDefaultTimeout(15000);
    await mockSession(page, 'catalog-audit');
    await page.routeWebSocket('**/*', () => {});
    // No authenticated traffic, writes, tracking, uploads or generation requests leave the browser.
    await page.route('**/*', (route) => {
      const request = route.request();
      if (
        request.method() !== 'GET' ||
        new URL(request.url()).origin !== baseURL ||
        ['image', 'media'].includes(request.resourceType())
      )
        return route.abort();
      return route.continue();
    });
    await mockApi(page, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === '/api/init')
        return route.fulfill({ json: { user: { id: 7 }, balances: { RUB: '10000' } } });
      if (url.pathname === '/api/aimodels') {
        const items = models.filter((m) => m.reference.provider === catalogProvider(url));
        return route.fulfill({ json: catalogPage(items) });
      }
      if (['/api/file', '/api/conversation'].includes(url.pathname))
        return route.fulfill({ json: catalogPage([]) });
      if (['/api/group', '/api/task', '/api/openId/resources'].includes(url.pathname))
        return route.fulfill({ json: [] });
      return route.fulfill({ status: 204 });
    });
    const config = await page.request.get(demo + '/config.json', { failOnStatusCode: true });
    expect((await config.json()).apiUrl).toBe(api);
    await page.route('/config.json', (route) => route.fulfill({ json: { apiUrl: api } }));
    await page.route(api + '/config', (route) =>
      route.fulfill({ json: { gnosisApiUrl: '/api' }, headers: { 'Access-Control-Allow-Origin': baseURL } }),
    );
    await page.route(
      (url) => url.origin === api && /^\/template(\/\d+)?$/.test(url.pathname),
      async (route) => {
        if (route.request().method() !== 'GET') return route.abort();
        if (baseURL === demo) return route.continue();
        const response = await page.request.get(route.request().url(), { failOnStatusCode: true });
        return route.fulfill({ response, headers: { 'Access-Control-Allow-Origin': baseURL } });
      },
    );
    const cards: ITemplateCard[] = [];
    let total = 0;
    for (let index = 0; ; index++) {
      const result = await page.request.get(endpoint + '?section=video&pageSize=100&pageIndex=' + index, {
        failOnStatusCode: true,
      });
      const data = await result.json();
      total = data.total;
      cards.push(...data.items);
      if (index + 1 >= data.pages) break;
    }
    await page.goto('/video');
    await page
      .getByRole('button', { name: /^Использовать шаблон / })
      .first()
      .waitFor();
    expect(total).toBeGreaterThan(0);
    expect(cards).toHaveLength(total);
    expect(new Set(cards.map((card) => card.id)).size).toBe(total);
    for (const { prompt, ...baseline } of videoBaselines) {
      expect(
        cards.find((card) => card.id === baseline.id),
        baseline.title,
      ).toMatchObject(baseline);
    }
    for (const card of cards) {
      const label = 'Template ' + card.id;
      expect(card.id).toMatch(/^[1-9]\d*$/);
      console.log(label, card.recommendedDuration, card.model?.model);
      const slot = page.locator('[data-masonry-key="' + card.id + '"]');
      await slot.scrollIntoViewIfNeeded();
      const [response] = await Promise.all([
        page.waitForResponse((r) => r.url() === endpoint + '/' + card.id),
        slot.getByRole('button', { name: 'Использовать шаблон ' + card.title, exact: true }).press('Enter'),
      ]);
      const item: ITemplate = await response.json();
      const baseline = videoBaselines.find((entry) => entry.id === card.id);
      if (baseline) {
        expect(item, label).toMatchObject(baseline);
        expect(item.referenceVideoSrc, label).toBeFalsy();
      }
      expect(item, label).toMatchObject({
        id: card.id,
        title: card.title,
        kind: 'video',
        model: card.model,
        recommendedDuration: card.recommendedDuration,
        references: card.references,
      });
      expect(item.recommendedDuration, label).toBeGreaterThan(0);
      expect(item.model, label).toBeDefined();
      expect(item.prompt.trim().length, label).toBeGreaterThan(0);
      expect(templateTimingError(item.prompt, item.recommendedDuration), label).toBeUndefined();
      const minimum = item.references?.min ?? 0;
      const expected = prepareComposerTemplate(item.prompt, minimum > 0, item.fields);
      await page.waitForFunction(
        (id) =>
          JSON.parse(localStorage.getItem('genfactory.draft.v1.7.video:new:all') || 'null')?.value
            ?.videoTemplate?.id === id,
        card.id,
      );
      const draft = await page.evaluate(
        () => JSON.parse(localStorage.getItem('genfactory.draft.v1.7.video:new:all')!).value,
      );
      expect(draft.options.duration, label).toBe(item.recommendedDuration);
      expect(draft.selected, label).toBe(item.model!.provider + ':' + item.model!.model);
      expect(draft.options.model, label).toBe(item.model!.model);
      expect(draft.videoTemplateMinimum, label).toBe(minimum);
      expect(draft.templateVideoReference?.reference?.url, label).toBe(item.referenceVideoSrc);
      expect(await page.locator('#vd-draft').inputValue(), label).toBe(expected.text.replace(/\r\n?/g, '\n'));
      if (baseline) expect(await page.locator('#vd-draft').inputValue(), label).toBe(baseline.prompt);
      if (item.referenceVideoSrc) {
        const url = new URL(item.referenceVideoSrc);
        expect(url.protocol, label).toBe('https:');
        if (url.origin === demo || url.origin === api) {
          const media = await page.request.head(url.href, { maxRedirects: 0 });
          expect(media.ok(), label).toBe(true);
          expect(media.headers()['content-type'], label).toMatch(/^video\//);
          if (item.referenceVideoSize)
            expect(Number(media.headers()['content-length']), label).toBe(item.referenceVideoSize);
        }
      }
    }
    console.log('Verified video templates:', total);
  } finally {
    await browser.close();
  }
});
