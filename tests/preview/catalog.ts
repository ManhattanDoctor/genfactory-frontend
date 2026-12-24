import { isListedModel } from '../../src/lib/modelPolicy';
import type { IModelDescription } from '../../src/lib/types';

const requiredProviders = [
  'OPEN_ROUTER_IMAGE',
  'OPEN_ROUTER_VIDEO',
  'OPEN_ROUTER_TEXT',
  'OPEN_ROUTER_CONVERSATION',
  'OPEN_ROUTER_TTS',
  'OPEN_ROUTER_STT',
];

export async function checkPreviewCatalog(origin: string): Promise<void> {
  for (const provider of requiredProviders) {
    const query = new URLSearchParams({
      conditions: JSON.stringify({ provider, status: 'ACTIVE' }),
      pageIndex: '0',
      pageSize: '500',
    });
    const response = await fetch(new URL('/api/aimodels?' + query, origin), {
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });
    if (!response.ok) throw new Error(provider + ' HTTP ' + response.status);
    const { items } = await response.json();
    if (
      !Array.isArray(items) ||
      !items.some(
        (item: IModelDescription) =>
          item?.reference?.provider === provider && item.reference.model && isListedModel(item),
      )
    ) {
      throw new Error('В локальном каталоге нет доступных моделей для ' + provider);
    }
  }
}
