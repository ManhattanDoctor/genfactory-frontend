import Ajv, { type ErrorObject } from 'ajv';
import { formatNumber } from '../../lib/formatNumber';
import { modelOptionLabel } from './modelOptionLabel';
import { FileReferenceType, type IModelDescription, type ISchema, type ITaskRequest } from '../../lib/types';
const ajv = new Ajv({ allErrors: true, strict: false, validateFormats: false });
const validators = new WeakMap<ISchema, ReturnType<typeof ajv.compile>>();
export function defaults(schema?: ISchema): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(schema?.properties || {})) {
    if (field.default !== undefined) values[key] = structuredClone(field.default);
    else if (field.const !== undefined) values[key] = field.const;
    else if (schema?.required?.includes(key)) {
      if (field.enum?.length === 1) values[key] = structuredClone(field.enum[0]);
      else if (field.minimum !== undefined && field.minimum === field.maximum) values[key] = field.minimum;
    }
  }
  return values;
}
export const fieldNames: Record<string, string> = {
  prompt: 'Промпт',
  text: 'Текст',
  model: 'Модель',
  references: 'Референсы',
  fileIds: 'Референсы',
  inputReferences: 'Референсы',
  frameImages: 'Кадры',
  imageSize: 'Размер изображения',
  n: 'Количество вариантов',
  negativePrompt: 'Негативный промпт',
  voice: 'Голос',
  speed: 'Скорость речи',
  language: 'Язык (код, например ru)',
  temperature: 'Вариативность',
  size: 'Размер',
  aspectRatio: 'Формат кадра',
  resolution: 'Разрешение',
  quality: 'Качество',
  background: 'Фон',
  format: 'Формат файла',
  compression: 'Сжатие',
  moderation: 'Модерация',
  inputFidelity: 'Точность референса',
  duration: 'Длительность, сек.',
  generateAudio: 'Генерировать звук',
  seed: 'Число для повторяемости (seed)',
};
export function optionFields(model: IModelDescription): [string, ISchema][] {
  return Object.entries(model.schema.properties?.options?.properties || {}).filter(
    ([key, field]) =>
      ![
        'model',
        'provider',
        'stream',
        'partialImages',
        'frameImages',
        'inputReferences',
        'isEditing',
        'prompt',
      ].includes(key) && ['string', 'integer', 'number', 'boolean'].includes(field.type || ''),
  );
}
export function isSchemaValue(schema: ISchema, value: unknown): boolean {
  let validate = validators.get(schema);
  if (!validate) {
    validate = ajv.compile(schema);
    validators.set(schema, validate);
  }
  return !!validate(value);
}
export function unsupportedOption(key: string): string {
  if (key === 'generateAudio') return 'Эта модель не поддерживает настройку звука.';
  if (key === 'n') return 'За одну генерацию можно получить только одно изображение.';
  return Object.hasOwn(fieldNames, key)
    ? `Модель не поддерживает параметр «${fieldNames[key]}».`
    : 'В настройках есть неизвестный параметр. Проверьте настройки выбранной модели.';
}

function validationMessage({ instancePath, keyword, params }: ErrorObject): string {
  if (keyword === 'additionalProperties') return unsupportedOption(params.additionalProperty);
  const key: string =
    params.missingProperty ??
    instancePath
      .split('/')
      .reverse()
      .find((part) => Object.hasOwn(fieldNames, part)) ??
    '';
  const label = Object.hasOwn(fieldNames, key) ? fieldNames[key] : 'Настройки модели';
  switch (keyword) {
    case 'required':
      return `Заполните поле «${label}».`;
    case 'pattern':
      return key === 'size'
        ? 'Неверный размер. Укажите ширину и высоту в пикселях, например 1024x1024.'
        : `Проверьте формат поля «${label}».`;
    case 'minimum':
    case 'maximum':
    case 'exclusiveMinimum':
    case 'exclusiveMaximum': {
      const bound = {
        minimum: 'не меньше',
        maximum: 'не больше',
        exclusiveMinimum: 'больше',
        exclusiveMaximum: 'меньше',
      }[keyword];
      return `Для поля «${label}» укажите значение ${bound} ${formatNumber(params.limit)}.`;
    }
    case 'minLength':
    case 'maxLength':
    case 'minItems':
    case 'maxItems': {
      const unit = keyword.endsWith('Length') ? 'Длина поля' : 'Количество файлов в поле';
      return `${unit} «${label}» — ${keyword.startsWith('min') ? 'не меньше' : 'не больше'} ${formatNumber(params.limit)}.`;
    }
    case 'const':
    case 'enum': {
      const values: unknown[] = keyword === 'enum' ? params.allowedValues : [params.allowedValue];
      if (
        values.length &&
        values.length <= 8 &&
        values.every((value) => ['number', 'string', 'boolean'].includes(typeof value))
      ) {
        const choices = values.map((value) => modelOptionLabel(key, value)).join(', ');
        return `Для поля «${label}» выберите ${choices}.`;
      }
      break;
    }
    case 'type':
      if (params.type === 'integer' || params.type === 'number')
        return `В поле «${label}» введите ${params.type === 'integer' ? 'целое число' : 'число'}.`;
      break;
    case 'not':
    case 'anyOf':
    case 'oneOf':
      return 'Модель не поддерживает это сочетание настроек.';
  }
  return `Проверьте значение поля «${label}» для выбранной модели.`;
}

export function validateRequest(model: IModelDescription, request: ITaskRequest): string[] {
  let payload: unknown = request;
  // The catalog describes provider-native image constraints; only the wire format uses references.
  if (
    request.task.references !== undefined &&
    model.schema.properties?.task?.properties?.fileIds &&
    !model.schema.properties?.task?.properties?.references
  ) {
    const references = request.task.references;
    if (
      !Array.isArray(references) ||
      references.some(
        (item) => item.type !== FileReferenceType.FILE || !Number.isSafeInteger(item.id) || item.id! <= 0,
      ) ||
      new Set(references.map((item) => item.id)).size !== references.length
    )
      return ['Выберите доступные файлы-референсы без повторений.'];
    const { references: _references, ...task } = request.task;
    payload = { ...request, task: { ...task, fileIds: references.map((item) => item.id!) } };
  }
  if (isSchemaValue(model.schema, payload)) return [];
  const validate = validators.get(model.schema)!;
  const messages = (validate.errors ?? []).filter((error) => error.keyword !== 'if').map(validationMessage);
  return messages.length ? [...new Set(messages)].slice(0, 5) : ['Проверьте настройки выбранной модели.'];
}
export function supportsReferences(model?: IModelDescription): boolean {
  return !!(
    model?.schema.properties?.task?.properties?.references ||
    model?.schema.properties?.task?.properties?.fileIds ||
    model?.schema.properties?.options?.properties?.frameImages
  );
}
export function referenceLimit(model?: IModelDescription): number {
  return (
    model?.schema.properties?.task?.properties?.references?.maxItems ??
    model?.schema.properties?.task?.properties?.fileIds?.maxItems ??
    model?.schema.properties?.options?.properties?.frameImages?.maxItems ??
    0
  );
}

export function referenceMinimum(model?: IModelDescription): number {
  const task = model?.schema.properties?.task;
  const options = model?.schema.properties?.options;
  if (task?.required?.includes('references')) return Math.max(1, task.properties?.references?.minItems ?? 1);
  if (task?.required?.includes('fileIds')) return Math.max(1, task.properties?.fileIds?.minItems ?? 1);
  if (options?.required?.includes('frameImages'))
    return Math.max(1, options.properties?.frameImages?.minItems ?? 1);
  return 0;
}
