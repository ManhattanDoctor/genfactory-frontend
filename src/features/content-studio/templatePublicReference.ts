import type { ITemplateVideoReference } from './materials';
import { useQuery } from '@tanstack/react-query';
import { publishedTemplate } from './publishedTemplates';
import { savedTemplateId } from './templateCatalog';
import { FileReferenceType, type IFileReference, type IGnosisFile } from '../../lib/types';

export type TemplatePublicReference = Pick<IGnosisFile, 'name' | 'path' | 'type' | 'mime' | 'size'> & {
  isExternal: true;
};
const previousReferences: Readonly<Record<string, string>> = {
  '/media/templates/2026-11-13/video/references/03.mp4': '299',
  '/media/templates/2026-11-13/video/05.mp4': '301',
  '/media/templates/2026-11-13/video/references/08.mp4': '304',
};

export function referenceTemplateId(value?: ITemplateVideoReference): string | undefined {
  if (value?.source !== 'public') return;
  if (value.templateId) return savedTemplateId(value.templateId);
  if (!value.reference?.url) return;
  const url = new URL(value.reference.url, window.location.origin);
  if (
    ![window.location.origin, 'https://genfactory.ru', 'https://genfactory.gnosisai.ru'].includes(url.origin)
  )
    return;
  return previousReferences[url.pathname];
}

export async function loadReference(id: string): Promise<ITemplateVideoReference> {
  const template = await publishedTemplate(id);
  if (!template.referenceVideoSrc) throw new Error('У шаблона нет видеореференса.');
  return {
    source: 'public',
    reference: { type: FileReferenceType.URL, url: template.referenceVideoSrc, mime: 'video/mp4' },
    size: template.referenceVideoSize,
  };
}

export function usePublicReference(value?: ITemplateVideoReference) {
  const id = referenceTemplateId(value);
  const query = useQuery({
    queryKey: ['template-video-reference', id],
    enabled: !!id,
    queryFn: () => loadReference(id!),
  });
  return {
    file: resolvePublicReference(id ? query.data : value),
    pending: !!id && query.isPending,
    error: id && query.error ? query.error.message : undefined,
  };
}

/** Restore provider URLs without creating artificial library files. */
export function restoredPublicReference(references?: IFileReference[]): ITemplateVideoReference | undefined {
  const urls = references?.filter((item) => item.type === FileReferenceType.URL) || [];
  if (urls.length > 1)
    throw new Error(
      'В этом запуске несколько внешних референсов. Эта форма поддерживает один; повтор не отправлен.',
    );
  return urls[0] ? { source: 'public', reference: urls[0] } : undefined;
}

export function resolvePublicReference(value?: ITemplateVideoReference): TemplatePublicReference | undefined {
  if (value?.source !== 'public') return;
  const reference = value.reference;
  if (reference?.type !== FileReferenceType.URL || !reference.url) return;
  const mime = reference.mime;
  if (!mime) throw new Error('В сохранённых параметрах отсутствует формат внешнего референса.');
  return {
    isExternal: true,
    name: new URL(reference.url).pathname.split('/').pop() || 'Референс',
    path: reference.url,
    mime,
    type: mime.startsWith('image/') ? 'IMAGE' : 'VIDEO',
    size: value.size,
  };
}
