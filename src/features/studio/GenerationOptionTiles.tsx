import {
  FileCode,
  FileImage,
  Film,
  Globe,
  Image,
  PanelsTopLeft,
  Scan,
  Volume2,
  VolumeX,
  type LucideIcon,
} from 'lucide-react';
import { useId } from 'react';
import { modelOptionLabel } from '../catalog/modelOptionLabel';
import './generation-option-tiles.css';

const imageResolutionNotes: Record<string, string> = {
  '512': 'Для эскиза',
  '768': 'Для черновика',
  '1K': 'Для экрана',
  '1.5K': 'Для публикаций',
  '2K': 'Больше деталей',
  '4K': 'Для крупного формата',
};
const videoResolutionNotes: Record<string, string> = {
  '480P': 'Для черновика',
  '720P': 'Для обычного просмотра',
  '1080P': 'Более чёткое видео',
  '1440P': 'Для большого экрана',
  '2160P': 'Мелкие детали',
  '4K': 'Мелкие детали',
};

const optionIcons: Record<string, Record<string, LucideIcon>> = {
  format: { png: Scan, webp: Globe, svg: FileCode },
  generateAudio: { true: Volume2, false: VolumeX },
  videoShape: { single: Scan, sequence: PanelsTopLeft, template: Film },
};

export type TileValue = string | number | boolean | undefined;

type Props<T extends TileValue> = {
  title: string;
  field: string;
  values: T[];
  value: unknown;
  disabled: boolean;
  disabledOption?: T;
  unavailable?: (value: T) => string | undefined;
  compact?: boolean;
  imageResolution?: boolean;
  onChange: (value: T) => void;
};

export function GenerationOptionTiles<T extends TileValue>({
  title,
  field,
  values,
  value,
  disabled,
  disabledOption,
  unavailable,
  compact,
  imageResolution,
  onChange,
}: Props<T>) {
  const name = useId();
  const frame = field === 'aspectRatio';
  const imagePreview = field === 'quality' || imageResolution;
  const resolutionNotes = imageResolution
    ? imageResolutionNotes
    : field === 'resolution'
      ? videoResolutionNotes
      : undefined;
  return (
    <fieldset className="gen-option-tiles" disabled={disabled}>
      <legend>{title}</legend>
      <div className="gen-option-grid" data-field={field} data-compact={compact || undefined}>
        {values.map((item, index) => {
          const key = String(item ?? '');
          const label = key ? modelOptionLabel(field, item) : 'По умолчанию';
          const auto = key.toLowerCase() === 'auto' || item === undefined;
          const [width, height] = frame ? key.split(':').map(Number) : [];
          const ratio = width > 0 && height > 0 ? width / height : undefined;
          const resolution = key.toLowerCase();
          let preview: string | undefined;
          if (field === 'quality' && ['low', 'medium', 'high'].includes(key))
            preview = '/media/settings/quality/' + key + '.jpg';
          if (imageResolution && ['512', '1k', '2k', '4k'].includes(resolution))
            preview = '/media/settings/resolution/' + resolution + '.webp';
          const [text, hint] = label.split(' · ');
          const reason = unavailable?.(item);
          const note = reason ?? (field === 'format' ? hint : resolutionNotes?.[key.toUpperCase()]);
          const noteId = note ? name + '-note-' + index : undefined;
          const swatch =
            field === 'background' && (item === 'opaque' || item === 'transparent') ? item : undefined;
          const Icon = optionIcons[field]?.[key] ?? (field === 'format' ? FileImage : undefined);
          return (
            <label key={JSON.stringify(item) ?? ''} title={note ? text + ' · ' + note : label}>
              <input
                type="radio"
                name={name}
                value={key}
                checked={value === item}
                disabled={!!reason || (disabledOption !== undefined && item === disabledOption)}
                aria-label={note ? text : undefined}
                aria-describedby={noteId}
                onChange={() => onChange(item)}
              />
              {frame ? (
                <span className="gen-frame-option">
                  <span
                    className="gen-frame-shape"
                    style={ratio ? { width: Math.min(64, 64 * ratio), aspectRatio: ratio } : undefined}
                  >
                    {auto && <Scan size={16} aria-hidden="true" />}
                    {auto ? 'Auto' : text}
                  </span>
                </span>
              ) : (
                <span className="gen-option-card">
                  {imagePreview && (
                    <span className="gen-option-preview" aria-hidden="true">
                      {preview ? (
                        <img alt="" src={preview} />
                      ) : auto ? (
                        <Scan size={20} />
                      ) : (
                        <Image size={20} />
                      )}
                    </span>
                  )}
                  {swatch && (
                    <span className="gen-option-swatch" data-background={swatch} aria-hidden="true" />
                  )}
                  {Icon && <Icon size={17} aria-hidden="true" />}
                  <span className="gen-option-text">
                    <span>{text}</span>
                    {note && <small id={noteId}>{note}</small>}
                  </span>
                </span>
              )}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
