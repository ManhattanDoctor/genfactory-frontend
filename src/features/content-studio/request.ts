import { VideoInputPolicy, type VideoReferenceMode } from '../catalog/VideoInputPolicy';
import '../../lib/transport-polyfills';
import { ObjectUtil } from '@ts-core/common';
import { videoInputOptions } from '../catalog/videoInputs';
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
  defaults,
  referenceLimit,
  referenceMinimum,
  supportsReferences,
  unsupportedOption,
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
    if (value === undefined || key === 'frameImages' || key === 'inputReferences') continue;
    if (Object.hasOwn(properties, key)) options[key] = value;
    else if (key === 'aspectRatio') {
      const size = ratioSizes(model).get(String(value));
      if (!size) throw new Error('Выбранный формат не поддерживается моделью. Выберите доступный формат.');
      options.size = size;
    } else throw new Error(unsupportedOption(key));
  }
  if (
    kind === 'video' &&
    new VideoInputPolicy(model).omitRatio(options.aspectRatio, fileCount, referenceMode)
  )
    delete options.aspectRatio;
  if (kind !== 'image') return options;
  const normalized = normalizeImageFileOptions(schema, options);
  if (values.format !== undefined && normalized.format !== values.format)
    throw new Error('Выберите формат файла, доступный для выбранного фона.');
  if (values.compression !== undefined && normalized.compression !== values.compression)
    throw new Error('Выбранный формат файла не поддерживает сжатие.');
  return normalized;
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
  if (files.length && kind === 'video') {
    const policy = new VideoInputPolicy(model);
    ObjectUtil.copyPartial(
      videoInputOptions(model, files, referenceMode || policy.mode(files.length)),
      request.options,
    );
    const durationError = policy.durationError(request.options);
    if (durationError) throw new Error(durationError);
  }
  const errors = validateRequest(model, request);
  if (errors.length) throw new Error(`Настройки не подходят выбранной модели. ${errors.join(' ')}`);
  return options;
}
