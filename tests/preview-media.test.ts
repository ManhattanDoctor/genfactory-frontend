import { afterEach, expect, it, vi } from 'vitest';
import { checkPreviewMedia } from './preview/media';
import assets from '../src/lib/modeAssets.json';

afterEach(() => vi.unstubAllGlobals());

it.each(['offline', 'missing poster', 'html', 'no range', 'empty video'])(
  'stops local preview when media is unavailable: %s',
  async (problem) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: URL, options: RequestInit) => {
        if (problem === 'offline') throw new TypeError('fetch failed');
        if (url.pathname.endsWith(assets.images.posters[1].file) && problem === 'missing poster')
          return new Response(null, { status: 404 });
        if (url.pathname.endsWith('.webp'))
          return new Response(null, {
            headers: { 'Content-Type': problem === 'html' ? 'text/html' : 'image/webp' },
          });
        return new Response(problem === 'empty video' ? null : new Uint8Array(12), {
          status: problem === 'no range' || !options.headers ? 200 : 206,
          headers: { 'Content-Type': 'video/mp4' },
        });
      }),
    );
    await expect(checkPreviewMedia('http://127.0.0.1:5188')).rejects.toThrow(/VITE_SHOWCASE_URL/);
  },
);
