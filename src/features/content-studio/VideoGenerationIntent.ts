import { sizeRatio } from './controls';

export class VideoGenerationIntent {
  private readonly duration?: number;
  private readonly ratio?: string;

  constructor(duration: unknown, ratio: unknown, automatic: boolean) {
    this.duration = typeof duration === 'number' ? duration : undefined;
    this.ratio = automatic ? '' : typeof ratio === 'string' ? sizeRatio(ratio) : undefined;
  }

  error(options: Record<string, unknown> | undefined): string | undefined {
    if (this.duration !== undefined && this.duration !== options?.duration)
      return 'Длительность в запросе отличается от выбранной. Генерация не запущена.';
    const ratio = sizeRatio(String(options?.size || options?.aspectRatio || ''));
    if (this.ratio !== undefined && ratio !== this.ratio)
      return 'Формат в запросе отличается от выбранного. Генерация не запущена.';
  }
}
