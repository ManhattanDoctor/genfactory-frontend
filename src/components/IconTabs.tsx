import type { ReactNode } from 'react';

interface Tab<K extends string> {
  key: K;
  name: string;
  icon?: ReactNode;
  accessibleName?: string;
  indicator?: ReactNode;
}

export function IconTabs<K extends string>({
  label,
  tabs,
  value,
  descriptions,
  onChange,
  panelId,
  variant = 'feed',
}: {
  label: string;
  tabs: readonly Tab<K>[];
  value: K;
  descriptions?: Partial<Record<K, string>>;
  onChange: (value: K) => void;
  panelId?: string;
  variant?: 'feed' | 'studio' | 'text';
}) {
  return (
    <div
      className={
        variant === 'studio' ? 'cw-gallery-tabs' : variant === 'text' ? 'feed-tabs text-tabs' : 'feed-tabs'
      }
      role="tablist"
      aria-label={label}
    >
      {tabs.map(({ key, name, icon, accessibleName, indicator }, index) => (
        <button
          key={key}
          type="button"
          className={variant !== 'studio' ? 'feed-tab' + (key === value ? ' is-active' : '') : undefined}
          role="tab"
          aria-label={accessibleName ?? name}
          title={descriptions?.[key] || name}
          aria-description={descriptions?.[key]}
          aria-selected={key === value}
          aria-controls={panelId}
          tabIndex={key === value ? 0 : -1}
          onClick={() => onChange(key)}
          onKeyDown={(event) => {
            const next = {
              ArrowRight: (index + 1) % tabs.length,
              ArrowLeft: (index + tabs.length - 1) % tabs.length,
              Home: 0,
              End: tabs.length - 1,
            }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
            onChange(tabs[next].key);
          }}
        >
          {variant === 'text' ? name : icon}
          {variant === 'studio' && <span className="studio-tab-label">{name}</span>}
          {indicator}
        </button>
      ))}
    </div>
  );
}
