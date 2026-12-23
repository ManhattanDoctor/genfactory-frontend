export const ratioLabels: Record<string, string> = {
  '1:1': 'Квадрат',
  '4:5': 'Портрет',
  '3:4': 'Вертикаль',
  '2:3': 'Выше',
  '9:16': 'Сторис',
  '5:4': 'Чуть шире',
  '4:3': 'Классика',
  '3:2': 'Фото',
  '16:9': 'Широкий экран',
  '21:9': 'Широкое кино',
};

const labels: Record<string, Record<string, string>> = {
  quality: { low: 'Низкое', medium: 'Среднее', high: 'Высокое', xhigh: 'Очень высокое', max: 'Максимальное' },
  background: { transparent: 'Прозрачный', opaque: 'Непрозрачный' },
  format: {
    png: 'PNG · Без потерь',
    jpeg: 'JPEG · Для фотографий',
    webp: 'WebP · Для веба',
    svg: 'SVG · Векторная графика',
  },
  inputFidelity: { low: 'Низкая', high: 'Высокая' },
  moderation: { low: 'Менее строгая' },
  isEditing: { false: 'Референс', true: 'Редактировать' },
  generateAudio: { true: 'Со звуком', false: 'Без звука' },
  videoShape: { single: 'Один кадр', sequence: 'Набор сцен', template: 'По шаблону' },
};

export function modelOptionLabel(field: string, value: unknown): string {
  const text = String(value);
  if (field === 'duration') return text + ' с';
  if (text === 'auto') return 'Автоматически';
  if (field === 'aspectRatio' && /^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(text)) {
    const [width, height] = text.split(':').map(Number);
    const description =
      ratioLabels[text] ??
      (width > height ? 'Горизонтальный кадр' : width < height ? 'Вертикальный кадр' : 'Квадрат');
    return text + ' · ' + description;
  }
  if (field === 'size' && /^\d+x\d+$/.test(text)) return text.replace('x', ' × ') + ' пикс.';
  if ((field === 'resolution' || field === 'imageSize') && /^\d+$/.test(text)) return text + ' пикс.';
  return labels[field]?.[text] ?? (typeof value === 'boolean' ? (value ? 'Да' : 'Нет') : text);
}
