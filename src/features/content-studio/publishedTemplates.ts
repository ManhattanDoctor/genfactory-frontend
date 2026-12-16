import { getGenfactoryApiUrl } from '../../lib/runtimeConfig';
import { throwNetworkError } from '../../lib/networkError';
import { useQuery } from '@tanstack/react-query';
import type { IPagination } from '../../lib/types';
import type { ITemplate, ITemplateCard } from './materials';

const path = '/template';

async function read<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch((await getGenfactoryApiUrl()) + url, { signal }).catch(throwNetworkError);
  if (!response.ok) throw new Error('Не удалось загрузить опубликованные шаблоны.');
  return response.json().catch(throwNetworkError);
}

export function publishedTemplatePage(
  section: 'studio' | 'video' | 'image',
  pageIndex: number,
  pageSize: number,
  signal: AbortSignal,
) {
  return read<IPagination<ITemplateCard>>(
    `${path}?section=${section}&pageSize=${pageSize}&pageIndex=${pageIndex}`,
    signal,
  );
}

export function usePublishedTemplates(section: 'studio' | 'video' | 'image', enabled = true) {
  return useQuery({
    queryKey: ['published-templates', section],
    enabled,
    queryFn: async ({ signal }) => {
      const page = (index: number) => publishedTemplatePage(section, index, 100, signal);
      const first = await page(0);
      const rest = await Promise.all(
        Array.from({ length: Math.max(0, first.pages - 1) }, (_, i) => page(i + 1)),
      );
      return [first, ...rest].flatMap((result) => result.items);
    },
  });
}

export async function publishedTemplate(id: string): Promise<ITemplate> {
  return read<ITemplate>(`${path}/${encodeURIComponent(id)}`);
}
