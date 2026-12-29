import type { IModelDescription, ISchema } from '../../lib/types';

export type VideoReferenceMode = 'frames' | 'references';

export class VideoInputPolicy {
  private readonly options?: ISchema;
  private readonly rules: NonNullable<ISchema['x-videoInput']>;

  constructor(private readonly model?: IModelDescription) {
    this.options = model?.schema.properties?.options;
    this.rules = this.options?.['x-videoInput'] ?? {};
  }

  get supportsEditing(): boolean {
    return this.options?.properties?.isEditing?.type === 'boolean';
  }

  editingOptions(source: { width: number; height: number; duration: number }) {
    const fields = this.options?.properties;
    const duration = Math.round(source.duration);
    const limit = fields?.inputReferences?.['x-referenceLimits']?.video?.maxTotalDuration;
    const durations = (fields?.duration?.enum ?? []).map(Number).filter((value) => !limit || value <= limit);
    if (
      !this.supportsEditing ||
      !durations.includes(duration) ||
      source.duration < Math.min(...durations) ||
      source.duration > Math.max(...durations)
    )
      throw new Error(
        'Для редактирования выберите видео от ' +
          Math.min(...durations) +
          ' до ' +
          Math.max(...durations) +
          ' с.',
      );
    const aspectRatio = fields?.aspectRatio?.enum?.map(String).find((value) => {
      const [width, height] = value.split(':').map(Number);
      return Math.abs(source.width / source.height / (width / height) - 1) <= 0.02;
    });
    if (!aspectRatio) throw new Error('Модель не поддерживает пропорции исходного видео для редактирования.');
    return { isEditing: true, duration, aspectRatio };
  }

  get supportsAutoRatio(): boolean {
    return !!this.rules.autoRatio && !!this.options?.properties?.inputReferences;
  }

  mode(count: number, explicitFrames = false): VideoReferenceMode {
    // Без нового вложения агент может выбрать изображение из истории диалога.
    const canUseHistory = this.model?.reference.provider === 'OPEN_ROUTER_VIDEO';
    return !explicitFrames && (count > 0 || canUseHistory) && this.options?.properties?.inputReferences
      ? 'references'
      : 'frames';
  }

  followsFrameRatio(count: number, mode = this.mode(count)): boolean {
    return count > 0 && mode === 'frames' && this.rules.frameRatio === 'source';
  }

  omitRatio(value: unknown, count: number, mode?: VideoReferenceMode): boolean {
    return (value === 'auto' && this.supportsAutoRatio) || this.followsFrameRatio(count, mode);
  }

  referenceTiming(
    count: number,
    selected: unknown,
    mode = this.mode(count),
  ): { values: number[]; duration: number } | undefined {
    const values = this.rules.referenceDurations;
    if (!count || mode !== 'references' || !values?.length) return;
    const duration = Number(selected);
    return { values, duration: values.includes(duration) ? duration : values[0] };
  }

  durationError(options: Record<string, unknown>): string | undefined {
    const durations = this.rules.referenceDurations;
    if (!Array.isArray(options.inputReferences) || !options.inputReferences.length || !durations?.length)
      return;
    if (!durations.includes(Number(options.duration)))
      return `Для видео с референсами выберите длительность ${durations.join(' или ')} с.`;
  }

  photoHint(fromHistory = false): string | undefined {
    if (this.rules.frameRatio === 'source' && !this.options?.properties?.inputReferences)
      return fromHistory
        ? 'Если модель использует фото из истории, формат ролика будет зависеть от фото.'
        : 'Модель берёт пропорции начального кадра. Для другого формата выберите фото нужных пропорций или смените модель.';
    if (this.rules.frameRatio === 'crop')
      return fromHistory
        ? 'Если модель использует фото из истории, края кадра могут быть обрезаны.'
        : 'Модель может обрезать края фото под выбранный формат.';
  }
}
