import type { GenerationInput } from '../studio/useGenerationOptions';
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
import type { StudioMode } from './studioTypes';
import type { useStudioModels } from './useStudioModels';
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
  input: GenerationInput;
  savedFiles: IGnosisFile[];
  publicReference?: TemplatePublicReference;
  preparingScript: boolean;
  picked: ITemplate[];
  settings: Record<string, string>;
  duration: number;
  shape?: string;

  brandRules: string;

  startsFresh: boolean;
  isCurrent: () => boolean;
}
export function studioOptionValues(
  model: IModelDescription,
  mode: 'image' | 'video',
  controls: StudioMessageOptions['controls'],
  duration: number,
  extraOptions?: Record<string, unknown>,
  restoredGeneration?: IFileGeneration,
): Record<string, unknown> {
  const { effectiveRatio, ratioOptions, effectiveQuality, modelProperties, audioValues, effectiveSound } =
    controls;
  const replay =
    restoredGeneration &&
    modelKey(model) === `${restoredGeneration.model.provider}:${restoredGeneration.model.model}`
      ? restoredGeneration.options
      : undefined;
  const originalSize = replay?.size ?? controls.savedSize;
  const preservedSize = typeof originalSize === 'string' && sizeRatio(originalSize) === effectiveRatio;
  const qualityKey = qualityKeyFor(model, mode);
  return {
    ...replay,
    ...extraOptions,
    ...(preservedSize ? { size: originalSize } : ratioOptions.length ? { aspectRatio: effectiveRatio } : {}),
    ...(qualityKey && effectiveQuality ? { [qualityKey]: effectiveQuality } : {}),
    ...(mode === 'video'
      ? {
          ...(modelProperties.duration ? { duration } : {}),
          ...(audioValues.length ? { generateAudio: effectiveSound === 'Со звуком' } : {}),
        }
      : {}),
  };
}

export async function buildStudioMessage({
  mode,
  model,
  controls,
  sourceDraft,
  input,
  savedFiles,
  publicReference,
  preparingScript,
  picked,
  settings,
  duration,
  shape,
  brandRules,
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
    const { values, referenceMode, intent } = input;
    const options = mediaOptions(model, mode, prompt, media, values, referenceMode);
    const tool = toolSettings(mode, model, options);
    if (tool.settings && model.reference.provider === 'OPEN_ROUTER_VIDEO' && referenceMode)
      tool.settings.referenceMode = referenceMode;
    // Editing belongs to this source only, never to the next message in the conversation.
    if (options.isEditing === true && tool.settings) {
      const defaults = { ...tool.settings.options };
      delete defaults.isEditing;
      tools = [{ ...tool, settings: { ...tool.settings, options: defaults } }];
    } else tools = [tool];
    body = createMessageBody(
      prompt,
      mode,
      tool,
      savedFiles.map((file) => file.id),
      startsFresh,
      undefined,
      referenceMode,
      options.isEditing !== true,
    );
    const mismatch = intent?.error(
      body.settings.tools?.find((item) => item.uid === tool.uid)?.settings?.options,
    );
    if (mismatch) throw new Error(mismatch);
    body.references = references;
    if (mode === 'video' && options.isEditing === true) {
      body.settings.tools[0].input = { references, referenceMode };
    }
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
