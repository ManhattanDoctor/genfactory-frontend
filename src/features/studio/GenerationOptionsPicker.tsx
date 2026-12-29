import type { VideoEditingControl } from './useVideoEditing';
import { formatNumber } from '../../lib/formatNumber';
import { GenerationOptionTiles, type TileValue } from './GenerationOptionTiles';
import { ratioLabels } from '../catalog/modelOptionLabel';
import { useId, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { createPortal } from 'react-dom';
import type { IModelDescription, ISchema, MediaKind } from '../../lib/types';
import { VideoDuration } from '../../components/VideoDuration';
import { ModelField } from '../catalog/ModelField';
import { fieldNames, referenceMinimum } from '../catalog/schema';
import { imageFileOptions } from '../catalog/imageFileOptions';
import {
  modelQuality,
  choices,
  imageExtraFields,
  modelRatios,
  qualityKeyFor,
  sizeRatio,
} from '../content-studio/controls';

const imageFileFields = ['background', 'format', 'compression'];

export function GenerationOptionsPicker({
  model,
  kind,
  options,
  editing,
  referenceDurations,
  referenceRatio,
  describe,
  shape,
  disabled,
  onChange,
  onShape,
}: {
  model?: IModelDescription;
  kind: MediaKind;
  options: Record<string, unknown>;
  editing?: VideoEditingControl;
  referenceDurations?: number[];
  referenceRatio: boolean;
  describe: boolean;
  shape: string;
  disabled: boolean;
  onChange: (key: string, value: unknown) => void;
  onShape: (value: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [panelRoot, setPanelRoot] = useState<HTMLElement | null>(null);
  if (!model) return null;
  const schema = model.schema.properties?.options;
  const fields = schema?.properties || {};
  const ratios = modelRatios(model, options.size);
  const ordered = ['auto', ...Object.keys(ratioLabels)].filter((ratio) => ratios.includes(ratio));
  ordered.push(...ratios.filter((ratio) => !ordered.includes(ratio)));
  const selected = options.aspectRatio || sizeRatio(String(options.size || ''));
  const qualityKey = qualityKeyFor(model, kind);
  const quality = modelQuality(model, kind, options[qualityKey]);
  const video = kind === 'video';
  const durations = [...new Set(referenceDurations ?? choices(fields.duration, [4, 6, 8, 10, 15]))].sort(
    (a, b) => a - b,
  );
  const duration = Number(options.duration ?? fields.duration?.default);
  const selectedDuration = durations.includes(duration) ? duration : durations[0];
  const audio = choices(fields.generateAudio, [false, true]);
  const frames = fields.frameImages?.maxItems || 0;
  const description =
    video &&
    describe &&
    [
      durations.length && `До ${formatNumber(fields.duration.maximum ?? Math.max(...durations))} с`,
      frames &&
        !referenceMinimum(model) &&
        (frames > 1 ? 'Начальный и конечный кадры по желанию' : 'Начальный кадр по желанию'),
      fields.inputReferences?.maxItems && `До ${formatNumber(fields.inputReferences.maxItems)} референсов`,
      audio.length === 1 && (audio[0] ? 'Со звуком' : 'Без звука'),
    ]
      .filter(Boolean)
      .join(' · ');
  const extra = imageExtraFields(model, kind).filter(
    ([, field]) =>
      field.const === undefined &&
      (!field.enum || field.enum.length > 1) &&
      (field.minimum === undefined || field.minimum !== field.maximum),
  );
  const fileFields = imageFileFields.flatMap((name) => extra.filter(([key]) => key === name));
  const file = fileFields.length ? imageFileOptions(schema, options) : undefined;
  const showRatio = !referenceRatio && ordered.length > 1;
  const showQuality = quality.values.length > 1;
  if (!video && !showRatio && !showQuality && !extra.length) return null;
  return (
    <>
      <button
        type="button"
        className="icon-button image-aspect-trigger"
        aria-label="Настройки"
        title="Настройки"
        aria-haspopup="dialog"
        ref={(button) => {
          if (button) setPanelRoot(button.closest('main'));
        }}
        aria-expanded={open}
        popoverTarget={id}
        disabled={disabled}
      >
        <SlidersHorizontal size={18} aria-hidden="true" />
      </button>
      {panelRoot &&
        createPortal(
          <div
            id={id}
            className="image-aspect-popup"
            popover="auto"
            onToggle={(event) => setOpen(event.currentTarget.matches(':popover-open'))}
            role="dialog"
            aria-label="Настройки"
            onKeyDown={(event) => {
              if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault();
            }}
          >
            <div className="panel-scroll">
              {description && <p className="video-model-limits picker-description">{description}</p>}
              {editing && (
                <>
                  <GenerationOptionTiles
                    title={editing.title}
                    field="isEditing"
                    values={['false', 'true']}
                    value={String(editing.active)}
                    disabled={disabled}
                    onChange={(value) => editing.select(value === 'true')}
                  />
                  {editing.issue && (
                    <p className="video-model-limits picker-description" role="status">
                      {editing.issue}
                    </p>
                  )}
                </>
              )}
              {showRatio && !editing?.active && (
                <GenerationOptionTiles
                  title="Пропорции кадра"
                  field="aspectRatio"
                  values={ordered}
                  value={selected}
                  disabled={disabled}
                  onChange={(value) => onChange('aspectRatio', value)}
                />
              )}
              {showQuality && (
                <GenerationOptionTiles
                  title={qualityKey === 'quality' ? 'Качество' : 'Разрешение'}
                  compact={video}
                  imageResolution={!video && (qualityKey === 'resolution' || qualityKey === 'imageSize')}
                  field={qualityKey}
                  values={quality.values}
                  value={quality.value}
                  disabled={disabled}
                  onChange={(value) => onChange(qualityKey, value)}
                />
              )}
              {video &&
                !editing?.active &&
                (durations.length > 1 || (durations.length === 1 && !!referenceDurations)) &&
                (durations.length <= 4 ? (
                  <GenerationOptionTiles
                    title="Длительность"
                    field="duration"
                    values={durations.map(String)}
                    value={String(selectedDuration)}
                    disabled={disabled || durations.length === 1}
                    compact
                    onChange={(value) => onChange('duration', Number(value))}
                  />
                ) : (
                  <VideoDuration
                    values={durations}
                    value={selectedDuration}
                    disabled={disabled}
                    onChange={(value) => onChange('duration', value)}
                  />
                ))}
              {video && audio.length > 1 && (
                <GenerationOptionTiles
                  title="Звук"
                  field="generateAudio"
                  values={audio.map(String)}
                  value={String(options.generateAudio ?? fields.generateAudio.default ?? audio[0])}
                  disabled={disabled}
                  onChange={(value) => onChange('generateAudio', value === 'true')}
                />
              )}
              {video && (
                <GenerationOptionTiles
                  title="Структура ролика"
                  field="videoShape"
                  values={shape === 'template' ? ['template', 'single', 'sequence'] : ['single', 'sequence']}
                  value={shape}
                  disabled={disabled}
                  disabledOption="template"
                  onChange={onShape}
                />
              )}
              {file && (
                <fieldset className="gen-option-tiles gen-file-options" aria-label="Файл">
                  {fileFields.map(([key, field]) =>
                    key === 'compression' && !file.canCompress ? null : (
                      <GenerationModelField
                        key={key}
                        name={key}
                        schema={field}
                        value={key === 'format' ? file.format : (options[key] ?? field.default)}
                        onChange={(value) => onChange(key, value)}
                        disabled={disabled}
                        unavailable={
                          key === 'format'
                            ? (value) =>
                                typeof value === 'string' && !file.allowedFormats.includes(value)
                                  ? 'Недоступен с этим фоном'
                                  : undefined
                            : key === 'background'
                              ? (value) =>
                                  file.formats.length &&
                                  !imageFileOptions(schema, { ...options, background: value }).allowedFormats
                                    .length
                                    ? 'Форматы модели не поддерживают этот фон'
                                    : undefined
                              : undefined
                        }
                      />
                    ),
                  )}
                </fieldset>
              )}
              {extra
                .filter(([key]) => !imageFileFields.includes(key))
                .map(([key, schema]) => (
                  <GenerationModelField
                    key={key}
                    name={key}
                    schema={schema}
                    value={options[key] ?? schema.default}
                    onChange={(value) => onChange(key, value)}
                    disabled={disabled}
                  />
                ))}
            </div>
          </div>,
          panelRoot,
        )}
    </>
  );
}

function GenerationModelField({
  name,
  schema,
  value,
  onChange,
  disabled,
  unavailable,
}: {
  name: string;
  schema: ISchema;
  value: unknown;
  onChange: (value: unknown) => void;
  disabled: boolean;
  unavailable?: (value: TileValue) => string | undefined;
}) {
  const boolean = schema.type === 'boolean';
  const values = boolean
    ? choices(schema, [false, true])
    : schema.enum?.filter(
        (item): item is Exclude<TileValue, undefined> =>
          typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean',
      );
  if (values && (boolean || values.length === schema.enum?.length)) {
    return (
      <GenerationOptionTiles
        title={fieldNames[name] ?? name}
        field={name}
        values={boolean ? values : [undefined, ...values]}
        value={boolean ? (value ?? false) : value}
        disabled={disabled}
        imageResolution={name === 'resolution' || name === 'imageSize'}
        unavailable={unavailable}
        onChange={onChange}
      />
    );
  }
  return <ModelField name={name} schema={schema} value={value} onChange={onChange} disabled={disabled} />;
}
