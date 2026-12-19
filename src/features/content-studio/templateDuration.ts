import type { IModelDescription } from '../../lib/types';
import { isSchemaValue } from '../catalog/schema';
import type { ITemplate } from './materials';
import { templateDuration, templateTimingError } from './templateRecipe';

/** The form supplies a fallback only for templates without their own duration. */
export function resolveTemplateDuration(
  item: Pick<ITemplate, 'kind' | 'recommendedDuration' | 'prompt'>,
  selected: unknown,
  model: IModelDescription | undefined,
): number | undefined {
  if (item.kind !== 'video') return;
  if (!model) throw new Error('Модель шаблона недоступна. Обновите каталог моделей.');
  const field = model.schema.properties?.options?.properties?.duration;
  if (!field) throw new Error('Модель шаблона не поддерживает выбор длительности видео.');
  const declared = item.prompt.startsWith('Duration:') ? templateDuration(item.prompt) : undefined;
  const duration = item.recommendedDuration ?? declared ?? selected ?? field.default ?? field.const;
  if (
    typeof duration !== 'number' ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    !isSchemaValue(field, duration)
  )
    throw new Error(`Длительность ${String(duration ?? '')} с не поддерживается моделью «${model.name}».`);
  return duration;
}

export function fitTemplateDuration(
  item: ITemplate,
  selected: unknown,
  model: IModelDescription | undefined,
): ITemplate {
  const duration = resolveTemplateDuration(item, selected, model);
  if (duration === undefined) return item;
  const error = templateTimingError(item.prompt, duration);
  if (error) throw new Error(error);
  return item;
}
