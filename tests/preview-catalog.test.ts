import { afterEach, expect, it, vi } from 'vitest';
import { checkPreviewCatalog } from './preview/catalog';
import { catalogPage, catalogProvider } from './e2e/modelCatalog';
afterEach(() => vi.unstubAllGlobals());

it.each(['empty', 'wrong provider', 'hidden', 'unavailable'])(
  'rejects a local catalog that is %s',
  async (problem) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: URL) => {
        const provider = catalogProvider(url);
        const video = provider === 'OPEN_ROUTER_VIDEO';
        if (video && problem === 'unavailable') return new Response(null, { status: 503 });
        return Response.json(
          catalogPage(
            video && problem === 'empty'
              ? []
              : [
                  {
                    reference: {
                      provider: video && problem === 'wrong provider' ? 'OPEN_ROUTER_IMAGE' : provider,
                      model: 'fixture',
                    },
                    status: video && problem === 'hidden' ? 'HIDDEN' : 'ACTIVE',
                  },
                ],
          ),
        );
      }),
    );
    await expect(checkPreviewCatalog('http://127.0.0.1:5188')).rejects.toThrow('OPEN_ROUTER_VIDEO');
  },
);
