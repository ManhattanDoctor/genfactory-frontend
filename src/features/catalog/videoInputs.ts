import { formatNumber } from '../../lib/formatNumber';
import type { IModelDescription, IGnosisFile } from '../../lib/types';

export type VideoReferenceMode = 'frames' | 'references';
export function supportsWanRatio(model?: IModelDescription): boolean {
  return (
    model?.reference.provider === 'OPEN_ROUTER_VIDEO' &&
    model.reference.model === 'alibaba/wan-3.0' &&
    !!model.schema.properties?.options?.properties?.inputReferences
  );
}

export function videoReferenceMode(
  model: IModelDescription,
  count: number,
  frames = false,
): VideoReferenceMode {
  const properties = model.schema.properties?.options?.properties;
  // В диалоге агент может взять фото из истории даже без нового вложения.
  const canUseHistory = model.reference.provider === 'OPEN_ROUTER_VIDEO';
  return !frames && (count > 0 || canUseHistory) && properties?.inputReferences ? 'references' : 'frames';
}

export function videoPhotoHint(model?: IModelDescription, fromHistory = false): string | undefined {
  if (model?.reference.provider !== 'OPEN_ROUTER_VIDEO') return;
  if (model.reference.model === 'x-ai/grok-imagine-video-1.5-lite')
    return fromHistory
      ? 'Если Grok использует фото из истории, формат ролика будет зависеть от фото.'
      : 'Grok берёт пропорции начального кадра. Для другого формата выберите фото нужных пропорций или смените модель.';
  if (model.reference.model === 'runway/gen-4.5')
    return fromHistory
      ? 'Если Runway использует фото из истории, края кадра могут быть обрезаны.'
      : 'Runway может обрезать края фото под выбранный формат.';
}
export function videoInputOptions(
  model: IModelDescription,
  files: Array<Pick<IGnosisFile, 'path' | 'type' | 'mime' | 'size'>>,
  mode: VideoReferenceMode,
): {
  inputReferences?: Array<{ url: string; type: 'image' | 'video' }>;
  frameImages?: Array<{ url: string; type: 'first_frame' | 'last_frame' }>;
} {
  const issue = videoReferenceError(model, files, mode);
  if (issue) throw new Error(issue);
  return mode === 'references'
    ? {
        inputReferences: files.length
          ? files.map((file) => ({
              url: file.path,
              type: file.type === 'VIDEO' ? ('video' as const) : ('image' as const),
            }))
          : undefined,
      }
    : {
        frameImages: files.length
          ? files.map((file, index) => ({ url: file.path, type: index === 0 ? 'first_frame' : 'last_frame' }))
          : undefined,
      };
}

export function supportsVideoReferences(model?: IModelDescription): boolean {
  return !!model?.schema.properties?.options?.properties?.inputReferences?.items?.properties?.type?.enum?.includes(
    'video',
  );
}
export function videoReferenceError(
  model: IModelDescription,
  files: Array<Pick<IGnosisFile, 'type' | 'mime' | 'size'>>,
  mode: VideoReferenceMode = videoReferenceMode(model, files.length),
): string | undefined {
  const schema =
    model.schema.properties?.options?.properties?.[mode === 'references' ? 'inputReferences' : 'frameImages'];
  if (files.length > (schema?.maxItems ?? 0))
    return 'Модель не поддерживает выбранное количество референсов.';
  const types = mode === 'references' ? (schema?.items?.properties?.type?.enum ?? ['image']) : ['image'];
  const limits = schema?.['x-referenceLimits'];
  for (const file of files) {
    const type = file.type === 'IMAGE' ? 'image' : file.type === 'VIDEO' ? 'video' : '';
    if (!types.includes(type)) return 'Выбранная модель или режим не поддерживает этот тип вложения.';
    const limit = limits?.[type];
    if (limit?.maxBytes && file.size !== undefined && (!file.size || file.size > limit.maxBytes))
      return `Размер видео должен быть не больше ${formatNumber(Math.round(limit.maxBytes / 1024 / 1024))} МБ.`;
    if (limit?.mimeTypes && !limit.mimeTypes.includes(file.mime)) return 'Для видео выберите MP4 или MOV.';
    if (limit?.maxItems && files.filter((item) => item.type === file.type).length > limit.maxItems)
      return `Можно добавить до ${formatNumber(limit.maxItems)} ${type === 'video' ? 'видео' : 'изображений'}.`;
  }
}

/** Read the original video metadata before starting a paid request. Preview dimensions are derived and cannot be used here. */
export async function validateVideoReferenceMetadata(
  model: IModelDescription,
  files: Array<Pick<IGnosisFile, 'path' | 'type' | 'mime' | 'size'>>,
  outputDuration = 0,
): Promise<void> {
  const limits = model.schema.properties?.options?.properties?.inputReferences?.['x-referenceLimits']?.video;
  if (
    !limits ||
    ![
      limits.minPixels,
      limits.minSide,
      limits.maxSide,
      limits.maxAspectRatio,
      limits.minDuration,
      limits.maxTotalDuration,
      limits.maxCombinedDuration,
    ].some(Boolean)
  )
    return;
  let totalDuration = 0;
  for (const file of files.filter((item) => item.type === 'VIDEO')) {
    const video = document.createElement('video');
    video.preload = 'metadata';
    try {
      await new Promise<void>((resolve, reject) => {
        const finish = (error?: Error): void => {
          clearTimeout(timer);
          video.onloadedmetadata = null;
          video.onerror = null;
          error ? reject(error) : resolve();
        };
        const timer = setTimeout(
          () => finish(new Error('Не удалось проверить видео. Попробуйте ещё раз.')),
          15000,
        );
        video.onerror = () => finish(new Error('Не удалось прочитать исходное видео. Выберите другой файл.'));
        video.onloadedmetadata = () => finish();
        video.src = file.path;
      });
      const { videoWidth: width, videoHeight: height, duration } = video;
      if (!width || !height || !Number.isFinite(duration) || duration <= 0)
        throw new Error('Не удалось прочитать параметры исходного видео. Выберите другой файл.');
      if (limits.minPixels && width * height < limits.minPixels)
        throw new Error(
          `Слишком маленькое видео: ${formatNumber(width)}×${formatNumber(height)}. Модель требует минимум ${formatNumber(limits.minPixels)} пикселей. Выберите видео большего разрешения.`,
        );
      if (limits.minSide && Math.min(width, height) < limits.minSide)
        throw new Error(
          `Размер каждой стороны видео должен быть не меньше ${formatNumber(limits.minSide)} пикселей.`,
        );
      if (limits.maxSide && Math.max(width, height) > limits.maxSide)
        throw new Error(
          `Размер каждой стороны видео должен быть не больше ${formatNumber(limits.maxSide)} пикселей.`,
        );
      if (limits.maxAspectRatio && Math.max(width, height) / Math.min(width, height) > limits.maxAspectRatio)
        throw new Error(
          `Соотношение сторон исходного видео не должно превышать ${formatNumber(limits.maxAspectRatio)}:1.`,
        );
      if (limits.minDuration && duration < limits.minDuration)
        throw new Error(
          `Длительность каждого исходного видео должна быть не меньше ${formatNumber(limits.minDuration)} с.`,
        );
      totalDuration += duration;
    } finally {
      video.removeAttribute('src');
      video.load();
    }
  }
  if (limits.maxTotalDuration && totalDuration > limits.maxTotalDuration)
    throw new Error(
      `Общая длительность исходных видео не должна превышать ${formatNumber(limits.maxTotalDuration)} с.`,
    );
  if (
    totalDuration &&
    limits.maxCombinedDuration &&
    totalDuration + outputDuration > limits.maxCombinedDuration
  )
    throw new Error(
      `Сумма длительности исходных видео и результата не должна превышать ${formatNumber(limits.maxCombinedDuration)} с. Уменьшите длительность результата.`,
    );
}
