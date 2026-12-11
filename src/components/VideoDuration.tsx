import { formatNumber } from '../lib/formatNumber';
import { Minus, Plus } from 'lucide-react';

export function VideoDuration({
  values,
  value,
  disabled,
  onChange,
}: {
  values: number[];
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const index = Math.max(0, values.indexOf(value));
  return (
    <fieldset className="gen-option-tiles" disabled={disabled}>
      <legend>Длительность</legend>
      <div className="gen-duration-stepper">
        <button
          type="button"
          className="icon-button"
          aria-label="Уменьшить длительность"
          disabled={index === 0}
          onClick={() => onChange(values[index - 1])}
        >
          <Minus size={16} aria-hidden="true" />
        </button>
        <output aria-label="Длительность видео">{formatNumber(values[index])} с</output>
        <button
          type="button"
          className="icon-button"
          aria-label="Увеличить длительность"
          disabled={index === values.length - 1}
          onClick={() => onChange(values[index + 1])}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
      </div>
    </fieldset>
  );
}
