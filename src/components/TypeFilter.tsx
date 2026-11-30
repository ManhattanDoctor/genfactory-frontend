import type { LucideIcon } from 'lucide-react';

interface Props {
  label: string;
  options: ReadonlyArray<readonly [string, string, LucideIcon]>;
  value: string;
  onChange: (value: string) => void;
}

export function TypeFilter({ label, options, value, onChange }: Props) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map(([key, name, Icon]) => (
        <button
          type="button"
          key={key}
          className={`chip ${value === key ? 'active' : ''}`}
          aria-pressed={value === key}
          aria-label={name}
          title={name}
          onClick={() => onChange(key)}
        >
          <Icon size={18} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
