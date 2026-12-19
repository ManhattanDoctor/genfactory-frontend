import '../../lib/transport-polyfills';
import { ObjectUtil } from '@ts-core/common';
import {
  supportsWanRatio,
  videoInputOptions,
  videoReferenceMode,
  type VideoReferenceMode,
} from '../catalog/videoInputs';
import { ratioSizes } from './controls';
import { normalizeImageFileOptions } from '../catalog/imageFileOptions';
import {
  FileReferenceType,
  type IGnosisFile,
  type IModelDescription,
  type ITaskRequest,
  type MediaKind,
} from '../../lib/types';
import {
  followsReferenceRatio,
  defaults,
  referenceLimit,
  referenceMinimum,
  supportsReferences,
  validateRequest,
} from '../catalog/schema';

export function resolveMediaOptions(
  model: IModelDescription,
  kind: MediaKind,
  fileCount: number,
  values: Record<string, unknown>,
  referenceMode?: VideoReferenceMode,
): Record<string, unknown> {
  const schema = model.schema.properties?.options;
  const properties = schema?.properties || {};
  const options = defaults(schema);
  for (const [key, value] of Object.entries(values)) {
    if (key === 'frameImages' || key === 'inputReferences') continue;
    if (properties[key]) options[key] = value;
    else if (key === 'aspectRatio') {
      const size = ratioSizes(model).get(String(value));
      if (!size) throw new Error('Выбранный формат не поддерживается моделью. Выберите доступный формат.');
      options.size = size;
    } else if (key === 'generateAudio' && value === true)
      throw new Error('Эта модель не поддерживает настройку звука.');
  }
  if (
    (options.aspectRatio === 'auto' && supportsWanRatio(model)) ||
    followsReferenceRatio(
      model,
      fileCount,
      referenceMode || (kind === 'video' ? videoReferenceMode(model, fileCount) : undefined),
    )
  )
    delete options.aspectRatio;
  return kind === 'image' ? normalizeImageFileOptions(schema, options) : options;
}

/** Validate the actual payload before creating a paid conversation message. */
export function mediaOptions(
  model: IModelDescription,
  kind: MediaKind,
  prompt: string,
  files: Array<Pick<IGnosisFile, 'path' | 'type' | 'mime' | 'size'> & { id?: number }>,
  values: Record<string, unknown>,
  referenceMode?: VideoReferenceMode,
): Record<string, unknown> {
  const options = resolveMediaOptions(model, kind, files.length, values, referenceMode);
  if (files.some((file) => file.type !== 'IMAGE' && !(kind === 'video' && file.type === 'VIDEO')))
    throw new Error('Для этой генерации доступны только изображения-референсы.');
  if (files.length && (!supportsReferences(model) || files.length > referenceLimit(model)))
    throw new Error('Модель не поддерживает выбранное количество референсов.');
  if (files.length < referenceMinimum(model))
    throw new Error('Добавьте обязательные референсы выбранной модели.');
  const request: ITaskRequest = {
    model: model.reference.provider,
    task: { prompt, session: crypto.randomUUID() },
    options: { ...options, model: model.reference.model },
  };
  if (files.length && kind === 'image')
    request.task.references = files.map((file) => {
      if (file.id === undefined) throw new Error('Для изображения выберите файл из библиотеки.');
      return { type: FileReferenceType.FILE, id: file.id };
    });
  if (files.length && kind === 'video')
    ObjectUtil.copyPartial(
      videoInputOptions(model, files, referenceMode || videoReferenceMode(model, files.length)),
      request.options,
    );
  if (request.options.inputReferences && model.reference.model === 'google/veo-3.1' && options.duration !== 8)
    throw new Error('Для референсов Veo выберите длительность 8 секунд.');
  const errors = validateRequest(model, request);
  if (errors.length) throw new Error(`Настройки не подходят выбранной модели. ${errors.join(' ')}`);
  return options;
}
