import { modelOptionLabel, ratioLabels } from '../catalog/modelOptionLabel';
import { useId, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { createPortal } from 'react-dom';
import type { IModelDescription, MediaKind } from '../../lib/types';
import { SelectControl } from '../../components/SelectControl';
import { VideoDuration } from '../../components/VideoDuration';
import { ModelField } from '../catalog/ModelField';
import { referenceMinimum } from '../catalog/schema';
import {
  choices,
  imageExtraFields,
  modelRatios,
  qualityKeyFor,
  qualityChoices,
  sizeRatio,
} from '../content-studio/controls';

export function GenerationOptionsPicker({
  model,
  kind,
  options,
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
  const fields = model.schema.properties?.options?.properties || {};
  const ratios = modelRatios(model, options.size);
  const ordered = ['auto', ...Object.keys(ratioLabels)].filter((ratio) => ratios.includes(ratio));
  ordered.push(...ratios.filter((ratio) => !ordered.includes(ratio)));
  const selected = options.aspectRatio || sizeRatio(String(options.size || ''));
  const qualityKey = qualityKeyFor(model, kind);
  const quality = qualityChoices(model, kind);
  const video = kind === 'video';
  const durations = choices(fields.duration, [4, 6, 8, 10, 15]);
  const audio = choices(fields.generateAudio, [false, true]);
  const frames = fields.frameImages?.maxItems || 0;
  const description =
    video &&
    describe &&
    [
      durations.length && `До ${fields.duration.maximum ?? Math.max(...durations)} с`,
      frames &&
        !referenceMinimum(model) &&
        (frames > 1 ? 'Начальный и конечный кадры по желанию' : 'Начальный кадр по желанию'),
      fields.inputReferences?.maxItems && `До ${fields.inputReferences.maxItems} референсов`,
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
  const showRatio = !referenceRatio && ordered.length > 1;
  const showQuality = quality.length > 1;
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
              {showRatio && (
                <label className="setting-field">
                  <span>Пропорции кадра</span>
                  <SelectControl
                    disabled={disabled}
                    value={String(selected)}
                    onChange={(event) => onChange('aspectRatio', event.target.value)}
                  >
                    {!selected && (
                      <option value="" disabled>
                        По умолчанию
                      </option>
                    )}
                    {ordered.map((ratio) => (
                      <option key={ratio} value={ratio}>
                        {modelOptionLabel('aspectRatio', ratio)}
                      </option>
                    ))}
                  </SelectControl>
                </label>
              )}
              {showQuality && (
                <label className="setting-field">
                  <span>{video ? 'Разрешение' : 'Качество'}</span>
                  <SelectControl
                    disabled={disabled}
                    value={String(options[qualityKey] || fields[qualityKey]?.default || quality[0])}
                    onChange={(event) => onChange(qualityKey, event.target.value)}
                  >
                    {quality.map((value) => (
                      <option key={value} value={value}>
                        {modelOptionLabel(qualityKey, value)}
                      </option>
                    ))}
                  </SelectControl>
                </label>
              )}
              {video && durations.length > 1 && (
                <div className="setting-field">
                  <span>Длительность</span>
                  <VideoDuration
                    values={durations}
                    value={Number(options.duration || fields.duration.default || 0)}
                    disabled={disabled}
                    mobile={false}
                    label="Длительность видео"
                    onChange={(value) => onChange('duration', value)}
                  />
                </div>
              )}
              {video && audio.length > 1 && (
                <label className="setting-field">
                  <span>Звук</span>
                  <SelectControl
                    disabled={disabled}
                    value={String(options.generateAudio ?? fields.generateAudio.default ?? audio[0])}
                    onChange={(event) => onChange('generateAudio', event.target.value === 'true')}
                  >
                    {audio.map((value) => (
                      <option key={String(value)} value={String(value)}>
                        {modelOptionLabel('generateAudio', value)}
                      </option>
                    ))}
                  </SelectControl>
                </label>
              )}
              {video && (
                <label className="setting-field">
                  <span>Структура ролика</span>
                  <SelectControl
                    disabled={disabled}
                    value={shape}
                    onChange={(event) => onShape(event.target.value)}
                  >
                    {shape === 'template' && (
                      <option value="template" disabled>
                        По шаблону
                      </option>
                    )}
                    <option value="single">Один кадр</option>
                    <option value="sequence">Набор сцен</option>
                  </SelectControl>
                </label>
              )}
              {extra.map(([key, schema]) => (
                <ModelField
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
