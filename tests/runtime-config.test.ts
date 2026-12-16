import { afterEach, expect, it, vi } from 'vitest';

vi.unmock('../src/lib/runtimeConfig');
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('shares one public configuration request and resolves a different Gnosis origin', async () => {
  vi.stubGlobal('location', { origin: 'https://genfactory.test' });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ apiUrl: 'https://backend.test/' }))
    .mockResolvedValue(Response.json({ gnosisApiUrl: 'https://gnosis.test/api/' }));
  vi.stubGlobal('fetch', fetch);
  const { getGnosisApiUrl } = await import('../src/lib/runtimeConfig');
  expect(await Promise.all([getGnosisApiUrl(), getGnosisApiUrl()])).toEqual(
    Array(2).fill('https://gnosis.test/api'),
  );
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenCalledWith('/config.json', expect.objectContaining({ cache: 'no-store' }));
  expect(fetch).toHaveBeenCalledWith(
    'https://backend.test/config',
    expect.objectContaining({ credentials: 'omit' }),
  );
});

it('can retry invalid configuration and resolve a same-origin API', async () => {
  vi.stubGlobal('location', { origin: 'https://genfactory.test' });
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ apiUrl: 'https://backend.test' }))
      .mockResolvedValueOnce(Response.json({ gnosisApiUrl: '//unexpected.test/api' }))
      .mockResolvedValueOnce(Response.json({ gnosisApiUrl: '/api' })),
  );
  const { getGnosisApiUrl } = await import('../src/lib/runtimeConfig');
  await expect(getGnosisApiUrl()).rejects.toThrow();
  await expect(getGnosisApiUrl()).resolves.toBe('https://genfactory.test/api');
});

it('reports a misrouted config when the SPA responds with HTTP 200', async () => {
  vi.stubGlobal('location', { origin: 'https://genfactory.test' });
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ apiUrl: 'https://backend.test/' }))
      .mockResolvedValue(new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })),
  );
  const { getGnosisApiUrl } = await import('../src/lib/runtimeConfig');
  await expect(getGnosisApiUrl()).rejects.toThrow('https://backend.test/config');
});
