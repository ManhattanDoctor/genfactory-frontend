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
  const durations = [...new Set(values)].sort((a, b) => a - b);
  if (durations.length < 2) return null;
  const index = Math.max(0, durations.indexOf(value));
  const seconds = durations[index];
  return (
    <label className="setting-field video-duration">
      <span className="video-duration-heading">
        Длительность{' '}
        <span className="duration-value" aria-hidden="true">
          {seconds} с
        </span>
      </span>
      <input
        type="range"
        aria-label="Длительность видео"
        min={0}
        max={durations.length - 1}
        step={1}
        value={index}
        aria-valuetext={`${seconds} с`}
        disabled={disabled}
        onChange={(event) => onChange(durations[event.currentTarget.valueAsNumber])}
      />
    </label>
  );
}
