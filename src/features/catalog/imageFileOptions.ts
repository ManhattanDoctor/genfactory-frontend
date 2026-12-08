import type { ISchema } from '../../lib/types';
import { isSchemaValue } from './schema';

export function imageFileOptions(schema: ISchema | undefined, values: Record<string, unknown>) {
  const fields = schema?.properties || {};
  const formatField = fields.format;
  const formats = (formatField?.const === undefined ? (formatField?.enum ?? []) : [formatField.const]).filter(
    (item): item is string => typeof item === 'string',
  );
  const rules = (schema?.allOf ?? [])
    .map((rule) => ({ condition: rule.if as ISchema | undefined, effect: rule.then as ISchema | undefined }))
    .filter(({ effect }) => effect?.properties?.format || effect?.required?.includes('format'));
  const acceptsFormat = (options: Record<string, unknown>) =>
    rules.every(
      ({ condition, effect }) =>
        !condition || !effect || !isSchemaValue(condition, options) || isSchemaValue(effect, options),
    );
  const { compression, ...withoutCompression } = values;
  const options = { ...withoutCompression, background: values.background ?? fields.background?.default };
  const allowedFormats = formats.filter((format) => acceptsFormat({ ...options, format }));
  const selected = values.format ?? formatField?.default ?? formatField?.const;
  const fallback =
    allowedFormats.length &&
    (selected === undefined
      ? allowedFormats.length < formats.length
      : !allowedFormats.includes(String(selected)))
      ? allowedFormats.includes('png')
        ? 'png'
        : allowedFormats[0]
      : undefined;
  const format = fallback ?? selected;
  const compressionField = fields.compression;
  const canCompress =
    !!compressionField &&
    acceptsFormat({
      ...options,
      format,
      compression: compression ?? compressionField.default ?? compressionField.minimum ?? 0,
    });
  return { formats, allowedFormats, format, fallback, canCompress };
}

export function normalizeImageFileOptions(schema: ISchema | undefined, values: Record<string, unknown>) {
  const { fallback, canCompress } = imageFileOptions(schema, values);
  const removeCompression = values.compression !== undefined && !canCompress;
  if (!fallback && !removeCompression) return values;
  const options = { ...values };
  if (fallback) options.format = fallback;
  if (removeCompression) delete options.compression;
  return options;
}
