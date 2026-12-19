import { VideoInputPolicy } from '../catalog/VideoInputPolicy';
import { optionFields } from '../catalog/schema';
import type { IModelDescription, ISchema, MediaKind } from '../../lib/types';

export const suggestedRatios = ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'];
/** Use enumerated/constant values when available. Suggestions are not provider guarantees. */
export function choices<T extends string | number | boolean>(
  field: ISchema | undefined,
  suggestions: T[],
): T[] {
  if (!field) return [];
  const candidates = field.const !== undefined ? [field.const] : field.enum || suggestions;
  return candidates.filter(
    (value): value is T =>
      ['string', 'number', 'boolean'].includes(typeof value) &&
      (typeof value !== 'number' ||
        ((field.minimum === undefined || value >= field.minimum) &&
          (field.maximum === undefined || value <= field.maximum))) &&
      (typeof value !== 'string' || !field.pattern || new RegExp(field.pattern).test(value)),
  );
}
export function sizeRatio(size: string): string {
  if (size === 'auto') return 'auto';
  const match = /^(\d+)x(\d+)$/.exec(size);
  if (!match) return size;
  const width = Number(match[1]),
    height = Number(match[2]);
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const divisor = gcd(width, height);
  return divisor ? `${width / divisor}:${height / divisor}` : size;
}
export function ratioSizes(model?: IModelDescription): Map<string, string> {
  const properties = model?.schema.properties?.options?.properties || {};
  if (properties.aspectRatio || !properties.size) return new Map();
  const sizes = choices(
    properties.size,
    [String(properties.size.default || ''), '1024x1024', '1536x1024', '1024x1536'].filter(Boolean),
  );
  const pairs = new Map<string, string>();
  for (const size of sizes) if (!pairs.has(sizeRatio(size))) pairs.set(sizeRatio(size), size);
  return pairs;
}

export function modelRatios(model?: IModelDescription, savedSize?: unknown): string[] {
  const field = model?.schema.properties?.options?.properties?.aspectRatio;
  if (field) {
    const ratios = choices(field, suggestedRatios);
    if (new VideoInputPolicy(model).supportsAutoRatio && !ratios.includes('auto')) ratios.push('auto');
    return ratios;
  }
  const sizes = ratioSizes(model);
  if (typeof savedSize === 'string' && model?.schema.properties?.options?.properties?.size)
    sizes.set(sizeRatio(savedSize), savedSize);
  return Array.from(sizes.keys());
}

export function qualityKeyFor(model: IModelDescription | undefined, kind: MediaKind): string {
  const fields = model?.schema.properties?.options?.properties || {};
  return (
    (kind === 'video' ? ['resolution'] : ['resolution', 'quality', 'imageSize']).find((key) => fields[key]) ||
    ''
  );
}
export function modelQuality(model: IModelDescription | undefined, kind: MediaKind, selected?: unknown) {
  const key = qualityKeyFor(model, kind);
  const field = model?.schema.properties?.options?.properties?.[key];
  const preferred = field?.default;
  const values = choices(
    field,
    preferred ? [String(preferred)] : kind === 'video' ? ['480p', '720p', '1080p'] : [],
  );
  const defaultValue =
    values.find((value) => value === preferred) ??
    (kind === 'video' && model?.reference.model.includes('seedance') && values.includes('480p')
      ? '480p'
      : kind === 'video' && values.includes('720p')
        ? '720p'
        : values[0]);
  const value = typeof selected === 'string' && values.includes(selected) ? selected : defaultValue;
  return { key, values, defaultValue, value };
}

export function imageExtraFields(model: IModelDescription, kind: MediaKind) {
  return kind === 'image'
    ? optionFields(model).filter(
        ([key]) => !['size', 'aspectRatio', qualityKeyFor(model, kind)].includes(key),
      )
    : [];
}
export function extraImageOptions(
  model: IModelDescription,
  kind: MediaKind,
  options: Record<string, unknown>,
) {
  return Object.fromEntries(
    imageExtraFields(model, kind)
      .filter(([key]) => options[key] !== undefined)
      .map(([key]) => [key, options[key]]),
  );
}
