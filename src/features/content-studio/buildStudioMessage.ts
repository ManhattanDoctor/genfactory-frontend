import { FileReferenceType, type IFileReference } from '../../lib/types';
import type { TemplatePublicReference } from './templatePublicReference';
import type {
  IGnosisFile,
  IFileGeneration,
  IModelDescription,
  IMessageCreate,
  IToolConnection,
} from '../../lib/types';
import { templateInstructions, type ITemplate } from './materials';
import { qualityKeyFor, sizeRatio } from './controls';
import { fields } from './studioConfig';
import type { IAttachment, StudioMode } from './studioTypes';
import type { useStudioModels } from './useStudioModels';
import { supportsWanRatio, videoReferenceMode } from '../catalog/videoInputs';
import { mediaOptions } from './request';
import { modelKey } from '../catalog/presentation';
import { textInstructions } from '../workspace/prompt';
import { createMessageBody, toolSettings } from '../studio/conversations';

interface StudioMessageOptions {
  mode: StudioMode;
  model: IModelDescription;
  controls: Pick<
    ReturnType<typeof useStudioModels>,
    | 'referenceRatio'
    | 'effectiveRatio'
    | 'ratioOptions'
    | 'savedSize'
    | 'effectiveQuality'
    | 'modelProperties'
    | 'audioValues'
    | 'effectiveSound'
  >;
  sourceDraft: string;
  sourceAttachments: IAttachment[];
  savedFiles: IGnosisFile[];
  publicReference?: TemplatePublicReference;
  preparingScript: boolean;
  picked: ITemplate[];
  settings: Record<string, string>;
  duration: number;
  shape?: string;
  extraOptions?: Record<string, unknown>;
  brandRules: string;
  restoredGeneration?: IFileGeneration;
  startsFresh: boolean;
  isCurrent: () => boolean;
}
export function studioMediaInput(
  {
    model,
    mode,
    controls,
    duration,
    extraOptions,
    restoredGeneration,
    sourceAttachments,
  }: Pick<
    StudioMessageOptions,
    'model' | 'controls' | 'duration' | 'extraOptions' | 'restoredGeneration' | 'sourceAttachments'
  > & { mode: 'image' | 'video' },
  fileCount: number,
  firstType?: string,
) {
  const { effectiveRatio, ratioOptions, effectiveQuality, modelProperties, audioValues, effectiveSound } =
    controls;
  const replay =
    restoredGeneration &&
    modelKey(model) === `${restoredGeneration.model.provider}:${restoredGeneration.model.model}`
      ? restoredGeneration.options
      : undefined;
  const originalSize = replay?.size ?? controls.savedSize;
  const preservedSize = typeof originalSize === 'string' && sizeRatio(originalSize) === effectiveRatio;
  const referenceMode =
    mode === 'video'
      ? supportsWanRatio(model) && fileCount <= 1 && firstType !== 'VIDEO'
        ? videoReferenceMode(model, fileCount, false, effectiveRatio)
        : restoredGeneration?.referenceMode ||
          videoReferenceMode(
            model,
            fileCount,
            sourceAttachments.some((file) => !!file.slot),
          )
      : undefined;
  const qualityKey = qualityKeyFor(model, mode);
  return {
    referenceMode,
    values: {
      ...replay,
      ...extraOptions,
      ...(preservedSize
        ? { size: originalSize }
        : ratioOptions.length
          ? { aspectRatio: effectiveRatio }
          : {}),
      ...(qualityKey && effectiveQuality ? { [qualityKey]: effectiveQuality } : {}),
      ...(mode === 'video'
        ? {
            ...(modelProperties.duration ? { duration } : {}),
            ...(audioValues.length ? { generateAudio: effectiveSound === 'Со звуком' } : {}),
          }
        : {}),
    },
  };
}

export async function buildStudioMessage({
  mode,
  model,
  controls,
  sourceDraft,
  sourceAttachments,
  savedFiles,
  publicReference,
  preparingScript,
  picked,
  settings,
  duration,
  shape,
  brandRules,
  extraOptions,
  restoredGeneration,
  startsFresh,
  isCurrent,
}: StudioMessageOptions): Promise<{ body: IMessageCreate; tools: Array<IToolConnection> } | undefined> {
  const references: IFileReference[] = [
    ...(publicReference
      ? [{ type: FileReferenceType.URL, url: publicReference.path, mime: publicReference.mime }]
      : []),
    ...savedFiles.map((file) => ({ type: FileReferenceType.FILE, id: file.id })),
  ];
  const media = publicReference ? [publicReference, ...savedFiles] : savedFiles;
  const { referenceRatio, effectiveRatio } = controls;
  const creative = fields
    .filter((field) => field.id !== 'quality')
    .filter(
      (field) =>
        !!settings[field.id] &&
        field.modes.includes(mode) &&
        !['Авто', 'Нет', 'Не задано'].includes(settings[field.id]),
    )
    .map((field) => `${field.label}: ${settings[field.id]}`);
  const context = [
    ...(preparingScript && mode === 'video'
      ? [
          `Сценарий для ролика длительностью ${duration} с, формат ${referenceRatio ? 'по исходному кадру' : effectiveRatio}. Не увеличивай длительность.`,
        ]
      : []),
    templateInstructions(picked),
    ...(creative.length
      ? [
          'Настройки съёмки обязательны для каждой сцены, включая последнюю. Если шаблон им противоречит, используй настройки текущего запуска.',
          ...creative,
        ]
      : []),
    ...(mode === 'video' && shape
      ? [
          `Структура: ${shape}. Это настройка текущего запуска; она важнее структуры шаблона, готового сценария и предыдущих сообщений.`,
          shape === 'Один кадр'
            ? 'Адаптируй сюжет в один непрерывный план без склеек, монтажных переходов и смен сцен. Сохрани героев, предметы и основное действие; движение камеры допустимо. Если исходный текст разбит на несколько планов, не переноси это разбиение в сценарий и промпт инструмента VIDEO: опиши действие непрерывно.'
            : 'Построй последовательность сцен; монтажные переходы допустимы. Общая длительность всех сцен вместе должна соответствовать длительности текущего запуска, а не назначаться каждой сцене отдельно.',
        ]
      : []),
    ...(brandRules ? [`Правила бренда: ${brandRules}`] : []),
  ]
    .filter(Boolean)
    .join('\n\n');
  const prompt = sourceDraft.trim();
  let tools: IToolConnection[] = [];
  let body: IMessageCreate;
  if (preparingScript || mode === 'presentation') {
    body = {
      role: 'USER',
      references,
      text: prompt,
      settings: {
        tools: [],
        isToolsDisabled: true,
        instructions: [
          mode === 'presentation'
            ? 'Подготовь текст по слайдам на основе задачи и истории проекта. Это текстовая структура, не готовый файл презентации. Используй только факты из брифа и истории. Не утверждай ничего о рынке, конкурентах, достижениях и цифрах без источника пользователя. Недостающие данные обозначай «Нужно уточнить». Предположения выделяй как гипотезы, а не факты.'
            : textInstructions('script', { language: 'Русский', target: mode, aspects: [], brand: '' }),
          context,
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
    };
  } else {
    const { values, referenceMode } = studioMediaInput(
      {
        model,
        mode,
        controls,
        duration,
        extraOptions,
        restoredGeneration,
        sourceAttachments,
      },
      media.length,
      media[0]?.type,
    );
    const options = mediaOptions(model, mode, prompt, media, values, referenceMode);
    const tool = toolSettings(mode, model, options);
    tools = [tool];
    body = createMessageBody(
      prompt,
      mode,
      tool,
      savedFiles.map((file) => file.id),
      startsFresh,
      undefined,
      referenceMode,
      true,
    );
    body.references = references;
    body.settings.instructions = [
      body.settings.instructions,
      context,
      publicReference ? 'Используй все вложения текущего сообщения, включая внешний видеореференс.' : '',
      referenceMode ? `Режим видеореференсов: ${referenceMode}.` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    if (!isCurrent()) return;
  }
  return { body, tools };
}
